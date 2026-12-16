import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { requestJson, SignInRequired } from '../src/lib/api.ts';
import { isSyncResponse, SEED_TS, type SyncResponse } from '../shared/sync.ts';
import { openStore } from '../server/store.ts';
import { buildSeedDocs } from '../seed/build.ts';

test('JSON requests preserve caller headers and use uncached same-origin manual redirects', async (t) => {
  const fetchMock = t.mock.method(globalThis, 'fetch', async (_path: string, _init: RequestInit) => Response.json({ ok: true }));
  const body = JSON.stringify({ device: 'test' });
  assert.deepEqual(await requestJson('/api/sync', {
    method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-Test': 'preserved' },
    cache: 'force-cache', credentials: 'omit', redirect: 'follow',
  }), { ok: true });
  assert.equal(fetchMock.mock.callCount(), 1);
  const [path, init] = fetchMock.mock.calls[0].arguments;
  assert.equal(path, '/api/sync');
  assert.ok(init);
  assert.equal(init.method, 'POST');
  assert.equal(init.body, body);
  assert.equal(init.cache, 'no-store');
  assert.equal(init.credentials, 'same-origin');
  assert.equal(init.redirect, 'manual');
  const headers = new Headers(init.headers);
  assert.equal(headers.get('Accept'), 'application/json');
  assert.equal(headers.get('X-Requested-With'), 'XMLHttpRequest');
  assert.equal(headers.get('Content-Type'), 'application/json');
  assert.equal(headers.get('X-Test'), 'preserved');
});

for (const status of [401, 403]) {
  test(`HTTP ${status} requires sign-in and explains that local changes are saved`, async (t) => {
    t.mock.method(globalThis, 'fetch', async () => new Response('', { status }));
    await assert.rejects(requestJson('/api/sync'), (err: unknown) => {
      assert.ok(err instanceof SignInRequired);
      assert.match(err.message, /Sign in/);
      assert.match(err.message, /saved on this device/);
      return true;
    });
  });
}

test('an opaque manual Access redirect requires sign-in without parsing the body', async (t) => {
  const response = new Response(null);
  Object.defineProperty(response, 'type', { value: 'opaqueredirect' });
  const jsonMock = t.mock.method(response, 'json', async () => { throw new Error('login body must not be parsed'); });
  t.mock.method(globalThis, 'fetch', async () => response);
  await assert.rejects(requestJson('/api/sync'), SignInRequired);
  assert.equal(jsonMock.mock.callCount(), 0);
});

test('a followed redirect requires sign-in even if the target responds successfully', async (t) => {
  const response = Response.json({ login: true });
  Object.defineProperty(response, 'redirected', { value: true });
  t.mock.method(globalThis, 'fetch', async () => response);
  await assert.rejects(requestJson('/api/push/key'), SignInRequired);
});

test('successful login HTML is treated as sign-in, never as API data', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<html>Sign in</html>', { headers: { 'Content-Type': 'text/html; charset=utf-8' } }));
  await assert.rejects(requestJson('/api/sync'), SignInRequired);
});

test('unexpected content types fail without implying the operation synced', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('unexpected', { headers: { 'Content-Type': 'text/plain' } }));
  await assert.rejects(requestJson('/api/sync'), (err: unknown) => {
    assert.ok(err instanceof Error);
    assert.ok(!(err instanceof SignInRequired));
    assert.match(err.message, /unexpected response/);
    assert.match(err.message, /still waiting/);
    return true;
  });
});

test('server failures report their status separately from expired sign-in', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<html>Server error</html>', { status: 500, headers: { 'Content-Type': 'text/html' } }));
  await assert.rejects(requestJson('/api/sync'), (err: unknown) => {
    assert.ok(err instanceof Error);
    assert.ok(!(err instanceof SignInRequired));
    assert.match(err.message, /500/);
    return true;
  });
});

test('invalid JSON rejects rather than returning partial API data', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('{broken', { headers: { 'Content-Type': 'application/json' } }));
  await assert.rejects(requestJson('/api/sync'), SyntaxError);
});

const validSync = (): SyncResponse => ({
  serverId: 'test-server', seq: 1, reset: false,
  docs: [{ c: 'items', id: 'milk', data: { name: 'Milk' }, ts: { name: SEED_TS } }],
});

test('sync response validation rejects malformed envelopes before queued edits can be acknowledged', () => {
  for (const value of [
    null, [], {}, '<html>Sign in</html>',
    { ...validSync(), serverId: '' }, { ...validSync(), serverId: 1 },
    { ...validSync(), seq: -1 }, { ...validSync(), seq: 1.5 }, { ...validSync(), seq: Number.NaN },
    { ...validSync(), seq: Number.MAX_SAFE_INTEGER + 1 }, { ...validSync(), seq: '1' },
    { ...validSync(), reset: 'false' }, { ...validSync(), docs: {} },
  ]) assert.equal(isSyncResponse(value), false, JSON.stringify(value));
  assert.equal(isSyncResponse(validSync()), true);
  assert.equal(isSyncResponse({ serverId: 'test', seq: 0, reset: true, docs: [] }), true);
});

test('sync response validation rejects malformed documents, collections, and timestamp maps', () => {
  const doc = validSync().docs[0];
  for (const value of [
    null, [], {}, { ...doc, c: 'accounts' }, { ...doc, id: 1 },
    { ...doc, data: [] }, { ...doc, data: null }, { ...doc, data: 'Milk' },
    { ...doc, ts: null }, { ...doc, ts: [] },
    { ...doc, ts: { name: 123 } }, { ...doc, ts: { name: null } },
  ]) assert.equal(isSyncResponse({ ...validSync(), docs: [value] }), false, JSON.stringify(value));
});

test('sync response validation accepts the real seeded SQLite server response', () => {
  const dir = mkdtempSync(join(tmpdir(), 'grocery-api-'));
  const store = openStore(join(dir, 'grocery.db'));
  try {
    store.seedIfEmpty(() => buildSeedDocs(0));
    const response = store.sync({ device: 'api-test', since: 0, serverId: null, ops: [] });
    assert.ok(response.docs.length > 100);
    assert.equal(isSyncResponse(response), true);
    assert.equal(isSyncResponse(store.sync({ device: 'api-test', since: response.seq, serverId: response.serverId, ops: [] })), true);
  } finally {
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
