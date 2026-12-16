import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import webpush from 'web-push';
import { openStore } from '../server/store.ts';
import { Push } from '../server/push.ts';
import { formatTs, type SyncResponse } from '../shared/sync.ts';

const root = join(import.meta.dirname, '..');
const subscription = (id: string) => ({ endpoint: `https://push.example.test/${id}`, keys: { p256dh: 'test-key', auth: 'test-auth' } });

async function freePort() {
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  assert.ok(address && typeof address !== 'string');
  const port = address.port;
  await new Promise<void>((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function stop(child: ChildProcess) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const exit = once(child, 'exit');
  child.kill('SIGTERM');
  await exit;
}

test('standalone APIs preserve sync and notification state; removed integrations return 404', { timeout: 20000 }, async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'grocery-server-'));
  const base = `http://127.0.0.1:${await freePort()}`;
  const port = new URL(base).port;
  let child: ChildProcess | undefined;
  let output = '';
  const request = async (path: string, body?: unknown) => fetch(base + path, body === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  async function start() {
    child = spawn(process.execPath, ['server/index.ts'], {
      cwd: root, env: { ...process.env, HOST: '127.0.0.1', PORT: port, DATA_DIR: dir }, stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout!.on('data', (chunk) => output += String(chunk));
    child.stderr!.on('data', (chunk) => output += String(chunk));
    for (let i = 0; i < 100; i++) {
      if (child.exitCode !== null) throw new Error(`Server exited: ${output}`);
      try {
        if ((await request('/api/health')).ok) return;
      } catch {}
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Server did not start: ${output}`);
  }
  try {
    await start();
    const health = await (await request('/api/health')).json();
    assert.equal(health.ok, true);
    await t.test('built app shell identifies itself for safe offline caching', { skip: !existsSync(join(root, 'dist', 'index.html')) }, async () => {
      const app = await request('/');
      assert.equal(app.status, 200);
      assert.equal(app.headers.get('X-Groceries-App'), '1');
      assert.match(app.headers.get('Content-Type') ?? '', /^text\/html/);
    });
    const keys = await (await request('/api/push/key')).json();
    assert.equal(typeof keys.publicKey, 'string');
    assert.deepEqual(keys.devices, []);
    assert.equal('privateKey' in keys, false);

    for (const path of ['/api/agent/week', '/api/agent/catalog', '/api/agent/aisles', '/api/agent/meals', '/api/agent/history']) {
      assert.equal((await request(path)).status, 404, path);
    }
    for (const path of ['/api/inbox', ...['add-items', 'plan-meal', 'save-meal', 'remove-items', 'check-items', 'move-item', 'notify'].map((name) => `/api/agent/${name}`)]) {
      assert.equal((await request(path, {})).status, 404, path);
    }

    const initial = await (await request('/api/sync', { device: 'test-phone', serverId: null, since: 0, ops: [] })).json() as SyncResponse;
    assert.equal(initial.serverId, health.serverId);
    assert.ok(initial.docs.length > 100);
    const op = { id: 'test-check-milk', device: 'test-phone', c: 'entries', docId: 'entry-milk', ts: formatTs(Date.now(), 0, 'test-phone'), fields: { checkedAt: 123, checkedBy: 'Test' } };
    const change = await (await request('/api/sync', { device: 'test-phone', serverId: initial.serverId, since: initial.seq, ops: [op] })).json() as SyncResponse;
    assert.equal(change.docs.find((doc) => doc.id === 'entry-milk')?.data.checkedBy, 'Test');
    const retry = await (await request('/api/sync', { device: 'test-phone', serverId: initial.serverId, since: change.seq, ops: [op] })).json() as SyncResponse;
    assert.deepEqual(retry.docs, []);
    assert.equal((await request('/api/sync', { ops: [] })).status, 400);

    assert.equal((await request('/api/push/subscribe', { device: 'phone', subscription: {} })).status, 400);
    const added = await (await request('/api/push/subscribe', { device: 'phone', name: 'Test', subscription: subscription('phone') })).json();
    assert.deepEqual(added.devices, [{ device: 'phone', name: 'Test' }]);
    // Excluding the only subscriber verifies the notification endpoint without contacting a push service.
    assert.deepEqual(await (await request('/api/push/notify', { exceptDevice: 'phone' })).json(), { sent: 0, removed: 0, errors: [] });

    await stop(child!);
    await start();
    const restoredKeys = await (await request('/api/push/key')).json();
    assert.equal(restoredKeys.publicKey, keys.publicKey);
    assert.deepEqual(restoredKeys.devices, added.devices);
    const restored = await (await request('/api/sync', { device: 'other-phone', serverId: null, since: 0, ops: [] })).json() as SyncResponse;
    assert.equal(restored.serverId, initial.serverId);
    assert.equal(restored.docs.find((doc) => doc.id === 'entry-milk')?.data.checkedBy, 'Test');
    assert.equal((await request('/api/push/unsubscribe', { device: 'phone' })).status, 200);
    assert.deepEqual((await (await request('/api/push/key')).json()).devices, []);
  } finally {
    if (child) await stop(child);
    rmSync(dir, { recursive: true, force: true });
  }
});

test('web push skips the sender, prunes expired subscriptions, and retains transient failures', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'grocery-push-'));
  const store = openStore(join(dir, 'grocery.db'));
  try {
    const push = new Push(store);
    for (const id of ['self', 'good', 'gone', 'retry']) push.subscribe(subscription(id), id, id);
    const called: string[] = [];
    mock.method(webpush, 'sendNotification', async (sub: { endpoint: string }, payload: string) => {
      const id = sub.endpoint.split('/').at(-1)!;
      called.push(id);
      assert.deepEqual(JSON.parse(payload), { title: 'Groceries', body: 'Ready' });
      if (id === 'gone') throw Object.assign(new Error('expired'), { statusCode: 410 });
      if (id === 'retry') throw Object.assign(new Error('unavailable'), { statusCode: 503 });
      return { statusCode: 201, body: '', headers: {} };
    });
    const result = await push.notify({ title: 'Groceries', body: 'Ready' }, 'self');
    assert.deepEqual(called.sort(), ['gone', 'good', 'retry']);
    assert.deepEqual(result, { sent: 1, removed: 1, errors: ['retry: 503'] });
    assert.deepEqual(push.devices().map((device) => device.device).sort(), ['good', 'retry', 'self']);
  } finally {
    mock.restoreAll();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('consistent SQLite backups restore synced documents and notification metadata', () => {
  const dir = mkdtempSync(join(tmpdir(), 'grocery-backup-'));
  const store = openStore(join(dir, 'grocery.db'));
  let restored: ReturnType<typeof openStore> | undefined;
  try {
    store.applyChanges([['items', 'milk', { id: 'milk', name: 'Milk', storeId: 'store' }]], 'test');
    const push = new Push(store);
    push.subscribe(subscription('phone'), 'phone', 'Test');
    const backup = store.backup(join(dir, 'backups'));
    assert.ok(backup);
    assert.equal(store.backup(join(dir, 'backups')), null, 'one automatic backup per UTC day');
    restored = openStore(backup);
    assert.equal(restored.serverId, store.serverId);
    assert.deepEqual(restored.allDocs(), store.allDocs());
    const restoredPush = new Push(restored);
    assert.equal(restoredPush.publicKey, push.publicKey);
    assert.deepEqual(restoredPush.devices(), push.devices());
  } finally {
    restored?.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
