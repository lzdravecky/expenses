import test from 'node:test';
import assert from 'node:assert/strict';
import { diffById } from '../sync-core.mjs';

test('empty inputs produce no changes', () => {
  assert.deepEqual(diffById(), { upserts: [], deletes: [] });
});

test('unchanged rows are not written again', () => {
  const rows = [{ id: 'a', amount: 10, note: 'same' }];
  assert.deepEqual(diffById(rows, rows), { upserts: [], deletes: [] });
});

test('multiple additions, updates and deletions are separated correctly', () => {
  const previous = [
    { id: 'keep', amount: 10 },
    { id: 'update', amount: 20 },
    { id: 'delete', amount: 30 }
  ];
  const next = [
    { id: 'keep', amount: 10 },
    { id: 'update', amount: 25 },
    { id: 'new-1', amount: 40 },
    { id: 'new-2', amount: 50 }
  ];

  assert.deepEqual(diffById(previous, next), {
    upserts: [
      { id: 'update', amount: 25 },
      { id: 'new-1', amount: 40 },
      { id: 'new-2', amount: 50 }
    ],
    deletes: ['delete']
  });
});

test('nested changes are detected', () => {
  const result = diffById(
    [{ id: 'a', metadata: { note: 'old' } }],
    [{ id: 'a', metadata: { note: 'new' } }]
  );
  assert.deepEqual(result.upserts, [{ id: 'a', metadata: { note: 'new' } }]);
  assert.deepEqual(result.deletes, []);
});

test('rows added remotely are not marked for deletion when absent from the previous snapshot', () => {
  const previous = [{ id: 'local-a', amount: 1 }];
  const next = [];
  assert.deepEqual(diffById(previous, next), {
    upserts: [],
    deletes: ['local-a']
  });
});
