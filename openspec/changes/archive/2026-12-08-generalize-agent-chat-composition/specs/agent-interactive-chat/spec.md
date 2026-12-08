## ADDED Requirements

### Requirement: Scenario-independent composition inside chat

The agent SHALL be able to compose supported controls and layouts in conversation, questions and source results, choose tab labels and count, and place an observed media item independently of its source card.

#### Scenario: The agent organizes a reply

- **WHEN** a valid composition contains an arbitrary set of named tabs
- **THEN** the client renders the supplied labels and keyboard navigation follows the actual tab order

#### Scenario: The agent presents public audio

- **WHEN** a composition references an authorized observed audio item
- **THEN** the client can render its player directly at that point in the layout

#### Scenario: A composition fails validation

- **WHEN** a response includes an invalid layout or an unknown media handle
- **THEN** its public text or observed source list remains available
