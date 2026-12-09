import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CLOSING_STATUSES,
  STATUS,
  STATUS_ORDER,
  closeReasonFor,
  isClosingStatus,
  pickStatusField,
  readIssueStatus,
  readStatusFieldOfProject,
  requireOptions,
  statusAfterClose,
  statusOf,
  withinGrace,
  writeStatus
} from './status.ts'
import { fakes, statusWorld } from './testing.ts'

test('the nine options are in board order and three of them close', () => {
  assert.equal(STATUS_ORDER.length, 9)
  assert.deepEqual([...CLOSING_STATUSES], [STATUS.done, STATUS.pendingRelease, STATUS.canceled])
  for (const name of STATUS_ORDER) assert.equal(isClosingStatus(name), CLOSING_STATUSES.includes(name), name)
  assert.equal(isClosingStatus(null), false)
})

test('every Status gives its close reason: Done and Pending Release complete, Canceled is not planned, the rest none', () => {
  assert.equal(closeReasonFor(STATUS.done), 'COMPLETED')
  assert.equal(closeReasonFor(STATUS.pendingRelease), 'COMPLETED')
  assert.equal(closeReasonFor(STATUS.canceled), 'NOT_PLANNED')
  for (const name of [STATUS.backlog, STATUS.ready, STATUS.inProgress, STATUS.paused, STATUS.pendingDeploy, STATUS.inReview]) {
    assert.equal(closeReasonFor(name), null, name)
  }
  assert.equal(closeReasonFor(null), null)
})

test('a close sets the Status from the reason, with the In Review and Pending Release rules', () => {
  const others = STATUS_ORDER.filter((s) => s !== STATUS.inReview && s !== STATUS.pendingRelease)
  for (const current of [...others, null]) {
    assert.deepEqual(statusAfterClose('completed', current), { kind: 'set', to: STATUS.done }, String(current))
    assert.deepEqual(statusAfterClose('not_planned', current), { kind: 'set', to: STATUS.canceled }, String(current))
    assert.deepEqual(statusAfterClose('duplicate', current), { kind: 'set', to: STATUS.canceled }, String(current))
  }
  assert.deepEqual(statusAfterClose('completed', STATUS.inReview), { kind: 'set', to: STATUS.pendingRelease })
  assert.deepEqual(statusAfterClose('completed', STATUS.pendingRelease), { kind: 'keep', reason: 'pending-release' })
  // Only a completed close is softened: a not planned close of a Pending Release issue is a Cancel.
  assert.deepEqual(statusAfterClose('not_planned', STATUS.pendingRelease), { kind: 'set', to: STATUS.canceled })
  assert.deepEqual(statusAfterClose('not_planned', STATUS.inReview), { kind: 'set', to: STATUS.canceled })
  assert.deepEqual(statusAfterClose('COMPLETED', STATUS.inReview), { kind: 'set', to: STATUS.pendingRelease })
  assert.deepEqual(statusAfterClose('reopened', null), { kind: 'unknown-reason' })
  assert.deepEqual(statusAfterClose('', null), { kind: 'unknown-reason' })
})

test('the grace window is strict, in seconds, and ignores a missing or unreadable date', () => {
  const now = Date.parse('2026-12-10T10:02:00Z')
  assert.equal(withinGrace('2026-12-10T10:01:00Z', now, 120), true)
  assert.equal(withinGrace('2026-12-10T10:00:00Z', now, 120), false) // exactly 120 s ago: outside
  assert.equal(withinGrace('2026-12-10T10:00:01Z', now, 120), true)
  assert.equal(withinGrace('2026-12-10T09:00:00Z', now, 120), false)
  assert.equal(withinGrace('2026-12-10T10:01:59Z', now, 0), false)
  assert.equal(withinGrace(null, now, 120), false)
  assert.equal(withinGrace('not a date', now, 120), false)
})

test('statusOf reads the Status among the issue field values and ignores other fields', () => {
  assert.equal(statusOf({ nodes: [{ name: '🌿 Planifié', field: { name: 'Prio' } }, { name: STATUS.done, field: { name: 'Statut' } }] }), STATUS.done)
  assert.equal(statusOf({ nodes: [{ name: '🌿 Planifié', field: { name: 'Prio' } }] }), null)
  assert.equal(statusOf({ nodes: [{}] }), null)
  assert.equal(statusOf(undefined), null)
})

test('pickStatusField maps option names to ids and is null without the field', () => {
  const field = pickStatusField({ nodes: [{ id: 'IFSS_p', name: 'Prio', options: [] }, { id: 'IFSS_s', name: 'Statut', options: [{ id: 'o1', name: STATUS.done }] }, {}] })
  assert.deepEqual(field, { id: 'IFSS_s', options: { [STATUS.done]: 'o1' } })
  assert.equal(pickStatusField({ nodes: [{ id: 'IFSS_p', name: 'Prio' }] }), null)
  assert.equal(pickStatusField(undefined), null)
})

test('requireOptions fails before any write on a missing field or option', () => {
  const field = { id: 'F', options: { [STATUS.done]: 'o1' } }
  assert.equal(requireOptions(field, [STATUS.done], 'org'), field)
  assert.throws(() => requireOptions(field, [STATUS.done, STATUS.canceled], 'org'), /❌ Canceled/)
  assert.throws(() => requireOptions(null, [STATUS.done], 'org'), /not found/)
})

test('readIssueStatus normalizes the issue, its Status and the live field; null for a non-issue', async () => {
  const world = statusWorld({ issue: { status: STATUS.inReview, state: 'CLOSED', stateReason: 'COMPLETED', closedAt: '2026-12-10T09:59:00Z' } })
  const issue = await readIssueStatus(world.graphql, 'I_issue1')
  assert.equal(issue?.ref, 'org/repo#7')
  assert.equal(issue?.status, STATUS.inReview)
  assert.equal(issue?.state, 'CLOSED')
  assert.equal(issue?.closedAt, '2026-12-10T09:59:00Z')
  assert.equal(Object.keys(issue?.field?.options ?? {}).length, 9)
  assert.equal(await readIssueStatus(fakes(() => ({ node: { __typename: 'PullRequest' } })).graphql, 'PR_1'), null)
  assert.equal(await readIssueStatus(fakes(() => ({ node: null })).graphql, 'I_gone'), null)
  assert.equal((await readIssueStatus(statusWorld({ field: false }).graphql, 'I_issue1'))?.field, null)
})

test('readStatusFieldOfProject reads the field of the organization that owns the project', async () => {
  const f = fakes(() => ({ node: { owner: { issueFields: { nodes: [{ id: 'IFSS_s', name: 'Statut', options: [{ id: 'o1', name: STATUS.backlog }] }] } } } }))
  assert.deepEqual(await readStatusFieldOfProject(f.graphql, 'PVT_x'), { id: 'IFSS_s', options: { [STATUS.backlog]: 'o1' } })
  assert.equal(await readStatusFieldOfProject(fakes(() => ({ node: { owner: { issueFields: { nodes: [] } } } })).graphql, 'PVT_x'), null)
})

test('writeStatus uses setIssueFieldValue with the live option id and never a project field mutation', async () => {
  const world = statusWorld()
  const issue = await readIssueStatus(world.graphql, 'I_issue1')
  await writeStatus(world.graphql, issue!.id, issue!.field!, STATUS.pendingRelease)
  assert.equal(world.mutations.length, 1)
  assert.match(world.mutations[0]!.query, /setIssueFieldValue/)
  assert.doesNotMatch(world.mutations[0]!.query, /updateProjectV2ItemFieldValue/)
  assert.equal(world.issue.status, STATUS.pendingRelease)
  await assert.rejects(writeStatus(world.graphql, issue!.id, issue!.field!, 'Nope'), /not found/)
  assert.equal(world.mutations.length, 1)
})

test('the stateful world applies close and reopen and stamps the close date', async () => {
  const world = statusWorld()
  await world.graphql('mutation($issueId: ID!, $reason: IssueClosedStateReason!) { closeIssue(input: {}) { x } }', { issueId: 'I_issue1', reason: 'COMPLETED' })
  assert.equal(world.issue.state, 'CLOSED')
  assert.equal(world.issue.closedAt, new Date(world.clock.now).toISOString())
  await world.graphql('mutation($issueId: ID!) { reopenIssue(input: {}) { x } }', { issueId: 'I_issue1' })
  assert.deepEqual([world.issue.state, world.issue.closedAt], ['OPEN', null])
  assert.deepEqual(world.writes, ['close:COMPLETED', 'reopen'])
})

test('an issue deleted after its event is not an error: readIssueStatus returns null, other failures are thrown', async () => {
  const gone = fakes(() => { throw new Error("Could not resolve to a node with the global id of 'I_gone'.") })
  assert.equal(await readIssueStatus(gone.graphql, 'I_gone'), null)
  const boom = fakes(() => { throw new Error('502 Bad Gateway') })
  await assert.rejects(readIssueStatus(boom.graphql, 'I_x'), /502/)
})
