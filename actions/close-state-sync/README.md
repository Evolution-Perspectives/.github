# close-state-sync

Closes or reopens an issue from its Status, an organization issue field: Done and Canceled close it, Pending Release closes it as completed, other Statuses reopen it.

- **Called by:** `.github/workflows/engine-sync-close-state.yml` (reusable engine). Trigger: the managed caller `org-issue-field-changed-sync-close-state.yml` on `issues: field_added, field_removed`, guarded on the field name `Status`.
- **Source:** TypeScript in `src/` (`index.ts` reads the inputs, `sync.ts` holds the logic), bundled to the committed `dist/index.js` and run on `node24` (`npm run build`; CI checks the bundle is current). The Status rules are in `lib/status.ts`.
- **Tests:** `src/sync.test.ts` and `src/loop.test.ts` import the source directly: `npm test`.
- **Dry run:** Validates and summarizes, closes or reopens nothing.

## Behavior

- It decides from the Status and the state it reads at run time, never from the event payload, and writes nothing when the issue is already in the target state, so stale or duplicated events and the runs retriggered by its own writes are harmless.
- Done and Pending Release close an open issue as completed; Canceled closes it as not planned; an issue already closed with a matching reason is left alone (Pending Release leaves any closed issue alone).
- Every other Status (Pending Deploy included, it is an open state) reopens a closed issue, except:
  - an issue closed less than `reopen_grace_seconds` ago (default 120) is not reopened: the close caller (`close-status-sync`) is about to align its Status, and the old Status must not be read as a request to reopen;
  - an empty Status (cleared, or `field_removed`) never closes or reopens.
- Another issue field (`field_name` other than `Status`) is ignored before any read; an empty name proceeds.
- The issue is the unit: it does not need to be on the project.

## Inputs

| Input | Required | Description |
|---|---|---|
| `issue_node_id` | yes | Node ID of the issue whose Status changed. |
| `field_name` | no (default "") | Issue field that changed, from the event. Not `Statut`: ignored. |
| `source_repository` | no (default unknown) | Repository where the source event originated. |
| `reopen_grace_seconds` | no (default "120") | Seconds after a close during which the issue is not reopened. |
| `dry_run` | no (default "false") | If true, validate and summarize without closing/reopening the issue. |
| `debug` | no (default "false") | Enable verbose logs. |
| `token` | yes | PAT used for GitHub API calls. |
