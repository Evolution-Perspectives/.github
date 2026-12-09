// Closes or reopens an issue from its Status (an organization issue field).
//
// Runs on `issues: field_added` / `field_removed`. It decides from the Status and the state it reads at run
// time, never from the event payload, and writes only when the issue is not already in the target state, so a
// stale or duplicated event is harmless and the retriggered runs of its own writes find nothing to do.
import type { Deps } from '../../../lib/types.ts'
import { isMissing, isNodeId, isSourceRepositoryValid } from '../../../lib/validate.ts'
import { STATUS, STATUS_FIELD, closeReasonFor, readIssueStatus, withinGrace } from '../../../lib/status.ts'

export const DEFAULT_GRACE_SECONDS = 120

export interface Inputs {
  issueNodeId: string
  /** Name of the issue field that changed, from the event. Any name other than "Statut" is ignored; empty proceeds. */
  fieldName: string
  sourceRepository: string
  dryRun: boolean
  debug: boolean
  /** An issue closed less than this many seconds ago is not reopened. */
  reopenGraceSeconds?: number
  /** Clock override for tests (epoch milliseconds). */
  now?: number
}

const CLOSE_MUTATION = `
  mutation($issueId: ID!, $reason: IssueClosedStateReason!) {
    closeIssue(input: { issueId: $issueId, stateReason: $reason }) {
      clientMutationId
    }
  }
`

const REOPEN_MUTATION = `
  mutation($issueId: ID!) {
    reopenIssue(input: { issueId: $issueId }) {
      clientMutationId
    }
  }
`

export async function closeStateSync({ graphql, core }: Deps, inputs: Inputs): Promise<void> {
  const { issueNodeId, fieldName, sourceRepository, dryRun, debug } = inputs
  const graceSeconds = inputs.reopenGraceSeconds ?? DEFAULT_GRACE_SECONDS
  const now = inputs.now ?? Date.now()

  if (isMissing(issueNodeId)) {
    core.setFailed('Missing required issue_node_id input.')
    return
  }
  if (!isNodeId(issueNodeId)) {
    core.setFailed('Malformed node ID in inputs (issue_node_id does not match expected node ID shape).')
    return
  }
  if (!isSourceRepositoryValid(sourceRepository)) {
    core.setFailed(`Malformed source_repository input: "${sourceRepository}".`)
    return
  }
  if (!Number.isFinite(graceSeconds) || graceSeconds < 0) {
    core.setFailed(`Invalid reopen_grace_seconds input: "${graceSeconds}".`)
    return
  }

  const writeSummary = (issueRef: string | null, result: string, statusName: string | null, extra: Record<string, string> = {}) => {
    const summary = core.summary
      .addHeading('Status → issue close/reopen sync')
      .addRaw(`Issue: ${issueRef ?? issueNodeId}`)
      .addEOL()
      .addRaw(`Status: ${statusName ?? '(none)'}`)
      .addEOL()
      .addRaw(`Result: ${result}`)
      .addEOL()
      .addRaw(`Source repository: ${sourceRepository}`)
      .addEOL()
    for (const [key, value] of Object.entries(extra)) summary.addRaw(`${key}: ${value}`).addEOL()
    return summary.write()
  }

  // The event fires for every issue field of the organization; the name only skips the others early.
  if (fieldName && fieldName !== STATUS_FIELD) {
    core.info(`Field "${fieldName}" is not ${STATUS_FIELD}: nothing to do.`)
    await writeSummary(null, 'skipped-other-field', null, { 'Field': fieldName })
    return
  }

  const issue = await readIssueStatus(graphql, issueNodeId)
  if (!issue) {
    core.warning(`Node ${issueNodeId} is not an Issue; skipping.`)
    await writeSummary(null, 'skipped-not-an-issue', null)
    return
  }
  const isClosed = issue.state === 'CLOSED'
  const statusName = issue.status

  if (debug) {
    core.info(`Issue: ${issue.ref} (${issue.state}, reason ${issue.stateReason ?? 'none'}, closed at ${issue.closedAt ?? 'n/a'})`)
    core.info(`Status: ${statusName ?? '(none)'}`)
  }

  // An empty Status (cleared, or field_removed) never closes or reopens: the close caller aligns it later.
  if (!statusName) {
    core.info(`${issue.ref} has no Status; nothing to do.`)
    await writeSummary(issue.ref, 'skipped-empty-status', null, { 'Issue state': issue.state })
    return
  }

  // Pending Release means the team's work is finished (reviewed, on staging) and only the release is
  // left, so the issue is closed as completed. An issue already closed, whatever the reason, is left alone.
  const targetReason = closeReasonFor(statusName)
  const acceptAnyCloseReason = statusName === STATUS.pendingRelease

  if (targetReason) {
    // A duplicate is a not planned close with a pointer: it already matches Canceled, and re-closing it would
    // overwrite the duplicate reason (the close caller sets Canceled for both).
    const matches = issue.stateReason === targetReason || (targetReason === 'NOT_PLANNED' && issue.stateReason === 'DUPLICATE')
    if (isClosed && (acceptAnyCloseReason || matches)) {
      core.info(`${issue.ref} already closed as ${issue.stateReason}; no write needed.`)
      await writeSummary(issue.ref, 'skipped-already-in-sync', statusName, {
        'Issue state': issue.state,
        'Issue close reason': issue.stateReason ?? '(none)'
      })
      return
    }

    if (dryRun) {
      core.info(`[dry-run] Would close ${issue.ref} with reason ${targetReason}.`)
      await writeSummary(issue.ref, 'dry-run-no-write', statusName, { 'Target close reason': targetReason })
      return
    }

    await graphql(CLOSE_MUTATION, { issueId: issue.id, reason: targetReason })
    core.info(`Closed ${issue.ref} with reason ${targetReason}.`)
    await writeSummary(issue.ref, 'closed', statusName, { 'Close reason': targetReason })
    return
  }

  // Any other Status (Pending Deploy included, it is an open state): reopen if currently closed.
  if (!isClosed) {
    core.info(`${issue.ref} already open; no write needed.`)
    await writeSummary(issue.ref, 'skipped-already-open', statusName, { 'Issue state': issue.state })
    return
  }

  // A just-closed issue still carries its old Status until the close caller aligns it: do not read that as a
  // request to reopen.
  if (withinGrace(issue.closedAt, now, graceSeconds)) {
    core.info(`${issue.ref} was closed less than ${graceSeconds}s ago; not reopened (the close caller aligns the Status).`)
    await writeSummary(issue.ref, 'skipped-within-grace', statusName, { 'Closed at': issue.closedAt ?? '(unknown)' })
    return
  }

  if (dryRun) {
    core.info(`[dry-run] Would reopen ${issue.ref}.`)
    await writeSummary(issue.ref, 'dry-run-no-write', statusName, { 'Target action': 'reopen' })
    return
  }

  await graphql(REOPEN_MUTATION, { issueId: issue.id })
  core.info(`Reopened ${issue.ref}.`)
  await writeSummary(issue.ref, 'reopened', statusName)
}
