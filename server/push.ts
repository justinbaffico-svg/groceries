// "List is ready" notifications to the phones (Web Push). Each phone that
// turns notifications on registers a subscription here; sending goes out
// through Apple's push service, so it works even when the app is closed.

import webpush, { type PushSubscription } from 'web-push';
import type { DocStore } from './store.ts';

interface Subscription {
  sub: PushSubscription;
  device: string;
  name: string | null;
  addedAt: number;
}

const SUBS_KEY = 'push:subscriptions';
const VAPID_KEY = 'push:vapid';

export class Push {
  private store: DocStore;
  readonly publicKey: string;

  constructor(store: DocStore) {
    this.store = store;
    let keys = this.read<{ publicKey: string; privateKey: string }>(VAPID_KEY);
    if (!keys) {
      keys = webpush.generateVAPIDKeys();
      store.setMeta(VAPID_KEY, JSON.stringify(keys));
    }
    this.publicKey = keys.publicKey;
    // Push services want a contact address for the sender. Set VAPID_SUBJECT to your own mailto: or https: URL.
    webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? 'mailto:groceries@example.com', keys.publicKey, keys.privateKey);
  }

  private read<T>(key: string): T | undefined {
    const raw = this.store.getMeta(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  }

  private subs(): Subscription[] {
    return this.read<Subscription[]>(SUBS_KEY) ?? [];
  }

  private save(subs: Subscription[]) {
    this.store.setMeta(SUBS_KEY, JSON.stringify(subs));
  }

  devices(): { device: string; name: string | null }[] {
    return this.subs().map(({ device, name }) => ({ device, name }));
  }

  subscribe(sub: PushSubscription, device: string, name: string | null) {
    if (!sub?.endpoint || !sub.keys?.p256dh || !sub.keys?.auth) throw new Error('Invalid subscription');
    const others = this.subs().filter((s) => s.sub.endpoint !== sub.endpoint && s.device !== device);
    this.save([...others, { sub, device, name, addedAt: Date.now() }]);
  }

  unsubscribe(device: string) {
    this.save(this.subs().filter((s) => s.device !== device));
  }

  /** Sends to every subscribed phone except `exceptDevice`. Drops subscriptions the push service says are gone. */
  async notify(message: { title: string; body: string }, exceptDevice?: string) {
    const subs = this.subs();
    const targets = subs.filter((s) => s.device !== exceptDevice);
    const gone = new Set<string>();
    const errors: string[] = [];
    let sent = 0;
    await Promise.all(
      targets.map(async (s) => {
        try {
          await webpush.sendNotification(s.sub, JSON.stringify(message), { TTL: 12 * 60 * 60, urgency: 'normal' });
          sent += 1;
        } catch (err) {
          const status = (err as { statusCode?: number }).statusCode;
          if (status === 404 || status === 410) gone.add(s.sub.endpoint);
          else errors.push(`${s.name ?? s.device.slice(0, 6)}: ${status ?? (err as Error).message}`);
        }
      }),
    );
    if (gone.size) this.save(subs.filter((s) => !gone.has(s.sub.endpoint)));
    return { sent, removed: gone.size, errors };
  }
}
