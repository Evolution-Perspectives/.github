## MODIFIED Requirements

### Requirement: Single read of project state
The sweep SHALL read all project items, with issue state, close reason, the Status issue field value (through the item's `ProjectV2ItemIssueFieldValue`) and blocking relationships, once per run, and MUST evaluate every stage against that snapshot updated in memory with the writes already applied.

#### Scenario: Later stage sees earlier stage result
- **WHEN** the close stage closes an issue that blocks other issues
- **THEN** the blocking stage plans the removal of those edges in the same run, without a second read

#### Scenario: Failed write does not cascade
- **WHEN** a write fails for an item
- **THEN** the item keeps its previous state in the snapshot and later stages do not plan work that depends on the write

#### Scenario: Status read from the issue field
- **WHEN** the project item carries a Status issue field value
- **THEN** the snapshot holds that option name as the item's Status

### Requirement: Status follows close reason
For a closed issue whose Status is empty or not a closing Status, the sweep SHALL set the Status issue field from the close reason with `setIssueFieldValue`: completed becomes `🏆 Done`, except `📤 Pending Release` from `🧪 In Review` and `📤 Pending Release` kept as is; not planned or duplicate becomes `❌ Canceled`.

#### Scenario: Closed from In Review
- **WHEN** an issue closed as completed has Status `🧪 In Review`
- **THEN** Status is set to `📤 Pending Release`

#### Scenario: Closed as not planned
- **WHEN** an issue closed as not planned has Status `🌱 In Progress`
- **THEN** Status is set to `❌ Canceled`

#### Scenario: Closed in the UI of a product repo
- **WHEN** an issue closed as completed still has Status `🌱 In Progress`
- **THEN** Status is set to `🏆 Done` and the issue stays closed

### Requirement: Idempotent and resolved live
Running the sweep twice in a row MUST produce no writes on the second run. The Status field and its options MUST be resolved by name from the live organization, not from IDs stored in the repository, and a missing option MUST fail the run before any write.

#### Scenario: Second run is a no-op
- **WHEN** a run completes with all writes applied
- **THEN** an immediate second run plans zero writes

#### Scenario: Status option missing
- **WHEN** the Status issue field has no option the sweep needs
- **THEN** the run fails before any write
