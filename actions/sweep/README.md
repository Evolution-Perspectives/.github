# sweep

Weekly reconciliation of the org project. It reads the whole project once into memory, then runs five stages over that snapshot and fixes the drift that the event-driven automations miss in repositories where they do not run.

- **Called by:** `.github/workflows/engine-project-sweep.yml` (reusable engine). Schedule: `.github/workflows/ops-project-sweep.yml` (Friday 02:07 UTC and manual dispatch).
- **Source:** TypeScript in `src/` (`index.ts` reads the inputs, `sweep.ts` orchestrates, `plan.ts` holds the pure planners, `read.ts` the single project read, `execute.ts` the writes, `summary.ts` the job summary), bundled to the committed `dist/index.js` and run on `node24` (`npm run build`; CI checks the bundle is current).
- **Tests:** `src/*.test.ts` import the source directly (`npm test`); `board.testkit.ts` is a stateful fake of the project used to run the whole pipeline, including a second run to prove idempotence.
- **Dry run:** the default. Anything but `dry_run: "false"` plans and reports without writing.

## Stages

1. **Close:** an open issue whose Status is Done or Pending Release is closed as completed; with Canceled, as not planned. A closed issue is never reopened.
2. **Status:** a closed issue whose Status is empty or not a closing one gets its Status from the close reason (completed becomes Done, or Pending Release from In Review; not planned and duplicate become Canceled). A closing Status that disagrees with the close reason is only reported, as a mismatch for a human.
3. **Blocking:** every "blocked by" link whose blocker is closed is removed, for open and closed issues alike, including blockers closed by stage 1 in the same run.
4. **End date:** the `End date` of an **open** issue of type `Projet` is set to the end of the latest Sprint among its leaf descendants. Sub-issues are walked at any depth and across repositories; a leaf is an issue with no sub-issues, parents are ignored even if they carry a Sprint, and the project itself is never a leaf. A Sprint ends on its start date plus its duration minus one day. The computed date **overwrites** the stored one, including a hand-set date, and can move it earlier. A project with no planned leaf (or no sub-issues) keeps its date and is listed as skipped (`no planned leaf`); a date is never cleared, closed projects and other issue types are never touched, and `Start date` is never written. The stage runs last, so a project closed by stage 1 in the same run is left alone. The field `End date` is resolved by name and must be a date field, or the run fails before any write.
5. **Prio:** an **open** sub-issue with an empty `Prio` (organization issue field) takes the Prio of its parent, top-down through the subtree, so an issue attached to a parent after it was created is covered; the live propagation (`prio-propagate`) has no event for that. A Prio a person set is never changed: when it differs from what the reconciliation table would give, the issue is listed as skipped. Closed issues are untouched and a closed parent gives nothing. The stage does nothing when the organization has no `Prio` issue field.

## Safety

- A write cap (default 1000): a larger plan writes nothing and fails the run (a dry run only warns).
- Items edited in the last 10 minutes are skipped and listed.
- One failing write does not stop the others and does not cascade into work that depends on it; the run ends failed.
- Status is an organization issue field: it is read from the project item's issue field value and written on the issue with `setIssueFieldValue`. The field and its options are resolved live by name; a missing field or option fails the run before any write.
- Running it twice in a row plans zero writes the second time.
- The sweep writes with the automation token, so its closes do fire the managed callers in the product repositories and a Status write fires `issues: field_added` there too, because Status is an organization issue field (a link change fires nothing). Those runs are redundant but harmless (the Status is already set, the issue already closed, there is nothing left to unblock); to avoid a storm, closes and Status writes are paced (`close_pause_ms`, 4 s by default: at most about 0.25 pool jobs per second against a capacity of about 0.6) and capped by `max_writes`.
- Concurrency groups are per repository, so the sweep only protects itself from overlapping (its own group); races with live events rely on the recent-edit skip and on writes that are safe to repeat.

## Inputs

| Input | Required | Description |
|---|---|---|
| `project_id` | yes | Node ID of the GitHub Projects v2 project to reconcile. |
| `dry_run` | no (default "true") | Plan and report without writing. Anything but "false" is a dry run. |
| `max_writes` | no (default "1000") | Maximum number of writes per run. |
| `recent_minutes` | no (default "10") | Skip items edited in the last N minutes. |
| `pause_ms` | no (default "250") | Pause between writes. |
| `close_pause_ms` | no (default "4000") | Pause after each issue close, so the `issues: closed` workflows it fires in the issue's repository arrive at a rate the runner pool absorbs. |
| `debug` | no (default "false") | Enable verbose logs. |
| `token` | yes | PAT with repo and project write scope. |
