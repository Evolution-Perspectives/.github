// The Prio rules shared by the actions: option names in urgency order and the reconciliation table
// that brings a child's Prio in line with its parent's. Option and field IDs are resolved live by name.

export const PRIO_FIELD = 'Prio'

/** Option names of the Prio issue field, most urgent first. The two spaces in the last one are in the field. */
export const PRIO_ORDER = ['🔥Urgent', '⚡Important', '🌿 Planifié', '💧 Secondaire', '🪼  Optionnel'] as const

export type PrioName = (typeof PRIO_ORDER)[number]

export const PRIO = {
  urgent: PRIO_ORDER[0],
  important: PRIO_ORDER[1],
  planned: PRIO_ORDER[2],
  secondary: PRIO_ORDER[3],
  optional: PRIO_ORDER[4]
} as const

/** 0 is the most urgent; null for a name that is not a Prio option. */
export function prioRank(name: string | null | undefined): number | null {
  const rank = PRIO_ORDER.indexOf(name as PrioName)
  return rank === -1 ? null : rank
}

export type Reconciliation = { kind: 'keep' } | { kind: 'set'; to: PrioName } | { kind: 'detach' }

const KEEP: Reconciliation = { kind: 'keep' }

/**
 * What happens to an open child whose parent has Prio `parent`:
 * - Optionnel: every child goes down to Optionnel.
 * - Secondaire, Planifié: a cap, children more urgent than the parent come down to its level.
 * - Important: a cap and a floor, Urgent and Planifié children become Important.
 * - Urgent: Important and Planifié children become Urgent; Secondaire and Optionnel children leave the parent.
 * An empty child always takes the parent's Prio. A parent without a known Prio changes nothing.
 */
export function reconcile(parent: string | null | undefined, child: string | null | undefined): Reconciliation {
  const p = prioRank(parent)
  if (p === null) return KEEP
  const to = PRIO_ORDER[p]!
  const c = prioRank(child)
  if (c === null) return child ? KEEP : { kind: 'set', to }
  const [urgent, important, planned, secondary, optional] = [0, 1, 2, 3, 4]
  switch (p) {
    case optional:
      return c === optional ? KEEP : { kind: 'set', to }
    case secondary:
    case planned:
      return c < p ? { kind: 'set', to } : KEEP
    case important:
      return c === urgent || c === planned ? { kind: 'set', to } : KEEP
    default: // urgent
      if (c === urgent) return KEEP
      return c === important || c === planned ? { kind: 'set', to } : { kind: 'detach' }
  }
}
