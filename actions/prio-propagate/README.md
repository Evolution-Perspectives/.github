# prio-propagate

Applies the Prio reconciliation table from an issue to its open sub-issues, down the whole subtree. An empty child takes the parent's Prio; a child more urgent than a low-priority parent is lowered; Planifié and Important children of an Important or Urgent parent are raised; Secondaire and Optionnel children of an Urgent parent leave the parent and go back to `📦 Backlog`.

- **Called by:** `.github/workflows/engine-propagate-prio.yml` (reusable engine). Trigger: `.github/workflows/org-issue-field-changed-propagate-prio.yml` (`issues: field_added, field_removed`).
- **Source:** TypeScript in `src/` (`index.ts` reads the inputs, `propagate.ts` holds the logic, `lib/prio.ts` the table shared with the sweep and `add-to-project`), bundled to the committed `dist/index.js` and run on `node24` (`npm run build`; CI checks the bundle is current).
- **Tests:** `src/propagate.test.ts` imports the source directly: `npm test`.
- **Dry run:** Reports every change it would make, writes nothing.

## Behavior

- Reads live: the event payload only says which issue changed and which field. Delivery can be duplicated or out of order, so every run reads the current Prio of the issue and of each sub-issue before deciding.
- Closed sub-issues are never changed, detached or walked through. A detached sub-issue keeps its own Prio and its own sub-issues.
- A change to a sub-issue is treated as a change of a parent: the walk continues below it with its new Prio. A sub-issue already satisfying the table stops the walk, so a second run writes nothing.
- The event fires for every issue field of the organization. The `field_name` input only skips the others early; when it is empty (unknown payload shape) the run proceeds, which is harmless because the action is idempotent.
- Writes with the PAT retrigger this workflow on the changed sub-issues; those runs find nothing left to do.
- Field and option IDs are resolved live by name (issue field `Prio`, Status issue field option `📦 Backlog`).
- At most `max_writes` changes per run (default 100); the rest is left for the next run and the weekly sweep.

## Inputs

| Input | Required | Description |
|---|---|---|
| `issue_node_id` | yes | Node ID of the issue whose Prio just changed. |
| `field_name` | no | Name of the issue field that changed; anything other than `Prio` is ignored. |
| `source_repository` | no (default unknown) | Repository where the event originated. |
| `project_id` | yes | Projects v2 node ID, used to add a detached sub-issue to the board before its Status is set. |
| `max_writes` | no (default "100") | Maximum number of changes per run. |
| `dry_run` | no (default "false") | If true, report without writing. |
| `debug` | no (default "false") | Enable verbose logs. |
| `token` | yes | PAT used for GitHub API calls. |
