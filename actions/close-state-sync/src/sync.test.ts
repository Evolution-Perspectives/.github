// Tests for the close-state-sync action (Status issue field -> issue close/reopen), run against the stateful fake issue.
import test from 'node:test'
import assert from 'node:assert/strict'
import { STATUS, STATUS_ORDER, CLOSING_STATUSES } from '../../../lib/status.ts'
import { closeStateSync } from './sync.ts'
import { baseInputs, fakes, statusSync } from './sync.testkit.ts'

test('Pending Release closes an open issue as completed', async () => {
  const { writes, mutations, world } = await statusSync({ status: STATUS.pendingRelease })
  assert.deepEqual(writes, ['close:COMPLETED'])
  assert.match(mutations[0]!.query, /closeIssue/)
  assert.equal(world.issue.state, 'CLOSED')
})

test('Pending Release leaves an already closed issue alone, whatever the close reason', async () => {
  for (const stateReason of ['COMPLETED', 'NOT_PLANNED', 'DUPLICATE']) {
    const { writes } = await statusSync({ status: STATUS.pendingRelease, state: 'CLOSED', stateReason })
    assert.deepEqual(writes, [], stateReason)
  }
})

test('Done and Canceled close an open issue with their reason', async () => {
  assert.deepEqual((await statusSync({ status: STATUS.done })).writes, ['close:COMPLETED'])
  assert.deepEqual((await statusSync({ status: STATUS.canceled })).writes, ['close:NOT_PLANNED'])
})

test('Done and Canceled re-close an issue that was closed for another reason, and leave a matching one alone', async () => {
  assert.deepEqual((await statusSync({ status: STATUS.done, state: 'CLOSED', stateReason: 'NOT_PLANNED' })).writes, ['close:COMPLETED'])
  assert.deepEqual((await statusSync({ status: STATUS.canceled, state: 'CLOSED', stateReason: 'COMPLETED' })).writes, ['close:NOT_PLANNED'])
  assert.deepEqual((await statusSync({ status: STATUS.done, state: 'CLOSED', stateReason: 'COMPLETED' })).writes, [])
  assert.deepEqual((await statusSync({ status: STATUS.canceled, state: 'CLOSED', stateReason: 'NOT_PLANNED' })).writes, [])
})

test('Canceled leaves an issue closed as a duplicate alone: the duplicate reason is not overwritten', async () => {
  const r = await statusSync({ status: STATUS.canceled, state: 'CLOSED', stateReason: 'DUPLICATE' })
  assert.deepEqual([r.writes, r.results], [[], ['skipped-already-in-sync']])
  // Done still re-closes a duplicate: it asks for a completed close.
  assert.deepEqual((await statusSync({ status: STATUS.done, state: 'CLOSED', stateReason: 'DUPLICATE' })).writes, ['close:COMPLETED'])
})

test('every non-closing Status reopens a closed issue (after the grace window) and leaves an open one alone', async () => {
  for (const status of STATUS_ORDER.filter((s) => !CLOSING_STATUSES.includes(s))) {
    const closed = await statusSync({ status, state: 'CLOSED' })
    assert.deepEqual(closed.writes, ['reopen'], status)
    assert.match(closed.mutations[0]!.query, /reopenIssue/)
    const open = await statusSync({ status, state: 'OPEN' })
    assert.deepEqual(open.writes, [], status)
  }
})

test('Pending Deploy is an open state: it reopens a closed issue', async () => {
  const { writes } = await statusSync({ status: STATUS.pendingDeploy, state: 'CLOSED', stateReason: 'COMPLETED' })
  assert.deepEqual(writes, ['reopen'])
})

test('the grace window: a just-closed issue is not reopened, one closed longer ago is', async () => {
  const inside = await statusSync({ status: STATUS.inProgress, state: 'CLOSED', closedAgo: 30 })
  assert.deepEqual([inside.writes, inside.results], [[], ['skipped-within-grace']])
  const justInside = await statusSync({ status: STATUS.inProgress, state: 'CLOSED', closedAgo: 119 })
  assert.deepEqual(justInside.writes, [])
  const boundary = await statusSync({ status: STATUS.inProgress, state: 'CLOSED', closedAgo: 120 })
  assert.deepEqual(boundary.writes, ['reopen'])
  const outside = await statusSync({ status: STATUS.inProgress, state: 'CLOSED', closedAgo: 600 })
  assert.deepEqual(outside.writes, ['reopen'])
})

test('the grace window is configurable and 0 disables it', async () => {
  const wide = await statusSync({ status: STATUS.inProgress, state: 'CLOSED', closedAgo: 200 }, { reopenGraceSeconds: 300 })
  assert.deepEqual(wide.writes, [])
  const off = await statusSync({ status: STATUS.inProgress, state: 'CLOSED', closedAgo: 1 }, { reopenGraceSeconds: 0 })
  assert.deepEqual(off.writes, ['reopen'])
})

test('the grace window never delays a close', async () => {
  const w = await statusSync({ status: STATUS.done, state: 'OPEN' }, { reopenGraceSeconds: 10_000 })
  assert.deepEqual(w.writes, ['close:COMPLETED'])
})

test('an empty Status never closes or reopens, on an open or a closed issue', async () => {
  for (const state of ['OPEN', 'CLOSED'] as const) {
    const r = await statusSync({ status: null, state }, { fieldName: 'Statut' })
    assert.deepEqual([r.writes, r.results], [[], ['skipped-empty-status']], state)
  }
})

test('a field_removed event (empty field name, Status cleared) does nothing', async () => {
  const r = await statusSync({ status: null, state: 'CLOSED' }, { fieldName: '' })
  assert.deepEqual(r.writes, [])
})

test('another issue field is ignored without reading the issue; an empty name proceeds', async () => {
  const other = await statusSync({ status: STATUS.done }, { fieldName: 'Prio' })
  assert.deepEqual([other.writes, other.results, other.mutations.length], [[], ['skipped-other-field'], 0])
  const empty = await statusSync({ status: STATUS.done }, { fieldName: '' })
  assert.deepEqual(empty.writes, ['close:COMPLETED'])
})

test('a stale event acts on the current Status, not on the one that fired it', async () => {
  // The event was about "In Progress" but the Status is Done by the time the run reads it.
  const r = await statusSync({ status: STATUS.done, state: 'OPEN' }, { fieldName: 'Statut' })
  assert.deepEqual(r.writes, ['close:COMPLETED'])
})

test('dry-run reports the close or the reopen and writes nothing', async () => {
  const close = await statusSync({ status: STATUS.pendingRelease }, { dryRun: true })
  assert.deepEqual([close.writes, close.mutations.length, close.results], [[], 0, ['dry-run-no-write']])
  const reopen = await statusSync({ status: STATUS.ready, state: 'CLOSED' }, { dryRun: true })
  assert.deepEqual([reopen.writes, reopen.mutations.length, reopen.results], [[], 0, ['dry-run-no-write']])
})

test('a node that is not an issue is skipped', async () => {
  const f = fakes(() => ({ node: { __typename: 'ProjectV2Item' } }))
  await closeStateSync(f, baseInputs)
  assert.equal(f.mutations.length, 0)
  assert.ok(f.logs.summary.includes('Result: skipped-not-an-issue'))
})

test('malformed or missing inputs fail before any call', async () => {
  for (const inputs of [{ issueNodeId: 'x; y' }, { issueNodeId: '' }, { issueNodeId: 'null' }, { sourceRepository: 'not a repo' }, { reopenGraceSeconds: -1 }, { reopenGraceSeconds: Number.NaN }]) {
    const r = await statusSync({ status: STATUS.done }, inputs)
    assert.equal(r.mutations.length, 0, JSON.stringify(inputs))
    assert.equal(r.logs.failed.length, 1, JSON.stringify(inputs))
  }
})
