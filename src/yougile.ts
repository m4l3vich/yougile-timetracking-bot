import { setTimeout as delay } from 'node:timers/promises'
import dayjs from 'dayjs'
import {
  knownTasks,
  saveSnapshot,
  snapshot,
  Task,
  TimeChange,
  trackedHours
} from './storage.js'

const base = (process.env.YG_API_URL ?? 'https://yougile.com').replace(
  /\/$/,
  ''
)
const api = base.endsWith('/api-v2') ? base : `${base}/api-v2`
const interval = 5 * 60_000
const reconcileAfter = 24 * 60 * 60_000

function logSync(message: string) {
  console.log(`[${dayjs().format('YYYY-MM-DD HH:mm:ss')}] YouGile: ${message}`)
}

export class YougileRequestError extends Error {}
export class HistoryUnavailable extends Error {}

interface Page<T> {
  content: T[]
  paging: { next: boolean; offset?: number }
}

// Reserve one slot per request across user lookups and background scans.
let nextRequest = 0
async function page<T>(path: string): Promise<Page<T>> {
  const slot = Math.max(Date.now(), nextRequest)
  nextRequest = slot + 1250
  if (slot > Date.now()) await delay(slot - Date.now())

  const response = await fetch(`${api}/${path}`, {
    headers: { Authorization: `Bearer ${process.env.YG_API_KEY}` },
    redirect: 'error',
    signal: AbortSignal.timeout(30_000)
  }).catch(() => {
    throw new YougileRequestError('YouGile connection failed')
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new YougileRequestError(`YouGile HTTP ${response.status}`)
  }
  const data = (await response.json().catch(() => null)) as Page<T> | null
  if (
    !Array.isArray(data?.content) ||
    typeof data.paging?.next !== 'boolean' ||
    (data.paging.next && !data.content.length)
  ) {
    throw new YougileRequestError('Invalid YouGile page')
  }
  return data
}

async function list<T extends { id: string }>(resource: string): Promise<T[]> {
  const items = new Map<string, T>()
  let offset = 0
  for (;;) {
    const deleted = resource === 'tasks' ? '&includeDeleted=true' : ''
    const { content, paging } = await page<T>(
      `${resource}?limit=1000&offset=${offset}${deleted}`
    )
    if (paging.offset !== offset)
      throw new YougileRequestError('Invalid list offset')
    for (const item of content) items.set(item.id, item)
    if (!paging.next) return [...items.values()]
    offset += content.length
  }
}

interface User {
  id: string
  realName: string
  email: string
}
export let users: User[] = []
let loadingUsers: Promise<void> | undefined
export function refreshUsers() {
  return (loadingUsers ??= list<User>('users')
    .then(result => {
      users = result
      logSync(`Loaded ${users.length} users`)
    })
    .finally(() => {
      loadingUsers = undefined
    }))
}

interface LogEntry {
  timestamp: number
  type: string
  userId?: string
  options?: { oldValue?: { work?: number }; newValue?: { work?: number } }
}

async function readChanges(
  taskId: string,
  since: number,
  through: number,
  changes: TimeChange[]
) {
  let before = through + 1
  for (;;) {
    const { content, paging } = await page<LogEntry>(
      `tasks/${encodeURIComponent(taskId)}/log?limit=1000&before=${before}`
    )
    let oldest = before
    for (const entry of content) {
      const { timestamp, type, userId, options } = entry
      if (
        !Number.isSafeInteger(timestamp) ||
        timestamp >= before ||
        timestamp > oldest
      ) {
        throw new YougileRequestError('Invalid log cursor')
      }
      oldest = timestamp
      if (timestamp < since) return
      if (type !== 'timetracking') continue
      const previous = options?.oldValue?.work
      const current = options?.newValue?.work
      if (
        previous === undefined &&
        current === undefined &&
        options?.newValue != null &&
        typeof options.newValue === 'object'
      )
        continue
      const baseline = previous === undefined ? 0 : previous
      if (
        !userId ||
        current === undefined ||
        !Number.isFinite(baseline) ||
        !Number.isFinite(current)
      ) {
        console.warn(
          new YougileRequestError(`Unsupported time change for task ${taskId}`),
          entry
        )
        continue
      }
      if (current !== baseline)
        changes.push({ taskId, userId, timestamp, hours: current - baseline })
    }
    if (!paging.next || oldest <= since) return
    before = oldest
  }
}

async function synchronize() {
  const previous = snapshot()
  const startedAt = Date.now()
  const changes: TimeChange[] = []
  const start = previous ? previous.through + 1 : 0
  let total = 0
  let completed = 0
  let stage = 'Loading task list'
  const progress = () =>
    `${stage}; ${completed}/${total} logs scanned, ${changes.length} time changes, ${Math.floor((Date.now() - startedAt) / 1000)}s elapsed`
  logSync(`Starting ${previous ? 'incremental' : 'initial'} sync; ${stage}`)
  const heartbeat = setInterval(() => logSync(progress()), 30_000).unref()
  try {
    const tasks = await list<Task>('tasks')
    const through = Date.now()
    const known = knownTasks()
    const scanned = tasks.filter(task => {
      const last = known.get(task.id)
      return (
        last?.through == null ||
        through - last.through >= reconcileAfter ||
        last.work !== (task.timeTracking?.work ?? null) ||
        last.plan !== (task.timeTracking?.plan ?? null)
      )
    })
    total = scanned.length
    logSync(`Loaded ${tasks.length} tasks; checking ${total} logs`)
    for (const task of scanned) {
      stage = `Reading history for task ${task.id}`
      // List-only polls must not advance the cursor past edits that cancel out.
      const last = known.get(task.id)
      const from = !last ? 0 : last.through == null ? start : last.through + 1
      await readChanges(task.id, from, through, changes)
      completed++
    }

    stage = 'Saving snapshot'
    // The oldest available log entry can expire while a long scan is running.
    const cutoff = dayjs().subtract(1, 'year').valueOf()
    const since = previous && start >= cutoff ? previous.since : cutoff
    saveSnapshot(tasks, scanned, changes, since, through)
    stage = 'Sync complete'
    logSync(progress())
  } catch (error) {
    logSync(`Sync failed during ${progress()}`)
    throw error
  } finally {
    clearInterval(heartbeat)
  }
}

let scanning: Promise<void> | undefined
let refreshedAt = 0
function refreshTasks() {
  if (Date.now() - refreshedAt < interval) return
  return (scanning ??= synchronize()
    .then(() => {
      refreshedAt = Date.now()
    })
    .finally(() => {
      scanning = undefined
    }))
}

export async function syncInBackground() {
  try {
    await Promise.all([refreshUsers(), refreshTasks()])
  } catch (error) {
    console.error('YouGile sync failed:', error)
  } finally {
    setTimeout(syncInBackground, interval).unref()
  }
}

export async function getTrackerTasks(
  user: string,
  start: number,
  end: number
) {
  const inProgress = Boolean(scanning)
  const refresh = refreshTasks()
  if (refresh) {
    logSync(`Report waiting for ${inProgress ? 'ongoing' : 'new'} sync`)
    await refresh
  } else {
    logSync('Report using cached snapshot')
  }
  const saved = snapshot()
  if (!saved || start < saved.since) {
    throw new HistoryUnavailable(
      'Requested dates exceed available YouGile history'
    )
  }
  const tasks = trackedHours(user, start, end)
  logSync(
    `Report data ready: ${tasks.length} tasks from snapshot at ${new Date(saved.through).toISOString()}`
  )
  return tasks
}
