// "List is ready" notifications. On iPhone these only work in the
// home-screen app (iOS 16.4+), and only after you allow them from a tap.

import { getMeta } from './db.ts';
import { requestJson } from './api.ts';

export type PushStatus = 'unsupported' | 'needs-install' | 'denied' | 'off' | 'on';

export function isStandalone(): boolean {
  return matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export async function pushStatus(): Promise<PushStatus> {
  if (isIOS() && !isStandalone()) return 'needs-install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === 'granted' ? 'on' : 'off';
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const padded = (base64url + '='.repeat((4 - (base64url.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function post<T>(path: string, body: unknown): Promise<T> {
  return requestJson<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
}

/** Asks permission (must be called from a tap) and registers this device with the server. */
export async function enablePush(): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') throw new Error('Notifications weren’t allowed.');
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await requestJson<{ publicKey: string }>('/api/push/key');
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) }));
  const meta = getMeta();
  await post('/api/push/subscribe', { subscription: sub.toJSON(), device: meta.device, name: meta.me });
}

export async function disablePush(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration();
  await (await reg?.pushManager.getSubscription())?.unsubscribe();
  await post('/api/push/unsubscribe', { device: getMeta().device });
}

export async function pushDevices(): Promise<{ device: string; name: string | null }[]> {
  const res = await requestJson<{ devices: { device: string; name: string | null }[] }>('/api/push/key');
  return res.devices ?? [];
}

/** Sends a notification to every other device that turned notifications on. */
export async function notifyPhones(body: string): Promise<{ sent: number; errors: string[] }> {
  const meta = getMeta();
  const title = meta.me ? `Groceries · from ${meta.me}` : 'Groceries';
  return post('/api/push/notify', { title, body, exceptDevice: meta.device });
}
