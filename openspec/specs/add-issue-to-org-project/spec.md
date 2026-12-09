# add-issue-to-org-project Specification

## Purpose
Adds every newly opened issue to the main org project in real time through a reusable engine that any repository can call, so the planning board stays complete without polling.

## Requirements

### Requirement: Add newly opened issues to the org project in real time
The system SHALL add an issue opened in a repository carrying the caller workflow to the org project given by the caller's `project_id` input, via `addProjectV2ItemById`, within the same Actions run as the `issues: opened` event. No scheduled polling or scan SHALL be used.

#### Scenario: Issue opened in a repo with the caller workflow
- **WHEN** an `issues: opened` event fires in a repository that has the caller workflow
- **THEN** the engine adds the issue to the project within that same run, with no polling delay

#### Scenario: Pull requests are not added
- **WHEN** the event concerns a pull request rather than an issue
- **THEN** the system SHALL NOT add it (the `issues` trigger does not fire for pull requests)

### Requirement: Idempotent project membership
The system SHALL NOT create duplicate project items for an issue that is already a member of the project.

#### Scenario: Issue already in the project
- **WHEN** the engine runs against an issue that is already a project item
- **THEN** no mutation is issued and the run reports `already-present`

### Requirement: Optional initial Status resolved live
When the caller passes `status_name`, the system SHALL set that Status on the newly added issue by writing the Status issue field with `setIssueFieldValue`, resolving the field and option by name from the live organization, and SHALL NOT embed field or option IDs. A Status already set on the issue SHALL NOT be overwritten.

#### Scenario: Status given and present
- **WHEN** `status_name` matches an option of the Status issue field
- **THEN** the issue is added to the project and its Status is set to that option

#### Scenario: Status name unknown
- **WHEN** `status_name` matches no option of the Status issue field
- **THEN** the run fails before the add mutation and nothing is written

#### Scenario: Issue already has a Status
- **WHEN** the issue is added and already has a Status
- **THEN** the Status is kept

### Requirement: Dry-run support
The engine SHALL support a `dry_run` input that validates and reports the intended action without calling any mutation.

#### Scenario: Dry-run invocation
- **WHEN** the engine is called with `dry_run: true`
- **THEN** the run reports `dry-run` and calls neither `addProjectV2ItemById` nor `setIssueFieldValue`

### Requirement: Callable from any repository
The engine SHALL be a `workflow_call` reusable workflow with typed inputs and an `automation_pat` secret so any repository can call it by full path and ref.

#### Scenario: Another repo calls the engine
- **WHEN** a repository's caller workflow invokes the engine with `project_id` and `issue_node_id`
- **THEN** the engine runs with that repository's event data and adds the issue to the project

#### Scenario: Malformed node ID
- **WHEN** `issue_node_id` or `project_id` does not match the node ID shape
- **THEN** the run fails before any API call

### Requirement: Inherit Prio from the parent when added
When an issue is added to the project and it has a parent that has a Prio, and its own Prio is empty, the action SHALL set the issue's Prio to the parent's Prio. It MUST NOT overwrite an existing Prio, MUST resolve the Prio field and option live by name, and MUST honour dry-run. When the parent is not yet known at that moment, nothing is written and the sweep reconciles the issue later.

#### Scenario: Opened as sub-issue of a Planifié parent
- **WHEN** an issue is opened and already has a `🌿 Planifié` parent
- **THEN** it is added with Status `📦 Backlog` and Prio `🌿 Planifié`

#### Scenario: No parent yet
- **WHEN** an issue is opened with no parent
- **THEN** its Prio stays empty
