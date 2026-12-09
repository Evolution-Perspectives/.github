# Sprint model

Decisions for planning and tracking work in the org Project "Projets Digitaux".
Structure and IDs of the project are in `docs/project-schema/`.

## Cadence

- One iteration field, `Sprint`, **Friday to Thursday** (7 days).
- Thursday morning: tests, reviews and validation of the current sprint, then planning of the next one.
- Thursday afternoon: work on the next sprint starts. By date it still falls in the old iteration; use the `@next` view until Friday.
- An iteration is a **commitment**: "what can be done this week (done, tested, validated)". It is not a schedule.
- Iterations are a finite list. Anything that edits them must keep every existing `id`, including completed ones, or item assignments are wiped (see the iterations study).

## What goes in a sprint

- Only leaf issues. Parents never carry a sprint.
- Wait trackers (types `Externe`, `Management/Direction`) have no estimate and no sprint.
- `Support` and `Produit/Métier` are normal work types and are planned like any other. `Produit/Métier` is work done by company staff without a GitHub account; the assignee is the person who follows it.

## Review

- Normal work is reviewed inside its own issue: the developer moves it to `🧪 In Review`, it is validated at the Thursday meeting, then closed.
- Type `Test/Validation` is for bigger work only: user-facing, risky, multi-person, or with its own checklist.
- A failed validation opens a new `Bug`/rework issue instead of reopening.

## Issue types

- `Développement/Production` is retired: merged into `Tâche` (52 issues retyped on 2026-11-03).
- `Externe` (waiting on an outside party) and `Management/Direction` (waiting on a decision) are wait trackers. Link them with "blocked by"; no estimate, no sprint.
- `Support` is real support work (user assistance, quick fixes), not a blocker.
- `Produit/Métier` is real work done by company staff without a GitHub account. It can also block other work.
- Keep `Projet` as the only level marker.

## Planning and deadlines

- Plan the whole project upfront by placing leaves in future sprints. A parent's deadline is the end of the latest sprint among its descendants. For issues of type `Projet` the weekly project sweep computes it: it sets the project's `End date` to that date (overwriting a hand-set one) while at least one leaf has a sprint, and leaves it alone otherwise.
- Hours/days estimates and the capacity scheduler are not part of this model.

## Statuses and issue state

- Status is an organization issue field named `Statut` (GitHub reserves `Status`); its nine options keep the Status names. Moving it fires a workflow event in the issue's repository, which is what makes the close and reopen below instant.

- A closed issue means the team has nothing left to do on it.
- `📤 Pending Release`: dev done, reviewed, on staging; only the release is left. The issue is **closed** (as completed), so native progress, burn-up and sprint commitment count it. `🏆 Done` means released.
- `📡 Pending Deploy` is an **open** state.
- Closing an issue sets `🏆 Done`, except: closed from `🧪 In Review` gives `📤 Pending Release`, and an issue already in `📤 Pending Release` keeps it.
- Parents show 100% when all children are in `📤 Pending Release`; do not close a parent by hand before the release.
- Rollover only moves open issues, so `📤 Pending Release` items are never rolled over.
