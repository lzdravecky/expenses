import test from 'node:test';
import assert from 'node:assert/strict';
import { diffById } from '../sync-core.mjs';

test('new records are inserted without touching existing remote records', () => {
  const result = diffById([{ id: 'a', amount: 10 }], [
    { id: 'a', amount: 10 },
    { id: 'b', amount: 20 }
  ]);
  assert.deepEqual(result.upserts, [{ id: 'b', amount: 20 }]);
  assert.deepEqual(result.deletes, []);
});

test('only locally changed records are updated', () => {
  const result = diffById(
    [{ id: 'a', amount: 10 }, { id: 'b', amount: 15 }],
    [{ id: 'a', amount: 12 }, { id: 'b', amount: 15 }]
  );
  assert.deepEqual(result.upserts, [{ id: 'a', amount: 12 }]);
  assert.deepEqual(result.deletes, []);
});

test('only records from the previous local snapshot can be deleted', () => {
  const previous = [{ id: 'a' }, { id: 'b' }];
  const current = [{ id: 'b' }];
  const result = diffById(previous, current);
  assert.deepEqual(result.deletes, ['a']);
  assert.deepEqual(result.upserts, []);
});

test('empty previous snapshot never deletes records added on another device', () => {
  const result = diffById([], []);
  assert.deepEqual(result, { upserts: [], deletes: [] });
});
