const PAYMENT_PUSH_RESERVATION_TTL_MS = 5 * 60 * 1000;

function paymentPushReservationCutoff(now = Date.now()) {
  return new Date(now - PAYMENT_PUSH_RESERVATION_TTL_MS).toISOString();
}

function isPaymentPushReservationStale(reservedAt, now = Date.now()) {
  if (!reservedAt) return true;
  const timestamp = Date.parse(reservedAt);
  return !Number.isFinite(timestamp) || timestamp <= now - PAYMENT_PUSH_RESERVATION_TTL_MS;
}

export { PAYMENT_PUSH_RESERVATION_TTL_MS, paymentPushReservationCutoff, isPaymentPushReservationStale };
