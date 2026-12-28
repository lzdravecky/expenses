const test = require('node:test');
const assert = require('node:assert/strict');
const { paymentNotificationSchedule } = require('../reminder-schedule.mjs');

test('dated recurring payment can notify two days before its due date across a month boundary', () => {
  assert.deepEqual(paymentNotificationSchedule({
    date: '2027-01-01',
    frequency: 'Mesačne',
    notifyDaysBefore: 2,
    today: '2026-12-30'
  }), {
    dueDate: '2027-01-01',
    notificationDate: '2026-12-30'
  });
});

test('same-day payment notification remains the default', () => {
  assert.deepEqual(paymentNotificationSchedule({
    date: '2027-03-04',
    frequency: 'Mesačne',
    notifyDaysBefore: 0,
    today: '2027-03-04'
  }), {
    dueDate: '2027-03-04',
    notificationDate: '2027-03-04'
  });
});

test('monthly recurring payment without a fixed due date keeps its selected notification day', () => {
  assert.deepEqual(paymentNotificationSchedule({
    date: null,
    frequency: 'Mesačne',
    notifyDate: '2000-01-15',
    notifyDaysBefore: 0,
    today: '2026-12-15'
  }), {
    dueDate: '2026-12-01',
    notificationDate: '2026-12-15'
  });
});

test('monthly notification day is clamped to the last day of shorter months', () => {
  assert.deepEqual(paymentNotificationSchedule({
    date: null,
    frequency: 'Mesačne',
    notifyDate: '2000-01-31',
    today: '2027-02-28'
  }), {
    dueDate: '2027-02-01',
    notificationDate: '2027-02-28'
  });
});
