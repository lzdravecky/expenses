import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const serviceWorkerSource = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
const appScope = 'https://lzdravecky.github.io/expenses/';
const detailUrl = appScope + '?reminder=reminder-123';

function createNotificationClickHarness({ navigate, clients = true } = {}) {
  const listeners = new Map();
  const calls = [];
  const focused = { focus: async () => { calls.push('focus'); return 'focused'; } };
  const existingClient = {
    url: appScope,
    navigate: navigate || (async () => { calls.push('navigate'); return focused; }),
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

  vm.runInNewContext(serviceWorkerSource, { self, URL });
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

test('notification click focuses the existing app after navigating it to the reminder detail', async () => {
  const { event, calls } = createNotificationClickHarness({
    navigate: async url => {
      calls.push(['navigate', url]);
      return { focus: async () => { calls.push('focus-navigated'); return 'focused-detail'; } };
    }
  });

  assert.equal(await event.promise, 'focused-detail');
  assert.deepEqual(calls, ['close', ['navigate', detailUrl], 'focus-navigated']);
});

test('notification click opens the deep link when existing-window navigation fails', async () => {
  const { event, calls } = createNotificationClickHarness({
    navigate: async () => {
      calls.push('navigate-failed');
      throw new Error('Navigation is unavailable');
    }
  });

  assert.equal(await event.promise, 'opened');
  assert.deepEqual(calls, ['close', 'navigate-failed', ['openWindow', detailUrl]]);
});

test('notification click opens the deep link when navigation returns no client', async () => {
  const { event, calls } = createNotificationClickHarness({
    navigate: async () => {
      calls.push('navigate-no-client');
      return null;
    }
  });

  assert.equal(await event.promise, 'opened');
  assert.deepEqual(calls, ['close', 'navigate-no-client', ['openWindow', detailUrl]]);
});

test('notification click opens the deep link when no app window is available', async () => {
  const { event, calls } = createNotificationClickHarness({ clients: false });

  assert.equal(await event.promise, 'opened');
  assert.deepEqual(calls, ['close', ['openWindow', detailUrl]]);
});
