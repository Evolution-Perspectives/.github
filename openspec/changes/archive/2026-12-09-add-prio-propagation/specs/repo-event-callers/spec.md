## ADDED Requirements

### Requirement: Prio change caller
The system SHALL provide a caller for issue field changes (`field_added`, `field_removed`) that propagates the Prio of the changed issue to its sub-issues. Like the other callers it MUST contain no logic, declare no manual trigger or input, and run on the self-hosted pool in private repositories.

#### Scenario: Prio changed in a product repo
- **WHEN** the Prio of an issue changes in a repo with the managed callers
- **THEN** its open sub-issues are reconciled with the table
