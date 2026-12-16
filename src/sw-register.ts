// Registers the service worker that keeps the app usable offline, and lets
// the app offer a reload when a newer version has been downloaded.

let waiting: ServiceWorker | null = null;
let updating = false;
const listeners = new Set<() => void>();

export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator) || import.meta.env.DEV) return;
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      const track = (worker: ServiceWorker | null) => {
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) markReady(worker);
        });
      };
      if (reg.waiting && navigator.serviceWorker.controller) markReady(reg.waiting);
      reg.addEventListener('updatefound', () => track(reg.installing));
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
      // A window that never leaves the screen (an always-on kitchen PC) never
      // fires visibilitychange, so also check for a new version every hour.
      setInterval(() => reg.update().catch(() => {}), 60 * 60 * 1000);
    } catch {
      // No service worker (e.g. plain http on a LAN address): the app still works online.
    }
  });

  // Reload only when the user asked for the update. On first install the
  // worker also takes control, and reloading then would interrupt the page.
  navigator.serviceWorker?.addEventListener('controllerchange', () => {
    if (!updating) return;
    updating = false;
    location.reload();
  });
}

function markReady(worker: ServiceWorker) {
  waiting = worker;
  for (const fn of listeners) fn();
}

export function onUpdateReady(fn: () => void): () => void {
  listeners.add(fn);
  if (waiting) fn();
  return () => listeners.delete(fn);
}

export function applyUpdate(): void {
  if (!waiting) return location.reload();
  updating = true;
  waiting.postMessage('skipWaiting');
}
