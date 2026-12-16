// Sending "list is ready", and turning notifications on for this phone.

import { useEffect, useState } from 'react';
import { disablePush, enablePush, notifyPhones, pushDevices, pushStatus, type PushStatus } from '../lib/push.ts';
import { getMeta } from '../lib/db.ts';
import { Sheet } from './Sheet.tsx';
import { showToast } from './Toast.tsx';

const DEFAULT_MESSAGE = 'This week’s list is ready. Open Groceries before you leave so it syncs.';

export function NotifySheet({ onClose }: { onClose: () => void }) {
  const [message, setMessage] = useState(DEFAULT_MESSAGE);
  const [devices, setDevices] = useState<{ device: string; name: string | null }[] | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    pushDevices()
      .then((list) => setDevices(list.filter((d) => d.device !== getMeta().device)))
      .catch(() => setDevices([]));
  }, []);

  const send = async () => {
    setSending(true);
    try {
      const result = await notifyPhones(message.trim() || DEFAULT_MESSAGE);
      showToast(result.sent ? `Sent to ${result.sent} phone${result.sent === 1 ? '' : 's'}` : 'No phones got it. Turn on notifications on each phone first.');
      onClose();
    } catch (err) {
      showToast((err as Error).message || 'Couldn’t reach the server to send it.');
      setSending(false);
    }
  };

  const who = devices?.map((d) => d.name ?? 'a phone').join(', ');
  return (
    <Sheet
      title="Tell the phones the list is ready"
      hint={devices === null ? 'Checking which phones have notifications on…' : devices.length ? `Goes to: ${who}.` : 'No phones have notifications turned on yet. On each phone, open the menu and choose Notifications.'}
      onClose={onClose}
    >
      <div className="sheet-form">
        <label className="field">
          Message
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={3} />
        </label>
      </div>
      <div className="actions">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={send} disabled={sending || devices?.length === 0}>
          {sending ? 'Sending…' : 'Send'}
        </button>
      </div>
    </Sheet>
  );
}

const STATUS_TEXT: Record<PushStatus, string> = {
  unsupported: 'This browser can’t show notifications from the app.',
  'needs-install': 'On iPhone, notifications only work in the home-screen app. In Safari, tap Share, then Add to Home Screen, and open it from there.',
  denied: 'Notifications are blocked for Groceries. Turn them on in Settings › Notifications › Groceries.',
  off: 'Get a notification when the list is ready, so you remember to open the app before you go.',
  on: 'Notifications are on for this device.',
};

export function NotificationSettingsSheet({ onClose }: { onClose: () => void }) {
  const [status, setStatus] = useState<PushStatus | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    pushStatus().then(setStatus, () => setStatus('unsupported'));
  }, []);

  const toggle = async () => {
    setBusy(true);
    try {
      if (status === 'on') {
        await disablePush();
        showToast('Notifications turned off');
      } else {
        await enablePush();
        showToast('Notifications turned on');
      }
      setStatus(await pushStatus());
    } catch (err) {
      showToast((err as Error).message || 'Couldn’t change notifications');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="Notifications" hint={status ? STATUS_TEXT[status] : 'Checking…'} onClose={onClose}>
      {(status === 'off' || status === 'on') && (
        <div className="actions">
          <button className="btn" onClick={onClose}>Close</button>
          <button className={`btn ${status === 'off' ? 'primary' : ''}`} onClick={toggle} disabled={busy}>
            {status === 'on' ? 'Turn off' : 'Turn on'}
          </button>
        </div>
      )}
    </Sheet>
  );
}
