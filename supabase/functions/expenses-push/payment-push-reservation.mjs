const PAYMENT_PUSH_RESERVATION_TTL_MS = 5 * 60 * 1000;

function paymentPushReservationCutoff(now = Date.now()) {
  return new Date(now - PAYMENT_PUSH_RESERVATION_TTL_MS).toISOString();
}

function paymentPushScheduleKey(payment = {}) {
  const notifyDate = payment.notify_date || "automatic";
  const notifyDaysBefore = Math.max(0, Math.min(30, Number(payment.notify_days_before) || 0));
  const notifyTime = payment.notify_time || "09:00";
  return `date=${notifyDate}|days=${notifyDaysBefore}|time=${notifyTime}`;
}

function isPaymentPushReservationStale(reservedAt, now = Date.now()) {
  if (!reservedAt) return true;
  const timestamp = Date.parse(reservedAt);
  return !Number.isFinite(timestamp) || timestamp <= now - PAYMENT_PUSH_RESERVATION_TTL_MS;
}

export { PAYMENT_PUSH_RESERVATION_TTL_MS, paymentPushReservationCutoff, paymentPushScheduleKey, isPaymentPushReservationStale };
