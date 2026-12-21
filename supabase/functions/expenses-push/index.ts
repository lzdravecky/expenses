async function deliverReminderToSubscriptions({
  admin,
  reminderId,
  userId,
  reminderDate,
  subscriptions,
  sendNotification,
  onFailure = () => {}
}: {
  admin: any;
  reminderId: string;
  userId: string;
  reminderDate: string;
  subscriptions: any[];
  sendNotification: (subscription: any) => Promise<void>;
  onFailure?: (subscription: any, error: unknown) => Promise<void> | void;
}) {
  if (!subscriptions?.length) return { reserved: false, sent: 0 };
  const { error: reserveError } = await admin.from("push_notification_log").insert({
    reminder_id: reminderId, user_id: userId, reminder_date: reminderDate
  });
  if (reserveError) return { reserved: false, sent: 0 };
  let sent = 0;
  for (const subscription of subscriptions) {
    try { await sendNotification(subscription); sent++; }
    catch (error) {
      try { await onFailure(subscription, error); } catch { /* Continue with other devices. */ }
    }
  }
  if (sent === 0) {
    await admin.from("push_notification_log").delete()
      .eq("reminder_id", reminderId).eq("user_id", userId).eq("reminder_date", reminderDate);
  }
  return { reserved: true, sent };
}

import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-expenses-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: corsHeaders });
const url = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

async function getConfig() {
  const { data, error } = await admin.from("push_vapid_config").select("*").eq("id", true).single();
  if (error) throw new Error(JSON.stringify(error));
  if (data.public_key && data.private_key) return data;
  const keys = webpush.generateVAPIDKeys();
  const { data: saved, error: saveError } = await admin.from("push_vapid_config")
    .update({ public_key: keys.publicKey, private_key: keys.privateKey, updated_at: new Date().toISOString() })
    .eq("id", true).select("*").single();
  if (saveError) throw new Error(JSON.stringify(saveError));
  return saved;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!url || !serviceKey) return json({ error: "Server configuration is incomplete." }, 500);
  try {
    const body = await req.json().catch(() => ({}));
    const config = await getConfig();
    if (body.action === "public-key") {
      const authorization = req.headers.get("Authorization");
      if (!authorization) return json({ error: "Authentication required." }, 401);
      const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
      const { data: { user }, error } = await userClient.auth.getUser();
      if (error || !user) return json({ error: "Invalid session." }, 401);
      return json({ publicKey: config.public_key });
    }
    if (body.action === "subscribe") {
      const authorization = req.headers.get("Authorization");
      if (!authorization) return json({ error: "Authentication required." }, 401);
      const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
      const { data: { user }, error } = await userClient.auth.getUser();
      if (error || !user) return json({ error: "Invalid session." }, 401);
      const subscription = body.subscription;
      if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) return json({ error: "Invalid subscription." }, 400);
      const { data: memberships, error: memberError } = await admin.from("household_members").select("household_id").eq("user_id", user.id).limit(1);
      if (memberError || !memberships?.length) return json({ error: "Household not found." }, 400);
      const { error: saveError } = await admin.from("push_subscriptions").upsert({
        user_id: user.id, household_id: memberships[0].household_id, endpoint: subscription.endpoint,
        p256dh: subscription.keys.p256dh, auth: subscription.keys.auth
      }, { onConflict: "endpoint" });
      if (saveError) return json({ error: saveError.message }, 500);
      return json({ success: true });
    }
    if (body.action === "unsubscribe") {
      const authorization = req.headers.get("Authorization");
      if (!authorization) return json({ error: "Authentication required." }, 401);
      const userClient = createClient(url, anonKey, { global: { headers: { Authorization: authorization } } });
      const { data: { user }, error } = await userClient.auth.getUser();
      if (error || !user) return json({ error: "Invalid session." }, 401);
      if (typeof body.endpoint !== "string" || !body.endpoint) return json({ error: "Invalid subscription endpoint." }, 400);
      const { error: deleteError } = await admin.from("push_subscriptions")
        .delete().eq("user_id", user.id).eq("endpoint", body.endpoint);
      if (deleteError) return json({ error: deleteError.message }, 500);
      return json({ success: true });
    }
    if (body.action === "test-push") {
      if (!req.headers.get("x-expenses-cron-secret") || req.headers.get("x-expenses-cron-secret") !== config.cron_secret) return json({ error: "Forbidden." }, 403);
      const { data: subscriptions, error: subscriptionsError } = await admin.from("push_subscriptions").select("id,endpoint,p256dh,auth");
      if (subscriptionsError) return json({ error: subscriptionsError.message }, 500);
      const results = [];
      for (const subscription of subscriptions || []) {
        try {
          webpush.setVapidDetails("https://lzdravecky.github.io/expenses/", config.public_key, config.private_key);
          const response = await webpush.sendNotification({
            endpoint: subscription.endpoint,
            keys: { p256dh: subscription.p256dh, auth: subscription.auth }
          }, JSON.stringify({
            title: "Expenses – test upozornenie",
            body: "Test push notifikácie. Ak toto vidíš, doručovanie funguje.",
            url: "https://lzdravecky.github.io/expenses/",
            tag: "expenses-push-test"
          }), { TTL: 86400, urgency: "high" });
          results.push({ subscriptionId: subscription.id, accepted: true, statusCode: response.statusCode });
        } catch (pushError) {
          const status = (pushError as { statusCode?: number }).statusCode;
          console.error("Push test failed", { subscriptionId: subscription.id, status, message: pushError instanceof Error ? pushError.message : String(pushError) });
          results.push({ subscriptionId: subscription.id, accepted: false, statusCode: status || null, error: pushError instanceof Error ? pushError.message : String(pushError) });
          if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", subscription.id);
        }
      }
      return json({ success: results.length > 0 && results.every(result => result.accepted), total: results.length, accepted: results.filter(result => result.accepted).length, results });
    }
    if (body.action === "send-due") {
      if (!req.headers.get("x-expenses-cron-secret") || req.headers.get("x-expenses-cron-secret") !== config.cron_secret) return json({ error: "Forbidden." }, 403);
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bratislava" }).format(new Date());
      const { data: reminders, error: remindersError } = await admin.from("regular_items")
        .select("id,household_id,name,note,date,notify_date,notify_time")
        .eq("kind", "reminder").eq("notify", true);
      if (remindersError) return json({ error: remindersError.message }, 500);
      let sent = 0;
      for (const reminder of reminders || []) {
        const currentTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bratislava", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
        if ((reminder.notify_date || reminder.date) !== today || (reminder.notify_time || "09:00") > currentTime) continue;
        const { data: members, error: membersError } = await admin.from("household_members").select("user_id").eq("household_id", reminder.household_id);
        if (membersError) continue;
        for (const member of members || []) {
          const { data: subscriptions } = await admin.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", member.user_id).eq("household_id", reminder.household_id);
          const delivery = await deliverReminderToSubscriptions({
            admin,
            reminderId: reminder.id,
            userId: member.user_id,
            reminderDate: today,
            subscriptions: subscriptions || [],
            sendNotification: async subscription => {
              webpush.setVapidDetails("https://lzdravecky.github.io/expenses/", config.public_key, config.private_key);
              const pushResponse = await webpush.sendNotification({
                endpoint: subscription.endpoint,
                keys: { p256dh: subscription.p256dh, auth: subscription.auth }
              }, JSON.stringify({
                title: "Pripomienka",
                body: reminder.name || "Máš novú pripomienku.",
                url: "https://lzdravecky.github.io/expenses/?reminder=" + encodeURIComponent(reminder.id),
                tag: "expenses-" + reminder.id
              }), { TTL: 86400, urgency: "high" });
              console.info("Reminder push accepted by push service", {
                reminderId: reminder.id,
                subscriptionId: subscription.id,
                userId: member.user_id,
                statusCode: pushResponse.statusCode,
                sentAt: new Date().toISOString()
              });
            },
            onFailure: async (subscription, pushError) => {
              const status = (pushError as { statusCode?: number }).statusCode;
              console.error("Push delivery failed", { reminderId: reminder.id, subscriptionId: subscription.id, status, message: pushError instanceof Error ? pushError.message : String(pushError) });
              if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", subscription.id);
            }
          });
          sent += delivery.sent;
        }
      }
      console.info("Reminder push batch completed", { date: today, remindersChecked: (reminders || []).length, sent });
      return json({ success: true, sent, date: today });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("expenses-push request failed:", error);
    return json({ error: error instanceof Error ? error.message : JSON.stringify(error) }, 500);
  }
});
