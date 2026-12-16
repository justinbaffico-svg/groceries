import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';

// Generate from the actual build script in a temporary fixture. The checked-out
// dist may still be the old host's live build and must never be changed by tests.
function buildWorker() {
  const dir = mkdtempSync(join(tmpdir(), 'grocery-worker-'));
  try {
    mkdirSync(join(dir, 'scripts'));
    mkdirSync(join(dir, 'dist', 'assets'), { recursive: true });
    copyFileSync(join(import.meta.dirname, '..', 'scripts', 'build-sw.mjs'), join(dir, 'scripts', 'build-sw.mjs'));
    writeFileSync(join(dir, 'dist', 'index.html'), '<html>Groceries fixture</html>');
    writeFileSync(join(dir, 'dist', 'assets', 'app.js'), 'fixture-app');
    const result = spawnSync(process.execPath, ['scripts/build-sw.mjs'], { cwd: dir, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(join(dir, 'dist', 'sw.js'), 'utf8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const code = buildWorker();
const origin = 'https://groceries.example.test';
type WorkerRequest = { url: string; method: string; mode: string };
type CacheKey = string | WorkerRequest;
const cacheKey = (input: CacheKey) => new URL(typeof input === 'string' ? input : input.url, origin).href;

class MemoryCache {
  entries = new Map<string, Response>();
  async put(input: CacheKey, response: Response) { this.entries.set(cacheKey(input), response.clone()); }
  async match(input: CacheKey) { return this.entries.get(cacheKey(input))?.clone(); }
}

class MemoryCaches {
  stores = new Map<string, MemoryCache>();
  async open(name: string) {
    let cache = this.stores.get(name);
    if (!cache) {
      cache = new MemoryCache();
      this.stores.set(name, cache);
    }
    return cache;
  }
  async keys() { return [...this.stores.keys()]; }
  async delete(name: string) { return this.stores.delete(name); }
}

type Fetcher = (input: CacheKey, options?: RequestInit) => Promise<Response>;
const appResponse = (body: string) => new Response(body, { headers: { 'X-Groceries-App': '1' } });

function worker(fetch: Fetcher, caches = new MemoryCaches()) {
  const handlers = new Map<string, (event: unknown) => void>();
  runInNewContext(code, {
    URL, caches, fetch,
    self: { addEventListener: (name: string, handler: (event: unknown) => void) => handlers.set(name, handler), location: { origin } },
  });
  return {
    caches,
    install() {
      let pending: Promise<unknown> | undefined;
      handlers.get('install')!({ waitUntil: (promise: Promise<unknown>) => { pending = promise; } });
      assert.ok(pending, 'install must wait for the precache to finish');
      return pending;
    },
    fetch(request: WorkerRequest) {
      let response: Promise<Response> | undefined;
      handlers.get('fetch')!({ request, respondWith: (promise: Promise<Response>) => { response = promise; } });
      return response;
    },
  };
}

test('worker precaches marked app assets using requests that reject Access redirects', async () => {
  const fetched: string[] = [];
  const sw = worker(async (input, options) => {
    assert.equal(options?.redirect, 'error');
    assert.equal(options?.credentials, 'same-origin');
    assert.equal(options?.cache, 'reload');
    fetched.push(String(input));
    return appResponse(String(input));
  });
  await sw.install();
  assert.deepEqual(fetched.sort(), ['/assets/app.js', '/index.html']);
  const names = await sw.caches.keys();
  assert.equal(names.length, 1);
  const cache = await sw.caches.open(names[0]);
  assert.equal(await (await cache.match('/index.html'))?.text(), '/index.html');
  assert.equal(await (await cache.match('/assets/app.js'))?.text(), '/assets/app.js');
});

test('login HTML or redirected precache responses cannot replace a known-good offline shell', async (t) => {
  for (const failure of ['unmarked-login', 'redirected-response', 'blocked-redirect'] as const) {
    await t.test(failure, async () => {
      const caches = new MemoryCaches();
      const previous = await caches.open('groceries-previous');
      await previous.put('/index.html', appResponse('known-good-shell'));
      const sw = worker(async (input) => {
        // One valid asset arrives first. No partial cache should be written when
        // another asset is a login page or an Access redirect.
        if (input === '/index.html') return appResponse('new-shell');
        if (failure === 'blocked-redirect') throw new TypeError('redirect blocked');
        const response = failure === 'unmarked-login'
          ? new Response('<html>Sign in with Cloudflare Access</html>')
          : appResponse('<html>Redirected login</html>');
        if (failure === 'redirected-response') Object.defineProperty(response, 'redirected', { value: true });
        return response;
      }, caches);
      await assert.rejects(sw.install(), /App asset unavailable|redirect blocked/);
      assert.deepEqual(await caches.keys(), ['groceries-previous']);
      assert.equal(await (await previous.match('/index.html'))?.text(), 'known-good-shell');
    });
  }
});

test('APIs, Access paths, and sign-in navigations bypass the offline cache', () => {
  const sw = worker(async () => { throw new Error('excluded requests must be left to the browser'); });
  const cases: WorkerRequest[] = [
    { url: `${origin}/api/sync`, method: 'POST', mode: 'cors' },
    { url: `${origin}/api/push/key`, method: 'GET', mode: 'cors' },
    { url: `${origin}/cdn-cgi/access/login`, method: 'GET', mode: 'navigate' },
    { url: `${origin}/?sign-in=1`, method: 'GET', mode: 'navigate' },
    { url: `${origin}/another-page?sign-in=1`, method: 'GET', mode: 'navigate' },
    { url: 'https://access.example.test/login', method: 'GET', mode: 'navigate' },
  ];
  for (const request of cases) assert.equal(sw.fetch(request), undefined, request.url);
});

test('ordinary navigation and app assets remain available from cache while offline', async () => {
  let online = true;
  const sw = worker(async (input) => {
    assert.equal(online, true, 'cached navigation must not need the network');
    return appResponse(input === '/index.html' ? 'offline-shopping-shell' : 'offline-app-code');
  });
  await sw.install();
  online = false;
  const page = await sw.fetch({ url: `${origin}/?view=list`, method: 'GET', mode: 'navigate' });
  assert.equal(await page?.text(), 'offline-shopping-shell');
  const asset = await sw.fetch({ url: `${origin}/assets/app.js`, method: 'GET', mode: 'cors' });
  assert.equal(await asset?.text(), 'offline-app-code');
});
