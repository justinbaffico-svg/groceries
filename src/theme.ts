// Per-device appearance: Light, Dark, or Auto (follow the system). The choice
// lands on <html data-theme="light|dark">, which styles.css keys its dark
// tokens off. index.html sets it once before first paint so there's no flash;
// this module keeps it current after that.

import { useSyncExternalStore } from 'react';

export type ThemePref = 'light' | 'dark' | 'auto';

const KEY = 'theme';
const DARK_QUERY = '(prefers-color-scheme: dark)';
// The status-bar / title-bar color: each theme's surface token.
const BAR_COLOR = { light: '#f7f1e6', dark: '#1e1923' };

const listeners = new Set<() => void>();
let pref: ThemePref = read();

function read(): ThemePref {
  try {
    const saved = localStorage.getItem(KEY);
    return saved === 'light' || saved === 'dark' ? saved : 'auto';
  } catch {
    return 'auto';
  }
}

function apply() {
  const resolved = pref === 'auto' ? (matchMedia(DARK_QUERY).matches ? 'dark' : 'light') : pref;
  document.documentElement.dataset.theme = resolved;
  for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
    meta.content = BAR_COLOR[resolved];
  }
}

export function initTheme() {
  apply();
  matchMedia(DARK_QUERY).addEventListener('change', () => pref === 'auto' && apply());
  // A backgrounded home-screen app can miss that event when the phone switches at sunset.
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && pref === 'auto' && apply());
}

export function setTheme(next: ThemePref) {
  pref = next;
  try {
    if (next === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, next);
  } catch {
    // Not critical; the choice just won't be remembered.
  }
  apply();
  listeners.forEach((fn) => fn());
}

export function useTheme(): ThemePref {
  return useSyncExternalStore(
    (fn) => (listeners.add(fn), () => listeners.delete(fn)),
    () => pref,
  );
}
