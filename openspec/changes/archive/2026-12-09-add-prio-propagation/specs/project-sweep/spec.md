## ADDED Requirements

### Requirement: Prio fill stage
The sweep SHALL include a stage that gives an open sub-issue with an empty Prio the Prio of its parent, top-down through the subtree over the in-memory snapshot, so a sub-issue attached to a parent after it was created is covered. It MUST skip recently edited items, MUST leave closed issues untouched, MUST take nothing from a closed parent, and MUST count its writes against the per-run write cap. It does nothing when the organization has no `Prio` issue field.

#### Scenario: Sub-issue attached late
- **WHEN** an issue with no Prio was attached to a `🌿 Planifié` parent after it was created
- **THEN** the next sweep sets its Prio to `🌿 Planifié`, and the same for its empty sub-issues

#### Scenario: Reconciled tree
- **WHEN** no open sub-issue has an empty Prio
- **THEN** the stage plans no write

### Requirement: A Prio set by a person is reported, not changed
The Prio stage MUST NOT change a Prio that is set. When a set Prio differs from what the reconciliation table of `prio-propagation` would give under its parent, the sweep SHALL list the issue in the run summary.

#### Scenario: Urgent under Planifié
- **WHEN** a sub-issue is `🔥Urgent` under a `🌿 Planifié` parent
- **THEN** it is left as set and appears in the run summary
