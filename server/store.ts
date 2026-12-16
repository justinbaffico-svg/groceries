// The server's copy of the data: one SQLite file holding every document plus
// a log of every change received. The server doesn't understand groceries; it
// merges changes and hands out whatever a device hasn't seen yet.

import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  applyOp,
  emptyRecord,
  formatTs,
  isCollection,
  type Change,
  type DocRecord,
  type Op,
  type SyncRequest,
  type SyncResponse,
} from '../shared/sync.ts';

export interface DocStore {
  serverId: string;
  sync(req: SyncRequest): SyncResponse;
  /** Every document, for building a view of the data on the server. */
  allDocs(): DocRecord[];
  /** Applies server-side changes, such as migrations, as device `device`. */
  applyChanges(changes: Change[], device: string): void;
  getMeta(key: string): string | undefined;
  setMeta(key: string, value: string): void;
  seedIfEmpty(build: () => DocRecord[]): boolean;
  backup(dir: string, keep?: number): string | null;
  close(): void;
}

export function openStore(file: string): DocStore {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS docs (
      c TEXT NOT NULL,
      id TEXT NOT NULL,
      data TEXT NOT NULL,
      ts TEXT NOT NULL,
      seq INTEGER NOT NULL,
      PRIMARY KEY (c, id)
    );
    CREATE INDEX IF NOT EXISTS docs_seq ON docs (seq);
    CREATE TABLE IF NOT EXISTS ops_log (
      op_id TEXT PRIMARY KEY,
      device TEXT NOT NULL,
      ts TEXT NOT NULL,
      c TEXT NOT NULL,
      doc_id TEXT NOT NULL,
      fields TEXT NOT NULL,
      received_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `);

  const getMeta = db.prepare('SELECT value FROM meta WHERE key = ?');
  const setMeta = db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)');
  let serverId = (getMeta.get('serverId') as { value: string } | undefined)?.value;
  if (!serverId) {
    serverId = randomUUID();
    setMeta.run('serverId', serverId);
  }

  const getDoc = db.prepare('SELECT data, ts FROM docs WHERE c = ? AND id = ?');
  const putDoc = db.prepare('INSERT OR REPLACE INTO docs (c, id, data, ts, seq) VALUES (?, ?, ?, ?, ?)');
  const docsSince = db.prepare('SELECT c, id, data, ts FROM docs WHERE seq > ? ORDER BY seq');
  const allRows = db.prepare('SELECT c, id, data, ts FROM docs');
  // The server's own clock for changes it makes. It never runs behind a
  // timestamp it has seen, so a phone with a fast clock can't make newer
  // server-side edits look older.
  let clockMs = 0;
  let clockCounter = 0;
  const observe = (ts: string) => {
    const ms = Number(ts.slice(0, 15));
    const counter = Number(ts.slice(16, 20));
    if (ms > clockMs || (ms === clockMs && counter > clockCounter)) {
      clockMs = ms;
      clockCounter = counter;
    }
  };
  for (const row of allRows.all() as { ts: string }[]) {
    for (const ts of Object.values(JSON.parse(row.ts) as Record<string, string>)) observe(ts);
  }
  const logOp = db.prepare(
    'INSERT OR IGNORE INTO ops_log (op_id, device, ts, c, doc_id, fields, received_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
  );
  let seq = (db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM docs').get() as { seq: number }).seq;

  function load(op: Op): DocRecord {
    const row = getDoc.get(op.c, op.docId) as { data: string; ts: string } | undefined;
    if (!row) return emptyRecord(op.c, op.docId);
    return { c: op.c, id: op.docId, data: JSON.parse(row.data), ts: JSON.parse(row.ts) };
  }

  function write(rec: DocRecord) {
    seq += 1;
    putDoc.run(rec.c, rec.id, JSON.stringify(rec.data), JSON.stringify(rec.ts), seq);
  }

  function transaction<T>(fn: () => T): T {
    db.exec('BEGIN');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  return {
    serverId,

    sync(req) {
      return transaction(() => {
        const now = Date.now();
        for (const op of req.ops) {
          if (!isValidOp(op)) continue;
          observe(op.ts);
          logOp.run(op.id, op.device, op.ts, op.c, op.docId, JSON.stringify(op.fields), now);
          const rec = load(op);
          if (applyOp(rec, op)) write(rec);
        }
        const reset = req.serverId !== serverId;
        const since = reset ? 0 : req.since;
        const rows = docsSince.all(since) as { c: string; id: string; data: string; ts: string }[];
        const docs = rows.map((r) => ({ c: r.c, id: r.id, data: JSON.parse(r.data), ts: JSON.parse(r.ts) }) as DocRecord);
        return { serverId: serverId!, seq, reset, docs };
      });
    },

    allDocs() {
      const rows = allRows.all() as { c: string; id: string; data: string; ts: string }[];
      return rows.map((r) => ({ c: r.c, id: r.id, data: JSON.parse(r.data), ts: JSON.parse(r.ts) }) as DocRecord);
    },

    applyChanges(changes, device) {
      if (changes.length === 0) return;
      transaction(() => {
        const now = Date.now();
        for (const [c, docId, fields] of changes) {
          if (now > clockMs) {
            clockMs = now;
            clockCounter = 0;
          } else {
            clockCounter += 1;
          }
          const op: Op = { id: randomUUID(), c, docId, fields, ts: formatTs(clockMs, clockCounter, device), device };
          logOp.run(op.id, op.device, op.ts, op.c, op.docId, JSON.stringify(op.fields), now);
          const rec = load(op);
          if (applyOp(rec, op)) write(rec);
        }
      });
    },

    getMeta(key) {
      return (getMeta.get(key) as { value: string } | undefined)?.value;
    },

    setMeta(key, value) {
      setMeta.run(key, value);
    },

    seedIfEmpty(build) {
      const count = (db.prepare('SELECT COUNT(*) AS n FROM docs').get() as { n: number }).n;
      if (count > 0) return false;
      transaction(() => {
        for (const rec of build()) write(rec);
      });
      return true;
    },

    backup(dir, keep = 14) {
      mkdirSync(dir, { recursive: true });
      const day = new Date().toISOString().slice(0, 10);
      const target = join(dir, `grocery-${day}.db`);
      if (existsSync(target)) return null;
      db.exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
      const old = readdirSync(dir).filter((f) => /^grocery-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
      for (const f of old.slice(0, Math.max(0, old.length - keep))) rmSync(join(dir, f));
      return target;
    },

    close() {
      db.close();
    },
  };
}

function isValidOp(op: unknown): op is Op {
  if (!op || typeof op !== 'object') return false;
  const o = op as Record<string, unknown>;
  return (
    typeof o.id === 'string' &&
    isCollection(o.c) &&
    typeof o.docId === 'string' &&
    o.docId.length > 0 &&
    typeof o.ts === 'string' &&
    typeof o.device === 'string' &&
    !!o.fields &&
    typeof o.fields === 'object' &&
    !Array.isArray(o.fields)
  );
}
