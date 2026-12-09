// Shared test helper: runs the close-state-sync action on the stateful fake issue.
import { fakes, statusWorld, type StatusWorld, type WorldOptions } from '../../../lib/testing.ts'
import { closeStateSync, type Inputs } from './sync.ts'

export const baseInputs: Inputs = { issueNodeId: 'I_issue1', fieldName: 'Statut', sourceRepository: 'org/repo', dryRun: false, debug: false }

export interface SyncOpts {
  status: string | null
  state?: 'OPEN' | 'CLOSED'
  stateReason?: string | null
  /** Seconds before the fake clock at which the issue was closed (default: long ago). */
  closedAgo?: number
  world?: WorldOptions
}

/** A world holding an issue with the given Status and state; the clock is fixed so the grace window is exact. */
export function worldFor({ status, state = 'OPEN', stateReason = null, closedAgo = 3600, world = {} }: SyncOpts): StatusWorld {
  const w = statusWorld({ ...world, issue: { status, state, stateReason: state === 'CLOSED' ? (stateReason ?? 'COMPLETED') : null, ...world.issue } })
  if (state === 'CLOSED') w.issue.closedAt = new Date(w.clock.now - closedAgo * 1000).toISOString()
  return w
}

export async function statusSync(opts: SyncOpts, inputs: Partial<Inputs> = {}) {
  const w = worldFor(opts)
  await closeStateSync(w, { ...baseInputs, now: w.clock.now, ...inputs })
  const results = w.logs.summary.map((l) => /^Result: (.+)$/.exec(l)?.[1]).filter((r): r is string => Boolean(r))
  return { world: w, mutations: w.mutations, writes: w.writes, logs: w.logs, results }
}

export { fakes }
