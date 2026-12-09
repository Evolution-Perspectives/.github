# Proposal

## Why

Prio was set by hand on every issue, so a Projet's priority never reached its sub-issues: 165 of the 190 open issues are sub-issues and almost none carried a Prio. Sub-issue links already express the hierarchy; Prio should follow it by default while leaving people free to set their own value.

Prio also lived in a project field, which GitHub does not expose as a workflow trigger (the `projects_v2_item` event is an organization webhook only). Prio moves to an organization **issue field**, whose changes fire the `issues` workflow events `field_added` and `field_removed` in the issue's own repository, so propagation can run live through the managed callers.

## What Changes

- **Prio becomes an organization issue field** (single select, same five options, colors and descriptions). Every existing value (177 of 635 project items) is copied; the old project field is renamed `Prio (ancien)` and kept hidden until the new one is verified. Views that showed Prio now show the issue field.
- New action `prio-propagate`, run live by a new managed caller on `issues: field_added, field_removed`: when an issue's Prio changes, its open sub-issues are reconciled with a fixed table, cascading down the subtree. Any issue that has sub-issues triggers it; closed sub-issues are never touched.
  - Optionnel: every child goes down to Optionnel.
  - Secondaire, Planifié: children more urgent than the parent come down to its level.
  - Important: Urgent children come down, Planifié children go up to Important.
  - Urgent: Planifié and Important children go up to Urgent; Secondaire and Optionnel children are detached from the parent and sent back to `📦 Backlog`.
  - An empty child takes the parent's Prio.
- `add-to-project` gives a newly added issue its parent's Prio when its own is empty.
- The weekly sweep gets a `prio` stage, a safety net: an open sub-issue with an empty Prio takes its parent's Prio, top-down. This is also the only path for "attach an existing issue to a parent", which has no workflow event. It never changes a Prio a person set; it only reports the ones the table would change.

## Capabilities

### New Capabilities
- `prio-propagation`: how Prio flows from a parent issue to its sub-issues (fill-blank rule, reconciliation table, cascade, closed-children exclusion, detach on Urgent).

### Modified Capabilities
- `project-sweep`: adds the Prio fill stage and its report of table violations.
- `add-issue-to-org-project`: a newly added issue takes its parent's Prio when its own is empty.
- `repo-event-callers`: adds the `issues: field_added, field_removed` caller to the supported callers.

## Impact

- New `actions/prio-propagate`, `lib/prio.ts` (the table, shared), `engine-propagate-prio.yml`, managed caller `org-issue-field-changed-propagate-prio.yml` (deployed to every repository by the managed deploy, plus this repository's own copy).
- `actions/add-to-project` and `actions/sweep` read and write the Prio issue field.
- Project: new issue field `Prio` (organization level), project field renamed `Prio (ancien)`, 5 views reconfigured by hand (sort and group are not editable through the API), `docs/project-schema/` refreshed.
- Writes with the automation PAT retrigger workflows; the propagation is idempotent, so the retriggered runs find nothing left to change.
