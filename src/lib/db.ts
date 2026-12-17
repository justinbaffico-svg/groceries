// This device's copy of all the data, kept in IndexedDB so the app works with
// no connection. Every edit becomes an op that's applied here immediately and
// queued in the outbox until the server confirms it.

import { createStore, get, set, setMany } from 'idb-keyval';
import {
  applyOp,
  emptyRecord,
  formatTs,
  mergeRecord,
  type Change,
  type Collection,
  type DocRecord,
  type Op,
  type SyncResponse,
} from '../../shared/sync.ts';

interface Meta {
  device: string;
  since: number;
  serverId: string | null;
  me: string | null;
  lastSyncedAt: number | null;
  clockMs: number;
  clockCounter: number;
}

const idb = createStore('grocery', 'kv');

const docs = new Map<Collection, Map<string, DocRecord>>();
let outbox: Op[] = [];
let meta: Meta = {
  device: newId(),
  since: 0,
  serverId: null,
  me: null,
  lastSyncedAt: null,
  clockMs: 0,
  clockCounter: 0,
};
let version = 0;
const listeners = new Set<() => void>();
const changeListeners = new Set<() => void>();

export function newId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function initDb(): Promise<void> {
  const [savedDocs, savedOutbox, savedMeta] = await Promise.all([
    get<DocRecord[]>('docs', idb),
    get<Op[]>('outbox', idb),
    get<Meta>('meta', idb),
  ]);
  if (savedMeta) meta = { ...meta, ...savedMeta };
  for (const rec of savedDocs ?? []) table(rec.c).set(rec.id, rec);
  outbox = savedOutbox ?? [];
  // Docs are saved lazily, so replay queued edits in case the app was closed first.
  for (const op of outbox) applyLocal(op);
  if (!savedMeta) await set('meta', meta, idb);
  navigator.storage?.persist?.().catch(() => {});
  bump();
}

function table(c: Collection): Map<string, DocRecord> {
  let t = docs.get(c);
  if (!t) {
    t = new Map();
    docs.set(c, t);
  }
  return t;
}

function applyLocal(op: Op) {
  const t = table(op.c);
  const rec = t.get(op.docId) ?? emptyRecord(op.c, op.docId);
  applyOp(rec, op);
  t.set(op.docId, rec);
}

function nextTs(): string {
  const now = Date.now();
  if (now > meta.clockMs) {
    meta.clockMs = now;
    meta.clockCounter = 0;
  } else {
    meta.clockCounter += 1;
  }
  return formatTs(meta.clockMs, meta.clockCounter, meta.device);
}

function observeTs(ts: string) {
  const ms = Number(ts.slice(0, 15));
  const counter = Number(ts.slice(16, 20));
  if (ms > meta.clockMs || (ms === meta.clockMs && counter > meta.clockCounter)) {
    meta.clockMs = ms;
    meta.clockCounter = counter;
  }
}

/** Records one or more edits, applies them locally, and queues them for sync. */
export function commit(changes: Change[]): void {
  if (changes.length === 0) return;
  for (const [c, docId, fields] of changes) {
    const op: Op = { id: newId(), c, docId, fields, ts: nextTs(), device: meta.device };
    applyLocal(op);
    outbox.push(op);
  }
  persistOutbox();
  scheduleSave();
  bump();
  for (const fn of changeListeners) fn();
}

// Edits count as safe only once IndexedDB has committed them. A browser can
// drop a write that is still in progress when the app is closed.
let outboxWrites = 0;
function persistOutbox() {
  outboxWrites += 1;
  void setMany([['outbox', outbox], ['meta', meta]], idb).finally(() => {
    outboxWrites -= 1;
    bump();
  });
}

/** True while queued edits are still being written to this device. */
export function isSaving(): boolean {
  return outboxWrites > 0;
}

export function outboxSnapshot(): Op[] {
  return outbox.slice();
}

export function pendingCount(): number {
  return outbox.length;
}

/** Folds a server response into local data and drops the ops it confirmed. */
export function applySync(sentIds: string[], res: SyncResponse): void {
  const sent = new Set(sentIds);
  outbox = outbox.filter((op) => !sent.has(op.id));
  if (res.reset) {
    docs.clear();
  }
  for (const remote of res.docs) {
    for (const ts of Object.values(remote.ts)) observeTs(ts);
    const t = table(remote.c);
    const local = t.get(remote.id);
    if (local) mergeRecord(local, remote);
    else t.set(remote.id, structuredClone(remote));
  }
  if (res.reset) for (const op of outbox) applyLocal(op);
  meta.since = res.seq;
  meta.serverId = res.serverId;
  meta.lastSyncedAt = Date.now();
  void saveAll();
  bump();
}

export function getMeta(): Readonly<Meta> {
  return meta;
}

export function setMe(name: string): void {
  meta.me = name.trim() || null;
  void set('meta', meta, idb);
  bump();
}

/** Demo only: loads starting documents straight into this device's copy. */
export async function seedLocal(records: DocRecord[]): Promise<void> {
  for (const rec of records) {
    for (const ts of Object.values(rec.ts)) observeTs(ts);
    table(rec.c).set(rec.id, structuredClone(rec));
  }
  await saveAll();
  bump();
}

/** Demo only: forgets everything on this device, then reloads the page. */
export async function resetLocal(): Promise<void> {
  docs.clear();
  outbox = [];
  await setMany([['docs', []], ['outbox', []], ['meta', { ...meta, since: 0, serverId: null, lastSyncedAt: null }]], idb);
  location.reload();
}

export function hasData(): boolean {
  return (docs.get('stores')?.size ?? 0) > 0;
}

/** Raw document data for a collection, including deleted ones. */
export function rows<T>(c: Collection): T[] {
  return Array.from(table(c).values(), (rec) => ({ id: rec.id, ...rec.data }) as T);
}

export function row<T>(c: Collection, id: string): T | undefined {
  const rec = table(c).get(id);
  return rec ? ({ id: rec.id, ...rec.data } as T) : undefined;
}

let saveTimer: ReturnType<typeof setTimeout> | undefined;
function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => void saveAll(), 400);
}

async function saveAll() {
  clearTimeout(saveTimer);
  const all: DocRecord[] = [];
  for (const t of docs.values()) all.push(...t.values());
  await setMany([['docs', all], ['outbox', outbox], ['meta', meta]], idb);
}

export function flush(): Promise<void> {
  return saveAll();
}

function bump() {
  version += 1;
  for (const fn of listeners) fn();
}

export function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function onLocalChange(fn: () => void): () => void {
  changeListeners.add(fn);
  return () => changeListeners.delete(fn);
}

export function getVersion(): number {
  return version;
}
