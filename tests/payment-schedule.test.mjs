import test from 'node:test';
import assert from 'node:assert/strict';
import { nextPaymentDate } from '../payment-schedule.mjs';

test('returns the next monthly payment date without changing the anchor day', () => {
  assert.equal(nextPaymentDate('2026-12-30', 'Mesačne', new Date(2027, 0, 1)), '2027-01-30');
});
test('clamps month-end dates consistently for monthly payments', () => {
  assert.equal(nextPaymentDate('2026-01-31', 'Mesačne', new Date(2026, 1, 1)), '2026-02-28');
  assert.equal(nextPaymentDate('2026-01-31', 'Mesačne', new Date(2026, 2, 1)), '2026-03-31');
});
test('supports quarterly and yearly payment schedules', () => {
  assert.equal(nextPaymentDate('2026-01-15', 'Štvrťročne', new Date(2026, 2, 1)), '2026-04-15');
  assert.equal(nextPaymentDate('2026-01-15', 'Ročne', new Date(2026, 2, 1)), '2027-01-15');
});
test('does not repeat one-time payments after their due date', () => {
  assert.equal(nextPaymentDate('2026-01-15', 'Jednorazovo', new Date(2026, 1, 1)), '');
});
test('skips a payment occurrence marked as paid', () => {
  assert.equal(nextPaymentDate('2026-12-30', 'Mesačne', new Date(2026, 11, 30), ['2026-12-30']), '2027-01-30');
});
test('keeps a future one-time payment visible when it has been paid', () => {
  assert.equal(nextPaymentDate('2026-12-30', 'Jednorazovo', new Date(2026, 11, 1), ['2026-12-30']), '2026-12-30');
});
test('hides a paid one-time payment after its due date', () => {
  assert.equal(nextPaymentDate('2026-12-30', 'Jednorazovo', new Date(2026, 11, 31), ['2026-12-30']), '');
});

test('a paid monthly occurrence rolls forward to a fresh unpaid next-month due date', () => {
  const paidOccurrences = ['2026-12-30'];
  const nextDueDate = nextPaymentDate('2026-12-30', 'Mesačne', new Date(2026, 11, 23), paidOccurrences);
  assert.equal(nextDueDate, '2027-01-30');
  assert.equal(paidOccurrences.includes(nextDueDate), false);
});

test('keeps a future monthly occurrence visible when it has been paid', () => {
  assert.equal(nextPaymentDate('2027-02-25', 'Mesačne', new Date(2026, 11, 23), ['2027-02-25']), '2027-02-25');
});
