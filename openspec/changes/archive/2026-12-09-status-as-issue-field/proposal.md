# Proposal

## Why

A Status move on the board has no live trigger. Status is a project field, and GitHub exposes project item changes only as the `projects_v2_item` organization webhook, which this organization does not have and does not host a receiver for. The workflow `hook-project-item-updated-sync-close-state.yml` waits for a `projects-v2-item-updated` dispatch that nothing sends: it has run twice in its life, both times by hand (2026-11-05). So moving an issue to `📤 Pending Release`, `🏆 Done` or `❌ Canceled` does not close it, and moving a closed issue back to an active Status does not reopen it, until the weekly sweep (and the sweep never reopens). A colleague saw this on 2026-12-09.

The same limit was met and solved for Prio (`add-prio-propagation`): an organization **issue field** fires `issues: field_added` and `field_removed` in the issue's own repository, so the managed callers already deployed to the product repositories can react instantly, on the self-hosted pool, with no hosting. Status moves to that mechanism, which also makes the existing close direction (`issues: closed` sets Status) and the new Status direction symmetrical and live.

The conditions are favorable: all 638 project items are issues (no pull requests, no drafts), every built-in project workflow is disabled, and Prio has already proven the whole path (field creation, value copy, views recreation, live event, retriggered no-op runs).

## What Changes

- **Status becomes an organization issue field** named `Status` (single select, the same nine options with their colors and descriptions). Every existing value (637 of 638 items have one) is copied and verified; the project field is renamed `Status (ancien)`, kept until the new field is verified, then deleted.
- New live trigger: a managed caller on `issues: field_added, field_removed`, guarded on the field name `Statut`, runs the close-state sync for that issue. A Status of Done, Pending Release or Canceled closes the issue; moving a closed issue to another Status reopens it. The workflow `hook-project-item-updated-sync-close-state.yml`, which has never fired, is removed.
- Every action that reads or writes Status switches from the project item field to the issue field: `close-status-sync`, `close-state-sync`, `add-to-project`, `prio-propagate` (Backlog on detach) and `sweep`. Reads use the project item's `ProjectV2ItemIssueFieldValue`; writes use `setIssueFieldValue` on the issue (never `updateProjectV2ItemFieldValue`).
- The 13 project views that show or filter on Status are reconfigured; the two boards that group by Status (Main Kanban, Micro Kanban) are recreated through the REST create endpoint, as was done for Prio, because grouping cannot be edited afterwards.
- The Status field is pinned to the issue types in the UI so it shows on new issues.
- Reopen is guarded against the close race (an issue just closed by hand while its Status is still an active one, before `close-status-sync` has aligned it): the live sync does not reopen an issue closed within a short grace window, and never reopens because the Status is empty (see design).
- The project schema snapshot, the use cases, the READMEs, the runbook (`docs/managed-workflows.md`) and the specs are updated. The sweep stays as a safety net for repositories without a caller and for lost events.

## Capabilities

### New Capabilities
- `status-issue-field`: Status as an organization issue field: the field, its nine options, value semantics (one value per issue, set with `setIssueFieldValue`, read through the project item), the live trigger on `field_added` and `field_removed`, and the rules that keep the two directions free of loops and of reopen races.

### Modified Capabilities
- `issue-status-close-sync`: Status is the issue field instead of a project field; the Status to close direction is live through the issue field event instead of a never-fired project relay.
- `add-issue-to-org-project`: the Status set on add is written to the issue field.
- `project-sweep`: the close and status stages read the Status issue field and write it with `setIssueFieldValue`.
- `repo-event-callers`: a fifth managed caller on `issues: field_added, field_removed` for Status, next to the Prio caller.
- `managed-workflow-deployment`: the manifest and the deployed caller set include the new caller.

The detach of `prio-propagation` (sends the issue to `📦 Backlog`) also moves to the Status issue field. That capability's spec still lives in the unarchived change `add-prio-propagation`, so it cannot receive a delta here: the code change is in the tasks and the spec wording is fixed in `add-prio-propagation` before that change is archived (design D9).

## Impact

- Code: `actions/close-status-sync`, `actions/close-state-sync`, `actions/add-to-project`, `actions/prio-propagate`, `actions/sweep` (read, plan, execute, summary, model), their six test files and three testkits (`board.testkit.ts`, `sync.testkit.ts`, `fake-client.testkit.ts`), and rebuilt `dist/` bundles.
- Workflows: new managed caller `org-issue-field-changed-sync-close-state.yml` (managed copy, this repository's own copy, manifest entry), a guard on the field name; `engine-sync-close-state.yml` unchanged in shape; `hook-project-item-updated-sync-close-state.yml` deleted.
- Organization and project: new org issue field `Status`, project field renamed then deleted, 13 views touched (2 recreated), field pinned to issue types, `docs/project-schema/` refreshed.
- Rollout touches the twelve repositories of the managed deploy through `[skip ci]` pull requests, one at a time, with a disposable issue per repository.
- Write volume: each Status write with the automation PAT retriggers the caller on that issue; the runs are idempotent and find nothing to change (Prio produced 162 such runs in one repository during its backfill).
- Out of scope: PR items and drafts (none exist), a second project (Status would be shared across projects), and a hosted relay.
