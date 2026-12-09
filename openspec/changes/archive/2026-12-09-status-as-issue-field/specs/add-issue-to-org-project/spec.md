## MODIFIED Requirements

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
