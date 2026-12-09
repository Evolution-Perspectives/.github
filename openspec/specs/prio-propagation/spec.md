# prio-propagation Specification

## Purpose
Make an issue's Prio flow down its sub-issue tree by default, so a parent's priority reaches its children without manual copying, while keeping people free to set their own Prio. Prio is an organization issue field named `Prio`; its changes are the live trigger.

## Requirements

### Requirement: Empty Prio takes the parent's Prio on link
When an issue is created as a sub-issue or attached to a parent, and its Prio is empty, the system SHALL set its Prio to the parent's Prio. It MUST NOT change a Prio that is already set, and MUST do nothing when the parent has no Prio.

#### Scenario: New sub-issue under a Planifié parent
- **WHEN** an issue with no Prio is created as a sub-issue of a `🌿 Planifié` parent
- **THEN** its Prio becomes `🌿 Planifié`

#### Scenario: Existing issue with its own Prio is attached
- **WHEN** an issue with Prio `💧 Secondaire` is attached to a `🔥 Urgent` parent by the fill-blank rule
- **THEN** its Prio stays `💧 Secondaire`

#### Scenario: Parent without Prio
- **WHEN** an issue with no Prio is attached to a parent that has no Prio
- **THEN** nothing is written

### Requirement: Reconciliation table on parent Prio
For every issue that has open sub-issues, the system SHALL bring each open direct child to the value given by the table in the first scenario. An empty child takes the parent's Prio in every case.

#### Scenario: Full table
- **WHEN** a parent has a given Prio, rows being the child's Prio and columns the parent's Prio ("=" unchanged, "detach" as in the detach requirement)
- **THEN** the child ends as follows:

| Child \ Parent | Urgent | Important | Planifié | Secondaire | Optionnel |
|---|---|---|---|---|---|
| Urgent | = | Important | Planifié | Secondaire | Optionnel |
| Important | Urgent | = | Planifié | Secondaire | Optionnel |
| Planifié | Urgent | Important | = | Secondaire | Optionnel |
| Secondaire | detach | = | = | = | Optionnel |
| Optionnel | detach | = | = | = | = |

#### Scenario: Optionnel forces everything down
- **WHEN** a parent is `🪼 Optionnel` and its children are `🔥 Urgent`, `🌿 Planifié` and `💧 Secondaire`
- **THEN** all three become `🪼 Optionnel`

#### Scenario: Secondaire caps children
- **WHEN** a parent is `💧 Secondaire` and its children are `⚡ Important` and `🪼 Optionnel`
- **THEN** the first becomes `💧 Secondaire` and the second stays `🪼 Optionnel`

#### Scenario: Important caps Urgent and raises Planifié
- **WHEN** a parent is `⚡ Important` and its children are `🔥 Urgent`, `🌿 Planifié` and `💧 Secondaire`
- **THEN** the first two become `⚡ Important` and the third stays `💧 Secondaire`

#### Scenario: Urgent raises Planifié and Important
- **WHEN** a parent is `🔥 Urgent` and its children are `🌿 Planifié` and `⚡ Important`
- **THEN** both become `🔥 Urgent`

#### Scenario: Empty child
- **WHEN** a parent is `🌿 Planifié` and a child has no Prio
- **THEN** the child becomes `🌿 Planifié`

### Requirement: Live trigger on a Prio change
When the Prio of an issue is set, changed or cleared, the system SHALL run the reconciliation for that issue from the `issues` event types `field_added` and `field_removed`, in the issue's own repository, through the managed callers. Events for other issue fields MUST NOT change anything. The run MUST read current values rather than rely on the event payload, and a run on an already reconciled tree MUST write nothing.

#### Scenario: Parent Prio edited in the issue sidebar
- **WHEN** a person changes a parent's Prio to `🪼  Optionnel`
- **THEN** the run reconciles its open sub-issues with the table

#### Scenario: Another issue field changes
- **WHEN** an issue field other than Prio is set
- **THEN** no Prio is written

#### Scenario: Prio cleared
- **WHEN** a parent's Prio is cleared
- **THEN** its sub-issues are left unchanged

#### Scenario: Retriggered run
- **WHEN** the run's own write to a sub-issue fires the event again
- **THEN** that run finds the subtree reconciled and writes nothing

### Requirement: Cascade through the subtree
When the table changes a child's Prio, the system SHALL treat that child as a parent with its new Prio and apply the table to its own open children, down the whole subtree. The table applies to any issue that has children, not only to top-level issues, and a manual Prio edit on a child that has children triggers it for that subtree like any other change.

#### Scenario: Grandchildren follow
- **WHEN** a parent becomes `🪼 Optionnel`, its child is `🌿 Planifié` and its grandchild is `⚡ Important`
- **THEN** the child becomes `🪼 Optionnel` and the grandchild becomes `🪼 Optionnel`

### Requirement: Detach on Urgent
When the table prescribes "detach" for a child, the system SHALL remove the sub-issue link between the parent and the child and set the child's Status to `📦 Backlog`. The child's Prio and its own sub-issues MUST be kept, and the cascade MUST NOT continue through the detached child from the former parent.

#### Scenario: Secondaire child of an Urgent parent
- **WHEN** a parent becomes `🔥 Urgent` and has a `💧 Secondaire` child
- **THEN** the child is no longer a sub-issue of the parent, its Status is `📦 Backlog` and its Prio is still `💧 Secondaire`

### Requirement: Closed issues are left alone
The system MUST NOT change the Prio, link or Status of a closed child, and MUST NOT reopen it.

#### Scenario: Closed Urgent child under an Optionnel parent
- **WHEN** a parent becomes `🪼 Optionnel` and a child is closed with Prio `🔥 Urgent`
- **THEN** the child is unchanged

### Requirement: Idempotent
Running the reconciliation again on an already reconciled tree SHALL produce no write.

#### Scenario: Second run
- **WHEN** the reconciliation runs twice in a row with no change in between
- **THEN** the second run plans zero writes
