# Design

## Context

Board events have no workflow trigger: a project field edit only exists as an organization webhook, and there is no relay (`openspec/project.md`). Organization issue fields (GA since 2026-07-02) are different: their changes fire `issues: field_added` (value set or updated; the previous value is in `changes` on updates only) and `field_removed` in the issue's own repository, so the managed callers already deployed to every repository can carry the trigger. Sub-issue changes (`sub_issues` webhook) still have no workflow event.

Verified on the live organization before building: an issue field appears in the project as a project field of the same name; its item value is a `ProjectV2ItemIssueFieldValue`; `updateProjectV2ItemFieldValue` refuses to write it (use `setIssueFieldValue`); project filters accept it like any field (`no:prio`, `prio:"…"`); emoji and double spaces in option names are accepted; `updateProjectV2View` can replace the visible fields but not sort or group.

## Goals / Non-Goals

**Goals:**
- Prio flows down sub-issues live, with the table of `prio-propagation`, without overwriting a value a person set outside a parent change.
- No new secret, token or relay.

**Non-Goals:**
- No roll-up from children to parent.
- No live reaction to attaching an existing issue to a parent (no event); the weekly sweep fills blanks.
- Status stays a project field.

## Decisions

**D1. Prio is an organization issue field.** It is the only way to get a live trigger without hosting a receiver. Cost accepted: one-off copy of 177 values, five views to reconfigure by hand, org-wide visibility of the field (restricted, and the project is private). Alternative: keep the project field and propagate only from the sweep; rejected, a week of delay.

**D2. The table is a pure function on ranks (`lib/prio.ts`).** `reconcile(parent, child)` returns keep, set or detach; one function shared by the live action, `add-to-project` and the sweep, tested against the whole 5x5 table plus the empty case.

**D3. The live action reads before it writes and walks only what changed.** The event says which issue and which field, not the value, and delivery is best effort (unordered, possibly duplicated). Each run reads the issue's Prio and its sub-issues' live, applies the table, and recurses only below a sub-issue it changed (an unchanged sub-issue already satisfies the table, so the walk stops). It is idempotent: a second run writes nothing. The field name from the event only skips other fields early; an empty name proceeds.

**D4. Only a change of the parent applies the table.** Because the trigger fires when the parent's Prio changes, the table is not an invariant: a person's Prio on a child stays until the parent changes. The sweep therefore only fills blanks and reports differences; it never overwrites.

**D5. Writes with the PAT retrigger the workflow; that is accepted.** Each changed sub-issue fires `field_added` in its repository and starts a run that finds nothing to change. A per-issue concurrency group with `queue: max` serialises runs, and a `max_writes` cap per run bounds a large subtree.

**D6. Detach = remove the sub-issue link, then set Status `📦 Backlog`.** Done through the project item (added if absent, idempotent). The detached issue keeps its Prio and its own sub-issues and becomes a root.

**D7. Closed issues are inert.** Closed sub-issues are not changed, not detached and not walked through; the sweep gives nothing from a closed parent. No reopen is ever done.

## Risks / Trade-offs

- [Event volume: a bulk Prio edit starts one run per changed issue] → idempotent runs, per-issue queue, `max_writes`, the self-hosted pool.
- [Previous value is only in `changes` on updates, and a community report says it is missing] → the table does not use it.
- [Sort and group of the 5 views cannot be set through the API] → listed as manual steps until done; the old field stays as `Prio (ancien)` meanwhile.
- [The issue field is visible on every issue of the organization] → visibility `RESTRICTED` (org members and collaborators); only one public repository, with one issue.
- [A detach is not undone automatically] → the run summary lists it; the issue and its Prio are kept.
- [Out-of-order delivery after a quick sequence of edits] → every run reads current values; the final run wins.

## Migration Plan

1. Create the field, copy the 177 values, attach the field to the project, rename the old project field (done and verified: 0 mismatches over 635 items).
2. Swap the visible fields of the views (done); set sort and group by hand in Main Kanban, Priorisation, Nico, Logan, Micro Kanban, Assignation.
3. Merge the code, deploy the new caller through the managed deploy (`[skip ci]` PRs, dry run first), dispatch the sweep in dry run and review the prio stage.
4. Verify `field_added` end to end on a test issue (payload shape, PAT retrigger, previous value).
5. After a verification period, delete `Prio (ancien)` (irreversible; deleting a field removes its values and its sort and group references).

Rollback until step 5: point the views back to `Prio (ancien)`, remove the caller from the manifest.

## Open Questions

- Whether `github.event.issue_field.name` carries the field name (the action also runs when it is empty).
- Whether a board or table edit of an issue field fires `field_added` (expected, to confirm in step 4).
