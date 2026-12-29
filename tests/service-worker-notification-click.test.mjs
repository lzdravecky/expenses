import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const serviceWorkerSource = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
const appScope = 'https://lzdravecky.github.io/expenses/';
const detailUrl = appScope + '?paymentReminder=payment-123&dueDate=2026-12-28';

class MockMessageChannel {
  constructor() {
    let onmessage = null;
    this.port1 = {
      set onmessage(handler) { onmessage = handler; },
      close() {}
    };
    this.port2 = {
      postMessage(data) { onmessage?.({ data }); },
      close() {}
    };
  }
}

function createNotificationClickHarness({ navigate, clients = true, appAcceptsMessage = false } = {}) {
  const listeners = new Map();
  const calls = [];
  const existingClient = {
    url: appScope,
    postMessage: (message, ports) => {
      calls.push(['postMessage', message]);
      ports?.[0]?.postMessage({ accepted: appAcceptsMessage });
    },
    navigate: navigate || (async url => {
      calls.push(['navigate', url]);
      return { focus: async () => { calls.push('focus-navigated'); return 'focused-detail'; } };
    }),
    focus: async () => { calls.push('focus-existing'); return 'focused-existing'; }
  };
  const self = {
    registration: { scope: appScope },
    location: { origin: 'https://lzdravecky.github.io' },
    clients: {
      matchAll: async () => clients ? [existingClient] : [],
      openWindow: async url => { calls.push(['openWindow', url]); return 'opened'; }
    },
    addEventListener: (name, handler) => listeners.set(name, handler)
  };

  vm.runInNewContext(serviceWorkerSource, { self, URL, MessageChannel: MockMessageChannel, setTimeout, clearTimeout });
  const event = {
    notification: {
      data: { url: detailUrl },
      close: () => calls.push('close')
    },
    waitUntil: promise => { event.promise = promise; }
  };
  listeners.get('notificationclick')(event);

  return { event, calls };
}

test('notification click sends the payment deep link to an active app and focuses it', async () => {
  const { event, calls } = createNotificationClickHarness({ appAcceptsMessage: true });

  assert.equal(await event.promise, 'focused-existing');
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    'close',
    ['postMessage', { type: 'EXPENSES_OPEN_NOTIFICATION', url: detailUrl }],
    'focus-existing'
  ]);
});

test('notification click falls back to navigation when the active app cannot accept the deep link', async () => {
  const { event, calls } = createNotificationClickHarness({ appAcceptsMessage: false });

  assert.equal(await event.promise, 'focused-detail');
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    'close',
    ['postMessage', { type: 'EXPENSES_OPEN_NOTIFICATION', url: detailUrl }],
    ['navigate', detailUrl],
    'focus-navigated'
  ]);
});

test('notification click opens the deep link when existing-window navigation fails', async () => {
  const { event, calls } = createNotificationClickHarness({
    navigate: async () => {
      calls.push('navigate-failed');
      throw new Error('Navigation is unavailable');
    }
  });

  assert.equal(await event.promise, 'opened');
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    'close',
    ['postMessage', { type: 'EXPENSES_OPEN_NOTIFICATION', url: detailUrl }],
    'navigate-failed',
    ['openWindow', detailUrl]
  ]);
});

test('notification click opens the deep link when navigation returns no client', async () => {
  const { event, calls } = createNotificationClickHarness({
    navigate: async () => {
      calls.push('navigate-no-client');
      return null;
    }
  });

  assert.equal(await event.promise, 'opened');
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    'close',
    ['postMessage', { type: 'EXPENSES_OPEN_NOTIFICATION', url: detailUrl }],
    'navigate-no-client',
    ['openWindow', detailUrl]
  ]);
});

test('notification click opens the deep link when no app window is available', async () => {
  const { event, calls } = createNotificationClickHarness({ clients: false });

  assert.equal(await event.promise, 'opened');
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), ['close', ['openWindow', detailUrl]]);
});
