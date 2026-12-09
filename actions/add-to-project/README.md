# add-to-project

Adds an opened issue to the org project and, when `status_name` is given, sets that Status on the issue's Status issue field (resolved live by name; the run fails before adding if the name does not exist; a Status the issue already has is kept).

- **Called by:** `.github/workflows/engine-add-issue-to-project.yml` (reusable engine). Trigger: `.github/workflows/org-issue-opened-add-to-project.yml`.
- **Source:** TypeScript in `src/` (`index.ts` reads the inputs, `add.ts` holds the logic), bundled to the committed `dist/index.js` and run on `node24` (`npm run build`; CI checks the bundle is current).
- **Tests:** `src/add.test.ts` imports the source directly: `npm test`.
- **Dry run:** Resolves and reports, calls no mutation (`dry-run`).

## Behavior

- Skips the add when the issue is already in the project (`already-present`).
- Validates node ID shape before any API call.
- A newly added issue with a parent that has a `Prio` (organization issue field) and no Prio of its own takes the parent's Prio (`lib/prio.ts`). The parent is often not linked yet when the issue is opened; the weekly sweep fills those later.

## Inputs

| Input | Required | Description |
|---|---|---|
| `project_id` | yes | Node ID of the target GitHub Projects v2 project. |
| `issue_node_id` | yes | Node ID of the issue to add to the project. |
| `issue_number` | no (default unknown) | Number of the issue, for reporting. |
| `source_repository` | no (default unknown) | Repository where the issue was opened. |
| `dry_run` | no (default "false") | Validate and report without calling the mutation. |
| `debug` | no (default "false") | Enable verbose logs. |
| `status_name` | no (default "") | Name of the Status option to set when the issue is added (for example "📦 Backlog"). Resolved live from the Status issue field of the organization; skipped if empty. |
| `token` | yes | PAT used for GitHub API calls. |
