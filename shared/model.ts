// The shapes of the documents in each collection.

export interface Store {
  id: string;
  name: string;
  sort: number;
  deleted?: boolean;
}

/** An aisle or area of a store, kept in walking order by `sort`. */
export interface Section {
  id: string;
  storeId: string;
  name: string;
  sort: number;
  deleted?: boolean;
}

/** Anything you buy. `storeId` is the store you usually buy it at. */
export interface Item {
  id: string;
  name: string;
  storeId: string;
  deleted?: boolean;
}

/** Where an item lives in one store. Id is `${itemId}@${storeId}`. */
export interface Location {
  id: string;
  itemId: string;
  storeId: string;
  sectionId: string;
  /** Set when the spot came from a guess rather than from you. */
  guessed?: boolean;
}

/** One shopping trip. The current trip is the newest one not yet finished. */
export interface Trip {
  id: string;
  startedAt: number;
  finishedAt?: number | null;
}

/** An item on a trip's list. */
export interface Entry {
  id: string;
  tripId: string;
  itemId: string;
  /** Where to buy it this trip (usually the item's own store). */
  storeId: string;
  qty?: string;
  note?: string;
  addedAt: number;
  addedBy?: string;
  checkedAt?: number | null;
  checkedBy?: string | null;
  /** Meals (library ids) this entry was added for, e.g. both Tacos and Chili need onions. */
  mealIds?: string[];
  deleted?: boolean;
}

/** A meal on this week's plan (the lines at the top of the list). */
export interface PlannedMeal {
  id: string;
  name: string;
  mealId?: string;
  addedAt: number;
  doneAt?: number | null;
  /** Hidden from the top of the list (it stays in history). */
  clearedAt?: number | null;
  deleted?: boolean;
}

/** One ingredient of a saved meal. */
export interface Ingredient {
  itemId: string;
  qty?: string;
  note?: string;
}

/**
 * A meal in the library. `kind: 'staples'` is the special "Weekly staples"
 * set: it uses the same add pop-up but never shows up as a dinner.
 */
export interface Meal {
  id: string;
  name: string;
  ingredients?: Ingredient[];
  link?: string;
  kind?: 'meal' | 'staples';
  timesPlanned?: number;
  deleted?: boolean;
}

export function locationId(itemId: string, storeId: string): string {
  return `${itemId}@${storeId}`;
}
