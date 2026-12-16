// Everything you can do to the data, as pure functions: each takes the
// current view of the data and returns the field-level changes to make.
// The app commits them to the phone's local copy; server migrations reuse
// the same rules when updating existing data.

import type { Entry, Ingredient, Item, Meal, PlannedMeal, Section } from './model.ts';
import { locationId } from './model.ts';
import type { Change, Fields } from './sync.ts';
import { guessSection } from './guess.ts';
import { findExact, normalize } from './text.ts';
import type { Data } from './view.ts';

export interface Ctx {
  now: () => number;
  newId: () => string;
  /** The device user's display name, if known. */
  me: string | null;
}

export type AddResult = 'added' | 'already-on-list' | 'back-on-list';

function currentTrip(data: Data, ctx: Ctx, changes: Change[]): string {
  if (data.trip) return data.trip.id;
  const id = ctx.newId();
  changes.push(['trips', id, { id, startedAt: ctx.now(), finishedAt: null }]);
  return id;
}

interface AddOpts {
  qty?: string;
  note?: string;
  storeId?: string;
  /** Library meal this is being added for. */
  mealId?: string;
}

function entryChanges(data: Data, ctx: Ctx, tripId: string, item: Item, opts: AddOpts, changes: Change[]): AddResult {
  const existing = data.entries.find((e) => e.itemId === item.id);
  if (existing) {
    const fields: Fields = {};
    if (opts.qty) fields.qty = opts.qty;
    if (opts.note) fields.note = opts.note;
    if (opts.mealId && !(existing.mealIds ?? []).includes(opts.mealId)) {
      fields.mealIds = [...(existing.mealIds ?? []), opts.mealId];
    }
    let result: AddResult = 'already-on-list';
    if (existing.checkedAt) {
      fields.checkedAt = null;
      fields.checkedBy = null;
      result = 'back-on-list';
    }
    if (Object.keys(fields).length) changes.push(['entries', existing.id, fields]);
    return result;
  }
  const id = ctx.newId();
  changes.push([
    'entries',
    id,
    {
      id,
      tripId,
      itemId: item.id,
      storeId: opts.storeId ?? item.storeId,
      qty: opts.qty ?? '',
      note: opts.note ?? '',
      mealIds: opts.mealId ? [opts.mealId] : [],
      addedAt: ctx.now(),
      addedBy: ctx.me,
      checkedAt: null,
      checkedBy: null,
      deleted: false,
    },
  ]);
  return 'added';
}

/** Puts an item on this trip's list (or brings back a checked one). */
export function addToList(data: Data, ctx: Ctx, itemId: string, opts: AddOpts = {}) {
  const item = data.itemById.get(itemId);
  if (!item) throw new Error('Unknown item');
  const changes: Change[] = [];
  const tripId = currentTrip(data, ctx, changes);
  const result = entryChanges(data, ctx, tripId, item, opts, changes);
  return { changes, result };
}

/** Adds a brand-new item to the catalog, remembering its aisle. */
export function createItem(data: Data, ctx: Ctx, name: string, storeId: string, sectionId: string | null, guessed = false) {
  const id = ctx.newId();
  const item: Item = { id, name: name.trim(), storeId };
  const changes: Change[] = [['items', id, { ...item, deleted: false }]];
  if (sectionId) {
    const locId = locationId(id, storeId);
    changes.push(['locations', locId, { id: locId, itemId: id, storeId, sectionId, guessed }]);
  }
  return { changes, item };
}

/** Finds a catalog item for a name: exact match, or the only item that starts with it. */
export function matchItem(data: Data, name: string): Item | undefined {
  const exact = findExact(name, data.items);
  if (exact) return exact;
  const n = normalize(name);
  if (n.length < 3) return undefined;
  const starts = data.items.filter((i) => normalize(i.name).startsWith(n));
  return starts.length === 1 ? starts[0] : undefined;
}

export interface AddByNameInput extends AddOpts {
  name: string;
  /** Put a new item in this aisle instead of guessing. */
  sectionId?: string;
}

/**
 * Adds an item by name: uses the catalog item if there is one, otherwise
 * creates it with a best-guess aisle (marked as a guess so you can confirm).
 */
export function addByName(data: Data, ctx: Ctx, input: AddByNameInput) {
  const changes: Change[] = [];
  let item = matchItem(data, input.name);
  let created = false;
  let guessed = false;
  if (!item) {
    const storeId = input.storeId ?? data.stores[0]?.id;
    if (!storeId) throw new Error('No stores set up');
    const sections = data.sectionsByStore.get(storeId) ?? [];
    let sectionId = input.sectionId ?? null;
    if (!sectionId) {
      sectionId = guessSection(input.name, storeId, sections, data.items, data.locations);
      guessed = sections.length > 1 && !!sectionId;
    }
    const made = createItem(data, ctx, capitalizeFirst(input.name), storeId, sectionId, guessed);
    changes.push(...made.changes);
    item = made.item;
    created = true;
  } else if (input.sectionId) {
    const storeId = input.storeId ?? item.storeId;
    changes.push(...setItemSection(item.id, storeId, input.sectionId).changes);
  }
  const tripId = currentTrip(data, ctx, changes);
  const result = entryChanges(data, ctx, tripId, item, { ...input, storeId: input.storeId }, changes);
  return { changes, item, created, guessed, result };
}

function capitalizeFirst(s: string): string {
  const t = s.trim();
  return t.charAt(0).toUpperCase() + t.slice(1);
}

export function setChecked(ctx: Ctx, entry: Entry, checked: boolean) {
  const changes: Change[] = [['entries', entry.id, { checkedAt: checked ? ctx.now() : null, checkedBy: checked ? ctx.me : null }]];
  return { changes };
}

export function updateEntry(entry: Entry, fields: { qty?: string; note?: string }) {
  return { changes: [['entries', entry.id, fields]] as Change[] };
}

export function removeEntry(entry: Entry) {
  return {
    changes: [['entries', entry.id, { deleted: true }]] as Change[],
    undo: [['entries', entry.id, { deleted: false }]] as Change[],
  };
}

/** Remembers that an item lives in this section of a store, from now on. */
export function setItemSection(itemId: string, storeId: string, sectionId: string) {
  const id = locationId(itemId, storeId);
  return { changes: [['locations', id, { id, itemId, storeId, sectionId, guessed: false }]] as Change[] };
}

/** Buy this entry somewhere else; `always` also changes the item's usual store. */
export function moveEntryToStore(data: Data, entry: Entry, storeId: string, always: boolean) {
  const item = data.itemById.get(entry.itemId);
  const changes: Change[] = [['entries', entry.id, { storeId }]];
  if (always) changes.push(['items', entry.itemId, { storeId }]);
  const undo: Change[] = [['entries', entry.id, { storeId: entry.storeId }]];
  if (always && item) undo.push(['items', item.id, { storeId: item.storeId }]);
  return { changes, undo };
}

export function setItemStore(item: Item, storeId: string) {
  return { changes: [['items', item.id, { storeId }]] as Change[] };
}

export function renameItem(item: Item, name: string) {
  const trimmed = name.trim();
  return { changes: (trimmed && trimmed !== item.name ? [['items', item.id, { name: trimmed }]] : []) as Change[] };
}

export function deleteItem(data: Data, item: Item) {
  const changes: Change[] = [['items', item.id, { deleted: true }]];
  for (const entry of data.entries) {
    if (entry.itemId === item.id) changes.push(['entries', entry.id, { deleted: true }]);
  }
  return { changes };
}

/**
 * Ends the trip: checked items stay with it as history, and anything not
 * bought carries over to a fresh trip.
 */
export function finishTrip(data: Data, ctx: Ctx) {
  const now = ctx.now();
  const changes: Change[] = [];
  for (const trip of data.trips) {
    if (!trip.finishedAt) changes.push(['trips', trip.id, { finishedAt: now }]);
  }
  const id = ctx.newId();
  changes.push(['trips', id, { id, startedAt: now + 1, finishedAt: null }]);
  for (const entry of data.entries) {
    if (!entry.checkedAt) changes.push(['entries', entry.id, { tripId: id }]);
  }
  return { changes };
}

// Meals.

export function findMeal(data: Data, name: string): Meal | undefined {
  const n = normalize(name);
  return data.meals.find((m) => normalize(m.name) === n);
}

export interface MealInput {
  id?: string;
  name: string;
  ingredients?: Ingredient[];
  link?: string;
  kind?: 'meal' | 'staples';
}

/** Creates or updates a library meal. */
export function saveMeal(data: Data, ctx: Ctx, input: MealInput) {
  const existing = input.id ? data.mealById.get(input.id) : findMeal(data, input.name);
  const id = existing?.id ?? ctx.newId();
  const fields: Fields = { name: input.name.trim() };
  if (input.ingredients) fields.ingredients = dedupeIngredients(input.ingredients);
  if (input.link !== undefined) fields.link = input.link.trim();
  if (input.kind) fields.kind = input.kind;
  if (!existing) Object.assign(fields, { id, timesPlanned: 0, kind: input.kind ?? 'meal', deleted: false });
  return { changes: [['meals', id, fields]] as Change[], mealId: id };
}

function dedupeIngredients(list: Ingredient[]): Ingredient[] {
  const seen = new Set<string>();
  return list.filter((i) => (seen.has(i.itemId) ? false : (seen.add(i.itemId), true)));
}

export function deleteMeal(meal: Meal) {
  return { changes: [['meals', meal.id, { deleted: true }]] as Change[] };
}

/** Puts a meal on this week's plan (creating it in the library if it's new). */
export function planMeal(data: Data, ctx: Ctx, nameOrId: { mealId?: string; name?: string }) {
  const changes: Change[] = [];
  let meal = nameOrId.mealId ? data.mealById.get(nameOrId.mealId) : findMeal(data, nameOrId.name ?? '');
  if (!meal) {
    const name = (nameOrId.name ?? '').trim();
    if (!name) throw new Error('Meal needs a name');
    const made = saveMeal(data, ctx, { name });
    changes.push(...made.changes);
    meal = { id: made.mealId, name, timesPlanned: 0 };
  }
  changes.push(['meals', meal.id, { timesPlanned: (meal.timesPlanned ?? 0) + 1 }]);
  const id = ctx.newId();
  changes.push([
    'plannedMeals',
    id,
    { id, name: meal.name, mealId: meal.id, addedAt: ctx.now(), doneAt: null, clearedAt: null, deleted: false },
  ]);
  return { changes, mealId: meal.id, plannedMealId: id };
}

/** Adds the picked ingredients of a meal to this week's list, tagged with the meal. */
export function addIngredients(data: Data, ctx: Ctx, mealId: string | undefined, picks: Ingredient[]) {
  const changes: Change[] = [];
  const tripId = currentTrip(data, ctx, changes);
  let added = 0;
  let already = 0;
  for (const pick of dedupeIngredients(picks)) {
    const item = data.itemById.get(pick.itemId);
    if (!item) continue;
    const result = entryChanges(data, ctx, tripId, item, { qty: pick.qty, note: pick.note, mealId }, changes);
    if (result === 'already-on-list') already += 1;
    else added += 1;
  }
  return { changes, added, already };
}

export function toggleMeal(ctx: Ctx, meal: PlannedMeal) {
  return { changes: [['plannedMeals', meal.id, { doneAt: meal.doneAt ? null : ctx.now() }]] as Change[] };
}

/** Unchecked list items that were added only for this meal. */
export function itemsOnlyFor(data: Data, mealId: string): Entry[] {
  return data.entries.filter((e) => !e.checkedAt && (e.mealIds ?? []).length === 1 && e.mealIds![0] === mealId);
}

/** Takes a meal off this week; optionally also the items that were only for it. */
export function removePlannedMeal(data: Data, meal: PlannedMeal, removeItems: boolean) {
  const changes: Change[] = [['plannedMeals', meal.id, { deleted: true }]];
  if (meal.mealId) {
    for (const entry of data.entries) {
      const ids = entry.mealIds ?? [];
      if (!ids.includes(meal.mealId) || entry.checkedAt) continue;
      if (removeItems && ids.length === 1) changes.push(['entries', entry.id, { deleted: true }]);
      else changes.push(['entries', entry.id, { mealIds: ids.filter((id) => id !== meal.mealId) }]);
    }
  }
  return { changes };
}

export function clearMadeMeals(data: Data, ctx: Ctx) {
  const now = ctx.now();
  return {
    changes: data.plannedMeals.filter((m) => m.doneAt).map((m) => ['plannedMeals', m.id, { clearedAt: now }]) as Change[],
  };
}

// Stores and aisles.

export function addSection(data: Data, ctx: Ctx, storeId: string, name: string) {
  const sections = data.sectionsByStore.get(storeId) ?? [];
  const id = ctx.newId();
  const sort = sections.length ? Math.max(...sections.map((s) => s.sort)) + 1 : 0;
  return { changes: [['sections', id, { id, storeId, name: name.trim(), sort, deleted: false }]] as Change[] };
}

export function renameSection(section: Section, name: string) {
  const trimmed = name.trim();
  return { changes: (trimmed && trimmed !== section.name ? [['sections', section.id, { name: trimmed }]] : []) as Change[] };
}

/** Moves a section one step earlier or later in the walking order. */
export function moveSection(data: Data, section: Section, direction: -1 | 1) {
  const sections = data.sectionsByStore.get(section.storeId) ?? [];
  const index = sections.findIndex((s) => s.id === section.id);
  const swapWith = sections[index + direction];
  const changes: Change[] = [];
  if (!swapWith) return { changes };
  // Renumber the whole store so equal or missing sort values can't stall a move.
  const order = sections.slice();
  order[index] = swapWith;
  order[index + direction] = section;
  order.forEach((s, i) => {
    if (s.sort !== i) changes.push(['sections', s.id, { sort: i }]);
  });
  return { changes };
}

export function deleteSection(section: Section) {
  return { changes: [['sections', section.id, { deleted: true }]] as Change[] };
}

export function addStore(data: Data, ctx: Ctx, name: string) {
  const id = ctx.newId();
  const sectionId = ctx.newId();
  const sort = data.stores.length ? Math.max(...data.stores.map((s) => s.sort)) + 1 : 0;
  return {
    changes: [
      ['stores', id, { id, name: name.trim(), sort, deleted: false }],
      ['sections', sectionId, { id: sectionId, storeId: id, name: name.trim(), sort: 0, deleted: false }],
    ] as Change[],
  };
}

export function renameStore(storeId: string, name: string) {
  const trimmed = name.trim();
  return { changes: (trimmed ? [['stores', storeId, { name: trimmed }]] : []) as Change[] };
}
