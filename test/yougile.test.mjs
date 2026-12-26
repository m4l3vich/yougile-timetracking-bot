import test from 'node:test'
import timers from 'node:timers/promises'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('REST reports only publish complete scans and attribute signed changes to their editors', async t => {
  const cwd = process.cwd()
  const dir = mkdtempSync(join(tmpdir(), 'paycalc-'))
  symlinkSync(join(cwd, 'template.xlsx'), join(dir, 'template.xlsx'))
  process.chdir(dir)
  t.after(() => {
    process.chdir(cwd)
    rmSync(dir, { recursive: true })
  })
  process.env.YG_API_KEY = 'test-secret'
  process.env.YG_API_URL = 'https://example.invalid/api-v2/'
  const { getTrackerTasks, refreshUsers, HistoryUnavailable } = await import(
    '../src/yougile.ts'
  )
  const { generateCountReport, generateXlsxReport } = await import(
    '../src/reports.ts'
  )
  const { snapshot } = await import('../src/storage.ts')
  const start = Date.now() - 10000
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const replies = []
  const paths = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    now += 1500
    paths.push(url)
    assert.equal(init.headers.Authorization, 'Bearer test-secret')
    const reply = replies.shift()
    if (reply instanceof Error) throw reply
    return reply
  })
  const page = (content, next = false, offset = 0) =>
    Response.json({ content, paging: { next, offset } })
  const task = { id: 'a', title: 'Review', idTaskProject: 'DEV-1' }
  const change = (n, userId, work, old) => ({
    type: 'timetracking',
    timestamp: start + n,
    userId,
    options: {
      newValue: { work },
      oldValue: old === undefined ? undefined : { work: old }
    }
  })
  const args = { user: 'u', start, end: start + 3 }
  replies.push(new Response('test-secret', { status: 401 }))
  await assert.rejects(generateCountReport(args), {
    message: 'YouGile HTTP 401'
  })
  assert.equal(paths.length, 1)
  const warnings = t.mock.method(console, 'warn', () => {})
  assert.equal(snapshot(), undefined)
  replies.push(
    page([{ id: 'u', realName: 'Alex' }], true),
    page([{ id: 'v', realName: 'Sam' }], false, 1)
  )
  await refreshUsers()
  replies.push(
    page([task], true),
    page([{ id: 'b', title: 'Other' }], false, 1),
    page([change(3, 'u', 0, 12), change(2, 'v', 12, 8)], true),
    page([
      {
        ...change(1, 'u', 8),
        options: { oldValue: { plan: 4 }, newValue: { plan: 4, work: 8 } }
      },
      {
        ...change(0, 'v'),
        options: { oldValue: {}, newValue: { plan: 4 } }
      },
      { ...change(-1, 'v'), options: { newValue: {} } }
    ]),
    page([
      { type: 'timetracking', timestamp: start + 3 },
      change(2, 'u', undefined, 4),
      change(1, 'u', 0.5, 0.5),
      change(0, 'w', 0.5)
    ])
  )
  const waits = []
  t.mock.method(timers, 'setTimeout', async ms => {
    waits.push(ms)
    now += ms
  })
  const lastPage = replies.pop()
  const interrupted = page([change(3, 'u', 10)], true)
  replies.push(
    interrupted,
    new TypeError('fetch failed'),
    new DOMException('timeout', 'TimeoutError'),
    new Response(null, { status: 429 }),
    new Response(null, { status: 503 })
  )
  await assert.rejects(generateCountReport(args), /YouGile HTTP 503/)
  assert.deepEqual(waits, [2000, 4000, 8000])
  assert.equal(new Set(paths.slice(-4)).size, 1)
  assert.equal(snapshot(), undefined)
  const resume = paths.length
  replies.push(
    page([task, { id: 'b', title: 'Other' }]),
    new TypeError('fetch failed'),
    lastPage
  )
  const [summary, book] = await Promise.all([
    generateCountReport(args),
    generateXlsxReport(args)
  ])
  assert.deepEqual(waits, [2000, 4000, 8000, 2000])
  assert.equal(paths.length, resume + 3)
  assert.match(paths[resume + 1], /tasks\/b\/log/)
  assert.equal(paths[resume + 1], paths[resume + 2])
  assert.equal(summary, 'Кол-во часов: -4, кол-во задач: 1')
  assert.equal(warnings.mock.callCount(), 2)
  for (const {
    arguments: [error]
  } of warnings.mock.calls)
    assert.match(error.message, /Unsupported time change for task b/)
  const other = { id: 'b', title: 'Other' }
  for (let i = 0; i < 5; i++) replies.push(page([task, other]))
  assert.deepEqual(await getTrackerTasks('v', start - 1, start), [])
  assert.equal((await getTrackerTasks('w', start, start))[0].hours, 0.5)
  assert.equal(book.worksheets[0].getCell('B1').value, 'Alex')
  assert.equal(book.worksheets[0].getCell('C2').value, -4)
  assert.equal(book.worksheets[0].lastRow.getCell(1).value, 'DEV-1')
  assert.ok(
    paths.includes(
      `https://example.invalid/api-v2/tasks/a/log?limit=1000&before=${start + 2}`
    )
  )
  assert.equal((await getTrackerTasks('v', start + 2, start + 2))[0].hours, 4)
  assert.equal(
    (await generateXlsxReport({ ...args, user: 'none' })).worksheets[0].getCell(
      'C2'
    ).value,
    0
  )
  await assert.rejects(getTrackerTasks('u', 0, now), HistoryUnavailable)
  const previous = snapshot()
  const renamed = { ...task, title: 'Reviewed' }
  const beforePoll = paths.length
  replies.push(page([renamed]))
  assert.equal(await generateCountReport(args), summary)
  assert.equal(paths.length, beforePoll + 1)
  replies.push(page([renamed]))
  assert.equal((await getTrackerTasks('u', start, now))[0].title, 'Reviewed')
  assert.ok(snapshot().through > previous.through)
  const saved = snapshot()
  const recent = change(now - start - 1, 'u', 1, 0)
  const changed = { ...renamed, timeTracking: { work: 1 } }
  replies.push(
    page([other, changed]),
    page([recent], true),
    page([recent], true)
  )
  await assert.rejects(generateCountReport(args), /Invalid log cursor/)
  assert.deepEqual(snapshot(), saved)
  const added = { id: 'c', title: 'New' }
  replies.push(
    page([other, changed, added]),
    page([recent, change(3, 'u', 0, 12)]),
    page([change(0, 'z', 2)])
  )
  const updated = await generateXlsxReport({ ...args, end: now })
  assert.equal(updated.worksheets[0].getCell('C2').value, -3)
  assert.match(paths.at(-2), /tasks\/a\/log/)
  assert.match(paths.at(-1), /tasks\/c\/log/)
  replies.push(page([other, changed, added]))
  assert.equal((await getTrackerTasks('z', start, now))[0].hours, 2)

  const hidden = now - start
  now += 310000
  replies.push(page([changed]))
  assert.deepEqual(await getTrackerTasks('v', start + hidden, now), [])
  now += 24 * 60 * 60_000
  replies.push(
    page([changed]),
    page([change(hidden + 1, 'u', 1, 3), change(hidden, 'v', 3, 1), recent])
  )
  assert.equal((await getTrackerTasks('v', start + hidden, now))[0].hours, 2)
  replies.push(page([changed]))
  assert.equal((await getTrackerTasks('u', start, now))[0].hours, -5)

  now += 310000
  replies.push(
    page([{ ...changed, timeTracking: { work: 0 } }]),
    page([change(now - start - 1, 'u', 0, 1)])
  )
  assert.equal((await getTrackerTasks('u', start, now))[0].hours, -6)
  assert.equal(replies.length, 0)
})
