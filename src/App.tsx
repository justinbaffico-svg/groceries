import { useEffect, useRef, useState, useSyncExternalStore, type PointerEvent, type RefObject } from 'react';
import { getMeta, getVersion, hasData, isSaving, pendingCount, resetLocal, setMe, subscribe } from './lib/db.ts';
import { DEMO, REPO_URL } from './demo.ts';
import { remainingCount, useData } from './lib/data.ts';
import { getSyncStatus, signIn, subscribeSync, syncNow } from './lib/sync.ts';
import { useMedia, usePanes, useStoreMode, useWakeLock, type Panes } from './layout.ts';
import { AddBar } from './components/AddBar.tsx';
import { ListView } from './components/ListView.tsx';
import { ManageView } from './components/ManageView.tsx';
import { MealSheets } from './components/MealSheets.tsx';
import { MealsView } from './components/MealsView.tsx';
import { BellIcon, MenuIcon, PanelIcon } from './components/Icons.tsx';
import { NotificationSettingsSheet, NotifySheet } from './components/NotifySheets.tsx';
import { Sheet } from './components/Sheet.tsx';
import { Toast } from './components/Toast.tsx';
import { applyUpdate, onUpdateReady } from './sw-register.ts';
import { setTheme, useTheme, type ThemePref } from './theme.ts';

const STORE_KEY = 'activeStore';
const STALE_AFTER = 6 * 60 * 60 * 1000;

type View = 'list' | 'aisles' | 'meals';

function useView(): [View, (v: View) => void] {
  const read = (): View => (location.hash === '#aisles' ? 'aisles' : location.hash === '#meals' ? 'meals' : 'list');
  const [view, setView] = useState<View>(read);
  useEffect(() => {
    const onHash = () => setView(read());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return [view, (v) => (location.hash = v === 'list' ? '' : `#${v}`)];
}

/** Publishes the sticky header's height so aisle names can pin just below it. */
function useHeaderHeight(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => document.documentElement.style.setProperty('--header-h', `${el.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
    };
  });
}

export function App() {
  useSyncExternalStore(subscribe, getVersion);
  const sync = useSyncExternalStore(subscribeSync, getSyncStatus);
  const [updateReady, setUpdateReady] = useState(false);
  useEffect(() => onUpdateReady(() => setUpdateReady(true)), []);

  if (!hasData()) {
    return (
      <div className="loading">
        <div>
          <p>
            <strong>Getting your list…</strong>
          </p>
          <p>{sync.status === 'offline' ? 'Can’t reach the server. Connect to the internet, then try again.' : ''}</p>
          {sync.status === 'auth' && <SignInBanner />}
          {sync.status !== 'syncing' && sync.status !== 'auth' && (
            <button className="finish" onClick={() => void syncNow()}>
              Try again
            </button>
          )}
        </div>
      </div>
    );
  }
  return <Main updateReady={updateReady} />;
}

function Main({ updateReady }: { updateReady: boolean }) {
  const data = useData();
  const sync = useSyncExternalStore(subscribeSync, getSyncStatus);
  const wide = useMedia('(min-width: 1000px)');
  const [view, setView] = useView();
  const [storeMode, storeModeAuto, setStoreMode] = useStoreMode();
  const [panes, setPanes] = usePanes();
  const [sheet, setSheet] = useState<'menu' | 'notify' | 'notifications' | null>(null);
  const [storePref, setStorePref] = useState(() => {
    try {
      return localStorage.getItem(STORE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [dragWidth, setDragWidth] = useState<number | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  useHeaderHeight(headerRef);

  const listVisible = wide ? !panes.listHidden : view === 'list';
  useWakeLock(storeMode && listVisible);

  const meta = getMeta();
  const storeId = data.storeById.has(storePref) ? storePref : (data.stores[0]?.id ?? '');
  const setStoreId = (id: string) => {
    setStorePref(id);
    try {
      localStorage.setItem(STORE_KEY, id);
    } catch {
      // Not critical; the app just opens on the first store next time.
    }
  };
  const lastSynced = meta.lastSyncedAt;
  const stale = sync.status !== 'idle' && sync.status !== 'syncing' && (!lastSynced || Date.now() - lastSynced > STALE_AFTER);

  const listPane = (
    <div className="pane-main" style={wide && !panes.sideHidden ? { width: dragWidth ?? panes.listWidth } : undefined}>
      <header className="header" ref={headerRef}>
        <div className="header-row">
          <h1>This week</h1>
          <SyncPill />
          {wide && (
            <>
              {!DEMO && <button className="icon-btn" aria-label="Tell the phones the list is ready" title="Tell the phones the list is ready" onClick={() => setSheet('notify')}>
                <BellIcon />
              </button>}
              <button
                className="icon-btn"
                aria-label={panes.sideHidden ? 'Show meals and aisles' : 'Focus on the list'}
                title={panes.sideHidden ? 'Show meals and aisles' : 'Focus on the list'}
                onClick={() => setPanes({ sideHidden: !panes.sideHidden })}
              >
                <PanelIcon side="right" open={!panes.sideHidden} />
              </button>
            </>
          )}
          <button className="icon-btn" aria-label="Menu" onClick={() => setSheet('menu')}>
            <MenuIcon />
          </button>
        </div>
        <nav className="tabs" aria-label="Stores">
          {data.stores.map((s) => (
            <button key={s.id} className={`tab ${s.id === storeId ? 'active' : ''}`} onClick={() => setStoreId(s.id)} aria-current={s.id === storeId}>
              {s.name}
              <span className="count">{remainingCount(data, s.id)}</span>
            </button>
          ))}
        </nav>
      </header>
      {updateReady && (
        <div className="banner">
          <span className="grow">A new version of the app is ready.</span>
          <button onClick={applyUpdate}>Reload</button>
        </div>
      )}
      {DEMO && <DemoBanner />}
      {stale && (
        <div className="banner">
          <span className="grow">
            {lastSynced ? `Last synced ${formatWhen(lastSynced)}.` : 'Not synced yet.'} The list may be out of date until the server is reachable.
          </span>
        </div>
      )}
      <ListView storeId={storeId} storeMode={storeMode} />
      {wide && <AddBar storeId={storeId} docked />}
    </div>
  );

  let body;
  if (wide) {
    body = (
      <div className={`app wide ${panes.sideHidden ? 'side-hidden' : ''} ${panes.listHidden ? 'list-hidden' : ''}`}>
        {panes.listHidden ? (
          <button className="rail" onClick={() => setPanes({ listHidden: false })} title="Show the list">
            <PanelIcon side="left" open={false} />
            <span>This week</span>
          </button>
        ) : (
          listPane
        )}
        {!panes.listHidden && !panes.sideHidden && (
          <Divider width={panes.listWidth} onDrag={setDragWidth} onChange={(listWidth) => setPanes({ listWidth })} />
        )}
        {panes.sideHidden ? (
          <button className="rail" onClick={() => setPanes({ sideHidden: false })} title="Show meals and aisles">
            <PanelIcon side="right" open={false} />
            <span>Meals and aisles</span>
          </button>
        ) : (
          <SidePane panes={panes} setPanes={setPanes} storeId={storeId} setStoreId={setStoreId} />
        )}
      </div>
    );
  } else if (view !== 'list') {
    body = (
      <div className="app">
        <header className="header" ref={headerRef}>
          <div className="header-row">
            <h1>{view === 'meals' ? 'Meals' : 'Aisles and items'}</h1>
            <button className="link-btn" style={{ fontSize: 17 }} onClick={() => setView('list')}>
              Done
            </button>
          </div>
        </header>
        {view === 'meals' ? <MealsView /> : <ManageView storeId={storeId} onStoreChange={setStoreId} expandAll={false} />}
      </div>
    );
  } else {
    body = <div className="app">{listPane}</div>;
  }

  return (
    <>
      {sync.status === 'auth' && <SignInBanner />}
      {body}
      {!wide && view === 'list' && <AddBar storeId={storeId} docked={false} />}
      <MealSheets />
      <Toast />

      {sheet === 'menu' && (
        <Sheet title="Menu" onClose={() => setSheet(null)}>
          {!wide && (
            <>
              <button className="sheet-btn" onClick={() => (setSheet(null), setView('meals'))}>
                <span className="grow">Meals</span>
              </button>
              <button className="sheet-btn" onClick={() => (setSheet(null), setView('aisles'))}>
                <span className="grow">Aisles and items</span>
              </button>
            </>
          )}
          <button className="sheet-btn" onClick={() => setStoreMode(storeModeAuto ? !storeMode : null)}>
            <span className="grow">
              Store mode: {storeMode ? 'on' : 'off'}
              {storeModeAuto ? ' (automatic)' : ''}
              <div className="sub">Bigger rows, swipe to check off, aisle names stay pinned, screen stays on.</div>
            </span>
          </button>
          <ThemeRow />
          {DEMO && (
            <>
              <a className="sheet-btn" href={REPO_URL} target="_blank" rel="noopener">
                <span className="grow">
                  Get the code
                  <div className="sub">Host your own copy with sync and notifications</div>
                </span>
              </a>
              <button className="sheet-btn" onClick={() => confirm('Reset the demo list? Your changes in this browser will be erased.') && void resetLocal()}>
                <span className="grow">
                  Reset demo
                  <div className="sub">Start over with the sample list</div>
                </span>
              </button>
            </>
          )}
          {!DEMO && (<>
          <button className="sheet-btn" onClick={() => setSheet('notifications')}>
            <span className="grow">
              Notifications
              <div className="sub">Get told when the list is ready</div>
            </span>
          </button>
          <button className="sheet-btn" onClick={() => setSheet('notify')}>
            <span className="grow">Tell the others the list is ready</span>
          </button>
          <button className="sheet-btn" onClick={() => void syncNow()}>
            <span className="grow">
              Sync now
              <div className="sub">
                {pendingCount() ? `${pendingCount()} changes waiting · ` : ''}
                {lastSynced ? `Last synced ${formatWhen(lastSynced)}` : 'Never synced'}
              </div>
            </span>
          </button>
          </>)}
          <button
            className="sheet-btn"
            onClick={() => {
              const name = prompt('Your name', meta.me ?? '');
              if (name !== null) setMe(name);
            }}
          >
            <span className="grow">
              Your name
              <div className="sub">{meta.me ?? 'Not set'}</div>
            </span>
          </button>
        </Sheet>
      )}
      {sheet === 'notify' && <NotifySheet onClose={() => setSheet(null)} />}
      {sheet === 'notifications' && <NotificationSettingsSheet onClose={() => setSheet(null)} />}

      {!meta.me && <NamePrompt />}
    </>
  );
}

const THEMES: { value: ThemePref; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'auto', label: 'Auto' },
];

function ThemeRow() {
  const theme = useTheme();
  return (
    <div className="sheet-row">
      <span className="grow">
        Appearance
        <div className="sub">{theme === 'auto' ? 'Follows this device' : 'Just on this device'}</div>
      </span>
      <div className="seg" role="group" aria-label="Appearance">
        {THEMES.map((t) => (
          <button key={t.value} className={theme === t.value ? 'on' : ''} aria-pressed={theme === t.value} onClick={() => setTheme(t.value)}>
            {t.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function SidePane(props: { panes: Panes; setPanes: (p: Partial<Panes>) => void; storeId: string; setStoreId: (id: string) => void }) {
  const { panes, setPanes } = props;
  return (
    <div className="pane-side">
      <div className="side-head">
        <div className="seg" role="tablist">
          <button role="tab" aria-selected={panes.sideTab === 'meals'} className={panes.sideTab === 'meals' ? 'on' : ''} onClick={() => setPanes({ sideTab: 'meals' })}>
            Meals
          </button>
          <button role="tab" aria-selected={panes.sideTab === 'aisles'} className={panes.sideTab === 'aisles' ? 'on' : ''} onClick={() => setPanes({ sideTab: 'aisles' })}>
            Aisles and items
          </button>
        </div>
        <span className="grow" />
        <button
          className="icon-btn"
          aria-label={panes.listHidden ? 'Show the list' : 'Focus on this panel'}
          title={panes.listHidden ? 'Show the list' : 'Focus on this panel'}
          onClick={() => setPanes({ listHidden: !panes.listHidden })}
        >
          <PanelIcon side="left" open={!panes.listHidden} />
        </button>
        <button className="icon-btn" aria-label="Hide this panel" title="Hide this panel" onClick={() => setPanes({ sideHidden: true })}>
          <PanelIcon side="right" open={false} />
        </button>
      </div>
      {panes.sideTab === 'meals' ? <MealsView /> : <ManageView storeId={props.storeId} onStoreChange={props.setStoreId} expandAll />}
    </div>
  );
}

/** The draggable bar between the list and the side panel. Double-click resets it. */
function Divider({ width, onDrag, onChange }: { width: number; onDrag: (w: number | null) => void; onChange: (w: number) => void }) {
  const [live, setLiveState] = useState<number | null>(null);
  const origin = useRef<{ x: number; w: number } | null>(null);
  const clamp = (w: number) => Math.round(Math.min(Math.max(w, 380), window.innerWidth - 380));
  const setLive = (w: number | null) => {
    setLiveState(w);
    onDrag(w);
  };

  return (
    <div
      className={`divider ${live !== null ? 'active' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label="Drag to resize"
      title="Drag to resize · double-click to reset"
      onPointerDown={(e: PointerEvent) => {
        origin.current = { x: e.clientX, w: width };
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        setLive(width);
      }}
      onPointerMove={(e: PointerEvent) => {
        if (origin.current) setLive(clamp(origin.current.w + e.clientX - origin.current.x));
      }}
      onPointerUp={() => {
        if (live !== null) onChange(live);
        origin.current = null;
        setLive(null);
      }}
      onDoubleClick={() => onChange(560)}
    >
      <span />
    </div>
  );
}

function SyncPill() {
  const sync = useSyncExternalStore(subscribeSync, getSyncStatus);
  useSyncExternalStore(subscribe, getVersion);
  const pending = pendingCount();
  // "waiting" promises the edit is stored on this phone, so say "saving" until it is.
  const queued = isSaving() ? 'saving' : `${pending} waiting`;
  const last = getMeta().lastSyncedAt;
  let label: string;
  let cls = 'pill';
  if (DEMO) {
    return (
      <span className={cls} title="Demo: changes are saved only in this browser">
        <span className="dot" />
        Demo
      </span>
    );
  }
  if (sync.status === 'auth') {
    label = pending ? `Sign in · ${queued}` : 'Sign in';
    cls += ' warn';
  } else if (sync.status === 'syncing') {
    label = 'Syncing';
    cls += ' busy';
  } else if (sync.status === 'offline' || sync.status === 'error') {
    label = pending ? `Offline · ${queued}` : 'Offline';
    cls += ' warn';
  } else if (pending) {
    label = isSaving() ? 'Saving' : queued;
    cls += ' warn';
  } else {
    label = last ? `Synced ${formatTime(last)}` : 'Synced';
  }
  return (
    <button className={cls} onClick={() => void (sync.status === 'auth' ? signIn() : syncNow())} title={sync.message || 'Sync now'}>
      <span className="dot" />
      {label}
    </button>
  );
}

const DEMO_NOTE_KEY = 'demoNoteHidden';

function DemoBanner() {
  const [hidden, setHidden] = useState(() => {
    try {
      return localStorage.getItem(DEMO_NOTE_KEY) === '1';
    } catch {
      return false;
    }
  });
  if (hidden) return null;
  const hide = () => {
    setHidden(true);
    try {
      localStorage.setItem(DEMO_NOTE_KEY, '1');
    } catch {
      // Not critical; the note shows again next time.
    }
  };
  return (
    <div className="banner" role="note">
      <span className="grow">
        Demo with a sample list. Your changes stay in this browser. <a href={REPO_URL} target="_blank" rel="noopener">Host your own</a> to share a list between phones.
      </span>
      <button onClick={hide}>Got it</button>
    </div>
  );
}

function SignInBanner() {
  return (
    <div className="banner" role="status">
      <span className="grow">Sign in to reconnect. Your changes are saved on this device.</span>
      <button onClick={() => void signIn()}>Sign in</button>
    </div>
  );
}

function NamePrompt() {
  const [name, setName] = useState('');
  return (
    <Sheet title="Who’s using this device?" hint="So you can see who checked what. You can change it later in the menu." onClose={() => {}}>
      <form className="sheet-form" onSubmit={(e) => (e.preventDefault(), name.trim() && setMe(name))}>
        <label className="field">
          Your name
          <input value={name} onChange={(e) => setName(e.target.value)} autoFocus autoComplete="given-name" />
        </label>
      </form>
      <div className="actions">
        <button className="btn primary" onClick={() => name.trim() && setMe(name)}>
          Save
        </button>
      </div>
    </Sheet>
  );
}

function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatWhen(ms: number): string {
  const d = new Date(ms);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return `at ${formatTime(ms)}`;
  return d.toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
}
