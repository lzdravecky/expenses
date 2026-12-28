import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const serviceWorkerSource = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');

async function runNotificationClick({ navigate }) {
  const handlers = new Map();
  const calls = { focused: 0, opened: [] };
  const client = {
    url: 'https://lzdravecky.github.io/expenses/',
    async navigate(url) {
      calls.navigatedTo = url;
      return navigate(url);
    },
    async focus() { calls.focused++; }
  };
  const self = {
    location: new URL('https://lzdravecky.github.io/expenses/sw.js'),
    registration: { scope: 'https://lzdravecky.github.io/expenses/' },
    clients: {
      async matchAll() { return [client]; },
      async openWindow(url) { calls.opened.push(url); }
    },
    addEventListener(type, handler) { handlers.set(type, handler); },
    skipWaiting: async () => {}
  };
  vm.runInNewContext(serviceWorkerSource, { self, URL });

  let completion;
  handlers.get('notificationclick')({
    notification: {
      data: { url: 'https://lzdravecky.github.io/expenses/?reminder=reminder-123' },
      close() {}
    },
    waitUntil(promise) { completion = promise; }
  });
  await completion;
  return calls;
}

test('notification click opens the target URL when an existing app window cannot navigate', async () => {
  const calls = await runNotificationClick({ navigate: async () => { throw new Error('navigation failed'); } });
  const target = 'https://lzdravecky.github.io/expenses/?reminder=reminder-123';

  assert.equal(calls.navigatedTo, target);
  assert.deepEqual(calls.opened, [target]);
  assert.equal(calls.focused, 0);
});

test('notification click focuses the existing app window after successful navigation', async () => {
  const calls = await runNotificationClick({ navigate: async () => ({}) });

  assert.equal(calls.navigatedTo, 'https://lzdravecky.github.io/expenses/?reminder=reminder-123');
  assert.deepEqual(calls.opened, []);
  assert.equal(calls.focused, 1);
});
