// Per-device layout preferences: store mode (bigger rows, swipes, screen kept
// awake, aisle names pinned while scrolling) and the laptop's pane sizes.

import { useEffect, useState } from 'react';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Not critical; the preference just won't be remembered.
  }
}

export function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const mql = matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, [query]);
  return matches;
}

const PHONE_QUERY = '(pointer: coarse) and (max-width: 820px)';

/** Store mode: on by default on phones, with a per-device override. */
export function useStoreMode(): [on: boolean, auto: boolean, set: (value: boolean | null) => void] {
  const phone = useMedia(PHONE_QUERY);
  const [override, setOverride] = useState(() => read('storeMode'));
  const set = (value: boolean | null) => {
    const next = value === null ? null : value ? 'on' : 'off';
    write('storeMode', next);
    setOverride(next);
  };
  return [override ? override === 'on' : phone, override === null, set];
}

/** Keeps the screen from dimming while `active` and the app is in front. */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    let cancelled = false;
    const acquire = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        lock = await navigator.wakeLock.request('screen');
        if (cancelled) void lock.release();
      } catch {
        // Not allowed right now (e.g. low battery); the screen just dims as usual.
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => {});
    };
  }, [active]);
}

export interface Panes {
  listWidth: number;
  listHidden: boolean;
  sideHidden: boolean;
  sideTab: 'meals' | 'aisles';
}

const DEFAULT_PANES: Panes = { listWidth: 560, listHidden: false, sideHidden: false, sideTab: 'meals' };

export function usePanes(): [Panes, (patch: Partial<Panes>) => void] {
  const [panes, setPanes] = useState<Panes>(() => {
    try {
      return { ...DEFAULT_PANES, ...JSON.parse(read('panes') ?? '{}') };
    } catch {
      return DEFAULT_PANES;
    }
  });
  const update = (patch: Partial<Panes>) =>
    setPanes((prev) => {
      const next = { ...prev, ...patch };
      // Never hide both.
      if (next.listHidden && next.sideHidden) next[patch.listHidden ? 'sideHidden' : 'listHidden'] = false;
      write('panes', JSON.stringify(next));
      return next;
    });
  return [panes, update];
}
