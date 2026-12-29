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
import { paymentDueDate, paymentNotificationSchedule, reminderNotificationDate } from "./reminder-schedule.mjs";
import { paymentPushReservationCutoff, paymentPushScheduleKey } from "./payment-push-reservation.mjs";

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


async function deliverPaymentNotification({
  admin, config, payment, dueDate, attemptNo, members, subscriptionsByUser
}: {
  admin: any; config: any; payment: any; dueDate: string; attemptNo: number;
  members: any[]; subscriptionsByUser: Map<string, any[]>;
}) {
  let sent = 0;
  for (const member of members) {
    const subscriptions = subscriptionsByUser.get(member.user_id) || [];
    if (!subscriptions.length) continue;
    const reservation = {
      regular_item_id: payment.id, user_id: member.user_id, due_date: dueDate, attempt_no: attemptNo,
      schedule_key: paymentPushScheduleKey(payment)
    };
    const reservedAt = new Date().toISOString();
    const { error: reserveError } = await admin.from("regular_payment_push_log").insert({
      ...reservation, status: "sending", reserved_at: reservedAt, sent_at: null
    });
    if (reserveError) {
      // A crashed invocation must not permanently suppress this notification.
      // Successful sends remain immutable idempotency records.
      const staleBefore = paymentPushReservationCutoff(Date.now());
      const { data: reclaimed } = await admin.from("regular_payment_push_log")
        .update({ status: "sending", reserved_at: reservedAt, sent_at: null })
        .match(reservation).eq("status", "sending").lt("reserved_at", staleBefore)
        .select("id").maybeSingle();
      if (!reclaimed) continue;
    }
    let userSent = 0;
    for (const subscription of subscriptions) {
      try {
        webpush.setVapidDetails("https://lzdravecky.github.io/expenses/", config.public_key, config.private_key);
        const response = await webpush.sendNotification({
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth }
        }, JSON.stringify({
          title: "Platba dnes",
          body: `${payment.name || "Pravidelná platba"} · ${Number(payment.amount || 0).toFixed(2)} € · ${dueDate}`,
          url: "https://lzdravecky.github.io/expenses/?paymentReminder=" + encodeURIComponent(payment.id) + "&dueDate=" + encodeURIComponent(dueDate),
          tag: "expenses-payment-" + payment.id + "-" + dueDate
        }), { TTL: 86400, urgency: "high" });
        userSent++;
        console.info("Payment push accepted", { paymentId: payment.id, dueDate, userId: member.user_id, subscriptionId: subscription.id, statusCode: response.statusCode });
      } catch (pushError) {
        const status = (pushError as { statusCode?: number }).statusCode;
        console.error("Payment push failed", { paymentId: payment.id, dueDate, subscriptionId: subscription.id, status, message: pushError instanceof Error ? pushError.message : String(pushError) });
        if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", subscription.id);
      }
    }
    if (userSent === 0) {
      await admin.from("regular_payment_push_log").delete()
        .match(reservation).eq("status", "sending");
    } else {
      const { error: markSentError } = await admin.from("regular_payment_push_log")
        .update({ status: "sent", sent_at: new Date().toISOString() })
        .match(reservation).eq("status", "sending");
      if (markSentError) console.error("Could not finalize payment push log", {
        paymentId: payment.id, dueDate, userId: member.user_id, message: markSentError.message
      });
    }
    sent += userSent;
  }
  return sent;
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
      const now = new Date();
      const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Bratislava" }).format(now);
      const currentTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Bratislava", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(now);
      const nowIso = now.toISOString();
      const { data: reminders, error: remindersError } = await admin.from("regular_items")
        .select("id,household_id,name,note,date,frequency,notify_date,notify_time,notify_repeat")
        .eq("kind", "reminder").eq("notify", true);
      if (remindersError) return json({ error: remindersError.message }, 500);
      let sent = 0;
      for (const reminder of reminders || []) {
        const scheduledReminderDate = reminder.notify_repeat
          ? reminderNotificationDate({ notifyDate: reminder.notify_date || reminder.date, frequency: reminder.frequency, today })
          : (reminder.notify_date || reminder.date);
        if (scheduledReminderDate !== today || (reminder.notify_time || "09:00") > currentTime) continue;
        const { data: members, error: membersError } = await admin.from("household_members").select("user_id").eq("household_id", reminder.household_id);
        if (membersError) continue;
        for (const member of members || []) {
          const { data: subscriptions } = await admin.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", member.user_id).eq("household_id", reminder.household_id);
          const delivery = await deliverReminderToSubscriptions({
            admin, reminderId: reminder.id, userId: member.user_id, reminderDate: today, subscriptions: subscriptions || [],
            sendNotification: async subscription => {
              webpush.setVapidDetails("https://lzdravecky.github.io/expenses/", config.public_key, config.private_key);
              const pushResponse = await webpush.sendNotification({
                endpoint: subscription.endpoint,
                keys: { p256dh: subscription.p256dh, auth: subscription.auth }
              }, JSON.stringify({
                title: "Pripomienka", body: reminder.name || "Máš novú pripomienku.",
                url: "https://lzdravecky.github.io/expenses/?reminder=" + encodeURIComponent(reminder.id),
                tag: "expenses-" + reminder.id
              }), { TTL: 86400, urgency: "high" });
              console.info("Reminder push accepted", { reminderId: reminder.id, subscriptionId: subscription.id, userId: member.user_id, statusCode: pushResponse.statusCode });
            },
            onFailure: async (subscription, pushError) => {
              const status = (pushError as { statusCode?: number }).statusCode;
              console.error("Reminder push failed", { reminderId: reminder.id, subscriptionId: subscription.id, status, message: pushError instanceof Error ? pushError.message : String(pushError) });
              if (status === 404 || status === 410) await admin.from("push_subscriptions").delete().eq("id", subscription.id);
            }
          });
          sent += delivery.sent;
        }
      }

      const { data: payments, error: paymentsError } = await admin.from("regular_items")
        .select("id,household_id,name,amount,frequency,date,notify_date,notify_time,notify_days_before,notify_repeat")
        .eq("kind", "payment").eq("notify", true);
      if (paymentsError) return json({ error: paymentsError.message }, 500);
      const paymentById = new Map((payments || []).map(payment => [payment.id, payment]));
      const subscriptionCache = new Map<string, any[]>();
      const memberCache = new Map<string, any[]>();
      const getHouseholdMembers = async (householdId: string) => {
        if (!memberCache.has(householdId)) {
          const { data } = await admin.from("household_members").select("user_id").eq("household_id", householdId);
          memberCache.set(householdId, data || []);
        }
        return memberCache.get(householdId)!;
      };
      const getSubscriptionsByUser = async (householdId: string, members: any[]) => {
        const map = new Map<string, any[]>();
        for (const member of members) {
          const cacheKey = householdId + ":" + member.user_id;
          if (!subscriptionCache.has(cacheKey)) {
            const { data } = await admin.from("push_subscriptions").select("id,endpoint,p256dh,auth")
              .eq("user_id", member.user_id).eq("household_id", householdId);
            subscriptionCache.set(cacheKey, data || []);
          }
          map.set(member.user_id, subscriptionCache.get(cacheKey)!);
        }
        return map;
      };
      let paymentSent = 0;
      for (const payment of payments || []) {
        const { dueDate, notificationDate } = paymentNotificationSchedule({
          date: payment.date, frequency: payment.frequency, notifyDate: payment.notify_date,
          notifyDaysBefore: payment.notify_days_before, notifyRepeat: payment.notify_repeat !== false, today
        });
        if (!dueDate || notificationDate !== today || (payment.notify_time || "09:00") > currentTime) continue;
        const { data: event } = await admin.from("regular_payment_events").select("paid_at,snoozed_until,snooze_count")
          .eq("regular_item_id", payment.id).eq("due_date", dueDate).maybeSingle();
        if (event?.paid_at || event?.snoozed_until) continue;
        const members = await getHouseholdMembers(payment.household_id);
        const subscriptionsByUser = await getSubscriptionsByUser(payment.household_id, members);
        paymentSent += await deliverPaymentNotification({ admin, config, payment, dueDate, attemptNo: 0, members, subscriptionsByUser });
      }

      const { data: snoozedEvents, error: snoozedError } = await admin.from("regular_payment_events")
        .select("regular_item_id,household_id,due_date,snooze_count,snoozed_until")
        .not("snoozed_until", "is", null).is("paid_at", null).lte("snoozed_until", nowIso);
      if (snoozedError) return json({ error: snoozedError.message }, 500);
      for (const event of snoozedEvents || []) {
        const payment = paymentById.get(event.regular_item_id);
        if (!payment || (payment.date && paymentDueDate(payment.date, payment.frequency, event.due_date) !== event.due_date)) continue;
        const members = await getHouseholdMembers(event.household_id);
        const subscriptionsByUser = await getSubscriptionsByUser(event.household_id, members);
        const snoozedSent = await deliverPaymentNotification({
          admin, config, payment, dueDate: event.due_date, attemptNo: Math.max(1, Number(event.snooze_count || 1)), members, subscriptionsByUser
        });
        paymentSent += snoozedSent;
        if (snoozedSent > 0) {
          const { error: clearSnoozeError } = await admin.from("regular_payment_events")
            .update({ snoozed_until: null })
            .eq("regular_item_id", event.regular_item_id)
            .eq("due_date", event.due_date)
            .eq("snoozed_until", event.snoozed_until);
          if (clearSnoozeError) {
            console.error("Could not clear delivered payment snooze", {
              paymentId: event.regular_item_id, dueDate: event.due_date, message: clearSnoozeError.message
            });
          }
        }
      }
      console.info("Reminder and payment push batch completed", { date: today, remindersChecked: (reminders || []).length, paymentsChecked: (payments || []).length, sentReminders: sent, sentPayments: paymentSent });
      return json({ success: true, sent, paymentSent, date: today });
    }
    return json({ error: "Unknown action." }, 400);
  } catch (error) {
    console.error("expenses-push request failed:", error);
    return json({ error: error instanceof Error ? error.message : JSON.stringify(error) }, 500);
  }
});
