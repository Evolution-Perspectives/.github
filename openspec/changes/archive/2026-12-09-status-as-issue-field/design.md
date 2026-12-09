# Design

## Context

- The close direction of the Status sync is live (`issues: closed` runs the managed callers); the Status direction is not: it relies on `projects-v2-item-updated`, which nothing sends (the hook has two runs ever, both manual). `openspec/project.md` records "Status stays a project field" in `add-prio-propagation`.
- Organization issue fields fire `issues: field_added` (value set or updated) and `field_removed` in the issue's own repository. Prio proved it end to end: `issue_field.name` carries the field name, a PAT write retriggers the caller, retriggered runs find nothing to change, events of one issue are serialized by the per-issue concurrency group with `queue: max`.
- Facts measured on 2026-12-09: 638 project items, all issues (no pull request, no draft); 637 have a Status (Done 340, Backlog 142, Canceled 100, Pending Release 29, In Review 8, Pending Deploy 7, In Progress 6, Ready 5), 440 issues are closed; every built-in project workflow is disabled; 13 of the 15 views mention Status, two boards group by it; the managed deploy covers twelve repositories (four with a managed secret).
- Code touching Status: `close-status-sync`, `close-state-sync`, `add-to-project`, `prio-propagate` (Backlog on detach), `sweep`, with six test files and three testkits. All resolve the field and options live by name (enforced by `lib/no-hardcoded-ids.test.ts`).
- Known facts from the Prio migration: `updateProjectV2ItemFieldValue` refuses an issue field (use `setIssueFieldValue`); the project shows an issue field as a project field of the same name with `ProjectV2ItemIssueFieldValue` values; project filters accept it (`no:prio`, `prio:"..."`); sort and group of a view cannot be updated, only set at creation through REST create; deleting a field deletes its values and the view references; an issue field is pinned to issue types in the UI (new issues only).

## Goals / Non-Goals

**Goals:**
- A Status move closes or reopens the issue within the minute in every repository that has the managed callers, with no hosted receiver and no polling.
- No Status value lost; the project looks and behaves the same for people (same names, same board columns, same filters).
- Every automation reads and writes the new field; nothing still points at the project field when it is deleted.
- A rollout that can be stopped and reversed until the old field is deleted.

**Non-Goals:**
- No relay, webhook or receiver, and no polling job.
- No change to the Status vocabulary (nine options), to the close-reason mapping or to Pending Release semantics.
- No backfill of events: repositories without a caller, and lost events, stay covered by the weekly sweep.
- No second project, no pull request or draft Status (none exist).
- The sweep still never reopens an issue.

## Decisions

**D1. Status is an organization issue field; the project field is renamed then deleted.** Same path as Prio: create the field, copy the values, attach it to the project, rename the old field `Status (ancien)`, recreate the views, deploy, verify, delete. Alternative considered: a scheduled poll of the project (about 7 GraphQL points per poll, free on the public repository, but GitHub's cron ran up to 11 hours late on the sweep and a poll must not reopen). It is reversible and cheap but not live, and it keeps the project field as the source of truth; rejected as the end state, still available as a stopgap.

**D2. The sync stays `close-state-sync`, retargeted at an issue.** The action keeps its name and engine (`engine-sync-close-state.yml`), but its input changes from `item_node_id` to `issue_node_id` plus `field_name`, mirroring `prio-propagate`. It reads the issue (state, state reason, `closedAt`, Status through `issueFieldValues`) and the field from the organization of the issue's repository. Alternatives: keep `item_node_id` and look the item up through the issue's `projectItems` (extra read, and an issue outside the project would be skipped for no reason); rejected.

**D3. The decision uses the current Status and state, never the payload.** Delivery is best effort, unordered and possibly duplicated. The run reads the issue and writes only when the target differs, so a stale or duplicated event is harmless (same rule as `prio-propagate`).

**D4. Reopen guard: a grace window after a close, and never on an empty Status.** The two directions interleave: a close fires `close-status-sync` (writes the Status), a Status write fires the sync. A Status event processed after a hand close but before the close caller has aligned the Status would see "closed, Status In Progress" and reopen the issue. The sync therefore does not reopen an issue whose `closedAt` is less than `reopen_grace_seconds` (default 120) ago. The per-issue concurrency group already runs the two callers of a repository in arrival order; the window covers an event delayed past that order. Cost: a person moving the Status of an issue closed in the last two minutes does not reopen it; they redo the move. An empty Status (including `field_removed`) never closes or reopens. Alternative: compare event time with `closedAt` (the payload has no reliable field timestamp); rejected.

**D5. Writes use `setIssueFieldValue` and are skipped when equal.** `close-status-sync`, `add-to-project`, `prio-propagate` (detach to Backlog) and the sweep all write with the mutation of Prio and read `issueFieldValues` (or the project item value for the sweep). A shared helper in `lib/status.ts` holds the option names, the live field lookup and the mutation, like `lib/prio.ts`, so the six call sites stop duplicating the Status constants (they hold copies today in `sync.ts`, `plan.ts` and `propagate.ts`).

**D6. The sweep reads the Status through the project item and writes through the issue.** The items query keeps `fieldValueByName(name: "Status")` with the inline fragment `... on ProjectV2ItemIssueFieldValue { issueFieldValue { ... on IssueFieldSingleSelectValue { name } } }`, as for Prio. The snapshot shape (`item.status` as a name) does not change, so the planners and their tests keep their logic; only `read.ts`, the Status mutation and the testkit change. The Status stage no longer needs the project item id to write.

**D7. The caller is the Prio caller's twin.** `org-issue-field-changed-sync-close-state.yml`: `issues: field_added, field_removed`, `if: github.event.issue_field.name == 'Statut'`, concurrency group `org-issue-<repository>-<issue number>` with `queue: max` (the same group as the other callers, so events of one issue are serialized across all callers), no `workflow_dispatch`, no inputs, `runner: __RUNNER__`. It is added to the manifest, to this repository's own copy through `npm run sync-callers`, and deployed to the twelve repositories like the Prio caller (one at a time, `[skip ci]`, disposable issue). `hook-project-item-updated-sync-close-state.yml` is deleted in the same change (its engine stays and is called by the new caller).

**D8. Views.** The Status visible field is swapped in the views with `updateProjectV2View`. The two boards grouped by Status (Main Kanban #29, Micro Kanban #31) are recreated through REST create with the same filter, fields, sort and group, the old ones deleted and the new ones renamed (as for Prio); the view numbers change and `docs/project-schema/views.json` is refreshed. The filters that name Status (`status:"..."`, `has:status`, `-status:"..."` in Filipe, Coralie, Reviews, Nico, Fabienne, Roadmap Globale) must be proven to work on an issue field in a spike before anything else (task 1); if they do not, the change stops there.

**D9. Specs.** `status-issue-field` is new; `issue-status-close-sync`, `add-issue-to-org-project`, `project-sweep`, `repo-event-callers` and `managed-workflow-deployment` get deltas. The detach rule of `prio-propagation` lives in the unarchived change `add-prio-propagation`, so its wording (Status of a detached issue) is edited there before it is archived; archiving order: `add-prio-propagation` first, then this change (its `repo-event-callers` delta is a MODIFIED of "Supported callers" and presumes the Prio caller listed).

**D10. The issue is the unit, not the project item.** An issue field exists on any issue of the organization, in the project or not. The sync and the close caller act on any issue that fires the event; the sweep stays scoped to the project. Repositories outside the project's reach but with the callers would now get a Status on issues that are not on the board; the callers are only deployed to repositories whose issues are added on open, so this does not happen in practice.

## Risks / Trade-offs

- [The Status event does not behave like Prio's (name missing, no event from a board drag, or no event on update)] → spike on a throwaway issue field first (task 1); the guard uses the name but the action also skips another name and proceeds on an empty one, like Prio; if no event fires from the board, stop.
- [Project filters or board columns do not accept the issue field] → proven in the spike, on the throwaway field in a throwaway view, before the real field exists.
- [Reopen race and loops between the two directions] → D3 and D4; both directions write only when the target differs; tested with the stateful board for a hand close, a Status move, a retriggered run and a cleared Status.
- [Event volume: each Status write retriggers the caller] → the field-name guard keeps other fields away from a runner, runs are idempotent, the pool absorbs about 0.5 jobs per second; the backfill copy of 637 values is written before the callers are deployed, and the Status caller is deployed only after the copy, so the copy produces no run in repositories that have no caller yet. The copy in repositories that already have the Prio caller starts no Status job (field-name guard).
- [Closing 440 closed issues' copies makes noise] → the copy writes Status only; no close or reopen can result because the sync is not deployed yet, and the final sweep dry run must plan zero writes before the callers go out.
- [Views cannot be updated, only recreated] → D8, view numbers change, bookmarks break; announce it.
- [Deleting the old field is irreversible] → last step, after the complete verification of step 8; rollback until then: point the views back, drop the caller from the manifest, remove the issue field.
- [Org limit on issue fields or options (not checked)] → checked in the spike; Prio is the only issue field today.
- [The field is visible on every issue of the organization] → visibility `organization_members_only`, like Prio; one public repository with one issue.
- [Repositories without a caller or without the secret (corium has the secret managed, others may lag)] → the sweep still closes (never reopens) and aligns Status weekly.
- [Downtime window between the copy and the code merge: new Status moves during the migration land on the old project field] → the copy is re-run and re-verified right before the cut; the cut (merge of the code plus swap of the views) happens in one session, announced; moves made on the old field after the final copy are caught by a final diff and re-copied.

## Migration Plan

1. **Spike** on a throwaway issue field and a throwaway issue: event payload, filter and board behavior, option emoji, org limits. Delete everything afterwards.
2. **Create** the `Statut` issue field with the nine options, colors and descriptions; attach it to the project; rename the project field to `Status (ancien)`. Names collide, so the order matters (rename first, then attach).
3. **Copy** the 637 values and verify old against new over all 638 items (0 mismatches). Re-run right before the cut.
4. **Code and tests** behind dry runs: `lib/status.ts`, the six actions, testkits, `dist/`; `npm run check` and the layout check green. Merge with the views swap in one session.
5. **Views:** swap visible fields; recreate the two boards; verify the filters; refresh `docs/project-schema/`.
6. **Callers:** add the Status caller to the manifest, dry-run the deploy, deploy to the twelve repositories one at a time with a disposable issue per repository (move it to Pending Release, see it close; close another, see Status), promote `v1` (note the previous commit for rollback).
7. **Verify** end to end: hand close, Status move, board drag, reopen, grace window, cleared Status, retriggered runs, sweep dry run plans zero writes.
8. **Complete check the same day** (every item old against new, sweep dry run, per-repository runs, the scripted matrix on a pilot, the views, all checks), then delete `Status (ancien)`, pin the field to issue types if not yet done, archive `add-prio-propagation` then this change.

Rollback before step 8: point the views back to `Status (ancien)`, remove the caller from the manifest and redeploy, revert the code merge; the old field still holds the values copied, plus any move made since (re-copy in the other direction with the same script).

## Open Questions

- Whether a board drag, the issue sidebar and `setIssueFieldValue` all fire `field_added` with `issue_field.name = Statut` (expected from Prio; proven in the spike).
- Whether the project accepts `status:"..."` and `has:status` filters, a board grouped by an issue field, and a roadmap filter `-status:"..."` on an issue field (expected; proven in the spike).
- The organization limits on issue fields and options (expected far above one field and nine options).
- Whether `closedAt` is read reliably right after a close (expected; proven by the grace window test on the stateful fake and the live end-to-end).

## Amendment (2026-12-10): the field is named `Statut`

Creating an organization issue field named `Status` fails with "Name cannot have a reserved value" (verified live; `Prio` and `Statut` are accepted). The issue field is therefore `Statut`; its nine options keep the Status names. Consequences, all better than the plan: the old project field `Status` and the new field coexist, so it does not have to be renamed before the new field is attached and the old automations keep working until the cut; the project shows the new one as `Statut`, so filters become `statut:"..."` and `has:statut`, and the Status visible field in the views becomes `Statut`; the event guard is `issue_field.name == 'Statut'`. The spike (group 1) was run on a throwaway field `Status-test`: the filters `status-test:"..."`, `has:`, `-` and `no:` and a board grouped by an issue field (REST create with field ids) all work, the item value reads as `ProjectV2ItemIssueFieldValue`, `deleteProjectV2View` deletes views (REST DELETE does not exist), and everything was removed afterwards. The board-drag event is proven in the end-to-end check of group 7.
