// Typed fakes used by the tests of every action. Not part of any bundle.
import type { CoreLike, GraphQL } from './types.ts'

export interface FakeLogs {
  info: string[]
  warning: string[]
  failed: string[]
  summary: string[]
  secrets: string[]
}

export interface Mutation {
  query: string
  vars: Record<string, unknown>
}

export interface Fakes {
  graphql: GraphQL
  core: CoreLike
  mutations: Mutation[]
  logs: FakeLogs
}

export type QueryHandler = (query: string, vars: Record<string, unknown>) => unknown
export type MutationHandler = (query: string, vars: Record<string, unknown>) => unknown

const isMutation = (query: string): boolean => /^\s*mutation\b/.test(query)

/**
 * Fake GraphQL client and core. Queries are answered by `onQuery`; mutations are recorded and
 * answered by `onMutation` (default `{}`). A handler may throw to simulate an API failure.
 */
export function fakes(onQuery: QueryHandler, onMutation: MutationHandler = () => ({})): Fakes {
  const mutations: Mutation[] = []
  const logs: FakeLogs = { info: [], warning: [], failed: [], summary: [], secrets: [] }
  const summary = {
    addHeading() { return summary },
    addEOL() { return summary },
    addRaw(text: string) { logs.summary.push(text); return summary },
    async write() {}
  }
  const core: CoreLike = {
    info: (m) => { logs.info.push(m) },
    warning: (m) => { logs.warning.push(m) },
    setFailed: (m) => { logs.failed.push(m) },
    setSecret: (m) => { logs.secrets.push(m) },
    summary
  }
  const graphql = (async (query: string, vars: Record<string, unknown> = {}) => {
    if (isMutation(query)) {
      const result = onMutation(query, vars)
      mutations.push({ query, vars })
      return result
    }
    return onQuery(query, vars)
  }) as GraphQL
  return { graphql, core, mutations, logs }
}

// ---------------------------------------------------------------------------------------------
// A stateful fake of one issue and the Status issue field, shared by the Status actions' tests. It answers
// the Status read of lib/status.ts and applies setIssueFieldValue, closeIssue and reopenIssue, so two actions
// can run against the same issue and the loop between the two directions can be observed.
import { STATUS_ORDER } from './status.ts'

export interface WorldIssue {
  id: string
  number: number
  state: 'OPEN' | 'CLOSED'
  stateReason: string | null
  closedAt: string | null
  status: string | null
}

export interface StatusWorld extends Fakes {
  issue: WorldIssue
  /** Every write applied to the issue, in order: "status:<name>", "close:<reason>", "reopen". */
  writes: string[]
  clock: { now: number }
}

export interface WorldOptions {
  issue?: Partial<WorldIssue>
  /** Option names of the Status field; defaults to the nine options. Use [] for a field without options. */
  options?: readonly string[]
  /** False simulates an organization without the Status field. */
  field?: boolean
  now?: number
}

export function statusWorld(opts: WorldOptions = {}): StatusWorld {
  const issue: WorldIssue = { id: 'I_issue1', number: 7, state: 'OPEN', stateReason: null, closedAt: null, status: null, ...opts.issue }
  const options = opts.options ?? STATUS_ORDER
  const clock = { now: opts.now ?? Date.parse('2026-12-10T10:00:00Z') }
  const writes: string[] = []
  const optionName = (id: string): string => options[Number(id.replace('opt-', ''))] ?? ''
  const base = fakes(
    () => ({
      node: {
        __typename: 'Issue',
        id: issue.id,
        number: issue.number,
        state: issue.state,
        stateReason: issue.stateReason,
        closedAt: issue.closedAt,
        repository: {
          nameWithOwner: 'org/repo',
          owner: {
            issueFields: {
              nodes: opts.field === false ? [] : [{ id: 'IFSS_status', name: 'Statut', options: options.map((name, i) => ({ id: `opt-${i}`, name })) }]
            }
          }
        },
        issueFieldValues: { nodes: issue.status ? [{ name: issue.status, field: { name: 'Statut' } }] : [] }
      }
    }),
    (query, vars) => {
      if (/setIssueFieldValue/.test(query)) {
        issue.status = optionName(String(vars.optionId))
        writes.push(`status:${issue.status}`)
      } else if (/closeIssue/.test(query)) {
        issue.state = 'CLOSED'
        issue.stateReason = String(vars.reason)
        issue.closedAt = new Date(clock.now).toISOString()
        writes.push(`close:${vars.reason}`)
      } else if (/reopenIssue/.test(query)) {
        issue.state = 'OPEN'
        issue.stateReason = null
        issue.closedAt = null
        writes.push('reopen')
      }
      return {}
    }
  )
  return Object.assign(base, { issue, writes, clock })
}
