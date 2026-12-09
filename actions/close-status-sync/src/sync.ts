// Sets the issue's Status (an organization issue field) from the way the issue was closed.
import type { Deps } from '../../../lib/types.ts'
import { isMissing, isNodeId, isSourceRepositoryValid } from '../../../lib/validate.ts'
import { STATUS, readIssueStatus, requireOptions, statusAfterClose, writeStatus } from '../../../lib/status.ts'

export interface Inputs {
  issueNodeId: string
  stateReason: string
  sourceRepository: string
  /** Kept for the callers that still pass it; Status is an issue field, so it no longer scopes anything. */
  projectId?: string
  dryRun: boolean
  debug: boolean
}

export async function closeStatusSync({ graphql, core }: Deps, inputs: Inputs): Promise<void> {
  const { issueNodeId, sourceRepository, projectId = '', dryRun, debug } = inputs
  const stateReason = inputs.stateReason.toLowerCase()

  if (isMissing(issueNodeId)) {
    core.setFailed('Missing required issue_node_id input.')
    return
  }
  if (!isNodeId(issueNodeId) || (projectId && !isNodeId(projectId))) {
    core.setFailed('Malformed node ID in inputs (issue_node_id or project_id does not match expected node ID shape).')
    return
  }
  if (!isSourceRepositoryValid(sourceRepository)) {
    core.setFailed(`Malformed source_repository input: "${sourceRepository}".`)
    return
  }

  const writeSummary = (issueRef: string | null, status: string, extra: Record<string, string> = {}) => {
    const summary = core.summary
      .addHeading('Close issue → Status sync')
      .addRaw(`Issue: ${issueRef ?? issueNodeId}`)
      .addEOL()
      .addRaw(`Close reason: ${stateReason || 'unknown'}`)
      .addEOL()
      .addRaw(`Status: ${status}`)
      .addEOL()
      .addRaw(`Source repository: ${sourceRepository}`)
      .addEOL()
    for (const [key, value] of Object.entries(extra)) summary.addRaw(`${key}: ${value}`).addEOL()
    return summary.write()
  }

  // Cheap check first: an unknown close reason needs no read.
  if (statusAfterClose(stateReason, null).kind === 'unknown-reason') {
    core.warning(`Unrecognized close reason "${stateReason}" for issue ${issueNodeId}; no Status change applied.`)
    await writeSummary(null, 'skipped-unrecognized-reason')
    return
  }

  // The Status field and its options are resolved live, by name: no ID is stored here.
  const issue = await readIssueStatus(graphql, issueNodeId)
  if (!issue) {
    core.warning(`Node ${issueNodeId} is not an Issue; skipping.`)
    await writeSummary(null, 'skipped-not-an-issue')
    return
  }
  let field
  try {
    field = requireOptions(issue.field, [STATUS.done, STATUS.canceled, STATUS.pendingRelease], `the organization of ${issue.ref}`)
  } catch (error) {
    core.setFailed(error instanceof Error ? error.message : String(error))
    return
  }

  const currentName = issue.status ?? '(none)'
  const outcome = statusAfterClose(stateReason, issue.status)

  if (debug) {
    core.info(`Issue: ${issue.ref}`)
    core.info(`Close reason: ${stateReason}`)
    core.info(`Current Status: ${currentName}`)
  }

  if (outcome.kind === 'keep') {
    core.info(`${issue.ref} is already ${STATUS.pendingRelease}; Status kept.`)
    await writeSummary(issue.ref, 'skipped-keep-pending-release', { 'Current Status': currentName })
    return
  }
  if (outcome.kind !== 'set') return

  if (issue.status === outcome.to) {
    core.info(`Status already ${outcome.to} for ${issue.ref}; no write needed.`)
    await writeSummary(issue.ref, 'skipped-already-in-sync', { 'Current Status': currentName })
    return
  }

  if (dryRun) {
    core.info(`[dry-run] Would set Status of ${issue.ref} from "${currentName}" to "${outcome.to}".`)
    await writeSummary(issue.ref, 'dry-run-no-write', { 'Current Status': currentName, 'Target Status': outcome.to })
    return
  }

  await writeStatus(graphql, issue.id, field, outcome.to)

  core.info(`Set Status of ${issue.ref} from "${currentName}" to "${outcome.to}".`)
  await writeSummary(issue.ref, 'updated', { 'Previous Status': currentName, 'New Status': outcome.to })
}
