# Managed workflows

The org's issue automations (add to project, close → Status, Status → close or reopen, blocking cleanup, Prio propagation) are reusable workflows in this repository, but a repository only reacts to its own issue events, and the org has no webhook or relay. So every repository gets five thin caller workflows, `org-*.yml`, kept in sync from here by one deploy job, without touching the repositories' own CI, deploy and build workflows.

## Pieces

| Piece | Where |
|---|---|
| Caller templates (with the managed header and `__REF__`, `__RUNNER__` placeholders) and the manifest | `.github/managed-workflows/` |
| Deploy action (TypeScript) | `actions/managed-deploy/` |
| Reusable engine and the runner of it | `.github/workflows/engine-managed-deploy.yml`, `.github/workflows/ops-deploy-managed-workflows.yml` |
| Moves the `v1` tag | `.github/workflows/ops-promote-v1.yml` |
| This repository's own callers (rendered from the templates with ref `main`, hosted runner) | `.github/workflows/org-*.yml`, regenerate with `npm run sync-callers` |

## Rules

- A file is managed only if its name starts with `org-` and it begins with the managed header; the deploy ignores everything else. A look-alike `org-*.yml` without the header is reported as a conflict and never overwritten.
- Callers pin the engines to the moving tag **`v1`** (a repository can follow another ref through the manifest, to act as a pilot). Engines call their action at `main`, a `v<number>` tag or a SHA; the layout check enforces it for every engine call.
- Callers pass the label of the self-hosted pool (`ep-github-runner`, see `runner-pool.md`) as a literal; the manifest can override it per repository (empty means a hosted runner). `.github`'s own callers use hosted runners.
- Every caller declares the same concurrency group per issue (`org-issue-<repository>-<number>`, `queue: max`, no cancel), which serializes the events of one issue without ever dropping one; see `runner-pool.md` for the burst behavior.
- The callers are **event-driven only**: no `workflow_dispatch` and no inputs, because these files run with the org token in every repository and anyone who can run workflows there must not be able to point the token at another issue or project. A test guards the templates.
- The automation token is stored as a **repo-level secret** `EP_AUTOMATION_PAT` (organization secrets do not reach private repositories on the Free plan), but **only where the manifest enables it**: `manageSecret` is `false` by default (top level) and can be switched on per repository. Public repositories and forks are skipped unless the manifest sets `allowPublic: true` for them (a plain listing is not enough).

- **The deploy never triggers a repository's own workflows.** Merging the sync pull request into a default branch is a push, and several repositories deploy to production on every push to `main`. Every commit message and the pull request title therefore carry `[skip ci]`; an experiment in this repository showed that the marker in the PR title reaches the default merge commit and that no push-triggered workflow runs for it. It also skips the pull_request checks of the sync pull request. The sync branch is created (or moved) in a single step by one commit on top of the default branch, never by pointing it at an existing commit: that creation would be a push whose head commit has no marker, and it fired a repository's push workflow (`way2be`'s CI Dev) during the rollout.

## Tokens

- `EP_DEPLOY_PAT` (secret of this repository): `repo` and `workflow` scope and permission to write repo secrets. Required to write; a real run never falls back to another token. A dry run may read with `EP_AUTOMATION_PAT`.
- `EP_AUTOMATION_PAT`: the token the callers use at run time; prefer a fine-grained token limited to issues and projects for the stored copies.
- If a scope is missing, the repository fails with the API error, the others continue, and the run ends failed.

## Operating it

1. Dry run: `gh workflow run ops-deploy-managed-workflows.yml` (the default), read the summary. The weekly run and every push touching `.github/managed-workflows/` produce the same report.
2. Promote: after a change is merged and dogfooded here, move `v1` with `gh workflow run ops-promote-v1.yml` (empty sha means the head of `main`). The run records the previous commit; rollback is running it again with that sha.
3. Pilot: set `repos.<name>.ref` to `main` in the manifest for one small repository, deploy to it with `repos=<name>`, close and open a test issue there, check the project, delete the test issue.
4. Roll out: run with `dry_run=false` (optionally `rotate_secret=true`), merge the pull requests with each team, run again and expect every repository `in-sync`.
5. Rollback per repository: remove it from the callers (or add it to `exclude`) and deploy: the managed files are deleted through the pull request. Globally: move `v1` back.

Phase 1 (everything above built and proven inside this repository, with a fake org in the tests) is done; writing to the other repositories starts only on the owner's go.

## Rollout record (2026-11-05)

All ten repositories now hold the three callers on their default branch and the repo secret `EP_AUTOMATION_PAT`; a full dry run reports every repository `in-sync`. Order and checks: `it-lab`, `coach-mobile-app`, `coach-app-backend`, `IT` (empty, first commit), `maquette-demo-sites-web`, `mylea`, `intercobot`, `template-formations`, `hubspot-theme`, `way2be`, one at a time. Per repository the rollout script verified that the sync pull request touches only `.github/workflows/org-*.yml`, that every commit message and the title carry `[skip ci]`, that the PR head and the merge commit triggered **zero** workflow runs and that the repository's run count did not move, then ran a disposable issue through open and close (callers ran on the self-hosted pool, Status became Done) and deleted it.

## Fourth caller: Prio propagation (2026-11-30)

`org-issue-field-changed-propagate-prio.yml` reacts to `issues: field_added` and `field_removed` (organization issue fields), the only live trigger available for Prio. It was deployed with the same procedure to the ten repositories above (`corium`, created since, joined afterwards, see below), after `v1` was moved to include its engine; every sync pull request touched only that file, carried `[skip ci]` and triggered zero workflow runs.

Unlike the other callers its event fires on every issue field change of the organization, not on one narrow event, so the caller's job is guarded with `if: github.event.issue_field.name == 'Prio'`: the other fields never reach a runner (the action also ignores them). Each Prio write made with the automation PAT retriggers it on the written issue, and those runs find nothing to change: the sweep backfill of 2026-11-30 produced 162 such runs in `hubspot-theme` alone, all green. The guard was added the same day after seeing that volume.

## Fifth caller: Status to close or reopen (2026-12-10)

`org-issue-field-changed-sync-close-state.yml` reacts to `issues: field_added` and `field_removed` like the Prio caller, guarded on `issue_field.name == 'Statut'`: Status is an organization issue field (named `Statut`, GitHub reserves `Status`), so a Status move on the board is a live event in the issue's repository. It replaces the project hook `hook-project-item-updated-sync-close-state.yml`, which waited for a relay that never existed and ran only twice, by hand. Same per-issue concurrency group as the other callers, so a close and a Status move of one issue run one after the other. Every Status write with the automation token retriggers it; the retriggered runs find nothing to change.

## `corium` joins (2026-11-30)

`corium` (the AI tool configuration sync package, created 2026-11-25) was missing from the rollout: the scheduled dry run listed it with four callers to add and no secret. Its `repos` entry sets `manageSecret: true`, so the deploy stores `EP_AUTOMATION_PAT` there like in `it-lab` and `maquette-demo-sites-web`. Its own `ci.yml` and `release.yml` run on every `push`, so the sync commits carry `[skip ci]` like everywhere else, and the deploy was checked for zero workflow runs before and after the merge.

Two things the rollout taught:

- **The branch creation is a push too.** Pointing the new sync branch at the tip of the default branch fired `way2be`'s `CI Dev` (a `push` workflow on every non-main branch), because that push's head commit is an old, unmarked commit. The run was cancelled before reaching anything important, and the deploy now creates or moves the branch with one new, marked commit.
- **Ref updates can fail once.** One `Reference update failed` (422) on a large repository passed on retry; the deploy now retries it.

Deploys to the production-deploying repositories (`way2be`, `hubspot-theme`, `template-formations`, `intercobot`, `maquette-demo-sites-web`, `mylea`) triggered no deploy: their latest deploy runs predate the rollout.


## `nexus-forge` joins (2026-12-01)

`nexus-forge` was created 2026-12-01 and rolled out the same day with the same procedure as `corium`: `manageSecret: true` in the manifest (merged first, the deploy reads the manifest from `main`), then a real run with `repos=nexus-forge`. The sync pull request touched only the four `org-*.yml` files, carried `[skip ci]` and triggered zero workflow runs, the merge too. A disposable issue was added to the project on open and got Status Done on close, then was deleted. A full dry run reports all twelve repositories `in-sync`.

A new repository is not picked up by itself: the weekly dry run only reports it. After creating one, add it to the manifest if it needs the secret and run the deploy with `repos=<name>`. One dry run failed once for `it-lab` with an empty error and passed on rerun.

## Repository rulesets (this repository)

Two active rulesets protect the refs the callers depend on (they apply to a public repository on the Free plan):

- `protect-main` (branch, default branch): blocks deletion and force-push. Direct pushes and pull requests still work; no required checks, because path-filtered CI does not run on docs-only changes and a required check would block them.
- `protect-v1-tag` (tag `v1`): blocks deletion only. `ops-promote-v1` still moves the tag, because it fast-forwards or force-moves with the workflow token and an update restriction would need a bypass actor.

Both have no bypass actors. To change them: Settings, Rules, Rulesets.
