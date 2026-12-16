// Sync core shared by the server and every client.
//
// All data is stored as small documents grouped into collections. Every field
// on a document carries the timestamp of the change that last set it, and a
// change only wins if its timestamp is newer ("last writer wins" per field).
// Applying the same change twice is harmless, which is what makes offline
// queues and retries safe.

export const COLLECTIONS = [
  'stores',
  'sections',
  'items',
  'locations',
  'trips',
  'entries',
  'plannedMeals',
  'meals',
] as const;

export type Collection = (typeof COLLECTIONS)[number];

export type Fields = Record<string, unknown>;

/** A document as stored and synced: its data plus a timestamp per field. */
export interface DocRecord {
  c: Collection;
  id: string;
  data: Fields;
  ts: Record<string, string>;
}

/** A change before it's stamped: collection, document id, fields to set. */
export type Change = [c: Collection, id: string, fields: Fields];

/** One change: set some fields on one document. */
export interface Op {
  id: string;
  c: Collection;
  docId: string;
  fields: Fields;
  ts: string;
  device: string;
}

export interface SyncRequest {
  device: string;
  since: number;
  serverId: string | null;
  ops: Op[];
}

export interface SyncResponse {
  serverId: string;
  seq: number;
  /** True when the client must drop its cursor and take the full state. */
  reset: boolean;
  docs: DocRecord[];
}

/** Timestamp used for seed data, older than any real change. */
export const SEED_TS = '000000000000000.0000.seed';

/**
 * Timestamps are strings that sort correctly: milliseconds, a counter for
 * changes in the same millisecond, then the device id as a tiebreaker.
 */
export function formatTs(ms: number, counter: number, device: string): string {
  return `${String(ms).padStart(15, '0')}.${String(counter).padStart(4, '0')}.${device}`;
}

export function tsMillis(ts: string): number {
  return Number(ts.slice(0, 15));
}

/** Applies an op to a record in place. Returns true if anything changed. */
export function applyOp(rec: DocRecord, op: Op): boolean {
  let changed = false;
  for (const [field, value] of Object.entries(op.fields)) {
    const current = rec.ts[field];
    if (current === undefined || op.ts > current) {
      rec.data[field] = value;
      rec.ts[field] = op.ts;
      changed = true;
    }
  }
  return changed;
}

/** Merges a remote record into a local one in place. Returns true if anything changed. */
export function mergeRecord(local: DocRecord, remote: DocRecord): boolean {
  let changed = false;
  for (const [field, ts] of Object.entries(remote.ts)) {
    const current = local.ts[field];
    if (current === undefined || ts > current) {
      local.data[field] = remote.data[field];
      local.ts[field] = ts;
      changed = true;
    }
  }
  return changed;
}

export function emptyRecord(c: Collection, id: string): DocRecord {
  return { c, id, data: {}, ts: {} };
}

export function isCollection(value: unknown): value is Collection {
  return typeof value === 'string' && (COLLECTIONS as readonly string[]).includes(value);
}

/** Validate before acknowledging any queued edits; login/error bodies are not sync data. */
export function isSyncResponse(value: unknown): value is SyncResponse {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
  return (
    typeof v.serverId === 'string' && v.serverId.length > 0 &&
    typeof v.seq === 'number' && Number.isSafeInteger(v.seq) && v.seq >= 0 &&
    typeof v.reset === 'boolean' && Array.isArray(v.docs) &&
    v.docs.every((doc: unknown) => object(doc) && isCollection(doc.c) && typeof doc.id === 'string' &&
      object(doc.data) && object(doc.ts) && Object.values(doc.ts).every((ts) => typeof ts === 'string'))
  );
}
