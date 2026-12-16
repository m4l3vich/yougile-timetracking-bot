import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'

export interface Task {
  id: string
  title: string
  idTaskProject?: string
  idTaskCommon?: string
  timeTracking?: { plan?: number; work?: number }
}

export interface TimeChange {
  taskId: string
  userId: string
  timestamp: number
  hours: number
}

// A company key also determines which projects the caller can see.
const scope = createHash('sha256')
  .update(JSON.stringify([process.env.YG_API_URL, process.env.YG_API_KEY]))
  .digest('hex')
mkdirSync('data', { recursive: true, mode: 0o700 })
const db = new DatabaseSync(`data/${scope}.sqlite`)
db.exec(`
  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY, numericId TEXT NOT NULL, title TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS task_poll (
    id TEXT PRIMARY KEY, plan REAL, work REAL, through INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS changes (
    taskId TEXT NOT NULL, userId TEXT NOT NULL, timestamp INTEGER NOT NULL, hours REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS by_user ON changes(userId, timestamp);
  CREATE TABLE IF NOT EXISTS snapshot (since INTEGER NOT NULL, through INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS pending_poll (
    id TEXT PRIMARY KEY, plan REAL, work REAL, through INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS pending_changes (
    taskId TEXT NOT NULL, userId TEXT NOT NULL, timestamp INTEGER NOT NULL, hours REAL NOT NULL
  );
`)

interface PollState {
  id: string
  plan: number | null
  work: number | null
  through: number | null
}

export function knownTasks() {
  // Existing databases have task history but no polling baseline yet.
  const rows = db
    .prepare(
      `
    SELECT tasks.id, plan, work, through FROM tasks LEFT JOIN task_poll USING (id)
    WHERE NOT EXISTS (SELECT 1 FROM pending_poll WHERE id = tasks.id)
    UNION ALL SELECT id, plan, work, through FROM pending_poll
  `
    )
    .iterate() as Iterable<PollState>
  const known = new Map<string, PollState>()
  for (const row of rows) known.set(row.id, row)
  return known
}

export function snapshot() {
  return db.prepare('SELECT * FROM snapshot').get() as
    | { since: number; through: number }
    | undefined
}

function transaction(write: () => void) {
  db.exec('BEGIN')
  try {
    write()
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

const poll = db.prepare('INSERT OR REPLACE INTO pending_poll VALUES (?, ?, ?, ?)')
const change = db.prepare('INSERT INTO pending_changes VALUES (?, ?, ?, ?)')

export function checkpointTask(t: Task, changes: TimeChange[], through: number) {
  transaction(() => {
    poll.run(
      t.id,
      t.timeTracking?.plan ?? null,
      t.timeTracking?.work ?? null,
      through
    )
    for (const c of changes) {
      change.run(c.taskId, c.userId, c.timestamp, c.hours)
    }
  })
}

export function saveSnapshot(tasks: Task[], since: number, through: number) {
  const task = db.prepare(`
    INSERT INTO tasks VALUES (?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET numericId = excluded.numericId, title = excluded.title
    WHERE numericId != excluded.numericId OR title != excluded.title
  `)
  transaction(() => {
    for (const t of tasks) {
      task.run(t.id, t.idTaskProject || t.idTaskCommon || t.id, t.title)
    }
    // Publish checkpoints together; discard new tasks no longer in the list.
    db.exec(`
      INSERT OR REPLACE INTO task_poll
        SELECT * FROM pending_poll WHERE id IN (SELECT id FROM tasks);
      INSERT INTO changes
        SELECT * FROM pending_changes WHERE taskId IN (SELECT id FROM tasks);
      DELETE FROM pending_poll;
      DELETE FROM pending_changes;
      DELETE FROM snapshot;
    `)
    db.prepare('INSERT INTO snapshot VALUES (?, ?)').run(since, through)
  })
}

export function trackedHours(user: string, start: number, end: number) {
  return db
    .prepare(
      `
    SELECT numericId, title, SUM(hours) AS hours
    FROM changes JOIN tasks ON tasks.id = changes.taskId
    WHERE userId = ? AND timestamp BETWEEN ? AND ?
    GROUP BY taskId ORDER BY numericId
  `
    )
    .all(user, start, end) as {
    numericId: string
    title: string
    hours: number
  }[]
}
