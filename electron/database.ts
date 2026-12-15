import sqlcipher = require('@journeyapps/sqlcipher');
import { SYNC_META } from './sync-decision';

/**
 * SQLCipher database bootstrap for the Electron main process.
 *
 * `@journeyapps/sqlcipher` ships SQLCipher but exposes the callback-based
 * node-sqlite3 API, so this module wraps it in a small typed promise facade
 * with better-sqlite3-style usage (`run`, `get`, `all`, `transaction`).
 *
 * The mapping rules are fixed: ids/timestamps are TEXT (uuid + ISO), dates
 * are `YYYY-MM-DD` TEXT, booleans are 0/1 and readonly arrays (attachments,
 * linkedNoteIds, activity details, AI providers) are JSON TEXT columns.
 */

interface SqliteDatabase {
  run(sql: string, callback?: (err: Error | null) => void): unknown;
  run(sql: string, params: unknown, callback?: (err: Error | null) => void): unknown;
  get(sql: string, callback?: (err: Error | null, row: unknown) => void): unknown;
  get(sql: string, params: unknown, callback?: (err: Error | null, row: unknown) => void): unknown;
  all(sql: string, callback?: (err: Error | null, rows: unknown[]) => void): unknown;
  all(sql: string, params: unknown, callback?: (err: Error | null, rows: unknown[]) => void): unknown;
  exec(sql: string, callback?: (err: Error | null) => void): unknown;
  close(callback?: (err: Error | null) => void): unknown;
}

const { Database } = sqlcipher;

export class DesktopDatabase {
  private readonly db: SqliteDatabase;

  constructor(filePath: string, password: string) {
    this.db = new Database(filePath);
    // The password is generated as base64, so it can never break the quoting.
    this.exec(`PRAGMA key = '${password}'`);
    this.exec('PRAGMA foreign_keys = ON');
  }

  exec(sql: string): Promise<void> {
    return new Promise((resolve, reject) => {
      this.db.exec(sql, (err) => (err ? reject(err) : resolve()));
    });
  }

  run(sql: string, ...params: readonly unknown[]): Promise<void> {
    return new Promise((resolve, reject) => {
      this.db.run(sql, params, (err) => (err ? reject(err) : resolve()));
    });
  }

  get(sql: string, ...params: readonly unknown[]): Promise<unknown> {
    return new Promise((resolve, reject) => {
      this.db.get(sql, params, (err, row) => (err ? reject(err) : resolve(row)));
    });
  }

  all(sql: string, ...params: readonly unknown[]): Promise<unknown[]> {
    return new Promise((resolve, reject) => {
      this.db.all(sql, params, (err, rows) => (err ? reject(err) : resolve(rows)));
    });
  }

  /**
   * Runs the statements issued by `fn` inside BEGIN/COMMIT, rolling back on
   * the first failure. node-sqlite3 queues statements in order, so the
   * sequence is safe without explicit serialization.
   */
  async transaction(fn: () => Promise<void>): Promise<void> {
    await this.exec('BEGIN');
    try {
      await fn();
      await this.exec('COMMIT');
    } catch (error) {
      await this.exec('ROLLBACK');
      throw error;
    }
  }

  close(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.db.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

export const SCHEMA_VERSION = '5';

/** SQL applied on top of schema v1 to reach v2 (project hierarchy). */
export const SCHEMA_V2_MIGRATION = `
ALTER TABLE projects ADD COLUMN parent_id TEXT REFERENCES projects(id);
`;

/** SQL applied on top of schema v2 to reach v3 (HU-021 measurement unit). */
export const SCHEMA_V3_MIGRATION = `
ALTER TABLE projects ADD COLUMN measurement TEXT DEFAULT 'points';
`;

/** Opens the encrypted database and ensures the schema is up to date. */
export async function openDatabase(
  filePath: string,
  password: string,
): Promise<DesktopDatabase> {
  const db = new DesktopDatabase(filePath, password);

  // A wrong or missing key only fails on first real use; force the check now.
  await db.all('SELECT count(*) FROM sqlite_master');
  await migrateSchema(db);
  await ensureSyncTriggers(db);

  return db;
}

/**
 * Triggers that flip the `sync_dirty` meta flag (HU-013) whenever any user
 * data changes, so the pull-before-push decision knows there are unsynced
 * local changes. `meta` itself is not watched: sync bookkeeping writes must
 * not mark the database dirty. Attachments are included because they can
 * change without touching their owner row's metadata.
 */
export async function ensureSyncTriggers(db: DesktopDatabase): Promise<void> {
  const tables = [
    'projects',
    'tasks',
    'subtasks',
    'notes',
    'activity',
    'ai_settings',
    'note_attachments',
    'subtask_attachments',
    // Alerts change without touching any other row, so they must flip the
    // dirty flag too or a Drive pull would overwrite them silently.
    'project_alerts',
  ];
  const mark = `INSERT INTO meta (key, value) VALUES ('${SYNC_META.dirty}', '1')
     ON CONFLICT(key) DO UPDATE SET value = '1'`;

  for (const table of tables) {
    for (const event of ['INSERT', 'UPDATE', 'DELETE']) {
      await db.exec(
        `CREATE TRIGGER IF NOT EXISTS sync_dirty_${table}_${event}
         AFTER ${event} ON ${table}
         BEGIN ${mark}; END`,
      );
    }
  }
}

async function migrateSchema(db: DesktopDatabase): Promise<void> {
  await db.exec(SCHEMA_DDL);

  const existing = await getMeta(db, 'schema_version');
  if (existing === null) {
    // Fresh database: the DDL above already contains the full v4 shape.
    await setMeta(db, 'schema_version', SCHEMA_VERSION);
    return;
  }

  if (existing === '1') {
    // Schema v1 kept projects flat; add the hierarchy column in place.
    await db.exec(SCHEMA_V2_MIGRATION);
  }

  if (existing === '1' || existing === '2') {
    // HU-021: add the measurement column; existing rows default to points.
    await db.exec(SCHEMA_V3_MIGRATION);
  }

  if (existing !== SCHEMA_VERSION) {
    await setMeta(db, 'schema_version', SCHEMA_VERSION);
  }
}

export const SCHEMA_DDL = `
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT,
  parent_id TEXT REFERENCES projects(id),
  measurement TEXT NOT NULL DEFAULT 'points',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  note TEXT NOT NULL,
  status TEXT NOT NULL,
  points INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS subtasks (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  points INTEGER NOT NULL,
  start_date TEXT,
  end_date TEXT,
  category TEXT NOT NULL,
  status TEXT NOT NULL,
  position INTEGER NOT NULL,
  attachments TEXT NOT NULL,
  linked_note_ids TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS task_results (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_task_results_task
  ON task_results(task_id, created_at DESC);

CREATE TABLE IF NOT EXISTS notes (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  file_name TEXT,
  mime_type TEXT,
  size INTEGER,
  created_at TEXT NOT NULL
);

-- No FK on note_id on purpose: the note flow writes the binary before the
-- metadata row, so orphans are collected by pruneOrphanAttachments instead
-- of being rejected by a constraint.
CREATE TABLE IF NOT EXISTS note_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  note_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS subtask_attachments (
  id TEXT PRIMARY KEY,
  subtask_id TEXT NOT NULL REFERENCES subtasks(id) ON DELETE CASCADE,
  file_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  data BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS activity (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  at TEXT NOT NULL,
  subject TEXT NOT NULL,
  details TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ai_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  active TEXT NOT NULL,
  providers TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_alerts (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  note TEXT NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  remind_days_before INTEGER NOT NULL,
  muted INTEGER NOT NULL,
  snoozed_until TEXT,
  last_notified_slot TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_project_alerts_project
  ON project_alerts(project_id, end_date);
`;

interface RowWithId {
  readonly id: string;
}

/**
 * Replaces the full contents of a table inside one transaction, keeping rows
 * that still exist via UPSERT and deleting only the missing ones. Deleting
 * only missing parents avoids needless cascades (a blanket DELETE would wipe
 * every child row right before the children themselves were re-saved).
 */
export async function replaceAll<T>(
  db: DesktopDatabase,
  table: string,
  rows: readonly T[],
  insert: (row: T) => Promise<void>,
): Promise<void> {
  await db.transaction(async () => {
    const existing = new Set(
      (await db.all(`SELECT id FROM ${table}`)).map((row) => (row as RowWithId)['id']),
    );

    const remove = async (id: string): Promise<void> => {
      await db.run(`DELETE FROM ${table} WHERE id = ?`, id);
    };

    for (const row of rows) {
      await insert(row);
      existing.delete(idOf(row));
    }

    for (const id of existing) {
      await remove(id);
    }
  });
}

function idOf<T>(row: T): string {
  return (row as RowWithId)['id'];
}

/** Reads one scalar value from the `meta` key/value table. */
export async function getMeta(db: DesktopDatabase, key: string): Promise<string | null> {
  const row = (await db.get('SELECT value FROM meta WHERE key = ?', key)) as
    | { value: string }
    | undefined;
  return row ? row['value'] : null;
}

export async function setMeta(
  db: DesktopDatabase,
  key: string,
  value: string,
): Promise<void> {
  await db.run(
    `INSERT INTO meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    key,
    value,
  );
}

/**
 * Removes attachment binaries whose owner row is gone. `note_attachments`
 * has no FK on purpose (see SCHEMA_DDL); the subtask side is covered by its
 * FK cascade, this query is just belt and braces.
 */
export async function pruneOrphanAttachments(db: DesktopDatabase): Promise<void> {
  await db.run('DELETE FROM note_attachments WHERE note_id NOT IN (SELECT id FROM notes)');
  await db.run(
    'DELETE FROM subtask_attachments WHERE subtask_id NOT IN (SELECT id FROM subtasks)',
  );
}
