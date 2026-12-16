// Single-household web server: serves the app, device sync, and web notifications.
// Run with `npm start`. Keep the origin on loopback; Cloudflare Tunnel and
// Access provide the protected HTTPS address used by browsers and phones.

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { openStore } from './store.ts';
import { migrate } from './migrate.ts';
import { Push } from './push.ts';
import { buildSeedDocs } from '../seed/build.ts';
import type { SyncRequest } from '../shared/sync.ts';

const ROOT = resolve(import.meta.dirname, '..');
const DATA_DIR = process.env.DATA_DIR ?? join(ROOT, 'data');
const DIST_DIR = join(ROOT, 'dist');
const PORT = Number(process.env.PORT ?? 4850);
const HOST = process.env.HOST ?? '127.0.0.1';
const MAX_BODY = 2 * 1024 * 1024;

mkdirSync(DATA_DIR, { recursive: true });
const store = openStore(join(DATA_DIR, 'grocery.db'));
if (store.seedIfEmpty(() => buildSeedDocs())) log('Created a new database from the sample data');
migrate(store, log);
const push = new Push(store);

function runBackup() {
  try {
    const file = store.backup(join(DATA_DIR, 'backups'));
    if (file) log(`Backup written: ${file}`);
  } catch (err) {
    log(`Backup failed: ${(err as Error).message}`);
  }
}
runBackup();
setInterval(runBackup, 60 * 60 * 1000).unref();

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/api/sync' && req.method === 'POST') return await handleSync(req, res);
    if (url.pathname === '/api/health') return json(res, 200, { ok: true, serverId: store.serverId });
    const route = ROUTES[`${req.method} ${url.pathname}`];
    if (route) {
      const body = req.method === 'POST' ? await readJson(req) : {};
      if (body === null) return json(res, 400, { error: 'Invalid JSON body' });
      try {
        return json(res, 200, await route(body));
      } catch (err) {
        return json(res, 400, { error: (err as Error).message });
      }
    }
    if (url.pathname.startsWith('/api/')) return json(res, 404, { error: 'Not found' });
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' });
    return await serveStatic(url.pathname, res);
  } catch (err) {
    log(`Error handling ${req.method} ${req.url}: ${(err as Error).stack ?? err}`);
    if (!res.headersSent) json(res, 500, { error: 'Server error' });
    else res.end();
  }
});

type Body = Record<string, any>;
type Route = (body: Body) => unknown | Promise<unknown>;

const ROUTES: Record<string, Route> = {
  // Notifications.
  'GET /api/push/key': () => ({ publicKey: push.publicKey, devices: push.devices() }),
  'POST /api/push/subscribe': (b) => (push.subscribe(b.subscription, String(b.device), b.name ?? null), { ok: true, devices: push.devices() }),
  'POST /api/push/unsubscribe': (b) => (push.unsubscribe(String(b.device)), { ok: true }),
  'POST /api/push/notify': (b) =>
    push.notify({ title: String(b.title ?? 'Groceries'), body: String(b.body ?? 'The list is ready.') }, b.exceptDevice),
};

async function readJson(req: IncomingMessage): Promise<Body | null> {
  const body = await readBody(req);
  if (body === null) return null;
  if (!body.trim()) return {};
  try {
    const parsed = JSON.parse(body);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

async function handleSync(req: IncomingMessage, res: ServerResponse) {
  const body = await readBody(req);
  if (body === null) return json(res, 413, { error: 'Request too large' });
  let parsed: SyncRequest;
  try {
    parsed = JSON.parse(body);
  } catch {
    return json(res, 400, { error: 'Invalid JSON' });
  }
  if (!parsed || !Array.isArray(parsed.ops) || typeof parsed.since !== 'number') {
    return json(res, 400, { error: 'Invalid sync request' });
  }
  const result = store.sync(parsed);
  if (parsed.ops.length) log(`Sync from ${String(parsed.device).slice(0, 8)}: ${parsed.ops.length} changes in, ${result.docs.length} docs out`);
  json(res, 200, result);
}

async function serveStatic(pathname: string, res: ServerResponse) {
  const safe = normalize(decodeURIComponent(pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST_DIR, safe);
  if (!file.startsWith(DIST_DIR)) return json(res, 403, { error: 'Forbidden' });
  let info = await stat(file).catch(() => null);
  if (!info || info.isDirectory()) {
    // Single-page app: unknown paths get the app shell.
    file = join(DIST_DIR, 'index.html');
    info = await stat(file).catch(() => null);
    if (!info) return text(res, 503, 'App not built yet. Run `npm run build`.');
  }
  const ext = extname(file);
  const immutable = file.includes(`${join(DIST_DIR, 'assets')}`);
  res.writeHead(200, {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    'X-Groceries-App': '1',
  });
  res.end(await readFile(file));
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        resolveBody(null);
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolveBody(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

function text(res: ServerResponse, status: number, body: string) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(body);
}

function log(message: string) {
  console.log(`${new Date().toISOString()} ${message}`);
}

server.listen(PORT, HOST, () => log(`Grocery list server on http://${HOST}:${PORT}`));

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close();
    store.close();
    process.exit(0);
  });
}
