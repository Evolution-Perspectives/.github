// Reads the whole project once into a snapshot.
import type { GraphQL } from '../../../lib/types.ts'
import { PRIO_FIELD } from '../../../lib/prio.ts'
import type { Issue, Item, PrioField, Snapshot, SprintValue, StatusField } from './model.ts'

interface StatusFieldResult {
  node?: { field?: { id?: string; options?: { id: string; name: string }[] } | null } | null
}

interface PrioFieldResult {
  node?: {
    owner?: { issueFields?: { nodes?: { id?: string; name?: string; options?: { id: string; name: string }[] }[] } }
  } | null
}

interface EndDateFieldResult {
  node?: { field?: { id?: string; dataType?: string } | null } | null
}

interface ItemsResult {
  node?: {
    items?: {
      pageInfo?: { hasNextPage?: boolean; endCursor?: string | null }
      nodes?: {
        id: string
        updatedAt: string
        fieldValueByName?: { name?: string } | null
        sprint?: { startDate?: string; duration?: number } | null
        endDate?: { date?: string } | null
        prio?: { issueFieldValue?: { name?: string } | null } | null
        content?: {
          __typename?: string
          id: string
          number: number
          state: string
          stateReason?: string | null
          updatedAt: string
          issueType?: { name?: string } | null
          repository: { nameWithOwner: string }
          subIssues?: { pageInfo?: { hasNextPage?: boolean }; nodes?: { id: string }[] }
          blockedBy?: {
            pageInfo?: { hasNextPage?: boolean }
            nodes?: { id: string; number: number; state: string; repository: { nameWithOwner: string } }[]
          }
        } | null
      }[]
    }
  } | null
}

const STATUS_FIELD_QUERY = `
  query($projectId: ID!) {
    node(id: $projectId) {
      ... on ProjectV2 {
        field(name: "Status") {
          ... on ProjectV2SingleSelectField {
            id
            options { id name }
          }
        }
      }
    }
  }
`

const END_DATE_FIELD_QUERY = `
  query($projectId: ID!) {
    node(id: $projectId) {
      ... on ProjectV2 {
        field(name: "End date") {
          ... on ProjectV2Field { id dataType }
        }
      }
    }
  }
`

const PRIO_FIELD_QUERY = `
  query($projectId: ID!) {
    node(id: $projectId) {
      ... on ProjectV2 {
        owner {
          ... on Organization {
            issueFields(first: 50) {
              nodes {
                ... on IssueFieldSingleSelect { id name options { id name } }
              }
            }
          }
        }
      }
    }
  }
`

const ITEMS_QUERY = `
  query($projectId: ID!, $after: String) {
    node(id: $projectId) {
      ... on ProjectV2 {
        items(first: 100, after: $after) {
          pageInfo { hasNextPage endCursor }
          nodes {
            id
            updatedAt
            fieldValueByName(name: "Status") {
              ... on ProjectV2ItemFieldSingleSelectValue { name }
            }
            sprint: fieldValueByName(name: "Sprint") {
              ... on ProjectV2ItemFieldIterationValue { startDate duration }
            }
            endDate: fieldValueByName(name: "End date") {
              ... on ProjectV2ItemFieldDateValue { date }
            }
            prio: fieldValueByName(name: "Prio") {
              ... on ProjectV2ItemIssueFieldValue { issueFieldValue { ... on IssueFieldSingleSelectValue { name } } }
            }
            content {
              __typename
              ... on Issue {
                id
                number
                state
                stateReason
                updatedAt
                issueType { name }
                repository { nameWithOwner }
                subIssues(first: 100) {
                  pageInfo { hasNextPage }
                  nodes { id }
                }
                blockedBy(first: 50) {
                  pageInfo { hasNextPage }
                  nodes {
                    id
                    number
                    state
                    repository { nameWithOwner }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`

export async function readStatusField(graphql: GraphQL, projectId: string): Promise<StatusField> {
  const res = await graphql<StatusFieldResult>(STATUS_FIELD_QUERY, { projectId })
  const field = res?.node?.field
  if (!field?.id) throw new Error(`Status field not found in project ${projectId}.`)
  const options: Record<string, string> = {}
  for (const option of field.options ?? []) options[option.name] = option.id
  return { id: field.id, options }
}

/** The End date field must exist and be a date field, or the end date stage could not write. */
export async function readEndDateField(graphql: GraphQL, projectId: string): Promise<{ id: string }> {
  const res = await graphql<EndDateFieldResult>(END_DATE_FIELD_QUERY, { projectId })
  const field = res?.node?.field
  if (!field?.id) throw new Error(`End date field not found in project ${projectId}.`)
  if (field.dataType !== 'DATE') throw new Error(`End date field of project ${projectId} is not a date field (${field.dataType ?? 'unknown type'}).`)
  return { id: field.id }
}

/** The Prio issue field of the organization that owns the project, or null when it does not exist (the Prio stage is then off). */
export async function readPrioField(graphql: GraphQL, projectId: string): Promise<PrioField | null> {
  const res = await graphql<PrioFieldResult>(PRIO_FIELD_QUERY, { projectId })
  const field = res?.node?.owner?.issueFields?.nodes?.find((f) => f.name === PRIO_FIELD)
  if (!field?.id) return null
  return { id: field.id, options: Object.fromEntries((field.options ?? []).map((o) => [o.name, o.id])) }
}

/** Reads every issue-backed item of the project (drafts and pull requests are ignored). */
export async function readSnapshot(graphql: GraphQL, projectId: string): Promise<Snapshot> {
  const statusField = await readStatusField(graphql, projectId)
  const endDateField = await readEndDateField(graphql, projectId)
  const prioField = await readPrioField(graphql, projectId)
  const items: Item[] = []
  const truncated: string[] = []
  const truncatedSubIssues: string[] = []
  let after: string | null = null
  for (;;) {
    const res: ItemsResult = await graphql<ItemsResult>(ITEMS_QUERY, { projectId, after })
    const page = res?.node?.items
    if (!page) throw new Error(`Project ${projectId} not found.`)
    for (const node of page.nodes ?? []) {
      const c = node.content
      if (c?.__typename !== 'Issue') continue
      const issue: Issue = {
        id: c.id,
        number: c.number,
        ref: `${c.repository.nameWithOwner}#${c.number}`,
        state: c.state,
        stateReason: c.stateReason ?? null,
        updatedAt: c.updatedAt,
        blockedBy: (c.blockedBy?.nodes ?? []).map((b) => ({ id: b.id, ref: `${b.repository.nameWithOwner}#${b.number}`, state: b.state })),
        issueType: c.issueType?.name ?? null,
        subIssueIds: (c.subIssues?.nodes ?? []).map((s) => s.id)
      }
      if (c.subIssues?.pageInfo?.hasNextPage) truncatedSubIssues.push(issue.ref)
      if (c.blockedBy?.pageInfo?.hasNextPage) truncated.push(issue.ref)
      const sprint: SprintValue | null = node.sprint?.startDate && node.sprint.duration ? { startDate: node.sprint.startDate, duration: node.sprint.duration } : null
      items.push({ id: node.id, updatedAt: node.updatedAt, status: node.fieldValueByName?.name ?? null, sprint, endDate: node.endDate?.date ?? null, prio: node.prio?.issueFieldValue?.name ?? null, issue })
    }
    if (!page.pageInfo?.hasNextPage) break
    after = page.pageInfo.endCursor ?? null
  }
  return { projectId, statusField, prioField, endDateField, items, truncated, truncatedSubIssues }
}
