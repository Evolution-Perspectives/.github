## 1. Migration of the field (done)

- [x] 1.1 Prove the API behaviour on a throwaway issue field (emoji options, value write, project attachment, filters, views), then delete the field and the test issue
- [x] 1.2 Create the organization issue field `Prio` with the five options, colors and descriptions of the project field
- [x] 1.3 Copy the 177 values to the issue field and verify old against new over all 635 project items (0 mismatches)
- [x] 1.4 Rename the project field to `Prio (ancien)` and attach the issue field to the project
- [x] 1.5 Replace `Prio (ancien)` by `Prio` in the visible fields of the 5 views that showed it
- [x] 1.6 Sort and group set through the REST create endpoint (the views were recreated, then the old ones deleted and the new ones renamed): Main Kanban, Priorisation, Nico, Logan, Micro Kanban, Assignation
- [x] 1.7 `Prio (ancien)` deleted (2026-11-30) after the views were recreated and the backfill verified

## 2. Shared rule and the live action (done)

- [x] 2.1 `lib/prio.ts`: option names in urgency order and `reconcile`, tested over the whole table
- [x] 2.2 `actions/prio-propagate`: live read, table, cascade below changed sub-issues, closed ones untouched, detach to Backlog, write cap, dry run, tests
- [x] 2.3 `engine-propagate-prio.yml`, managed caller `org-issue-field-changed-propagate-prio.yml`, manifest, this repository's own copy (`npm run sync-callers`)

## 3. Fill on add and sweep (done)

- [x] 3.1 `add-to-project`: set the Prio from the parent when the added issue has none; tests
- [x] 3.2 Sweep `prio` stage: read the Prio field and values, fill blanks top-down, report differences, tests with the stateful board

## 4. Rollout

- [x] 4.1 `npm run check` and the layout check pass; `dist/` rebuilt
- [x] 4.2 Refresh `docs/project-schema/` and update the READMEs and `openspec/project.md`
- [x] 4.3 Merged (#78), dry run of the deploy, then deployed to the ten repositories (corium left out: it would get four callers and has no secret), `v1` promoted to main (previous commit 763c8b6 for rollback)
- [x] 4.4 End-to-end check on test issues in mylea: `issue_field.name` is `Prio`, blank and Planifié children became Urgent, the Secondaire child was detached to Backlog with its Prio kept, the closed child untouched, retriggered runs wrote nothing, test issues deleted
- [x] 4.5 Sweep dispatched in dry run (165 fills reviewed), then for real: 167 open sub-issues filled, 0 failures
