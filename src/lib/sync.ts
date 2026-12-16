// Talks to the shared household server. Syncs when the app opens or comes back to
// the foreground, shortly after any edit, every 20 seconds while open, and
// when you tap the status pill. When the server can't be reached, the app keeps
// working and edits wait in the outbox.

import { isSyncResponse, type SyncRequest } from '../../shared/sync.ts';
import { requestJson, SignInRequired } from './api.ts';
import { applySync, flush, getMeta, onLocalChange, outboxSnapshot } from './db.ts';
import { DEMO } from '../demo.ts';

export type SyncStatus = 'idle' | 'syncing' | 'offline' | 'error' | 'auth';

let snapshot: { status: SyncStatus; message: string } = { status: 'idle', message: '' };
const listeners = new Set<() => void>();
let inFlight: Promise<void> | null = null;
let again = false;

/** The current status. Returns the same object until the status changes. */
export function getSyncStatus(): { status: SyncStatus; message: string } {
  return snapshot;
}

export function subscribeSync(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function setStatus(status: SyncStatus, message = '') {
  if (snapshot.status === status && snapshot.message === message) return;
  snapshot = { status, message };
  for (const fn of listeners) fn();
}

export function syncNow(): Promise<void> {
  if (inFlight) {
    again = true;
    return inFlight;
  }
  inFlight = runSync().finally(() => {
    inFlight = null;
    if (again) {
      again = false;
      void syncNow();
    }
  });
  return inFlight;
}

async function runSync() {
  const ops = outboxSnapshot();
  const meta = getMeta();
  if (DEMO) {
    // No server in the demo: every edit stays in this browser's storage.
    applySync(ops.map((op) => op.id), { serverId: 'demo', seq: meta.since, reset: false, docs: [] });
    setStatus('idle');
    return;
  }
  const body: SyncRequest = { device: meta.device, since: meta.since, serverId: meta.serverId, ops };
  setStatus('syncing');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const data = await requestJson<unknown>('/api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!isSyncResponse(data)) throw new Error('The server returned invalid sync data. Your changes are still waiting.');
    applySync(ops.map((op) => op.id), data);
    setStatus('idle');
  } catch (err) {
    if (err instanceof SignInRequired) setStatus('auth', err.message);
    else if (err instanceof TypeError || (err as Error).name === 'AbortError') setStatus('offline', "Can't reach the server right now.");
    else setStatus('error', (err as Error).message);
  } finally {
    clearTimeout(timer);
  }
}

/** Force a network navigation past the offline shell so Access can prompt. */
export async function signIn(): Promise<void> {
  await flush();
  window.location.assign('/?sign-in=1' + window.location.hash);
}

let started = false;

export function startSync(): void {
  if (started) return;
  started = true;
  void syncNow();

  let debounce: ReturnType<typeof setTimeout> | undefined;
  onLocalChange(() => {
    clearTimeout(debounce);
    debounce = setTimeout(() => void syncNow(), 700);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void syncNow();
    else void flush();
  });
  window.addEventListener('online', () => void syncNow());
  window.addEventListener('pagehide', () => void flush());
  setInterval(() => {
    if (document.visibilityState === 'visible') void syncNow();
  }, 20_000);
}
