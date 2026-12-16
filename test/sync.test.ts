import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { applyOp, emptyRecord, formatTs, mergeRecord, type Op } from '../shared/sync.ts';
import { openStore } from '../server/store.ts';
import { buildSeedDocs } from '../seed/build.ts';

const op = (fields: Op['fields'], ms: number, device = 'a', docId = 'e1'): Op => ({
  id: `${device}-${ms}-${Object.keys(fields).join()}`,
  c: 'entries',
  docId,
  fields,
  ts: formatTs(ms, 0, device),
  device,
});

test('newer change wins per field, older change is ignored', () => {
  const rec = emptyRecord('entries', 'e1');
  assert.equal(applyOp(rec, op({ qty: '1', note: 'x' }, 100)), true);
  assert.equal(applyOp(rec, op({ qty: '2' }, 200, 'b')), true);
  assert.equal(applyOp(rec, op({ qty: '3', note: 'y' }, 150, 'c')), true);
  assert.deepEqual(rec.data, { qty: '2', note: 'y' });
});

test('applying the same change twice is a no-op', () => {
  const rec = emptyRecord('entries', 'e1');
  const change = op({ checkedAt: 5 }, 100);
  assert.equal(applyOp(rec, change), true);
  assert.equal(applyOp(rec, change), false);
});

test('merging records converges regardless of order', () => {
  const a = emptyRecord('entries', 'e1');
  applyOp(a, op({ checkedAt: 1, qty: '1' }, 100, 'a'));
  const b = emptyRecord('entries', 'e1');
  applyOp(b, op({ qty: '2' }, 200, 'b'));
  const ab = structuredClone(a);
  mergeRecord(ab, b);
  const ba = structuredClone(b);
  mergeRecord(ba, a);
  assert.deepEqual(ab, ba);
  assert.deepEqual(ab.data, { checkedAt: 1, qty: '2' });
});

test('server syncs changes between two devices and survives retries', () => {
  const dir = mkdtempSync(join(tmpdir(), 'grocery-test-'));
  try {
    const store = openStore(join(dir, 'g.db'));
    assert.equal(store.seedIfEmpty(() => buildSeedDocs(0)), true);
    assert.equal(store.seedIfEmpty(() => buildSeedDocs(0)), false);

    const first = store.sync({ device: 'phone', since: 0, serverId: null, ops: [] });
    assert.equal(first.reset, true);
    assert.ok(first.docs.length > 100);

    const check = op({ checkedAt: 123, checkedBy: 'J' }, Date.now(), 'phone', 'entry-milk');
    const afterCheck = store.sync({ device: 'phone', since: first.seq, serverId: first.serverId, ops: [check] });
    assert.equal(afterCheck.docs.length, 1);
    assert.equal(afterCheck.docs[0].data.checkedAt, 123);

    // Retrying the same change (e.g. after a timeout) doesn't create new versions.
    const retry = store.sync({ device: 'phone', since: afterCheck.seq, serverId: first.serverId, ops: [check] });
    assert.equal(retry.docs.length, 0);

    // A second device that only knows the initial state gets just the change.
    const laptop = store.sync({ device: 'laptop', since: first.seq, serverId: first.serverId, ops: [] });
    assert.deepEqual(laptop.docs.map((d) => d.id), ['entry-milk']);
    store.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
