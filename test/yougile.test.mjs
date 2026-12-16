import test from 'node:test'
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
    return replies.shift()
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
  replies.push(page([task]), page([{ type: 'timetracking', timestamp: start }]))
  await assert.rejects(generateCountReport(args), /Unsupported time change/)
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
    page([change(0, 'u', 8)]),
    page([])
  )
  const [summary, book] = await Promise.all([
    generateCountReport(args),
    generateXlsxReport(args)
  ])
  assert.equal(summary, 'Кол-во часов: -4, кол-во задач: 1')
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
  now += 310000
  const previous = snapshot()
  replies.push(page([task]), page([change(3, 'u', 0, 12)], true))
  assert.equal(await generateCountReport(args), summary)
  assert.ok(snapshot().through > previous.through)
  now += 310000
  const saved = snapshot()
  const recent = change(now - start - 1, 'u', 1, 0)
  replies.push(page([task]), page([recent], true), page([recent], true))
  await assert.rejects(generateCountReport(args), /Invalid log cursor/)
  assert.deepEqual(snapshot(), saved)
  assert.equal(replies.length, 0)
})
