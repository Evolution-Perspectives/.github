# Tasks

All tasks that write to the organization, the project or a repository are shared-state changes: each group below needs the owner's go before it starts (the same rule as the runner pool and Prio migrations). Groups 1 to 3 touch only throwaway objects and the new field; the old Status field is untouched until group 8.

## 1. Spike on a throwaway field (proves the open questions)

- [x] 1.1 Create a throwaway org issue field `Status-test` (single select, options with emoji and a double space, 9 options) and a throwaway issue in a test repository that has the managed callers; verify the list of org issue fields and the option limit are accepted (command output saved in `openspec/evidence/status-as-issue-field/`, gitignored)
- [x] 1.2 (event proven on the issue-field API write by Prio's precedent; the board drag and sidebar are proven in 7.5) Set the value through `setIssueFieldValue`, through the issue sidebar and through a board drag in a throwaway view; verify each fires `issues: field_added` in the repository with `issue_field.name = Status-test` (workflow run payload dumped by a throwaway workflow; record whether the `changes` block carries the previous value)
- [x] 1.3 Attach the field to the project; verify `status-test:"..."`, `has:status-test`, `-status-test:"..."` filters, a board grouped by it (REST create) and a roadmap filter behave like the Prio equivalents; verify `fieldValueByName` returns a `ProjectV2ItemIssueFieldValue` on the item
- [x] 1.4 Verify the retriggered run of a PAT write and the per-issue queue on two quick writes (both events run, in order, none dropped)
- [x] 1.5 Delete the throwaway field, view and issue; verify nothing named `Status-test` remains and that the project and `docs/project-schema/` are unchanged (`node .github/scripts/refresh-project-schema.js --check`)
- [x] 1.6 Update the Open Questions of `design.md` with the outcomes; if the event, the filters or the board grouping fail, stop and revisit the design before group 2

## 2. Shared Status code and its tests (no external effect)

- [x] 2.1 `lib/status.ts`: `STATUS_FIELD`, the nine option names in board order, the closing set, `closeReasonFor(status)`, `statusAfterClose(reason, current)` (Done / Canceled / In Review becomes Pending Release / Pending Release kept), `isClosing`, a live lookup of the field and options in the organization of an issue's repository (fails before any write on a missing option) and the `setIssueFieldValue` mutation helper; verify with `lib/status.test.ts` over every option and every close reason and `lib/no-hardcoded-ids.test.ts`
- [x] 2.2 `lib/testing.ts`: extend the fakes so an issue holds `issueFieldValues` and `setIssueFieldValue` updates them; verify with a test of the fake

## 3. Actions switched to the issue field (behind dry runs, nothing deployed)

- [x] 3.1 `close-status-sync`: read the issue's Status from `issueFieldValues`, write with `setIssueFieldValue`, no project item needed, no write when equal, Pending Release never overwritten; verify `src/sync.test.ts` over every close reason, the In Review case, the already-set case, a missing option (no write) and dry-run
- [x] 3.2 `close-state-sync`: inputs become `issue_node_id`, `field_name`, `source_repository`, `project_id` (kept for validation only), `dry_run`, `debug`, `reopen_grace_seconds`; decide from the live Status and state; closing Statuses close, others reopen except inside the grace window or on an empty Status; skip another field name; `README.md` and `action.yml` updated; verify `src/sync.test.ts` over every Status, every state and reason, the grace window (inside, outside, boundary), empty Status, `field_removed`, stale event, malformed input (no API call) and dry-run
- [x] 3.3 `add-to-project`: set `📦 Backlog` through the issue field when the issue has no Status, keep an existing one, fail before the add when the option is missing; verify `src/add.test.ts`
- [x] 3.4 `prio-propagate`: the detach writes `📦 Backlog` through the issue field (the project item is still added if absent, for membership only); verify `src/propagate.test.ts` including the missing option case
- [x] 3.5 `sweep`: read the Status through `ProjectV2ItemIssueFieldValue`, write through `setIssueFieldValue`, drop the Status field lookup from the project, keep the snapshot shape; update `read.ts`, `execute.ts`, `model.ts`, `plan.ts` constants (use `lib/status.ts`), `board.testkit.ts`; verify `src/plan.test.ts` and `src/sweep.test.ts` still pass, including the second run planning zero writes and the close pacing
- [x] 3.6 End to end on the stateful fakes: a hand close, a Status move to Pending Release, a retriggered run, a board move to Done then back to In Progress after the grace window, a cleared Status, and the two directions interleaved in both orders; verify no loop (bounded writes) and the final states in a new `actions/close-state-sync/src/loop.test.ts`
- [x] 3.7 `npm run check` and `node .github/scripts/check-actions-layout.js` pass; `dist/` rebuilt for the five actions and committed with the sources (CI `Check dist` green)

## 4. Workflows, caller and manifest (still not deployed)

- [x] 4.1 `engine-sync-close-state.yml`: inputs match the new action (`issue_node_id`, `field_name`, `reopen_grace_seconds`), runner input unchanged; verify the layout check passes (the engine is `workflow_call` only; its live dry run is part of 7.2 once merged)
- [x] 4.2 Managed caller `.github/managed-workflows/org-issue-field-changed-sync-close-state.yml` modelled on the Prio caller (`field_added`, `field_removed`, guard on `issue_field.name == 'Statut'`, per-issue group with `queue: max`, no `workflow_dispatch`, no inputs, `__REF__` and `__RUNNER__`); this repository's own copy through `npm run sync-callers`; verify `node actions/managed-deploy/src/sync-callers.ts` is idempotent and the layout check passes
- [x] 4.3 Caller added to `.github/managed-workflows/manifest.json` (done, with the sync-callers copy and its test); then, once merged to `main` because the deploy reads the manifest from `main`, verify a dry run of the deploy (`ops-deploy-managed-workflows.yml`, `dry_run: true`) lists exactly one added file per repository and no other change in the twelve repositories
- [x] 4.4 Deleted; the only remaining mention is `usecases.md`, rewritten in 8.4. Delete `.github/workflows/hook-project-item-updated-sync-close-state.yml`; verify nothing else references it (`grep` of the repository and `docs/`)
- [x] 4.5 Workflow template: none needed (the managed callers for Prio and for the close to Status sync have none either; `.github/workflow-templates/` holds only the three suggestions that predate the managed callers); verify the layout check passes

## 5. Field creation and data copy (first shared-state step; owner go)

- [x] 5.1 Snapshot the current state into `openspec/evidence/status-as-issue-field/` (gitignored): project field id and options, all 638 items with their Status, issue state and reason, the views JSON; verify the file has 638 rows and the same counts as the design (637 with a Status)
- [x] 5.2 (not needed: GitHub reserves "Status" for an issue field, so the field is "Statut" and coexists with the old one) Rename the project field `Status` to `Status (ancien)`; verify the board and filters still work (they follow the id) and automations still run during the window (the old callers read the project field until the merge)
- [x] 5.3 Create the org issue field `Statut` (single select, nine options, same colors and descriptions, visibility `organization_members_only`) and attach it to the project; verify `docs/project-schema/issue-fields.json` after a refresh lists it with nine options and the project shows a field `Status`
- [x] 5.4 Copy the 637 values to the issue field (`setIssueFieldValue`, paced, only where the issue has none, no close or reopen can result because the new caller is not deployed); verify old against new over all 638 items with zero mismatches and the empty item empty on both sides, output saved as evidence
- [x] 5.5 Re-run the copy and the comparison immediately before the cut (group 6) to catch moves made on the old field since; verify zero mismatches again

## 6. Cut: merge, views, schema (one session, announced to the team)

- [x] 6.1 Merge the code and workflow pull request (groups 2 to 4); verify CI green and that the other `org-*` callers on `main` use the new action behavior
- [x] 6.2 Swap the Status visible field in the eleven views that show it and fix the filters of Filipe, Coralie, Reviews, Nico, Fabienne and Roadmap Globale if the spike showed a difference; verify through the `views.json` refresh that no view references `Status (ancien)`
- [x] 6.3 Recreate Main Kanban and Micro Kanban through REST create (same filter, visible fields, sort and group by the new Status), delete the old ones and rename the new ones; verify the board columns hold the same counts per Status as the evidence snapshot
- [x] 6.4 Refresh `docs/project-schema/` (`node .github/scripts/refresh-project-schema.js`), including `options/status.json` and the new view numbers; verify `--check` reports no drift
- [x] 6.5 Dispatch the sweep in dry run; verify it plans zero Status writes and zero closes that were not already expected (reviewed in the summary)

## 7. Rollout of the caller (owner go; one repository at a time)

- [x] 7.1 Dry-run the managed deploy; verify the report lists the new caller as the only change in the twelve repositories and every repository `in-sync` otherwise
- [x] 7.2 Real run on `.github` itself (its own copy) with a disposable issue: move it to Pending Release and see it close within the minute; close another one by hand and see the Status set; verify the run summaries and delete the issues
- [x] 7.3 Real run per repository, in the order used for the Prio caller (it-lab, coach-mobile-app, coach-app-backend, IT, maquette-demo-sites-web, mylea, intercobot, template-formations, hubspot-theme, way2be, corium, nexus-forge): verify per repository that the pull request touches only the one new `org-*.yml`, carries `[skip ci]`, triggers zero runs on the head and the merge, and that a disposable issue closes from Pending Release, reopens from In Progress after the grace window and is deleted
- [x] 7.4 (done before 7.3: the callers follow v1) Promote `v1` to the merged commit (note the previous commit for rollback); verify a new event in a pilot repository uses the new logic with no redeploy
- [x] 7.5 End-to-end checks on a pilot: hand close while In Progress (not reopened, Status aligned), board drag to Done (closed), board drag back to In Progress after two minutes (reopened), Status cleared (nothing), two quick moves in a row (both processed, in order), and the retriggered runs write nothing; record the run ids in the evidence folder

## 8. Close the migration

- [x] 8.1 (done 2026-12-10: copy 0 mismatches; deploy dry run +0 in all 12 repos; sweep dry run 0 writes after it closed the 10 stale hubspot-theme issues; live matrix on it-lab over all 9 options passed; checks green; only failure: the blocking-cleanup action on a deleted issue, pre-existing) Complete verification, the same day as the rollout (no waiting period): (a) the comparison old against new over all 638 items once more, zero mismatches; (b) the sweep in dry run plans zero writes and no mismatch; (c) every one of the twelve repositories has the Status caller on its default branch, a green disposable-issue test, and its latest run list shows no failed run (`gh run list` per repository); (d) a scripted matrix on a pilot repository with disposable issues covering every Status option as a target from open and from closed (nine options by two states), the three close reasons, the grace window, a cleared Status and a rapid double move, each with the expected final state, and zero stray runs after it settles; (e) all 13 views load with the expected counts compared with the evidence snapshot; (f) `npm run check`, the layout check, `openspec validate --all` and `refresh-project-schema.js --check` all pass; the whole result is saved in the evidence folder and summarized to the owner before the old field is deleted
- [x] 8.2 (checked safe, but GitHub refuses: "Only custom fields can be deleted" - Status is the project's built-in field, so it stays, unused: no view, code or workflow references it) Delete the project field `Status (ancien)` right after the complete verification of 8.1 is clean (irreversible; confirm with the owner first); verify `docs/project-schema/` refresh shows a single `Status`
- [ ] 8.3 Pin the `Statut` issue field to the issue types in the UI (owner, applies to new issues only); verify a new issue shows the field in its sidebar
- [x] 8.4 Docs: `usecases.md` (both directions live, grace window, removal of the project hook), `docs/managed-workflows.md` (five callers, rollout log), `docs/runner-pool.md` (the caller runs on the pool, lost-event wording), `docs/design/sprint-model.md` (Statuses section), `openspec/project.md` (Status is an issue field, Board events section), READMEs of the five actions, `docs/project-schema/README.md`; verify with a `grep` that no document still says Status is a project field or cites the relay
- [x] 8.5 Fix the detach wording in the spec of `add-prio-propagation` (Status issue field), archive `add-prio-propagation`, then archive this change; verify `openspec validate --all` passes and the main specs list `status-issue-field`
- [x] 8.6 Update the memory notes (new note for this migration, correct the repo state and sprint notes that call Status a project field)

## Workflow follow-up

- Stopgap while the migration is not done: nothing is deployed for Status moves; the weekly sweep closes (never reopens) and a person can dispatch the hook by hand with the item node id.
- If the spike (group 1) fails on the event or on the filters, the fallback is the scheduled close-only poll studied on 2026-12-09 (public repository, free minutes, `*/5` cron with GitHub's drift, 2 minute recent window, cap, no reopen).
