# issue-status-close-sync Specification

## Purpose
Keeps an issue's open or closed state and its Project Status field consistent in both directions, without feedback loops.

## Requirements

### Requirement: Closing an issue sets Project Status
When an issue is closed, the system SHALL set its Status issue field to reflect the close reason, using `setIssueFieldValue` on the issue.

#### Scenario: Closed as completed
- **WHEN** an issue is closed with `state_reason: completed`
- **THEN** the system sets the issue's Status to `🏆 Done`

#### Scenario: Closed as not planned
- **WHEN** an issue is closed with `state_reason: not_planned`
- **THEN** the system sets the issue's Status to `❌ Canceled`

#### Scenario: Closed as duplicate
- **WHEN** an issue is closed with `state_reason: duplicate`
- **THEN** the system sets the issue's Status to `❌ Canceled`

#### Scenario: Status already matches
- **WHEN** an issue is closed and its Status already equals the target option for that close reason
- **THEN** the system SHALL NOT issue a Status write

### Requirement: Setting Status to Done or Canceled closes the issue
When the Status of an issue is set to `🏆 Done` or `❌ Canceled`, the system SHALL close the issue with the corresponding close reason, live, through the Status issue field event of the issue's repository.

#### Scenario: Status set to Done
- **WHEN** an issue's Status is set to `🏆 Done`
- **THEN** the system closes the issue with `state_reason: completed`

#### Scenario: Status set to Canceled
- **WHEN** an issue's Status is set to `❌ Canceled`
- **THEN** the system closes the issue with `state_reason: not_planned`

#### Scenario: Issue already closed with the matching reason
- **WHEN** an issue's Status is set to `🏆 Done` or `❌ Canceled` and the issue is already closed with the corresponding `state_reason`
- **THEN** the system SHALL NOT issue an issue-close mutation

#### Scenario: Closed as a duplicate matches Canceled
- **WHEN** an issue closed as `duplicate` has its Status set to `❌ Canceled` (as the close caller does for a duplicate)
- **THEN** the system SHALL NOT issue an issue-close mutation, so the duplicate reason is not overwritten with not planned

### Requirement: Moving a closed issue's Status off Done/Canceled reopens it
When an issue that is currently closed has its Status set to any option other than `🏆 Done`, `📤 Pending Release` or `❌ Canceled`, the system SHALL reopen it, unless it was closed less than the grace window ago or its Status is empty.

#### Scenario: Status moved back to an active option
- **WHEN** a closed issue's Status is changed to `📦 Backlog`, `💎 Ready`, `🌱 In Progress`, `⏳ Paused`, `📡 Pending Deploy` or `🧪 In Review`, and it was closed more than the grace window ago
- **THEN** the system reopens the issue

#### Scenario: Issue already open
- **WHEN** an issue's Status is set to a non-Done/Canceled option and the issue is already open
- **THEN** the system SHALL NOT issue a reopen mutation

#### Scenario: Just closed
- **WHEN** an issue was closed less than the grace window ago and its Status is still an active option
- **THEN** the system SHALL NOT reopen it

#### Scenario: Empty Status
- **WHEN** the Status of a closed issue is empty or was removed
- **THEN** the system SHALL NOT reopen it

### Requirement: Pending Release closes the issue and is not overwritten
The system SHALL treat `📤 Pending Release` as a state where the team's work is finished: the issue is closed as completed, and a later close event SHALL NOT overwrite the Status.

#### Scenario: Status set to Pending Release
- **WHEN** an open issue's Status is set to `📤 Pending Release`
- **THEN** the system closes the issue as `completed`

#### Scenario: Issue already closed
- **WHEN** a closed issue's Status is set to `📤 Pending Release`
- **THEN** the system makes no change, whatever the close reason

#### Scenario: Closed from In Review
- **WHEN** an issue whose Status is `🧪 In Review` is closed as completed
- **THEN** the system sets its Status to `📤 Pending Release`

#### Scenario: Closed while Pending Release
- **WHEN** an issue whose Status is `📤 Pending Release` is closed as completed
- **THEN** the system keeps the Status unchanged

#### Scenario: Pending Deploy stays open
- **WHEN** a closed issue's Status is set to `📡 Pending Deploy`
- **THEN** the system reopens the issue

### Requirement: Status field and options are resolved live by name
The system SHALL resolve the Status issue field and the Done, Canceled, Pending Release, In Review and Backlog options by name from the live organization and SHALL NOT embed field or option IDs. A missing option SHALL fail the run before any write.

#### Scenario: Options renumbered in the project
- **WHEN** the option IDs of the Status field differ from any previously seen values
- **THEN** the system uses the IDs returned by the live organization

#### Scenario: Option missing
- **WHEN** the field has no option named for the target Status
- **THEN** the run fails and issues no mutation

### Requirement: Both directions support dry-run

Each direction SHALL support a `dry_run` input that validates and summarizes without issuing any mutation.

#### Scenario: Dry-run close from Status

- **WHEN** a Status change would close the issue and `dry_run` is true
- **THEN** no close mutation is issued

#### Scenario: Dry-run Status from close

- **WHEN** an issue close would set a Status and `dry_run` is true
- **THEN** no field-update mutation is issued
