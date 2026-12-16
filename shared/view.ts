// Read-side view of the data: live (non-deleted) records, sorted and indexed
// the way the screens and server migrations need them. Works on any
// source of rows (the phone's local copy or the server's database).

import type { Entry, Item, Location, Meal, PlannedMeal, Section, Store, Trip } from './model.ts';
import { locationId } from './model.ts';
import type { Collection } from './sync.ts';

export type RowsFn = <T>(c: Collection) => T[];

export interface Data {
  stores: Store[];
  storeById: Map<string, Store>;
  sectionsByStore: Map<string, Section[]>;
  sectionById: Map<string, Section>;
  items: Item[];
  itemById: Map<string, Item>;
  locations: Map<string, Location>;
  trip: Trip | null;
  /** Newest first. */
  trips: Trip[];
  /** Entries on the current trip. */
  entries: Entry[];
  /** Every live entry on every trip, for history and usuals. */
  allEntries: Entry[];
  /** Meals shown at the top of the list this week. */
  plannedMeals: PlannedMeal[];
  /** Every planned meal ever, for history and rotation. */
  allPlannedMeals: PlannedMeal[];
  /** Library meals (dinners and staples), most planned first. */
  meals: Meal[];
  mealById: Map<string, Meal>;
}

const alive = <T extends { deleted?: boolean }>(list: T[]) => list.filter((x) => !x.deleted);
const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

export function buildData(rows: RowsFn): Data {
  const stores = alive(rows<Store>('stores')).sort((a, b) => a.sort - b.sort || byName(a, b));
  const storeById = new Map(stores.map((s) => [s.id, s]));

  const sections = alive(rows<Section>('sections')).filter((s) => storeById.has(s.storeId));
  sections.sort((a, b) => a.sort - b.sort || byName(a, b));
  const sectionsByStore = new Map<string, Section[]>(stores.map((s) => [s.id, []]));
  for (const section of sections) sectionsByStore.get(section.storeId)!.push(section);
  const sectionById = new Map(sections.map((s) => [s.id, s]));

  const items = alive(rows<Item>('items')).sort(byName);
  const itemById = new Map(items.map((i) => [i.id, i]));
  const locations = new Map(rows<Location>('locations').map((l) => [l.id, l]));

  const trips = rows<Trip>('trips').sort((a, b) => b.startedAt - a.startedAt);
  const trip = trips.find((t) => !t.finishedAt) ?? null;

  const allEntries = alive(rows<Entry>('entries')).filter((e) => itemById.has(e.itemId));
  allEntries.sort((a, b) => a.addedAt - b.addedAt);
  const entries = trip ? allEntries.filter((e) => e.tripId === trip.id) : [];

  const allPlannedMeals = alive(rows<PlannedMeal>('plannedMeals')).sort((a, b) => a.addedAt - b.addedAt);
  const since = trip?.startedAt ?? 0;
  const plannedMeals = allPlannedMeals.filter((m) => !m.clearedAt && (!m.doneAt || m.doneAt >= since));

  const meals = alive(rows<Meal>('meals')).sort(
    (a, b) => (b.timesPlanned ?? 0) - (a.timesPlanned ?? 0) || byName(a, b),
  );
  const mealById = new Map(meals.map((m) => [m.id, m]));

  return {
    stores,
    storeById,
    sectionsByStore,
    sectionById,
    items,
    itemById,
    locations,
    trip,
    trips,
    entries,
    allEntries,
    plannedMeals,
    allPlannedMeals,
    meals,
    mealById,
  };
}

/** Builds Data from a flat list of documents (used by the server). */
export function rowsFromDocs(docs: { c: Collection; id: string; data: Record<string, unknown> }[]): RowsFn {
  const byCollection = new Map<Collection, unknown[]>();
  for (const doc of docs) {
    const list = byCollection.get(doc.c) ?? [];
    list.push({ id: doc.id, ...doc.data });
    byCollection.set(doc.c, list);
  }
  return <T,>(c: Collection) => (byCollection.get(c) ?? []) as T[];
}

/** The section an item lives in at a store, if it has a valid one. */
export function sectionFor(data: Data, itemId: string, storeId: string): Section | undefined {
  const sections = data.sectionsByStore.get(storeId) ?? [];
  if (sections.length === 1) return sections[0];
  const loc = data.locations.get(locationId(itemId, storeId));
  const section = loc ? data.sectionById.get(loc.sectionId) : undefined;
  return section?.storeId === storeId ? section : undefined;
}

/** True when the item's aisle at this store was guessed rather than set by you. */
export function isGuessed(data: Data, itemId: string, storeId: string): boolean {
  if ((data.sectionsByStore.get(storeId)?.length ?? 0) <= 1) return false;
  return !!data.locations.get(locationId(itemId, storeId))?.guessed;
}

/** "Dairy / Lunch Meat" for multi-aisle stores, otherwise the store name. */
export function whereLabel(data: Data, itemId: string, storeId: string): string {
  const store = data.storeById.get(storeId);
  if ((data.sectionsByStore.get(storeId)?.length ?? 0) <= 1) return store?.name ?? '';
  return sectionFor(data, itemId, storeId)?.name ?? `${store?.name ?? ''}, no aisle yet`;
}

export interface EntryView {
  entry: Entry;
  item: Item;
  section?: Section;
}

export interface StoreList {
  /** Unchecked entries grouped by section, in walking order. Empty sections omitted. */
  groups: { section: Section; entries: EntryView[] }[];
  /** Unchecked entries with no known aisle at this store. */
  unplaced: EntryView[];
  /** Checked entries, most recent first. */
  checked: EntryView[];
}

export function storeList(data: Data, storeId: string): StoreList {
  const groups = new Map<string, EntryView[]>();
  const unplaced: EntryView[] = [];
  const checked: EntryView[] = [];
  for (const entry of data.entries) {
    if (entry.storeId !== storeId) continue;
    const item = data.itemById.get(entry.itemId)!;
    const section = sectionFor(data, item.id, storeId);
    const view = { entry, item, section };
    if (entry.checkedAt) checked.push(view);
    else if (!section) unplaced.push(view);
    else {
      const list = groups.get(section.id) ?? [];
      list.push(view);
      groups.set(section.id, list);
    }
  }
  checked.sort((a, b) => (b.entry.checkedAt ?? 0) - (a.entry.checkedAt ?? 0));
  const ordered = (data.sectionsByStore.get(storeId) ?? [])
    .filter((s) => groups.has(s.id))
    .map((section) => ({ section, entries: groups.get(section.id)! }));
  return { groups: ordered, unplaced, checked };
}

export function remainingCount(data: Data, storeId: string): number {
  return data.entries.filter((e) => e.storeId === storeId && !e.checkedAt).length;
}

/** When a library meal was last on a weekly plan (ms), if ever. */
export function lastPlanned(data: Data, mealId: string): number | undefined {
  let last: number | undefined;
  for (const pm of data.allPlannedMeals) {
    if (pm.mealId === mealId) last = Math.max(last ?? 0, pm.doneAt ?? pm.addedAt);
  }
  return last;
}
