// Parsing what you type into the add box, and matching it against the catalog.

import type { Item } from './model.ts';

export interface ParsedInput {
  name: string;
  qty: string;
  note: string;
}

const UNIT = '(?:lbs?|oz|g|kg|bags?|cans?|box(?:es)?|bunch(?:es)?|ct|pk|packs?|jars?|bottles?|dozen)';

/**
 * "Milk x2", "2 cans black beans", "Peas (or frozen peas)" become a name plus
 * an optional quantity and note.
 */
export function parseInput(raw: string): ParsedInput {
  let name = raw.trim().replace(/\s+/g, ' ');
  let qty = '';
  let note = '';

  const noteMatch = name.match(/\s*\(([^)]*)\)\s*$/);
  if (noteMatch) {
    note = noteMatch[1].trim();
    name = name.slice(0, noteMatch.index).trim();
  }

  const trailing = name.match(/\s+[x×]\s*(\d+)$/i);
  if (trailing) {
    qty = trailing[1];
    name = name.slice(0, trailing.index).trim();
  } else {
    const leading = name.match(new RegExp(`^(\\d+(?:\\.\\d+)?(?:\\s*${UNIT})?)\\s+(.+)$`, 'i'));
    if (leading) {
      qty = leading[1];
      name = leading[2];
    }
  }

  return { name: capitalize(name), qty, note };
}

export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Lowercase, no accents or punctuation, crude singular form of each word. */
export function normalize(s: string): string {
  return words(s).join(' ');
}

export function words(s: string): string[] {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(' ')
    .filter(Boolean)
    .map(singular);
}

function singular(word: string): string {
  if (word.length <= 3 || word.endsWith('ss')) return word;
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (word.endsWith('oes')) return word.slice(0, -2);
  if (word.endsWith('s')) return word.slice(0, -1);
  return word;
}

export interface Match {
  item: Item;
  score: number;
}

/** Ranks catalog items against what's been typed so far. */
export function searchItems(query: string, items: Item[], limit = 6): Match[] {
  const q = normalize(query);
  if (!q) return [];
  const qWords = q.split(' ');
  const results: Match[] = [];
  for (const item of items) {
    const n = normalize(item.name);
    let score = 0;
    if (n === q) score = 100;
    else if (n.startsWith(q)) score = 80;
    else if (n.split(' ').some((w) => w.startsWith(q))) score = 65;
    else if (qWords.every((qw) => n.includes(qw))) score = 50;
    else if (n.includes(q)) score = 40;
    if (score > 0) results.push({ item, score: score - n.length / 100 });
  }
  return results.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function findExact(name: string, items: Item[]): Item | undefined {
  const n = normalize(name);
  return items.find((item) => normalize(item.name) === n);
}
