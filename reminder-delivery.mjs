export async function deliverReminderToSubscriptions({
  admin,
  reminderId,
  userId,
  reminderDate,
  subscriptions,
  sendNotification,
  onFailure = () => {}
}) {
  if (!subscriptions?.length) return { reserved: false, sent: 0 };

  const { error: reserveError } = await admin.from("push_notification_log").insert({
    reminder_id: reminderId,
    user_id: userId,
    reminder_date: reminderDate
  });
  if (reserveError) return { reserved: false, sent: 0 };

  let sent = 0;
  for (const subscription of subscriptions) {
    try {
      await sendNotification(subscription);
      sent++;
    } catch (error) {
      try {
        await onFailure(subscription, error);
      } catch (cleanupError) {
        // A cleanup failure for one subscription must not block other devices.
      }
    }
  }

  if (sent === 0) {
    await admin.from("push_notification_log").delete()
      .eq("reminder_id", reminderId)
      .eq("user_id", userId)
      .eq("reminder_date", reminderDate);
  }

  return { reserved: true, sent };
}
