// Offline/relaunch/retry and simulated Access expiry in both phone engines.
// Build first, then npm run test:e2e. All data lives in a disposable directory.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { createServer as createProxy } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as pw from 'playwright-core';

const engine = process.argv[2] ?? 'webkit';
const APP = join(import.meta.dirname, '..');
const listener = createServer();
listener.listen(0, '127.0.0.1');
await once(listener, 'listening');
const PORT = listener.address().port;
await new Promise((resolve) => listener.close(resolve));
const ORIGIN = `http://127.0.0.1:${PORT}/`;
let mode = 'pass';
let mockLogin = false;
let ajaxHeaderSeen = false;
// Inject Access-like HTTP responses outside the browser. This exercises real
// service-worker requests in WebKit as well as Chromium (browser routing can
// miss requests from a controlled page).
const proxy = createProxy(async (req, res) => {
  if (req.url.startsWith('/?sign-in=1') && mockLogin) {
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    return res.end('<html><h1>Access sign in</h1></html>');
  }
  if (req.url === '/api/sync') {
    ajaxHeaderSeen ||= req.headers['x-requested-with'] === 'XMLHttpRequest';
    if (mode !== 'pass') {
      if (mode === 'redirect') {
        res.writeHead(302, { Location: '/?mock-login=1' });
        return res.end();
      }
      res.writeHead(mode === 'html' || mode === 'invalid' ? 200 : Number(mode), {
        'Content-Type': mode === 'html' ? 'text/html' : 'application/json', 'Cache-Control': 'no-store',
      });
      return res.end(mode === 'html' ? '<html>Sign in to Cloudflare Access</html>' : mode === 'invalid' ? '{"docs":[null]}' : '{}');
    }
  }
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const response = await fetch(new globalThis.URL(req.url, ORIGIN), {
      method: req.method, headers: req.headers,
      body: ['GET', 'HEAD'].includes(req.method) ? undefined : Buffer.concat(chunks), redirect: 'manual',
    });
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch { res.destroy(); }
});
proxy.listen(0, '127.0.0.1');
await once(proxy, 'listening');
const URL = `http://127.0.0.1:${proxy.address().port}/`;
const dataDir = mkdtempSync(join(tmpdir(), 'grocery-e2e-'));
let server;
let browser;
let page;
let output = '';
let failed = false;

async function startServer() {
  server = spawn(process.execPath, ['server/index.ts'], { cwd: APP, env: { ...process.env, HOST: '127.0.0.1', PORT: String(PORT), DATA_DIR: dataDir }, stdio: ['ignore', 'pipe', 'pipe'] });
  server.stdout.on('data', (chunk) => output += chunk);
  server.stderr.on('data', (chunk) => output += chunk);
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw new Error(`Server exited: ${output}`);
    try {
      if ((await fetch(ORIGIN + 'api/health')).ok) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error(`Server did not start: ${output}`);
}
async function stopServer() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const exit = once(server, 'exit');
  server.kill('SIGTERM');
  await exit;
}
const log = (...args) => console.log(`[${engine}]`, ...args);
const pill = () => page.locator('.pill');
const savedOutbox = () => page.evaluate(() => new Promise((resolve, reject) => {
  const request = indexedDB.open('grocery');
  request.onerror = () => reject(request.error);
  request.onsuccess = () => {
    const db = request.result;
    const get = db.transaction('kv').objectStore('kv').get('outbox');
    get.onsuccess = () => { resolve(get.result ?? []); db.close(); };
    get.onerror = () => { reject(get.error); db.close(); };
  };
}));
async function serverEntry(id) {
  const res = await fetch(ORIGIN + 'api/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ device: 'checker', since: 0, serverId: null, ops: [] }) });
  return (await res.json()).docs.find((doc) => doc.id === id)?.data;
}

try {
  await startServer();
  browser = await pw[engine].launch();
  const device = engine === 'webkit' ? pw.devices['iPhone 15'] : pw.devices['Pixel 7'];
  const context = await browser.newContext({ ...device, serviceWorkers: 'allow' });
  page = await context.newPage();
  await page.goto(URL);
  await page.getByLabel('Your name').fill('E2E');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.waitForFunction(() => navigator.serviceWorker?.controller != null, null, { timeout: 10000 });
  await pill().filter({ hasText: /^Synced/ }).waitFor();
  log('online shell installed and synced');

  await stopServer();
  await page.reload();
  await page.getByText('Tortillas', { exact: true }).waitFor({ timeout: 5000 });
  await page.getByRole('button', { name: 'Tortillas', exact: false }).first().click();
  await pill().filter({ hasText: /Offline.*waiting/ }).waitFor({ timeout: 15000 });
  await page.close();
  page = await context.newPage();
  await page.goto(URL);
  await page.getByText('Buns', { exact: true }).waitFor({ timeout: 5000 });
  assert.equal(await page.locator('.row:not(.done) .row-name', { hasText: /^Tortillas$/ }).count(), 0);
  await pill().filter({ hasText: /waiting/ }).waitFor({ timeout: 15000 });
  assert.ok((await savedOutbox()).length > 0);
  log('offline shopping survives relaunch with queued edits');

  await startServer();
  await pill().click();
  await pill().filter({ hasText: /^Synced/ }).waitFor({ timeout: 15000 });
  assert.equal((await serverEntry('entry-tortillas')).checkedBy, 'E2E');
  assert.deepEqual(await savedOutbox(), []);
  log('reconnection syncs the offline edit');

  mode = '401';
  await page.getByRole('button', { name: 'Buns', exact: false }).first().click();
  await pill().filter({ hasText: /Sign in.*waiting/ }).waitFor();
  const pending = await savedOutbox();
  assert.ok(pending.length > 0);
  for (const next of ['403', 'html', 'redirect', 'invalid', '401']) {
    mode = next;
    await page.reload();
    await pill().filter({ hasText: next === 'invalid' ? /Offline.*waiting/ : /Sign in.*waiting/ }).waitFor();
    assert.deepEqual(await savedOutbox(), pending, `${next} must keep pending operation IDs`);
    assert.equal(await page.locator('.row:not(.done) .row-name', { hasText: /^Buns$/ }).count(), 0);
  }
  assert.equal(ajaxHeaderSeen, true);
  assert.equal((await serverEntry('entry-buns')).checkedAt, null);
  log('401/403/login HTML/redirect/invalid JSON preserve queued edits across reloads');

  // Simulate the top-level Access login page. This route must reach the network,
  // even though the service worker already has an offline app shell.
  mockLogin = true;
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('heading', { name: 'Access sign in' }).waitFor();
  assert.deepEqual(await savedOutbox(), pending);
  const poisoned = await page.evaluate(async () => {
    for (const key of await caches.keys()) {
      const cache = await caches.open(key);
      for (const request of await cache.keys()) {
        if (new URL(request.url).pathname.startsWith('/api/')) return true;
        if ((await (await cache.match(request)).text()).includes('<h1>Access sign in</h1>')) return true;
      }
    }
    return false;
  });
  assert.equal(poisoned, false);
  mode = 'pass';
  mockLogin = false;
  await page.goto(URL + '?sign-in=1');
  await pill().filter({ hasText: /^Synced/ }).waitFor({ timeout: 15000 });
  assert.equal((await serverEntry('entry-buns')).checkedBy, 'E2E');
  assert.deepEqual(await savedOutbox(), []);
  assert.equal(new globalThis.URL(page.url()).searchParams.has('sign-in'), false);
  await stopServer();
  await page.reload();
  await pill().filter({ hasText: /Offline/ }).waitFor({ timeout: 15000 });
  await page.getByText('Fresh cranberries', { exact: true }).waitFor();
  log('Sign in bypasses offline shell; return syncs and later offline reload still works');
} catch (err) {
  failed = true;
  log('FAILED:', err.stack ?? err.message);
  await page?.screenshot({ path: join(dataDir, 'failure.png') }).catch(() => {});
  log('diagnostics:', dataDir);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await stopServer();
  await new Promise((resolve) => proxy.close(resolve));
  if (!failed) rmSync(dataDir, { recursive: true, force: true });
}
