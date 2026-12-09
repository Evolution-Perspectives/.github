// The Status rules shared by the actions: Status is an organization issue field, one value per issue,
// written with `setIssueFieldValue`. Option names live here; field and option IDs are always resolved
// live by name (see lib/no-hardcoded-ids.test.ts), never stored.
import type { GraphQL } from './types.ts'

/** GitHub reserves the issue field name "Status" (it is taken by the project's built-in field), so the organization issue field is "Statut". */
export const STATUS_FIELD = 'Statut'

/** The nine options of the Status field. IDs are resolved live from the organization. */
export const STATUS = {
  backlog: '📦 Backlog',
  ready: '💎 Ready',
  inProgress: '🌱 In Progress',
  paused: '⏳ Paused',
  pendingDeploy: '📡 Pending Deploy',
  inReview: '🧪 In Review',
  pendingRelease: '📤 Pending Release',
  done: '🏆 Done',
  canceled: '❌ Canceled'
} as const

export type StatusName = (typeof STATUS)[keyof typeof STATUS]

/** Board order, first to last. */
export const STATUS_ORDER: readonly StatusName[] = [
  STATUS.backlog,
  STATUS.ready,
  STATUS.inProgress,
  STATUS.paused,
  STATUS.pendingDeploy,
  STATUS.inReview,
  STATUS.pendingRelease,
  STATUS.done,
  STATUS.canceled
]

/** The Statuses that mean the issue is closed. Every other Status (Pending Deploy included) means open. */
export const CLOSING_STATUSES: readonly string[] = [STATUS.done, STATUS.pendingRelease, STATUS.canceled]

export type CloseReason = 'COMPLETED' | 'NOT_PLANNED'

export const isClosingStatus = (status: string | null | undefined): boolean => !!status && CLOSING_STATUSES.includes(status)

/** The close reason a closing Status gives: Done and Pending Release are completed, Canceled is not planned. */
export function closeReasonFor(status: string | null | undefined): CloseReason | null {
  if (status === STATUS.done || status === STATUS.pendingRelease) return 'COMPLETED'
  if (status === STATUS.canceled) return 'NOT_PLANNED'
  return null
}

/** The `state_reason` values of an `issues: closed` event, and the Status each one gives (before the In Review rule). */
const STATUS_BY_CLOSE_REASON: Record<string, StatusName> = {
  completed: STATUS.done,
  not_planned: STATUS.canceled,
  duplicate: STATUS.canceled
}

export type CloseOutcome =
  | { kind: 'set'; to: StatusName }
  | { kind: 'keep'; reason: 'pending-release' }
  | { kind: 'unknown-reason' }

/**
 * The Status an issue gets when it is closed with `stateReason` while its Status is `current`.
 * A completed close does not always mean released: from Pending Release the Status is kept (only the release is
 * left), from In Review it becomes Pending Release (reviewed, waiting for the release), otherwise Done.
 */
export function statusAfterClose(stateReason: string, current: string | null | undefined): CloseOutcome {
  const target = STATUS_BY_CLOSE_REASON[stateReason.toLowerCase()]
  if (!target) return { kind: 'unknown-reason' }
  if (stateReason.toLowerCase() === 'completed') {
    if (current === STATUS.pendingRelease) return { kind: 'keep', reason: 'pending-release' }
    if (current === STATUS.inReview) return { kind: 'set', to: STATUS.pendingRelease }
  }
  return { kind: 'set', to: target }
}

/** True while an issue closed at `closedAt` is still inside the grace window (a missing or unreadable date is not). */
export function withinGrace(closedAt: string | null | undefined, now: number, graceSeconds: number): boolean {
  const closed = closedAt ? Date.parse(closedAt) : NaN
  return Number.isFinite(closed) && now - closed < graceSeconds * 1000
}

// ---------------------------------------------------------------------------------------------
// The issue field in the organization: lookup, read and write.

export interface StatusField {
  id: string
  options: Record<string, string>
}

export interface FieldValueNodes {
  nodes?: { name?: string; field?: { name?: string } | null }[]
}

interface FieldNodes {
  nodes?: { id?: string; name?: string; options?: { id: string; name: string }[] }[]
}

/** The GraphQL selection that lists the organization issue fields (used under an `owner` node). */
export const ISSUE_FIELDS_SELECTION = `
  ... on Organization {
    issueFields(first: 50) {
      nodes {
        ... on IssueFieldSingleSelect {
          id
          name
          options { id name }
        }
      }
    }
  }
`

/** The GraphQL selection of the values of an issue's single-select issue fields. */
export const ISSUE_FIELD_VALUES_SELECTION = `
  issueFieldValues(first: 20) {
    nodes {
      ... on IssueFieldSingleSelectValue {
        name
        field { ... on IssueFieldSingleSelect { name } }
      }
    }
  }
`

/** The Status of an issue from its issue field values, or null when it has none. */
export const statusOf = (values: FieldValueNodes | undefined | null): string | null =>
  values?.nodes?.find((v) => v.field?.name === STATUS_FIELD)?.name ?? null

/** The Status field among the organization issue fields, or null when the organization has none. */
export function pickStatusField(fields: FieldNodes | undefined | null): StatusField | null {
  const field = fields?.nodes?.find((f) => f.name === STATUS_FIELD)
  if (!field?.id) return null
  return { id: field.id, options: Object.fromEntries((field.options ?? []).map((o) => [o.name, o.id])) }
}

/** Throws before any write when the field is missing or lacks one of the options the caller needs. */
export function requireOptions(field: StatusField | null, names: readonly string[], where: string): StatusField {
  if (!field) throw new Error(`Issue field "${STATUS_FIELD}" not found in ${where}.`)
  const missing = names.filter((name) => !(name in field.options))
  if (missing.length > 0) throw new Error(`Status option(s) not found in ${where}: ${missing.join(', ')}.`)
  return field
}

export interface IssueStatus {
  id: string
  number: number
  ref: string
  state: string
  stateReason: string | null
  closedAt: string | null
  status: string | null
  field: StatusField | null
}

interface IssueStatusResult {
  node?: {
    __typename?: string
    id?: string
    number?: number
    state?: string
    stateReason?: string | null
    closedAt?: string | null
    repository?: { nameWithOwner: string; owner?: { issueFields?: FieldNodes } }
    issueFieldValues?: FieldValueNodes
  } | null
}

export const ISSUE_STATUS_QUERY = `
  query($id: ID!) {
    node(id: $id) {
      __typename
      ... on Issue {
        id
        number
        state
        stateReason
        closedAt
        repository {
          nameWithOwner
          owner {
            ${ISSUE_FIELDS_SELECTION}
          }
        }
        ${ISSUE_FIELD_VALUES_SELECTION}
      }
    }
  }
`

/** Reads an issue with its state, close date, current Status and the live Status field; null when the node is not an issue. */
export async function readIssueStatus(graphql: GraphQL, issueNodeId: string): Promise<IssueStatus | null> {
  let node: IssueStatusResult['node']
  try {
    node = (await graphql<IssueStatusResult>(ISSUE_STATUS_QUERY, { id: issueNodeId }))?.node
  } catch (error) {
    // An event can outlive its issue (deleted right after a Status change): nothing to do, not a failure.
    if (error instanceof Error && /could not resolve to a node/i.test(error.message)) return null
    throw error
  }
  if (!node || node.__typename !== 'Issue' || !node.id || !node.repository) return null
  return {
    id: node.id,
    number: node.number ?? 0,
    ref: `${node.repository.nameWithOwner}#${node.number}`,
    state: node.state ?? 'OPEN',
    stateReason: node.stateReason ?? null,
    closedAt: node.closedAt ?? null,
    status: statusOf(node.issueFieldValues),
    field: pickStatusField(node.repository.owner?.issueFields)
  }
}

const PROJECT_STATUS_FIELD_QUERY = `
  query($projectId: ID!) {
    node(id: $projectId) {
      ... on ProjectV2 {
        owner {
          ${ISSUE_FIELDS_SELECTION}
        }
      }
    }
  }
`

interface ProjectOwnerResult {
  node?: { owner?: { issueFields?: FieldNodes } } | null
}

/** The Status issue field of the organization that owns the project, or null when it does not exist. */
export async function readStatusFieldOfProject(graphql: GraphQL, projectId: string): Promise<StatusField | null> {
  const res = await graphql<ProjectOwnerResult>(PROJECT_STATUS_FIELD_QUERY, { projectId })
  return pickStatusField(res?.node?.owner?.issueFields)
}

export const SET_STATUS_MUTATION = `
  mutation($issueId: ID!, $fieldId: ID!, $optionId: ID!) {
    setIssueFieldValue(input: { issueId: $issueId, issueFields: [{ fieldId: $fieldId, singleSelectOptionId: $optionId }] }) {
      issue { id }
    }
  }
`

/** Writes the Status of an issue; the option is resolved by name from the field the caller already read. */
export async function writeStatus(graphql: GraphQL, issueId: string, field: StatusField, name: string): Promise<void> {
  const optionId = field.options[name]
  if (!optionId) throw new Error(`Status option "${name}" not found.`)
  await graphql(SET_STATUS_MUTATION, { issueId, fieldId: field.id, optionId })
}
