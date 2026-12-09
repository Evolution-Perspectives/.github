// Tests for the add-to-project action: the source is imported directly and run against fakes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakes } from '../../../lib/testing.ts'
import { STATUS, STATUS_ORDER } from '../../../lib/status.ts'
import { addToProject, type Inputs } from './add.ts'

const PROJECT = 'PVT_kwDOtest'
const statusField = (names: readonly string[] = STATUS_ORDER) => ({
  id: 'IFSS_status',
  name: 'Statut',
  options: names.map((name) => ({ id: `opt-${name}`, name }))
})

interface Scenario {
  inputs?: Partial<Inputs>
  inProject?: boolean
  /** Fields of the organization; null leaves the Status field out. */
  fields?: unknown[]
  /** The Status the issue already has. */
  status?: string
  issue?: unknown
}

async function run({ inputs = {}, inProject = false, fields = [statusField()], status, issue }: Scenario) {
  const f = fakes(
    () => {
      if (issue !== undefined) return { node: issue }
      return {
        node: {
          id: 'I_1',
          number: 5,
          repository: { nameWithOwner: 'org/app', owner: { issueFields: { nodes: fields } } },
          issueFieldValues: { nodes: status ? [{ name: status, field: { name: 'Statut' } }] : [] },
          projectItems: { nodes: inProject ? [{ project: { id: PROJECT } }] : [] }
        }
      }
    },
    (query) => (/addProjectV2ItemById/.test(query) ? { addProjectV2ItemById: { item: { id: 'PVTI_new' } } } : {})
  )
  await addToProject(f, {
    projectId: PROJECT,
    issueNodeId: 'I_1',
    issueNumber: '5',
    sourceRepository: 'org/app',
    dryRun: false,
    debug: false,
    statusName: '',
    ...inputs
  })
  return { mutations: f.mutations, logs: f.logs }
}

test('adds the issue and sets the Status issue field, resolved by name', async () => {
  const { mutations } = await run({ inputs: { statusName: STATUS.backlog } })
  assert.equal(mutations.length, 2)
  assert.match(mutations[0]!.query, /addProjectV2ItemById/)
  assert.match(mutations[1]!.query, /setIssueFieldValue/)
  assert.doesNotMatch(mutations[1]!.query, /updateProjectV2ItemFieldValue/)
  assert.deepEqual([mutations[1]!.vars.issueId, mutations[1]!.vars.fieldId, mutations[1]!.vars.optionId], ['I_1', 'IFSS_status', `opt-${STATUS.backlog}`])
})

test('the field and option IDs come from the live organization', async () => {
  const live = { id: 'IFSS_other', name: 'Statut', options: [{ id: 'renumbered', name: STATUS.backlog }] }
  const { mutations } = await run({ inputs: { statusName: STATUS.backlog }, fields: [live] })
  assert.deepEqual([mutations[1]!.vars.fieldId, mutations[1]!.vars.optionId], ['IFSS_other', 'renumbered'])
})

test('no status name means the issue is added with no Status write', async () => {
  const { mutations } = await run({})
  assert.equal(mutations.length, 1)
})

test('a Status the issue already has is kept', async () => {
  const { mutations } = await run({ inputs: { statusName: STATUS.backlog }, status: STATUS.inProgress })
  assert.equal(mutations.length, 1)
  assert.match(mutations[0]!.query, /addProjectV2ItemById/)
})

test('an unknown Status name, a missing option or no Status field fails before the issue is added', async () => {
  for (const [name, fields] of [
    ['Nope', [statusField()]],
    [STATUS.backlog, [statusField(STATUS_ORDER.filter((s) => s !== STATUS.backlog))]],
    [STATUS.backlog, []]
  ] as const) {
    const { mutations, logs } = await run({ inputs: { statusName: name }, fields: [...fields] })
    assert.equal(mutations.length, 0, name)
    assert.equal(logs.failed.length, 1, name)
  }
})

test('an issue already in the project is left alone', async () => {
  const { mutations, logs } = await run({ inputs: { statusName: STATUS.backlog }, inProject: true })
  assert.equal(mutations.length, 0)
  assert.ok(logs.summary.includes('Status: already-present'))
})

test('dry-run writes nothing', async () => {
  const { mutations, logs } = await run({ inputs: { statusName: STATUS.backlog, dryRun: true } })
  assert.equal(mutations.length, 0)
  assert.ok(logs.summary.includes('Status: dry-run'))
})

test('a malformed node id is rejected before any call', async () => {
  const { mutations, logs } = await run({ inputs: { issueNodeId: "x'; throw 1; //" } })
  assert.equal(mutations.length, 0)
  assert.equal(logs.failed.length, 1)
})

test('missing project or issue ids fail before any call', async () => {
  for (const inputs of [{ projectId: '' }, { issueNodeId: 'null' }, { projectId: 'a b' }]) {
    const { mutations, logs } = await run({ inputs })
    assert.equal(mutations.length, 0, JSON.stringify(inputs))
    assert.equal(logs.failed.length, 1, JSON.stringify(inputs))
  }
})

test('an unknown issue fails the run', async () => {
  const { mutations, logs } = await run({ issue: null })
  assert.equal(mutations.length, 0)
  assert.equal(logs.failed.length, 1)
})

// ---------- Prio inherited from the parent

const PRIO_OPTIONS = ['🔥Urgent', '⚡Important', '🌿 Planifié', '💧 Secondaire', '🪼  Optionnel'].map((name) => ({ id: `opt-${name}`, name }))
const prioValue = (name: string) => ({ nodes: [{ name, field: { name: 'Prio' } }] })

function issueWithPrio(over: { own?: string; parent?: string | null } = {}) {
  return {
    id: 'I_1',
    number: 5,
    repository: { nameWithOwner: 'org/app', owner: { issueFields: { nodes: [{ id: 'IFSS_prio', name: 'Prio', options: PRIO_OPTIONS }] } } },
    issueFieldValues: over.own ? prioValue(over.own) : { nodes: [] },
    parent: over.parent === null ? null : { issueFieldValues: over.parent ? prioValue(over.parent) : { nodes: [] } },
    projectItems: { nodes: [] }
  }
}

test('a new issue with a Prio-bearing parent and no Prio of its own takes the parent Prio', async () => {
  const { mutations } = await run({ issue: issueWithPrio({ parent: '🌿 Planifié' }) })
  assert.equal(mutations.length, 2)
  assert.match(mutations[1]!.query, /setIssueFieldValue/)
  assert.deepEqual([mutations[1]!.vars.issueId, mutations[1]!.vars.fieldId, mutations[1]!.vars.optionId], ['I_1', 'IFSS_prio', 'opt-🌿 Planifié'])
})

test('an issue that already has a Prio keeps it', async () => {
  const { mutations } = await run({ issue: issueWithPrio({ own: '💧 Secondaire', parent: '🔥Urgent' }) })
  assert.equal(mutations.length, 1)
})

test('no parent, or a parent without Prio, writes no Prio', async () => {
  assert.equal((await run({ issue: issueWithPrio({ parent: null }) })).mutations.length, 1)
  assert.equal((await run({ issue: issueWithPrio({ parent: undefined }) })).mutations.length, 1)
})

test('dry run and an issue already in the project write no Prio', async () => {
  assert.equal((await run({ issue: issueWithPrio({ parent: '🌿 Planifié' }), inputs: { dryRun: true } })).mutations.length, 0)
  const present = { ...issueWithPrio({ parent: '🌿 Planifié' }), projectItems: { nodes: [{ project: { id: PROJECT } }] } }
  assert.equal((await run({ issue: present })).mutations.length, 0)
})
