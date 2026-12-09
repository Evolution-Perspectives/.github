// The two directions together: close -> Status (close-status-sync) and Status -> close (close-state-sync), run
// against the same stateful issue, replaying the events GitHub would fire for each write, in order.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CLOSING_STATUSES, STATUS, STATUS_ORDER } from '../../../lib/status.ts'
import { statusWorld, type StatusWorld } from '../../../lib/testing.ts'
import { closeStatusSync } from '../../close-status-sync/src/sync.ts'
import { closeStateSync } from './sync.ts'

type Event = { kind: 'status' } | { kind: 'closed'; reason: string }

interface Settled {
  world: StatusWorld
  /** The writes made, in order, after the starting event. */
  writes: string[]
  /** How many events were processed. */
  events: number
}

const reasonOf = (stateReason: string | null): string => (stateReason ?? 'completed').toLowerCase()

/** Replays events until none is left: each write of an action fires the event its repository's caller would receive. */
async function settle(world: StatusWorld, first: Event[], opts: { skipFirst?: number } = {}): Promise<Settled> {
  const queue = [...first]
  const start = world.writes.length
  let events = 0
  while (queue.length > 0) {
    assert.ok(events < 20, `no convergence after ${events} events: ${world.writes.join(', ')}`)
    const event = queue.shift()!
    events++
    const before = world.writes.length
    if (event.kind === 'status') {
      await closeStateSync(world, { issueNodeId: 'I_issue1', fieldName: 'Statut', sourceRepository: 'org/repo', dryRun: false, debug: false, now: world.clock.now })
    } else {
      await closeStatusSync(world, { issueNodeId: 'I_issue1', stateReason: event.reason, sourceRepository: 'org/repo', projectId: '', dryRun: false, debug: false })
    }
    for (const write of world.writes.slice(before)) {
      if (write.startsWith('status:')) queue.push({ kind: 'status' })
      else if (write.startsWith('close:')) queue.push({ kind: 'closed', reason: reasonOf(world.issue.stateReason) })
    }
  }
  void opts
  return { world, writes: world.writes.slice(start), events }
}

/** A person closes the issue in the UI: the state changes, then `issues: closed` fires. */
function handClose(world: StatusWorld, reason: 'COMPLETED' | 'NOT_PLANNED' | 'DUPLICATE'): Event {
  world.issue.state = 'CLOSED'
  world.issue.stateReason = reason
  world.issue.closedAt = new Date(world.clock.now).toISOString()
  return { kind: 'closed', reason: reason.toLowerCase() }
}

/** A person moves the Status (board, sidebar, API): the value changes, then `field_added` fires. */
function moveStatus(world: StatusWorld, to: string | null): Event {
  world.issue.status = to
  return { kind: 'status' }
}

const minutes = (world: StatusWorld, n: number): void => {
  world.clock.now += n * 60_000
}

test('closed by hand from In Review: Pending Release, and the Status event finds it closed and writes nothing', async () => {
  const world = statusWorld({ issue: { status: STATUS.inReview } })
  const r = await settle(world, [handClose(world, 'COMPLETED')])
  assert.deepEqual(r.writes, [`status:${STATUS.pendingRelease}`])
  assert.deepEqual([world.issue.state, world.issue.status], ['CLOSED', STATUS.pendingRelease])
})

test('moved to Pending Release on an open issue: closed, and the close event keeps the Status', async () => {
  const world = statusWorld({ issue: { status: STATUS.inReview } })
  const r = await settle(world, [moveStatus(world, STATUS.pendingRelease)])
  assert.deepEqual(r.writes, ['close:COMPLETED'])
  assert.deepEqual([world.issue.state, world.issue.status], ['CLOSED', STATUS.pendingRelease])
})

test('moved to Done, then to Canceled: each closes with its reason, with no loop', async () => {
  const world = statusWorld({ issue: { status: STATUS.inProgress } })
  assert.deepEqual((await settle(world, [moveStatus(world, STATUS.done)])).writes, ['close:COMPLETED'])
  minutes(world, 10)
  assert.deepEqual((await settle(world, [moveStatus(world, STATUS.canceled)])).writes, ['close:NOT_PLANNED'])
  assert.deepEqual([world.issue.state, world.issue.stateReason, world.issue.status], ['CLOSED', 'NOT_PLANNED', STATUS.canceled])
})

test('dragged back to an active Status after the grace window: reopened, nothing else fires', async () => {
  const world = statusWorld({ issue: { status: STATUS.pendingRelease, state: 'CLOSED', stateReason: 'COMPLETED', closedAt: new Date(Date.parse('2026-12-10T09:00:00Z')).toISOString() } })
  const r = await settle(world, [moveStatus(world, STATUS.inProgress)])
  assert.deepEqual(r.writes, ['reopen'])
  assert.deepEqual([world.issue.state, world.issue.status], ['OPEN', STATUS.inProgress])
})

test('the reopen race: a Status event processed right after a hand close does not reopen the issue', async () => {
  const world = statusWorld({ issue: { status: STATUS.inProgress } })
  // A Status event queued earlier (the move to In Progress) is processed after the close, before the close caller.
  const closed = handClose(world, 'COMPLETED')
  const r = await settle(world, [{ kind: 'status' }, closed])
  assert.deepEqual(r.writes, [`status:${STATUS.done}`])
  assert.deepEqual([world.issue.state, world.issue.status], ['CLOSED', STATUS.done])
})

test('the same race with the grace window off would reopen: the window is what prevents it', async () => {
  const world = statusWorld({ issue: { status: STATUS.inProgress } })
  handClose(world, 'COMPLETED')
  await closeStateSync(world, { issueNodeId: 'I_issue1', fieldName: 'Statut', sourceRepository: 'org/repo', dryRun: false, debug: false, now: world.clock.now, reopenGraceSeconds: 0 })
  assert.deepEqual(world.writes, ['reopen'])
})

test('a cleared Status on a closed issue changes nothing; the next close event aligns it', async () => {
  const world = statusWorld({ issue: { status: STATUS.done, state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-12-10T08:00:00Z' } })
  assert.deepEqual((await settle(world, [moveStatus(world, null)])).writes, [])
  assert.equal(world.issue.state, 'CLOSED')
  const r = await settle(world, [{ kind: 'closed', reason: 'completed' }])
  assert.deepEqual(r.writes, [`status:${STATUS.done}`])
})

test('two quick moves in a row: both events act on the current Status and the issue ends consistent', async () => {
  const world = statusWorld({ issue: { status: STATUS.inProgress } })
  const first = moveStatus(world, STATUS.inReview)
  const second = moveStatus(world, STATUS.pendingRelease)
  const r = await settle(world, [first, second])
  assert.deepEqual(r.writes, ['close:COMPLETED'])
  assert.deepEqual([world.issue.state, world.issue.status], ['CLOSED', STATUS.pendingRelease])
})

// ---------- the whole matrix: every starting Status, every trigger, bounded and consistent

const NOT_GRACE_MINUTES = 10

test('a hand close from every Status and every reason converges in at most one write, to a consistent state', async () => {
  for (const status of [...STATUS_ORDER, null]) {
    for (const reason of ['COMPLETED', 'NOT_PLANNED', 'DUPLICATE'] as const) {
      const world = statusWorld({ issue: { status } })
      const r = await settle(world, [handClose(world, reason)])
      const label = `${status} + ${reason}`
      assert.ok(r.writes.length <= 1, `${label}: ${r.writes.join(', ')}`)
      assert.equal(world.issue.state, 'CLOSED', label)
      assert.equal(world.issue.stateReason, reason, label)
      const expected = reason === 'COMPLETED' ? (status === STATUS.inReview || status === STATUS.pendingRelease ? STATUS.pendingRelease : STATUS.done) : STATUS.canceled
      assert.equal(world.issue.status, expected, label)
    }
  }
})

test('a Status move to every option from an open or a closed issue converges in at most one write, to a consistent state', async () => {
  for (const to of STATUS_ORDER) {
    for (const from of ['OPEN', 'CLOSED_COMPLETED', 'CLOSED_NOT_PLANNED'] as const) {
      const world = statusWorld({
        issue:
          from === 'OPEN'
            ? { status: STATUS.inProgress }
            : { status: from === 'CLOSED_COMPLETED' ? STATUS.done : STATUS.canceled, state: 'CLOSED', stateReason: from === 'CLOSED_COMPLETED' ? 'COMPLETED' : 'NOT_PLANNED', closedAt: '2026-12-10T08:00:00Z' }
      })
      minutes(world, NOT_GRACE_MINUTES)
      const label = `${from} -> ${to}`
      const r = await settle(world, [moveStatus(world, to)])
      assert.ok(r.writes.length <= 1, `${label}: ${r.writes.join(', ')}`)
      assert.equal(world.issue.status, to, `${label}: the moved Status is never overwritten`)
      assert.equal(world.issue.state, CLOSING_STATUSES.includes(to) ? 'CLOSED' : 'OPEN', label)
      if (to === STATUS.done) assert.equal(world.issue.stateReason, 'COMPLETED', label)
      if (to === STATUS.canceled) assert.equal(world.issue.stateReason, 'NOT_PLANNED', label)
      if (to === STATUS.pendingRelease && from === 'CLOSED_NOT_PLANNED') assert.equal(world.issue.stateReason, 'NOT_PLANNED', `${label}: left alone`)
    }
  }
})

test('replaying the same events on a settled issue writes nothing (idempotence)', async () => {
  for (const status of STATUS_ORDER) {
    const world = statusWorld({ issue: { status } })
    minutes(world, NOT_GRACE_MINUTES)
    await settle(world, [moveStatus(world, status)])
    // A close event only exists for a closed issue.
    const replay: Event[] = world.issue.state === 'CLOSED' ? [{ kind: 'closed', reason: reasonOf(world.issue.stateReason) }] : []
    const again = await settle(world, [{ kind: 'status' }, ...replay, { kind: 'status' }])
    assert.deepEqual(again.writes, [], status)
  }
})
