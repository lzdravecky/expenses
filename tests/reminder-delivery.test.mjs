import test from 'node:test';
import assert from 'node:assert/strict';
import { deliverReminderToSubscriptions } from '../reminder-delivery.mjs';

function createAdmin({ reserveError = null } = {}) {
  const calls = { inserts: [], deletes: [], deleteFilters: [] };
  const admin = {
    from(table) {
      return {
        insert(row) {
          calls.inserts.push({ table, row });
          return Promise.resolve({ error: reserveError });
        },
        delete() {
          calls.deletes.push(table);
          const query = { eq(column, value) { calls.deleteFilters.push([column, value]); return query; } };
          query.then = (resolve, reject) => Promise.resolve({ error: null }).then(resolve, reject);
          return query;
        }
      };
    }
  };
  return { admin, calls };
}

test('reserves once per user and attempts delivery to every registered device', async () => {
  const { admin, calls } = createAdmin();
  const attempted = [];
  const result = await deliverReminderToSubscriptions({
    admin,
    reminderId: 'reminder-1',
    userId: 'user-1',
    reminderDate: '2026-12-18',
    subscriptions: [{ id: 'device-1' }, { id: 'device-2' }, { id: 'device-3' }],
    sendNotification: async subscription => { attempted.push(subscription.id); }
  });

  assert.deepEqual(result, { reserved: true, sent: 3 });
  assert.equal(calls.inserts.length, 1);
  assert.deepEqual(attempted, ['device-1', 'device-2', 'device-3']);
  assert.deepEqual(calls.deletes, []);
});

test('keeps the user reservation when at least one device accepts the notification', async () => {
  const { admin, calls } = createAdmin();
  const failures = [];
  const result = await deliverReminderToSubscriptions({
    admin,
    reminderId: 'reminder-1',
    userId: 'user-1',
    reminderDate: '2026-12-18',
    subscriptions: [{ id: 'device-1' }, { id: 'device-2' }],
    sendNotification: async subscription => {
      if (subscription.id === 'device-1') throw new Error('device unavailable');
    },
    onFailure: async subscription => failures.push(subscription.id)
  });

  assert.deepEqual(result, { reserved: true, sent: 1 });
  assert.deepEqual(failures, ['device-1']);
  assert.deepEqual(calls.deletes, []);
});

test('releases the reservation when every device delivery fails', async () => {
  const { admin, calls } = createAdmin();
  const result = await deliverReminderToSubscriptions({
    admin,
    reminderId: 'reminder-1',
    userId: 'user-1',
    reminderDate: '2026-12-18',
    subscriptions: [{ id: 'device-1' }, { id: 'device-2' }],
    sendNotification: async () => { throw new Error('delivery failed'); }
  });

  assert.deepEqual(result, { reserved: true, sent: 0 });
  assert.deepEqual(calls.deletes, ['push_notification_log']);
  assert.deepEqual(calls.deleteFilters, [
    ['reminder_id', 'reminder-1'],
    ['user_id', 'user-1'],
    ['reminder_date', '2026-12-18']
  ]);
});

test('does not reserve a reminder when the user has no registered devices', async () => {
  const { admin, calls } = createAdmin();
  const result = await deliverReminderToSubscriptions({
    admin,
    reminderId: 'reminder-1',
    userId: 'user-1',
    reminderDate: '2026-12-18',
    subscriptions: [],
    sendNotification: async () => {}
  });

  assert.deepEqual(result, { reserved: false, sent: 0 });
  assert.equal(calls.inserts.length, 0);
});

test('does not send when the user-level reservation already exists', async () => {
  const { admin, calls } = createAdmin({ reserveError: { code: '23505' } });
  let attempts = 0;
  const result = await deliverReminderToSubscriptions({
    admin,
    reminderId: 'reminder-1',
    userId: 'user-1',
    reminderDate: '2026-12-18',
    subscriptions: [{ id: 'device-1' }, { id: 'device-2' }],
    sendNotification: async () => { attempts++; }
  });

  assert.deepEqual(result, { reserved: false, sent: 0 });
  assert.equal(attempts, 0);
  assert.equal(calls.inserts.length, 1);
});
