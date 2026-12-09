// Tests for the prio-propagate action: the reconciliation table applied to a sub-issue tree, against a stateful fake.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PRIO } from '../../../lib/prio.ts'
import { fakes } from '../../../lib/testing.ts'
import { BACKLOG_STATUS, propagatePrio, type Inputs } from './propagate.ts'

const PROJECT = 'PVT_kwDOtestproject'
const { urgent: U, important: I, planned: P, secondary: S, optional: O } = PRIO
const OPTION_ID = (name: string): string => `opt-${name}`

interface Node {
  id: string
  state?: 'OPEN' | 'CLOSED'
  prio?: string | null
  children?: string[]
}

/** A tree of issues keyed by id; queries read it and the mutations change it. */
function tree(nodes: Node[], opts: { failSet?: string[]; prioField?: boolean; statusOptions?: string[] } = {}) {
  const issues = new Map(nodes.map((n) => [n.id, { state: 'OPEN', prio: null, children: [], ...n }] as const))
  const detached: string[] = []
  const statuses: string[] = []
  const numberOf = (id: string): number => Number(id.replace(/\D/g, '')) || 1
  const view = (id: string) => {
    const n = issues.get(id)!
    return {
      id,
      number: numberOf(id),
      state: n.state,
      repository: { nameWithOwner: 'org/repo' },
      issueFieldValues: { nodes: n.prio ? [{ name: n.prio, field: { name: 'Prio' } }] : [] }
    }
  }
  const f = fakes(
    (query, vars) => {
      const id = vars.id as string
      if (/subIssues/.test(query)) {
        return { node: { subIssues: { pageInfo: { hasNextPage: false }, nodes: (issues.get(id)!.children ?? []).map(view) } } }
      }
      const statusField = { id: 'IFSS_status', name: 'Statut', options: (opts.statusOptions ?? [BACKLOG_STATUS]).map((name) => ({ id: `opt-status-${name}`, name })) }
      const fields = [
        ...(opts.prioField === false ? [] : [{ id: 'IFSS_prio', name: 'Prio', options: ['🔥Urgent', '⚡Important', '🌿 Planifié', '💧 Secondaire', '🪼  Optionnel'].map((name) => ({ id: OPTION_ID(name), name })) }]),
        statusField
      ]
      const base = view(id)
      return { node: { ...base, repository: { nameWithOwner: 'org/repo', owner: { issueFields: { nodes: fields } } } } }
    },
    (query, vars) => {
      if (/setIssueFieldValue/.test(query) && vars.fieldId === 'IFSS_status') {
        statuses.push(`${vars.issueId}:${vars.optionId}`)
      } else if (/setIssueFieldValue/.test(query)) {
        if (opts.failSet?.includes(vars.issueId as string)) throw new Error('boom')
        const name = ['🔥Urgent', '⚡Important', '🌿 Planifié', '💧 Secondaire', '🪼  Optionnel'].find((n) => OPTION_ID(n) === vars.optionId)!
        issues.get(vars.issueId as string)!.prio = name
      } else if (/removeSubIssue/.test(query)) {
        const parent = issues.get(vars.issueId as string)!
        parent.children = (parent.children ?? []).filter((c) => c !== vars.subIssueId)
        detached.push(vars.subIssueId as string)
      } else if (/addProjectV2ItemById/.test(query)) {
        return { addProjectV2ItemById: { item: { id: `item-${vars.contentId}` } } }
      }
      return {}
    }
  )
  return { ...f, issues, detached, statuses }
}

const inputs = (over: Partial<Inputs> = {}): Inputs => ({
  issueNodeId: 'I_root',
  fieldName: 'Prio',
  sourceRepository: 'org/repo',
  projectId: PROJECT,
  maxWrites: 100,
  dryRun: false,
  debug: false,
  ...over
})

const prios = (t: ReturnType<typeof tree>, ...ids: string[]) => ids.map((id) => t.issues.get(id)!.prio)

test('a parent set to Optionnel forces every open child and grandchild down, and ignores closed ones', async () => {
  const t = tree([
    { id: 'I_root', prio: O, children: ['I_a', 'I_b', 'I_closed'] },
    { id: 'I_a', prio: P, children: ['I_a1'] },
    { id: 'I_a1', prio: I },
    { id: 'I_b', prio: U },
    { id: 'I_closed', prio: U, state: 'CLOSED', children: ['I_c1'] },
    { id: 'I_c1', prio: U }
  ])
  await propagatePrio(t, inputs())
  assert.deepEqual(prios(t, 'I_a', 'I_a1', 'I_b', 'I_closed', 'I_c1'), [O, O, O, U, U])
  assert.deepEqual(t.logs.failed, [])
})

test('Important caps Urgent, raises Planifié and keeps Secondaire and Optionnel', async () => {
  const t = tree([
    { id: 'I_root', prio: I, children: ['I_u', 'I_p', 'I_s', 'I_o'] },
    { id: 'I_u', prio: U },
    { id: 'I_p', prio: P },
    { id: 'I_s', prio: S },
    { id: 'I_o', prio: O }
  ])
  await propagatePrio(t, inputs())
  assert.deepEqual(prios(t, 'I_u', 'I_p', 'I_s', 'I_o'), [I, I, S, O])
})

test('Urgent raises Planifié, Important and empty, and detaches Secondaire and Optionnel to Backlog', async () => {
  const t = tree([
    { id: 'I_root', prio: U, children: ['I_p', 'I_i', 'I_e', 'I_s', 'I_o'] },
    { id: 'I_p', prio: P },
    { id: 'I_i', prio: I },
    { id: 'I_e', prio: null },
    { id: 'I_s', prio: S, children: ['I_s1'] },
    { id: 'I_s1', prio: O },
    { id: 'I_o', prio: O }
  ])
  await propagatePrio(t, inputs())
  assert.deepEqual(prios(t, 'I_p', 'I_i', 'I_e'), [U, U, U])
  assert.deepEqual(t.detached, ['I_s', 'I_o'])
  assert.deepEqual(t.issues.get('I_root')!.children, ['I_p', 'I_i', 'I_e'])
  assert.deepEqual(t.statuses, [`I_s:opt-status-${BACKLOG_STATUS}`, `I_o:opt-status-${BACKLOG_STATUS}`])
  assert.ok(t.mutations.every((m) => !/updateProjectV2ItemFieldValue/.test(m.query)), 'Status is written through the issue field only')
  // The detached issues keep their own Prio and their own subtree.
  assert.deepEqual(prios(t, 'I_s', 'I_o', 'I_s1'), [S, O, O])
  assert.deepEqual(t.issues.get('I_s')!.children, ['I_s1'])
})

test('a second run on a reconciled tree writes nothing', async () => {
  const t = tree([
    { id: 'I_root', prio: S, children: ['I_a'] },
    { id: 'I_a', prio: I, children: ['I_b'] },
    { id: 'I_b', prio: U }
  ])
  await propagatePrio(t, inputs())
  const first = t.mutations.length
  assert.equal(first, 2)
  await propagatePrio(t, inputs())
  assert.equal(t.mutations.length, first)
})

test('dry run reports and writes nothing', async () => {
  const t = tree([{ id: 'I_root', prio: O, children: ['I_a'] }, { id: 'I_a', prio: U }])
  await propagatePrio(t, inputs({ dryRun: true }))
  assert.equal(t.mutations.length, 0)
  assert.ok(t.logs.info.some((l) => l.startsWith('[dry-run] Would set Prio of org/repo#1')))
  assert.ok(t.logs.summary.some((l) => l.includes('DRY RUN')))
})

test('another field, a parent without Prio, or no Prio field do nothing', async () => {
  const other = tree([{ id: 'I_root', prio: O, children: ['I_a'] }, { id: 'I_a', prio: U }])
  await propagatePrio(other, inputs({ fieldName: 'Effort' }))
  assert.equal(other.mutations.length, 0)

  const blank = tree([{ id: 'I_root', prio: null, children: ['I_a'] }, { id: 'I_a', prio: U }])
  await propagatePrio(blank, inputs())
  assert.equal(blank.mutations.length, 0)
  assert.deepEqual(blank.logs.failed, [])

  const missing = tree([{ id: 'I_root', prio: O }], { prioField: false })
  await propagatePrio(missing, inputs())
  assert.match(missing.logs.failed[0] ?? '', /not found/)
})

test('an empty field name from an unknown payload shape still runs', async () => {
  const t = tree([{ id: 'I_root', prio: O, children: ['I_a'] }, { id: 'I_a', prio: P }])
  await propagatePrio(t, inputs({ fieldName: '' }))
  assert.deepEqual(prios(t, 'I_a'), [O])
})

test('a failure on one child does not stop the others and fails the run', async () => {
  const t = tree([{ id: 'I_root', prio: O, children: ['I_a', 'I_b'] }, { id: 'I_a', prio: P }, { id: 'I_b', prio: P }], { failSet: ['I_a'] })
  await propagatePrio(t, inputs())
  assert.deepEqual(prios(t, 'I_a', 'I_b'), [P, O])
  assert.match(t.logs.failed[0] ?? '', /1 change\(s\) failed/)
})

test('the write cap stops the walk and says so', async () => {
  const t = tree([{ id: 'I_root', prio: O, children: ['I_a', 'I_b', 'I_c'] }, { id: 'I_a', prio: P }, { id: 'I_b', prio: P }, { id: 'I_c', prio: P }])
  await propagatePrio(t, inputs({ maxWrites: 2 }))
  assert.deepEqual(prios(t, 'I_a', 'I_b', 'I_c'), [O, O, P])
  assert.ok(t.logs.warning.some((w) => w.includes('Write cap of 2')))
})

test('malformed or missing inputs fail before any call', async () => {
  const t = tree([{ id: 'I_root', prio: O }])
  await propagatePrio(t, inputs({ issueNodeId: '' }))
  await propagatePrio(t, inputs({ issueNodeId: 'bad id!' }))
  await propagatePrio(t, inputs({ sourceRepository: 'not a repo' }))
  assert.equal(t.logs.failed.length, 3)
  assert.equal(t.mutations.length, 0)
})

test('a detach without the Backlog option fails before the sub-issue is removed', async () => {
  const t = tree(
    [
      { id: 'I_root', prio: U, children: ['I_s'] },
      { id: 'I_s', prio: S }
    ],
    { statusOptions: ['🏆 Done'] }
  )
  await propagatePrio(t, inputs())
  assert.deepEqual(t.detached, [])
  assert.deepEqual(t.statuses, [])
  assert.deepEqual(t.issues.get('I_root')!.children, ['I_s'])
  assert.equal(t.logs.failed.length, 1)
  assert.match(t.logs.warning.join('\n'), /Backlog/)
})
