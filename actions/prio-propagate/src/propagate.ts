// Applies the Prio reconciliation table from an issue to its open sub-issues, down the whole subtree.
import type { Deps } from '../../../lib/types.ts'
import { PRIO_FIELD, reconcile } from '../../../lib/prio.ts'
import { isMissing, isNodeId, isSourceRepositoryValid } from '../../../lib/validate.ts'

export interface Inputs {
  issueNodeId: string
  fieldName: string
  sourceRepository: string
  projectId: string
  maxWrites: number
  dryRun: boolean
  debug: boolean
}

/** Status of a sub-issue that leaves its parent, resolved live from the project by name. */
export const BACKLOG_STATUS = '📦 Backlog'

/** GitHub allows 8 levels of sub-issues; the walk stops there whatever the data says. */
const MAX_DEPTH = 8

interface FieldValue {
  name?: string
  field?: { name?: string } | null
}

interface IssueNode {
  id: string
  number: number
  state: string
  repository: { nameWithOwner: string }
  issueFieldValues?: { nodes?: FieldValue[] }
}

interface RootResult {
  node?: (IssueNode & {
    repository: {
      nameWithOwner: string
      owner?: {
        issueFields?: { nodes?: { id?: string; name?: string; options?: { id: string; name: string }[] }[] }
      }
    }
  }) | null
}

interface ChildrenResult {
  node?: { subIssues?: { pageInfo?: { hasNextPage?: boolean }; nodes?: IssueNode[] } } | null
}

interface StatusFieldResult {
  node?: { field?: { id?: string; options?: { id: string; name: string }[] } | null } | null
}

const VALUES = `
  issueFieldValues(first: 20) {
    nodes {
      ... on IssueFieldSingleSelectValue {
        name
        field { ... on IssueFieldSingleSelect { name } }
      }
    }
  }
`

const ROOT_QUERY = `
  query($id: ID!) {
    node(id: $id) {
      ... on Issue {
        id
        number
        state
        repository {
          nameWithOwner
          owner {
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
          }
        }
        ${VALUES}
      }
    }
  }
`

const CHILDREN_QUERY = `
  query($id: ID!) {
    node(id: $id) {
      ... on Issue {
        subIssues(first: 100) {
          pageInfo { hasNextPage }
          nodes {
            id
            number
            state
            repository { nameWithOwner }
            ${VALUES}
          }
        }
      }
    }
  }
`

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

const SET_PRIO_MUTATION = `
  mutation($issueId: ID!, $fieldId: ID!, $optionId: ID!) {
    setIssueFieldValue(input: { issueId: $issueId, issueFields: [{ fieldId: $fieldId, singleSelectOptionId: $optionId }] }) {
      issue { id }
    }
  }
`

const REMOVE_SUB_ISSUE_MUTATION = `
  mutation($issueId: ID!, $subIssueId: ID!) {
    removeSubIssue(input: { issueId: $issueId, subIssueId: $subIssueId }) {
      issue { id }
    }
  }
`

const ADD_ITEM_MUTATION = `
  mutation($projectId: ID!, $contentId: ID!) {
    addProjectV2ItemById(input: { projectId: $projectId, contentId: $contentId }) {
      item { id }
    }
  }
`

const SET_STATUS_MUTATION = `
  mutation($projectId: ID!, $itemId: ID!, $fieldId: ID!, $optionId: String!) {
    updateProjectV2ItemFieldValue(input: {
      projectId: $projectId, itemId: $itemId, fieldId: $fieldId,
      value: { singleSelectOptionId: $optionId }
    }) { projectV2Item { id } }
  }
`

const prioOf = (issue: IssueNode): string | null =>
  issue.issueFieldValues?.nodes?.find((v) => v.field?.name === PRIO_FIELD)?.name ?? null

export async function propagatePrio({ graphql, core }: Deps, inputs: Inputs): Promise<void> {
  const { issueNodeId, fieldName, sourceRepository, projectId, maxWrites, dryRun, debug } = inputs

  if (isMissing(issueNodeId) || isMissing(projectId)) {
    core.setFailed('Missing required issue_node_id or project_id input.')
    return
  }
  if (!isNodeId(issueNodeId) || !isNodeId(projectId) || !isSourceRepositoryValid(sourceRepository)) {
    core.setFailed('Malformed input (issue_node_id, project_id or source_repository does not match the expected shape).')
    return
  }
  // The event also fires for every other issue field; the name is only used to skip them early.
  if (fieldName && fieldName !== PRIO_FIELD) {
    core.info(`Field "${fieldName}" is not ${PRIO_FIELD}: nothing to do.`)
    return
  }

  const root = (await graphql<RootResult>(ROOT_QUERY, { id: issueNodeId }))?.node
  if (!root) {
    core.setFailed(`No issue found for node ID ${issueNodeId}.`)
    return
  }
  const rootRef = `${root.repository.nameWithOwner}#${root.number}`
  const field = root.repository.owner?.issueFields?.nodes?.find((f) => f.name === PRIO_FIELD)
  if (!field?.id) {
    core.setFailed(`Issue field "${PRIO_FIELD}" not found for ${root.repository.nameWithOwner}.`)
    return
  }
  const fieldId = field.id
  const optionId = (name: string): string => {
    const option = field.options?.find((o) => o.name === name)
    if (!option) throw new Error(`Prio option "${name}" not found in the ${PRIO_FIELD} issue field.`)
    return option.id
  }

  const rootPrio = prioOf(root)
  if (!rootPrio) {
    core.info(`${rootRef} has no Prio: nothing to propagate.`)
    return
  }

  const log: string[] = []
  const failures: string[] = []
  let writes = 0
  let capped = false
  let statusField: { id: string; optionId: string } | null = null

  const claimWrite = (what: string): boolean => {
    if (writes >= maxWrites) {
      if (!capped) core.warning(`Write cap of ${maxWrites} reached; the rest of the subtree is left for the next run.`)
      capped = true
      return false
    }
    writes += 1
    log.push(what)
    core.info(`${dryRun ? '[dry-run] Would ' : ''}${what}`)
    return true
  }

  async function backlogStatus(): Promise<{ id: string; optionId: string }> {
    if (statusField) return statusField
    const res = await graphql<StatusFieldResult>(STATUS_FIELD_QUERY, { projectId })
    const f = res?.node?.field
    const option = f?.options?.find((o) => o.name === BACKLOG_STATUS)
    if (!f?.id || !option) throw new Error(`Status option "${BACKLOG_STATUS}" not found in project ${projectId}.`)
    statusField = { id: f.id, optionId: option.id }
    return statusField
  }

  async function walk(parentId: string, parentRef: string, parentPrio: string, depth: number): Promise<void> {
    if (depth > MAX_DEPTH) return
    const res = await graphql<ChildrenResult>(CHILDREN_QUERY, { id: parentId })
    const page = res?.node?.subIssues
    if (page?.pageInfo?.hasNextPage) core.warning(`${parentRef} has more than 100 sub-issues: only the first 100 are handled.`)
    for (const child of page?.nodes ?? []) {
      const ref = `${child.repository.nameWithOwner}#${child.number}`
      // Closed sub-issues are never touched, and their own subtree is not reached through them.
      if (child.state !== 'OPEN') {
        if (debug) core.info(`${ref}: closed, left alone`)
        continue
      }
      const current = prioOf(child)
      const outcome = reconcile(parentPrio, current)
      try {
        if (outcome.kind === 'set') {
          if (!claimWrite(`set Prio of ${ref} from ${current ?? '(empty)'} to ${outcome.to}`)) continue
          if (!dryRun) await graphql(SET_PRIO_MUTATION, { issueId: child.id, fieldId, optionId: optionId(outcome.to) })
          await walk(child.id, ref, outcome.to, depth + 1)
        } else if (outcome.kind === 'detach') {
          if (!claimWrite(`detach ${ref} from ${parentRef} and send it to ${BACKLOG_STATUS} (Prio ${current})`)) continue
          if (!dryRun) {
            const status = await backlogStatus()
            await graphql(REMOVE_SUB_ISSUE_MUTATION, { issueId: parentId, subIssueId: child.id })
            const added = await graphql<{ addProjectV2ItemById: { item: { id: string } } }>(ADD_ITEM_MUTATION, { projectId, contentId: child.id })
            await graphql(SET_STATUS_MUTATION, { projectId, itemId: added.addProjectV2ItemById.item.id, fieldId: status.id, optionId: status.optionId })
          }
        } else if (debug) {
          core.info(`${ref}: Prio ${current ?? '(empty)'} already fits ${parentPrio}`)
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        failures.push(`${ref}: ${message}`)
        core.warning(`Failed on ${ref}: ${message}`)
      }
    }
  }

  await walk(root.id, rootRef, rootPrio, 1)

  const s = core.summary.addHeading('Prio propagation')
  s.addRaw(`From: ${rootRef} (${rootPrio})${dryRun ? ' - DRY RUN, nothing was written' : ''}`).addEOL()
  s.addRaw(`Changes: ${log.length}${capped ? ' (write cap reached)' : ''}`).addEOL()
  for (const line of log) s.addRaw(`- ${line}`).addEOL()
  for (const line of failures) s.addRaw(`- FAILED ${line}`).addEOL()
  await s.write()
  if (failures.length > 0) core.setFailed(`${failures.length} change(s) failed.`)
}
