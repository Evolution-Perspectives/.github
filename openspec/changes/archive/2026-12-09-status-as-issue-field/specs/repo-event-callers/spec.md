## MODIFIED Requirements

### Requirement: Supported callers
The system SHALL provide callers for: issue opened (add the issue to the org project), issue closed (set Status from the close reason), issue closed (remove the closed issue's blocking relationships), issue field changed for Prio (propagate Prio to sub-issues) and issue field changed for Status (close or reopen the issue from its Status).

#### Scenario: Issue closed in a product repo
- **WHEN** an issue is closed in a repo with the managed callers
- **THEN** its Status is set from the close reason and the issues it blocked are unblocked

#### Scenario: Issue opened in a product repo
- **WHEN** an issue is opened in a repo with the managed callers
- **THEN** it is added to the org project with Status `📦 Backlog`

#### Scenario: Status moved in a product repo
- **WHEN** the Status of an issue of a repo with the managed callers is moved to `📤 Pending Release`
- **THEN** the issue is closed as completed by the Status caller of that repo

#### Scenario: Other issue field in a product repo
- **WHEN** an issue field other than `Prio` and `Status` changes
- **THEN** no caller starts a job
