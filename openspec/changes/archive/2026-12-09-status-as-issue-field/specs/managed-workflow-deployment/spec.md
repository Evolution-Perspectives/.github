## MODIFIED Requirements

### Requirement: Removal of retired callers
When a caller is removed from the source, the deploy SHALL propose deleting its file in each repo, only if the file carries the managed header. The workflow `hook-project-item-updated-sync-close-state.yml` is not a managed caller and is removed from this repository by the change itself.

#### Scenario: Caller retired
- **WHEN** a caller is deleted from `.github/managed-workflows/`
- **THEN** each repo receives a pull request deleting its managed copy

### Requirement: Manifest controls scope
A manifest SHALL list the callers to deploy (five once the Status caller is added), the repos to exclude, and per-repo overrides (ref, secret management). New non-archived repos in the org SHALL be included by default.

#### Scenario: Excluded repo
- **WHEN** a repo is listed as excluded
- **THEN** the deploy skips it and states so in the report

#### Scenario: New repo
- **WHEN** a new repo is created in the org
- **THEN** the next deploy includes it without a manifest change

#### Scenario: New caller reaches every repository
- **WHEN** the Status caller is added to the manifest and the deploy runs
- **THEN** every included repository receives a pull request that adds only that file, labelled `[skip ci]`
