const test = require('node:test');
const assert = require('node:assert/strict');

const {
  paymentNotificationSchedule,
  reminderNotificationDate
} = require('../supabase/functions/expenses-push/reminder-schedule.mjs');
const {
  PAYMENT_PUSH_RESERVATION_TTL_MS,
  paymentPushReservationCutoff,
  paymentPushScheduleKey,
  isPaymentPushReservationStale
} = require('../supabase/functions/expenses-push/payment-push-reservation.mjs');

test('monthly payment notification is scheduled the configured number of days before due date', () => {
  const schedule = paymentNotificationSchedule({
    date: '2026-12-30',
    frequency: 'Mesačne',
    notifyDaysBefore: 2,
    today: '2026-12-28'
  });

  assert.deepEqual(schedule, {
    dueDate: '2026-12-30',
    notificationDate: '2026-12-28'
  });
});

test('monthly payment notification remains scheduled on the due date when no advance notice is configured', () => {
  const schedule = paymentNotificationSchedule({
    date: '2026-12-30',
    frequency: 'Mesačne',
    notifyDaysBefore: 0,
    today: '2026-12-30'
  });

  assert.deepEqual(schedule, {
    dueDate: '2026-12-30',
    notificationDate: '2026-12-30'
  });
});

test('notification schedule advances to the next monthly due date after a previous due date has passed', () => {
  const schedule = paymentNotificationSchedule({
    date: '2026-11-30',
    frequency: 'Mesačne',
    notifyDaysBefore: 2,
    today: '2026-12-28'
  });

  assert.deepEqual(schedule, {
    dueDate: '2026-12-30',
    notificationDate: '2026-12-28'
  });
});

test('monthly notification date is clamped to the last day of shorter months', () => {
  const schedule = paymentNotificationSchedule({
    date: null,
    frequency: 'Mesačne',
    notifyDate: '2000-01-31',
    today: '2027-02-01'
  });

  assert.deepEqual(schedule, {
    dueDate: '2027-02-01',
    notificationDate: '2027-02-28'
  });
});

test('payment push reservations expire after five minutes so crashed sends can be retried', () => {
  const now = Date.parse('2026-12-28T15:40:00.000Z');
  const staleAt = new Date(now - PAYMENT_PUSH_RESERVATION_TTL_MS - 1).toISOString();
  const freshAt = new Date(now - PAYMENT_PUSH_RESERVATION_TTL_MS + 1).toISOString();

  assert.equal(isPaymentPushReservationStale(staleAt, now), true);
  assert.equal(isPaymentPushReservationStale(freshAt, now), false);
  assert.equal(isPaymentPushReservationStale(null, now), true);
});

test('payment push reservation cutoff is deterministic and uses UTC', () => {
  assert.equal(
    paymentPushReservationCutoff(Date.parse('2026-12-28T15:40:00.000Z')),
    '2026-12-28T15:35:00.000Z'
  );
});

test('payment push idempotency key changes when its notification schedule changes', () => {
  const original = {
    notify_date: null,
    notify_days_before: 2,
    notify_time: '15:29'
  };
  const changedTime = { ...original, notify_time: '16:48' };
  const changedLead = { ...original, notify_days_before: 3 };

  assert.equal(paymentPushScheduleKey(original), 'date=automatic|days=2|time=15:29');
  assert.notEqual(paymentPushScheduleKey(original), paymentPushScheduleKey(changedTime));
  assert.notEqual(paymentPushScheduleKey(original), paymentPushScheduleKey(changedLead));
  assert.equal(
    paymentPushScheduleKey({ notify_date: null, notify_days_before: null, notify_time: null }),
    'date=automatic|days=0|time=09:00'
  );
});

test('one-time payment notification does not advance to a later recurring due date', () => {
  const schedule = paymentNotificationSchedule({
    date: '2026-12-30', frequency: 'Mesačne', notifyDaysBefore: 1,
    notifyRepeat: false, today: '2027-01-02'
  });
  assert.deepEqual(schedule, { dueDate: null, notificationDate: null });
});

test('recurring reminder notification advances by the configured annual period', () => {
  assert.equal(reminderNotificationDate({
    notifyDate: '2026-12-20', frequency: 'Ročne', today: '2027-12-21'
  }), '2028-12-20');
});

test('recurring reminder notification follows multi-year term periodicity', () => {
  assert.equal(reminderNotificationDate({
    notifyDate: '2026-06-15', frequency: 'Každé 2 roky', today: '2028-06-16'
  }), '2030-06-15');
});

test('one-time reminder notification does not recur', () => {
  assert.equal(reminderNotificationDate({
    notifyDate: '2026-06-15', frequency: 'Jednorazovo', today: '2028-06-16'
  }), '2026-06-15');
});

test('one-time undated payment notification is not rescheduled after its selected day', () => {
  const schedule = paymentNotificationSchedule({
    date: null, frequency: 'Mesačne', notifyDate: '2000-01-10',
    notifyRepeat: false, today: '2027-01-11'
  });
  assert.deepEqual(schedule, { dueDate: null, notificationDate: null });
});
