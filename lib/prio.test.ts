import test from 'node:test'
import assert from 'node:assert/strict'
import { PRIO, prioRank, reconcile, type Reconciliation } from './prio.ts'

const { urgent: U, important: I, planned: P, secondary: S, optional: O } = PRIO
const keep: Reconciliation = { kind: 'keep' }
const set = (to: string): Reconciliation => ({ kind: 'set', to }) as Reconciliation
const detach: Reconciliation = { kind: 'detach' }

// Rows: the child. Columns: the parent Urgent, Important, Planifié, Secondaire, Optionnel.
const TABLE: [child: string, expected: Reconciliation[]][] = [
  [U, [keep, set(I), set(P), set(S), set(O)]],
  [I, [set(U), keep, set(P), set(S), set(O)]],
  [P, [set(U), set(I), keep, set(S), set(O)]],
  [S, [detach, keep, keep, keep, set(O)]],
  [O, [detach, keep, keep, keep, keep]]
]
const PARENTS = [U, I, P, S, O]

test('reconcile follows the whole table', () => {
  for (const [child, row] of TABLE) {
    PARENTS.forEach((parent, i) => assert.deepEqual(reconcile(parent, child), row[i], `child ${child} under ${parent}`))
  }
})

test('an empty child takes the parent Prio, whatever it is', () => {
  for (const parent of PARENTS) {
    assert.deepEqual(reconcile(parent, null), set(parent))
    assert.deepEqual(reconcile(parent, undefined), set(parent))
  }
})

test('a parent without a Prio changes nothing', () => {
  for (const child of [null, U, S]) assert.deepEqual(reconcile(null, child), keep)
  assert.deepEqual(reconcile('not a prio', U), keep)
})

test('a child with an unknown value is left alone', () => {
  assert.deepEqual(reconcile(U, 'Something else'), keep)
})

test('prioRank orders the options and rejects other names', () => {
  assert.deepEqual(PARENTS.map(prioRank), [0, 1, 2, 3, 4])
  assert.equal(prioRank('nope'), null)
  assert.equal(prioRank(null), null)
})
