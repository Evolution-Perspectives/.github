// Tests for the close-status-sync action (issue close -> Status issue field), run against the stateful fake issue.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakes, statusWorld, type WorldOptions } from '../../../lib/testing.ts'
import { STATUS, STATUS_ORDER } from '../../../lib/status.ts'
import { closeStatusSync, type Inputs } from './sync.ts'

const baseInputs = (stateReason: string): Inputs => ({
  issueNodeId: 'I_issue1',
  stateReason,
  sourceRepository: 'org/repo',
  projectId: 'PVT_kwDOtestproject',
  dryRun: false,
  debug: false
})

/** Runs the action on an issue holding the given Status. */
async function closeSync(stateReason: string, status: string | null, inputs: Partial<Inputs> = {}, world: WorldOptions = {}) {
  const w = statusWorld({ ...world, issue: { status, state: 'CLOSED', stateReason: 'COMPLETED', ...world.issue } })
  await closeStatusSync(w, { ...baseInputs(stateReason), ...inputs })
  const results = w.logs.summary.map((l) => /^Status: (skipped-.+|updated|dry-run-no-write)$/.exec(l)?.[1]).filter((r): r is string => Boolean(r))
  return { world: w, writes: w.writes, results, logs: w.logs }
}

test('a completed close sets Done from every Status except In Review and Pending Release', async () => {
  for (const status of STATUS_ORDER.filter((s) => ![STATUS.inReview, STATUS.pendingRelease, STATUS.done, STATUS.canceled].includes(s as never))) {
    const { writes, world } = await closeSync('completed', status)
    assert.deepEqual(writes, [`status:${STATUS.done}`], status)
    assert.equal(world.issue.status, STATUS.done)
  }
  const empty = await closeSync('completed', null)
  assert.deepEqual(empty.writes, [`status:${STATUS.done}`])
  const fromCanceled = await closeSync('completed', STATUS.canceled)
  assert.deepEqual(fromCanceled.writes, [`status:${STATUS.done}`])
})

test('closing from In Review sets Pending Release', async () => {
  const { writes, world } = await closeSync('completed', STATUS.inReview)
  assert.deepEqual(writes, [`status:${STATUS.pendingRelease}`])
  assert.match(world.mutations[0]!.query, /setIssueFieldValue/)
  assert.doesNotMatch(world.mutations[0]!.query, /updateProjectV2ItemFieldValue/)
})

test('closing never overwrites Pending Release', async () => {
  const { writes, results } = await closeSync('completed', STATUS.pendingRelease)
  assert.deepEqual(writes, [])
  assert.deepEqual(results, ['skipped-keep-pending-release'])
})

test('closing when already Done writes nothing', async () => {
  const { writes, results } = await closeSync('completed', STATUS.done)
  assert.deepEqual(writes, [])
  assert.deepEqual(results, ['skipped-already-in-sync'])
})

test('not planned and duplicate close to Canceled, even from Pending Release or In Review', async () => {
  for (const stateReason of ['not_planned', 'duplicate']) {
    for (const status of [STATUS.pendingRelease, STATUS.inReview, STATUS.inProgress, null]) {
      const { writes } = await closeSync(stateReason, status)
      assert.deepEqual(writes, [`status:${STATUS.canceled}`], `${stateReason} ${status}`)
    }
    assert.deepEqual((await closeSync(stateReason, STATUS.canceled)).writes, [], stateReason)
  }
})

test('dry-run writes nothing and says what it would do', async () => {
  const { writes, results, logs } = await closeSync('completed', STATUS.inReview, { dryRun: true })
  assert.deepEqual(writes, [])
  assert.deepEqual(results, ['dry-run-no-write'])
  assert.match(logs.info.join('\n'), /Would set Status .* to "📤 Pending Release"/)
})

test('an unrecognized close reason writes nothing and does not read the issue', async () => {
  const { writes, world, results } = await closeSync('something_else', STATUS.inReview)
  assert.deepEqual([writes, world.mutations.length, results], [[], 0, ['skipped-unrecognized-reason']])
  assert.equal(world.logs.warning.length, 1)
})

test('the close reason is matched case-insensitively', async () => {
  assert.deepEqual((await closeSync('COMPLETED', STATUS.inProgress)).writes, [`status:${STATUS.done}`])
})

test('the field and option IDs are resolved live by name, not stored in the code', async () => {
  const w = statusWorld({ issue: { status: STATUS.inProgress } })
  const original = w.graphql
  // Renumber the live options: the write must carry whatever the organization returns now.
  const renumbered = (async (query: string, vars?: Record<string, unknown>) => {
    const res = (await original(query, vars)) as { node?: { repository?: { owner?: { issueFields?: { nodes?: { id: string; options: { id: string; name: string }[] }[] } } } } }
    for (const f of res.node?.repository?.owner?.issueFields?.nodes ?? []) {
      f.id = 'IFSS_renumbered'
      f.options = f.options.map((o) => ({ ...o, id: `x-${o.id}` }))
    }
    return res
  }) as typeof w.graphql
  const mutations: Record<string, unknown>[] = []
  await closeStatusSync(
    { graphql: ((q: string, v?: Record<string, unknown>) => (/^\s*mutation/.test(q) ? (mutations.push(v ?? {}), {}) : renumbered(q, v))) as typeof w.graphql, core: w.core },
    baseInputs('completed')
  )
  assert.equal(mutations.length, 1)
  assert.equal(mutations[0]!.fieldId, 'IFSS_renumbered')
  assert.match(String(mutations[0]!.optionId), /^x-opt-/)
})

test('a missing Status option, or no Status field at all, fails before any write', async () => {
  const noDone = await closeSync('completed', STATUS.inProgress, {}, { options: STATUS_ORDER.filter((s) => s !== STATUS.done) })
  assert.deepEqual([noDone.writes, noDone.world.mutations.length, noDone.logs.failed.length], [[], 0, 1])
  assert.match(noDone.logs.failed[0]!, /🏆 Done/)
  const noField = await closeSync('completed', STATUS.inProgress, {}, { field: false })
  assert.deepEqual([noField.world.mutations.length, noField.logs.failed.length], [0, 1])
  assert.match(noField.logs.failed[0]!, /not found/)
})

test('a node that is not an issue is skipped', async () => {
  const f = fakes(() => ({ node: { __typename: 'PullRequest' } }))
  await closeStatusSync(f, baseInputs('completed'))
  assert.equal(f.mutations.length, 0)
  assert.ok(f.logs.summary.includes('Status: skipped-not-an-issue'))
})

test('an issue outside the project is handled like any other (Status is an issue field)', async () => {
  const { writes } = await closeSync('completed', STATUS.inProgress, { projectId: '' })
  assert.deepEqual(writes, [`status:${STATUS.done}`])
})

test('malformed or missing inputs fail before any call', async () => {
  for (const inputs of [{ issueNodeId: 'x; y' }, { issueNodeId: '' }, { issueNodeId: 'null' }, { projectId: 'a b' }, { sourceRepository: 'not a repo' }]) {
    const r = await closeSync('completed', STATUS.inProgress, inputs)
    assert.equal(r.world.mutations.length, 0, JSON.stringify(inputs))
    assert.equal(r.logs.failed.length, 1, JSON.stringify(inputs))
  }
})
