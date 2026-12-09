# status-issue-field Specification

## Purpose
Make the Status of an issue an organization issue field, so a Status change fires a workflow event in the issue's own repository and the automations react live, with no hosted receiver. Status is one value per issue; the project shows it as a project field of the same name.

## Requirements

### Requirement: Status is an organization issue field
The organization SHALL have a single-select issue field named `Statut` (GitHub reserves the name `Status`, which belongs to the project's built-in field; the options and everything people see keep the Status vocabulary) with these options, in this order, with the colors and descriptions of the former project field: `📦 Backlog`, `💎 Ready`, `🌱 In Progress`, `⏳ Paused`, `📡 Pending Deploy`, `🧪 In Review`, `📤 Pending Release`, `🏆 Done`, `❌ Canceled`. The field SHALL be attached to the project, and no project field named `Status` SHALL remain once the migration is verified.

#### Scenario: Field and options exist
- **WHEN** the organization issue fields are listed
- **THEN** a single-select field `Status` exists with the nine options above

#### Scenario: The project shows it
- **WHEN** the project fields are listed after the migration
- **THEN** `Status` is the issue field (its item values are `ProjectV2ItemIssueFieldValue`) and the former project field is gone

### Requirement: Existing values are migrated without loss
Every project item that had a Status SHALL have the same Status on its issue field before the old field is deleted. The copy SHALL be verified item by item, old against new, over all items of the project.

#### Scenario: Verified copy
- **WHEN** the copy finishes
- **THEN** the comparison of the old and the new value reports zero mismatches over all project items, and the item without a Status is reported as empty on both sides

#### Scenario: Old field is deleted last
- **WHEN** the new field, the views, the code and the callers are verified
- **THEN** only then is the renamed project field `Status (ancien)` deleted

### Requirement: Status is written through the issue field API
Every write of a Status SHALL use `setIssueFieldValue` on the issue, with the field and option resolved live by name, and MUST NOT use `updateProjectV2ItemFieldValue` or embed any field or option ID. Every read of a Status SHALL return the same name whether it comes from the issue (`issueFieldValues`) or from the project item.

#### Scenario: Option renumbered
- **WHEN** the option IDs of the field differ from any previously seen values
- **THEN** the actions use the IDs returned by the live organization

#### Scenario: Option missing
- **WHEN** the field has no option with the name the action needs
- **THEN** the run fails before any write

### Requirement: A Status change is a live trigger
A change of the Status of an issue SHALL start the managed caller of its repository through `issues: field_added` (value set or changed) or `field_removed` (value cleared), and the caller SHALL only start the job when the event's field name is `Statut`.

#### Scenario: Status moved on the board
- **WHEN** a person moves an issue to `📤 Pending Release` on the board, in the issue sidebar or through the API
- **THEN** the caller of that repository runs for that issue within the same minute, on the self-hosted pool for private repositories

#### Scenario: Another issue field changes
- **WHEN** the Prio of an issue changes
- **THEN** the Status caller does not start a job

### Requirement: Status moves close or reopen the issue, live
The system SHALL close an open issue as completed when its current Status is `🏆 Done` or `📤 Pending Release`, and as not planned when it is `❌ Canceled`. It SHALL reopen a closed issue whose current Status is any other option, within the limits of the grace window and empty Status requirements. It SHALL decide from the Status and state read at run time, not from the event payload, and write nothing when the issue is already in the target state.

#### Scenario: Pending Release closes
- **WHEN** an open issue is moved to `📤 Pending Release`
- **THEN** it is closed as completed

#### Scenario: Done and Canceled close with their reason
- **WHEN** an open issue is moved to `🏆 Done`, or to `❌ Canceled`
- **THEN** it is closed as completed, or as not planned

#### Scenario: Moved back to an active Status
- **WHEN** a closed issue is moved to `🌱 In Progress`
- **THEN** it is reopened

#### Scenario: Pending Deploy is open
- **WHEN** a closed issue is moved to `📡 Pending Deploy`
- **THEN** it is reopened

#### Scenario: Already in the target state
- **WHEN** the event concerns an issue that is already closed with a closing Status, or open with an active Status
- **THEN** no write is made

#### Scenario: Stale or duplicated event
- **WHEN** an event arrives for a Status that has since changed
- **THEN** the run acts on the current Status and the current state

### Requirement: The two directions do not loop
Setting the Status from a close and closing from a Status SHALL each be a reconcile that writes only when the target differs, so a close sets the Status once and the resulting Status event finds the issue already closed, and a Status move closes the issue once and the resulting close event finds the Status already set.

#### Scenario: Closed in the UI
- **WHEN** a person closes an issue as completed while its Status is `🧪 In Review`
- **THEN** the Status becomes `📤 Pending Release`, the retriggered Status run finds the issue closed and writes nothing, and the issue stays closed

#### Scenario: Moved to Done
- **WHEN** a person sets an open issue to `🏆 Done`
- **THEN** the issue closes, the retriggered close run finds the Status already `🏆 Done` and writes nothing

### Requirement: A just-closed issue is not reopened by a stale Status
The live sync SHALL NOT reopen an issue that was closed less than the grace window ago (default 120 seconds), because the close caller is about to align the Status; after the window it SHALL reopen as usual.

#### Scenario: Closed by hand while In Progress
- **WHEN** a person closes an issue whose Status is `🌱 In Progress` and a Status event for that issue is processed before the close caller has set the Status
- **THEN** the issue is not reopened, and the close caller then sets the Status from the close reason

#### Scenario: Moved to an active Status long after the close
- **WHEN** a person moves an issue closed ten minutes ago to `🌱 In Progress`
- **THEN** the issue is reopened

### Requirement: An empty Status never reopens
When the Status of an issue is empty or was removed (`field_removed`), the live sync SHALL do nothing: it MUST NOT close or reopen the issue.

#### Scenario: Status cleared on a closed issue
- **WHEN** the Status of a closed issue is cleared
- **THEN** the issue stays closed and the next close-driven run or the sweep sets the Status from the close reason

### Requirement: The caller is event-driven and guarded
The managed caller SHALL declare only `issues: field_added, field_removed`, no `workflow_dispatch` and no inputs, SHALL carry the per-issue concurrency group with `queue: max` used by the other callers, and SHALL guard the job on the field name `Statut`.

#### Scenario: Events of one issue run in order
- **WHEN** an issue is closed and its Status changed within the same second
- **THEN** the two runs for that issue execute one after the other, none is dropped

#### Scenario: Retriggered runs
- **WHEN** a Status write made with the automation token retriggers the caller
- **THEN** the retriggered run finds nothing to change and ends successfully

### Requirement: Dry-run and validation
The engine SHALL support `dry_run`, SHALL validate `issue_node_id`, `project_id` and `source_repository` before any API call, and SHALL treat a valid no-op as a success.

#### Scenario: Dry-run
- **WHEN** the engine runs with `dry_run: true` on an open issue moved to `🏆 Done`
- **THEN** it reports that it would close the issue and does not close it

#### Scenario: Malformed input
- **WHEN** `issue_node_id` contains a character outside the node ID shape
- **THEN** the run fails with no API call
