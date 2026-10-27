## ADDED Requirements

### Requirement: Native vector-based accessibility node scoring
The native engine (`crates/oyvyo-core`) SHALL calculate semantic relevance and ranking scores for interactive accessibility nodes against action targets in under 10ms.

#### Scenario: Native vector ranking of target node
- **WHEN** the agent loop requests grounding for a natural language target (e.g. "search box" or "submit button") over the current accessibility tree snapshot
- **THEN** the native engine computes relevance scores across active `NativeAXNode` items and returns the highest-scoring candidate with its ephemeral node ID in under 10ms

#### Scenario: Fallback on low semantic match score
- **WHEN** no interactive node in the accessibility tree reaches the minimum semantic similarity threshold
- **THEN** the native grounding module reports an inconclusive match, preventing false-positive clicks and signaling the runtime to request re-observation or visual grounding
