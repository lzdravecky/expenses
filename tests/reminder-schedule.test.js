const test = require('node:test');
const assert = require('node:assert/strict');

const {
  paymentNotificationSchedule
} = require('../supabase/functions/expenses-push/reminder-schedule.mjs');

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
