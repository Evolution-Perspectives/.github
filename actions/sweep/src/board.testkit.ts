// A small stateful fake of the GitHub project: answers the sweep's reads and applies its writes,
// so tests can run the whole pipeline (and run it twice to check idempotence).
import type { GraphQL } from '../../../lib/types.ts'

export interface BoardIssue {
  id: string
  number: number
  repo?: string
  state: 'OPEN' | 'CLOSED'
  stateReason?: string | null
  updatedAt?: string
  blockedBy?: string[] // ids of blocking issues (in the board or in `external`)
  type?: string | null // issue type name
  subs?: string[] // ids of sub-issues (in the board or not)
}

export interface BoardItem {
  id: string
  issue: string // issue id
  status: string | null // Status option name
  sprint?: { startDate: string; duration: number } | null
  endDate?: string | null
  startDate?: string | null // present only to prove the sweep never writes it
  prio?: string | null // Prio issue field option name
  updatedAt?: string
}

export interface BoardSpec {
  items: BoardItem[]
  issues: BoardIssue[]
  external?: { id: string; number: number; repo?: string; state: 'OPEN' | 'CLOSED' }[]
  options?: Record<string, string>
  endDateField?: { dataType: string } | null // null: the project has no End date field
  prioField?: boolean // true: the organization has a Prio issue field (default false)
  statusField?: boolean // false: the organization has no Status issue field (default true)
  pageSize?: number
  failOn?: (mutation: string, vars: Record<string, unknown>) => boolean
}

export const DEFAULT_OPTIONS: Record<string, string> = {
  '📦 Backlog': 'opt-backlog',
  '🌱 In Progress': 'opt-progress',
  '🧪 In Review': 'opt-review',
  '📤 Pending Release': 'opt-pending',
  '🏆 Done': 'opt-done',
  '❌ Canceled': 'opt-canceled'
}

const OLD = '2020-01-01T00:00:00Z'

export const PRIO_OPTIONS: Record<string, string> = {
  '🔥Urgent': 'popt-urgent',
  '⚡Important': 'popt-important',
  '🌿 Planifié': 'popt-planned',
  '💧 Secondaire': 'popt-secondary',
  '🪼  Optionnel': 'popt-optional'
}

type StoredIssue = Required<Omit<BoardIssue, 'stateReason'>> & { stateReason: string | null }

export interface Board {
  graphql: GraphQL
  issues: Map<string, StoredIssue>
  items: Map<string, BoardItem>
  mutations: { kind: string; vars: Record<string, unknown> }[]
  reads: number
}

export function makeBoard(spec: BoardSpec): Board {
  const options = spec.options ?? DEFAULT_OPTIONS
  const nameById = new Map(Object.entries(options).map(([name, id]) => [id, name] as const))
  const issues = new Map<string, StoredIssue>(
    spec.issues.map((i): [string, StoredIssue] => [i.id, { repo: 'org/app', stateReason: null, updatedAt: OLD, blockedBy: [], type: null, subs: [], ...i }])
  )
  const items = new Map<string, BoardItem>(spec.items.map((i): [string, BoardItem] => [i.id, { updatedAt: OLD, ...i }]))
  const external = new Map((spec.external ?? []).map((e) => [e.id, { repo: 'org/app', ...e }] as const))
  const pageSize = spec.pageSize ?? 100
  const board: Board = { graphql: undefined as unknown as GraphQL, issues, items, mutations: [], reads: 0 }

  const blockerNode = (id: string) => {
    const inBoard = issues.get(id)
    if (inBoard) return { id, number: inBoard.number, state: inBoard.state, repository: { nameWithOwner: inBoard.repo } }
    const out = external.get(id)!
    return { id, number: out.number, state: out.state, repository: { nameWithOwner: out.repo } }
  }

  board.graphql = (async (query: string, vars: Record<string, unknown> = {}) => {
    if (/^\s*mutation\b/.test(query)) {
      if (spec.failOn?.(query, vars)) throw new Error('boom')
      if (/closeIssue/.test(query)) {
        const issue = issues.get(String(vars.issueId))!
        issue.state = 'CLOSED'
        issue.stateReason = String(vars.reason)
        board.mutations.push({ kind: 'close', vars })
      } else if (/updateProjectV2ItemFieldValue/.test(query)) {
        // Status is an issue field now: the only project field the sweep still writes is the End date.
        if (vars.date === undefined) throw new Error('the sweep must not write a project field other than the End date')
        const item = items.get(String(vars.itemId))!
        item.endDate = String(vars.date)
        board.mutations.push({ kind: 'endDate', vars })
      } else if (/setIssueFieldValue/.test(query)) {
        const item = [...items.values()].find((i) => i.issue === vars.issueId)!
        if (vars.fieldId === 'IFSS_status') {
          item.status = nameById.get(String(vars.optionId)) ?? null
          board.mutations.push({ kind: 'status', vars })
        } else {
          item.prio = Object.entries(PRIO_OPTIONS).find(([, id]) => id === vars.optionId)?.[0] ?? null
          board.mutations.push({ kind: 'prio', vars })
        }
      } else if (/removeBlockedBy/.test(query)) {
        const issue = issues.get(String(vars.issueId))!
        issue.blockedBy = issue.blockedBy.filter((b) => b !== vars.blockingIssueId)
        board.mutations.push({ kind: 'unblock', vars })
      } else {
        throw new Error(`unexpected mutation ${query}`)
      }
      return {}
    }
    if (/issueFields/.test(query)) {
      const nodes = [
        ...(spec.statusField === false ? [] : [{ id: 'IFSS_status', name: 'Statut', options: Object.entries(options).map(([name, id]) => ({ id, name })) }]),
        ...(spec.prioField ? [{ id: 'IFSS_prio', name: 'Prio', options: Object.entries(PRIO_OPTIONS).map(([name, id]) => ({ id, name })) }] : [])
      ]
      return { node: { owner: { issueFields: { nodes } } } }
    }
    if (/field\(name: "End date"\)/.test(query)) {
      const f = spec.endDateField === undefined ? { dataType: 'DATE' } : spec.endDateField
      return { node: { field: f ? { id: 'PVTF_enddate', dataType: f.dataType } : null } }
    }
    if (/items\(first/.test(query)) {
      board.reads++
      const all = [...items.values()]
      const start = vars.after ? Number(String(vars.after).replace('cursor-', '')) : 0
      const slice = all.slice(start, start + pageSize)
      const end = start + pageSize
      return {
        node: {
          items: {
            pageInfo: { hasNextPage: end < all.length, endCursor: `cursor-${end}` },
            nodes: slice.map((item) => {
              const issue = issues.get(item.issue)!
              return {
                id: item.id,
                updatedAt: item.updatedAt ?? OLD,
                status: item.status ? { issueFieldValue: { name: item.status } } : null,
                sprint: item.sprint ?? null,
                endDate: item.endDate ? { date: item.endDate } : null,
                prio: item.prio ? { issueFieldValue: { name: item.prio } } : null,
                content: {
                  __typename: 'Issue',
                  id: issue.id,
                  number: issue.number,
                  state: issue.state,
                  stateReason: issue.stateReason,
                  updatedAt: issue.updatedAt,
                  issueType: issue.type ? { name: issue.type } : null,
                  subIssues: { pageInfo: { hasNextPage: false }, nodes: issue.subs.map((id) => ({ id })) },
                  repository: { nameWithOwner: issue.repo },
                  blockedBy: { pageInfo: { hasNextPage: false }, nodes: issue.blockedBy.map(blockerNode) }
                }
              }
            })
          }
        }
      }
    }
    throw new Error(`unexpected query ${query.slice(0, 60)}`)
  }) as GraphQL
  return board
}
