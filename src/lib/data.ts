// The app's read-side view: shared/view.ts built over this device's local
// copy, rebuilt only when the data changes.

import { useSyncExternalStore } from 'react';
import { buildData, type Data } from '../../shared/view.ts';
import { getVersion, rows, subscribe } from './db.ts';

export type { Data, EntryView, StoreList } from '../../shared/view.ts';
export { isGuessed, lastPlanned, remainingCount, sectionFor, storeList, whereLabel } from '../../shared/view.ts';

let cached: { version: number; data: Data } | null = null;

export function getData(): Data {
  const version = getVersion();
  if (cached?.version === version) return cached.data;
  const data = buildData(rows);
  cached = { version, data };
  return data;
}

export function useData(): Data {
  useSyncExternalStore(subscribe, getVersion);
  return getData();
}
