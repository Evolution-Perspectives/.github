## ADDED Requirements

### Requirement: Inherit Prio from the parent when added
When an issue is added to the project and it has a parent that has a Prio, and its own Prio is empty, the action SHALL set the issue's Prio to the parent's Prio. It MUST NOT overwrite an existing Prio, MUST resolve the Prio field and option live by name, and MUST honour dry-run. When the parent is not yet known at that moment, nothing is written and the sweep reconciles the issue later.

#### Scenario: Opened as sub-issue of a Planifié parent
- **WHEN** an issue is opened and already has a `🌿 Planifié` parent
- **THEN** it is added with Status `📦 Backlog` and Prio `🌿 Planifié`

#### Scenario: No parent yet
- **WHEN** an issue is opened with no parent
- **THEN** its Prio stays empty
