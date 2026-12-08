use serde::{Deserialize, Serialize};

/// Operational dispatch is independent from whether an action changed the
/// page or satisfied its expected effect.
#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ActionExecutionStatus {
    Dispatched,
    Succeeded,
    Failed,
    Unknown,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EffectStatus {
    Confirmed,
    NotConfirmed,
    Uncertain,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TaskImpact {
    Nonblocking,
    RequiresAdaptation,
    ErrorOrBlocked,
    Uncertain,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq, Default)]
#[serde(rename_all = "snake_case")]
pub enum ExternalRecoveryStatus {
    #[default]
    NotRequested,
    Requested,
    ProposalReceived,
    StrategyExecuted,
    Verified,
    Refuted,
    ProviderUnavailable,
    ProviderFailed,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum InferenceFailureKind {
    ProviderUnavailable,
    Timeout,
    InvalidOutput,
    EmptyOutput,
    Cancelled,
    Other,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AssistanceReason {
    RecoveryExhausted,
    ExternalProviderUnavailable,
    ExternalStrategyRefuted,
    HumanOnlyDependency,
    ConfigurationRequired,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SuspensionReason {
    NativeScopeReconciliation,
    GlobalActionBudget,
    GlobalPlanningBudget,
    ResourceUnavailable,
    ConsentPending,
    UserRequested,
}

#[derive(Serialize, Deserialize, Debug, Clone, Default, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct InferenceFailureCounters {
    pub local_attempts: u16,
    pub local_failures: u16,
    pub external_attempts: u16,
    pub external_failures: u16,
    pub invalid_outputs: u16,
}

/// Resource bounds shared by the browser adapter and the Rust agent runtime
/// for effect verification. The values are part of `agent_start`, so both
/// sides enforce the same limits for one task.
#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct EffectVerificationLimits {
    pub max_capture_bytes: u32,
    pub max_payload_bytes: u32,
    pub max_capture_width: u16,
    pub max_capture_height: u16,
    pub inference_timeout_ms: u32,
    pub stabilization_window_ms: u32,
}

impl Default for EffectVerificationLimits {
    fn default() -> Self {
        Self {
            max_capture_bytes: 3 * 1024 * 1024,
            max_payload_bytes: 5 * 1024 * 1024,
            max_capture_width: 1920,
            max_capture_height: 1200,
            inference_timeout_ms: 30_000,
            stabilization_window_ms: 800,
        }
    }
}

impl EffectVerificationLimits {
    pub fn validate(&self) -> Result<(), &'static str> {
        let minimum_frame = 64 * 1024;
        let maximum_frame = 4 * 1024 * 1024;
        let minimum_payload = 128 * 1024;
        let maximum_payload = 6 * 1024 * 1024;
        let base64_payload = (self.max_capture_bytes.saturating_add(2) / 3)
            .saturating_mul(4)
            .saturating_add(1024);
        if self.max_capture_bytes < minimum_frame
            || self.max_capture_bytes > maximum_frame
            || self.max_payload_bytes < minimum_payload
            || self.max_payload_bytes > maximum_payload
            || self.max_payload_bytes < base64_payload
            || !(320..=3840).contains(&self.max_capture_width)
            || !(240..=2160).contains(&self.max_capture_height)
            || !(1_000..=90_000).contains(&self.inference_timeout_ms)
            || self.stabilization_window_ms > 5_000
        {
            return Err("effect verification limits are outside the supported resource bounds");
        }
        Ok(())
    }
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct ActionExpectation {
    pub task_id: String,
    pub objective_revision: u64,
    pub action_id: String,
    pub observation_generation: u64,
    pub observation_fingerprint: String,
    pub expected_effect: String,
    pub required_evidence: Vec<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct EffectEvidence {
    pub generation: u64,
    pub source: String,
    pub fingerprint: String,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct EffectAssessment {
    pub task_id: String,
    pub objective_revision: u64,
    pub action_id: String,
    pub before_generation: u64,
    pub after_generation: u64,
    pub effect: EffectStatus,
    pub impact: TaskImpact,
    pub evidence: Vec<EffectEvidence>,
    pub assessor: String,
    pub uncertainty: Option<String>,
}

impl EffectAssessment {
    /// Reject stale, ungrounded, or mismatched reports before they can mutate
    /// the authoritative task state.
    pub fn validate_for(&self, expectation: &ActionExpectation) -> Result<(), &'static str> {
        self.validate_with_native_for(expectation, None)
    }

    pub fn validate_with_native_for(
        &self,
        expectation: &ActionExpectation,
        native_fingerprint: Option<&str>,
    ) -> Result<(), &'static str> {
        if self.task_id != expectation.task_id
            || self.objective_revision != expectation.objective_revision
            || self.action_id != expectation.action_id
            || self.before_generation != expectation.observation_generation
        {
            return Err("effect assessment does not match its pending expectation");
        }
        if self.after_generation <= self.before_generation {
            return Err("effect assessment requires a newer observation");
        }
        if self.evidence.is_empty()
            || self.evidence.iter().any(|evidence| {
                !matches!(
                    evidence.generation,
                    generation if generation == self.before_generation || generation == self.after_generation
                ) || !(matches!(evidence.source.as_str(), "page_observation" | "visual_reasoning_model")
                    || evidence.source == "native_tool_observation" && native_fingerprint == Some(evidence.fingerprint.as_str()) && evidence.generation == self.after_generation)
                    || evidence.fingerprint.len() != 64
                    || !evidence.fingerprint.bytes().all(|byte| byte.is_ascii_hexdigit())
            })
        {
            return Err("effect assessment evidence is missing or invalid");
        }
        if !self.evidence.iter().any(|evidence| {
            evidence.generation == self.before_generation
                && evidence.source == "page_observation"
                && evidence.fingerprint == expectation.observation_fingerprint
        }) {
            return Err("effect assessment does not reference its starting observation");
        }
        if !self.evidence.iter().any(|evidence| {
            evidence.generation == self.after_generation && evidence.source == "page_observation"
        }) {
            return Err("effect assessment does not reference its current page observation");
        }
        if self.assessor.trim().is_empty() {
            return Err("effect assessment must identify its reasoning assessor");
        }
        if self.effect == EffectStatus::Uncertain
            && self
                .uncertainty
                .as_deref()
                .is_none_or(|reason| reason.trim().is_empty())
        {
            return Err("uncertain effect assessment must explain its uncertainty");
        }
        Ok(())
    }
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TaskCompletionStatus {
    Complete,
    Pending,
    Uncertain,
}

#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum NextRequirementKind {
    Action,
    Observation,
}

/// Bounded read-only evidence request, never a selector or execution target.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct StructureReadRequest {
    pub reference: String,
    pub start_utf16: u32,
    pub max_utf16: u32,
}
impl StructureReadRequest {
    pub fn validate(&self) -> Result<(), &'static str> {
        let pattern = regex::Regex::new(
            r"^[rbca]-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}-[0-9]+$",
        )
        .unwrap();
        if self.reference.len() > 96
            || !pattern.is_match(&self.reference)
            || self.start_utf16 > 2_000_000
            || self.max_utf16 == 0
            || self.max_utf16 > 4096
        {
            return Err("invalid structural evidence read");
        }
        Ok(())
    }
}

/// Advisory missing delivery and grounded investigation/action; never execution authority.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct TaskNextRequirement {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_id: Option<u8>,
    pub kind: NextRequirementKind,
    pub missing_delivery: String,
    pub next_step: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub read: Option<StructureReadRequest>,
}

impl TaskNextRequirement {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.source_id.is_some_and(|id| !(1..=32).contains(&id)) {
            return Err("invalid document reading reference");
        }
        if let Some(read) = &self.read {
            if self.kind != NextRequirementKind::Observation {
                return Err("structural read requires observation");
            }
            read.validate()?;
        }
        if [&self.missing_delivery, &self.next_step]
            .iter()
            .any(|text| text.trim().is_empty() || text.chars().count() > 400 || text.contains('\0'))
        {
            return Err("next requirement needs bounded missing delivery and next step");
        }
        Ok(())
    }
}

/// Host-owned pre-dispatch failure, never evidence of a browser effect.
#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ReportedRecoveryFailureKind {
    CompletionUnavailable,
    GroundingUnavailable,
    IncompatibleTarget,
    GoalAssessmentUnavailable,
    TargetDeferred,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RecoveryFailureReport {
    pub kind: ReportedRecoveryFailureKind,
    pub dispatched: bool,
    pub action_id: Option<String>,
    pub objective_revision: u64,
    pub generation: u64,
    pub observation_fingerprint: String,
}

/// User-facing answer, distinct from the verifier's internal explanation.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct TaskAnswer {
    pub schema_version: u8,
    pub text: String,
}
impl TaskAnswer {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.schema_version != 1
            || self.text.trim().is_empty()
            || self.text.chars().count() > 4000
            || self.text.contains('\0')
        {
            return Err("invalid completion answer");
        }
        Ok(())
    }
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct TaskCompletionAssessment {
    pub task_id: String,
    pub objective_revision: u64,
    #[serde(default)]
    pub action_id: Option<String>,
    pub generation: u64,
    pub observation_fingerprint: String,
    pub completed: bool,
    #[serde(default)]
    pub status: Option<TaskCompletionStatus>,
    #[serde(default)]
    pub reconciliation_version: Option<u8>,
    #[serde(default)]
    pub next_requirement: Option<TaskNextRequirement>,
    pub assessor: String,
    pub evidence: Vec<EffectEvidence>,
    pub quote: Option<String>,
    pub explanation: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answer: Option<TaskAnswer>,
}

pub struct CompletionObservationContext<'a> {
    pub fingerprint: &'a str,
    pub page_text: &'a str,
    pub document_metadata: Option<[&'a str; 2]>,
    pub native_fingerprint: Option<&'a str>,
    /// One current, independently admitted structural read; never concatenate sources.
    pub structural_read_text: Option<&'a str>,
}

impl TaskCompletionAssessment {
    pub fn validate_for(
        &self,
        task_id: &str,
        objective_revision: u64,
        action_id: Option<&str>,
        generation: u64,
        observation_fingerprint: &str,
        page_text: &str,
    ) -> Result<(), &'static str> {
        self.validate_with_native_for(
            task_id,
            objective_revision,
            action_id,
            generation,
            CompletionObservationContext {
                fingerprint: observation_fingerprint,
                page_text,
                native_fingerprint: None,
                document_metadata: None,
                structural_read_text: None,
            },
        )
    }

    pub fn validate_with_native_for(
        &self,
        task_id: &str,
        objective_revision: u64,
        action_id: Option<&str>,
        generation: u64,
        context: CompletionObservationContext<'_>,
    ) -> Result<(), &'static str> {
        let observation_fingerprint = context.fingerprint;
        let page_text = context.page_text;
        if self.task_id != task_id
            || self.objective_revision != objective_revision
            || self.action_id.as_deref() != action_id
            || self.generation != generation
            || self.observation_fingerprint != observation_fingerprint
        {
            return Err("completion assessment does not match the current task observation");
        }
        if self
            .status
            .as_ref()
            .is_some_and(|status| (*status == TaskCompletionStatus::Complete) != self.completed)
        {
            return Err("completion status disagrees with the completed flag");
        }
        if self
            .reconciliation_version
            .is_some_and(|version| version != 1)
        {
            return Err("unsupported goal reconciliation version");
        }
        if let Some(answer) = &self.answer {
            answer.validate()?;
            if !self.completed {
                return Err("incomplete assessment cannot deliver an answer");
            }
        }
        if let Some(next) = &self.next_requirement {
            next.validate()?;
            if self.completed
                || (self.status == Some(TaskCompletionStatus::Uncertain)
                    && next.kind != NextRequirementKind::Observation)
            {
                return Err("next requirement contradicts the delivery status");
            }
        }
        if self.reconciliation_version == Some(1)
            && self.status.unwrap_or(if self.completed {
                TaskCompletionStatus::Complete
            } else {
                TaskCompletionStatus::Pending
            }) == TaskCompletionStatus::Pending
            && self.next_requirement.is_none()
        {
            return Err("pending delivery requires an explicit next requirement");
        }
        if !matches!(
            self.assessor.as_str(),
            "local_reasoning" | "external_reasoning"
        ) {
            return Err("completion assessment must be produced by a reasoning model");
        }
        if self.explanation.trim().is_empty() || self.evidence.is_empty() {
            return Err("completion assessment requires an explanation and current evidence");
        }
        if self.evidence.iter().any(|evidence| {
            evidence.generation != generation
                || match evidence.source.as_str() {
                    "page_observation" => evidence.fingerprint != observation_fingerprint,
                    "native_tool_observation" => {
                        context.native_fingerprint != Some(evidence.fingerprint.as_str())
                    }
                    "visual_reasoning_model" => {
                        evidence.fingerprint.len() != 64
                            || !evidence
                                .fingerprint
                                .bytes()
                                .all(|byte| byte.is_ascii_hexdigit())
                    }
                    _ => true,
                }
        }) || !self.evidence.iter().any(|evidence| {
            evidence.source == "page_observation" && evidence.fingerprint == observation_fingerprint
        }) {
            return Err("completion assessment references invalid or stale evidence");
        }
        if self.completed {
            if let Some(quote) = self
                .quote
                .as_deref()
                .map(str::trim)
                .filter(|quote| !quote.is_empty())
            {
                let exact_metadata_answer = self
                    .answer
                    .as_ref()
                    .is_some_and(|answer| answer.text.trim() == quote)
                    && context
                        .document_metadata
                        .is_some_and(|values| values.contains(&quote));
                if quote.chars().count() < 3
                    || !(exact_metadata_answer
                        || page_text.to_lowercase().contains(&quote.to_lowercase())
                        || context.structural_read_text.is_some_and(|text| {
                            text.to_lowercase().contains(&quote.to_lowercase())
                        }))
                {
                    return Err("completion quote is not present in the current page text");
                }
            } else if !self.evidence.iter().any(|evidence| {
                evidence.source == "visual_reasoning_model"
                    || (evidence.source == "native_tool_observation"
                        && context.native_fingerprint == Some(evidence.fingerprint.as_str()))
            }) {
                return Err(
                    "completed task requires a current page quote or direct visual evidence",
                );
            }
        } else if self
            .quote
            .as_deref()
            .is_some_and(|quote| quote.chars().count() > 240)
        {
            return Err("incomplete completion quote exceeds the evidence bound");
        }
        Ok(())
    }
}

/// Coordenadas matemáticas exatas no layout da página
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
pub struct BoundingBox {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub center_x: f64,
    pub center_y: f64,
}

impl BoundingBox {
    pub fn new(x: f64, y: f64, width: f64, height: f64) -> Self {
        Self {
            x,
            y,
            width,
            height,
            center_x: x + width / 2.0,
            center_y: y + height / 2.0,
        }
    }
}

/// Nó do DOM / AXTree normalizado com ID numérico e coordenadas
#[derive(Serialize, Deserialize, Debug, Clone, Default)]
#[serde(deny_unknown_fields)]
pub struct InteractionContext {
    pub document_origin: Option<String>,
    pub active: bool,
    pub control_type: String,
    pub destination: Option<String>,
    pub form_action: Option<String>,
    pub form_method: Option<String>,
    pub form_role: Option<String>,
    pub form_name: Option<String>,
    pub form_fields: Vec<String>,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct DOMNodePayload {
    pub target_id: u32,
    pub node_id: String,
    pub role: String,
    pub name: Option<String>,
    pub description: Option<String>,
    pub value: Option<String>,
    pub is_actionable: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub interaction_context: Option<InteractionContext>,
    pub bounding_box: Option<BoundingBox>,
}

/// Ação atômica gerada pelo modelo local de raciocínio ou nuvem
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct AgentActionCommand {
    #[serde(default)]
    pub action_id: String,
    pub action_type: String, // "click", "type", "scroll", "navigate", "visual_ground", "finish"
    pub target_id: Option<u32>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub value: Option<String>,
    pub thought: Option<String>,
    #[serde(default)]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub effect_dependency: Option<ActionEffectDependency>,
}

/// Declares whether the proposed action assumes the preceding action's
/// expected effect occurred. Recovery after an unconfirmed effect must choose
/// an independent investigation or strategy before continuing dependent work.
#[derive(Serialize, Deserialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ActionEffectDependency {
    Independent,
    RequiresPreviousEffect,
}

/// Snapshot do estado do agente exposto pelo protocolo do sidecar.
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct AgentRuntimeState {
    pub task_id: String,
    pub status: String,
    pub step_count: u32,
    pub active_url: String,
    pub last_action: Option<AgentActionCommand>,
    pub error_message: Option<String>,
    #[serde(default)]
    pub help_message: Option<String>,
    #[serde(default)]
    pub suspension_reason: Option<SuspensionReason>,
}

#[cfg(test)]
mod tests {
    use super::*;

    fn expectation() -> ActionExpectation {
        ActionExpectation {
            task_id: "task-1".into(),
            objective_revision: 1,
            action_id: "click-1".into(),
            observation_generation: 4,
            observation_fingerprint: "b".repeat(64),
            expected_effect: "The requested result is visible".into(),
            required_evidence: vec!["page_observation".into()],
        }
    }

    fn assessment() -> EffectAssessment {
        EffectAssessment {
            task_id: "task-1".into(),
            objective_revision: 1,
            action_id: "click-1".into(),
            before_generation: 4,
            after_generation: 5,
            effect: EffectStatus::NotConfirmed,
            impact: TaskImpact::Nonblocking,
            evidence: vec![
                EffectEvidence {
                    generation: 4,
                    source: "page_observation".into(),
                    fingerprint: "b".repeat(64),
                },
                EffectEvidence {
                    generation: 5,
                    source: "page_observation".into(),
                    fingerprint: "a".repeat(64),
                },
            ],
            assessor: "local_reasoning".into(),
            uncertainty: None,
        }
    }

    fn completion_assessment() -> TaskCompletionAssessment {
        TaskCompletionAssessment {
            answer: None,
            task_id: "task-1".into(),
            objective_revision: 2,
            action_id: Some("finish-1".into()),
            generation: 8,
            observation_fingerprint: "c".repeat(64),
            completed: true,
            status: Some(TaskCompletionStatus::Complete),
            reconciliation_version: None,
            next_requirement: None,
            assessor: "local_reasoning".into(),
            evidence: vec![EffectEvidence {
                generation: 8,
                source: "page_observation".into(),
                fingerprint: "c".repeat(64),
            }],
            quote: Some("Expected delivery".into()),
            explanation: "The requested result is present.".into(),
        }
    }

    #[test]
    fn native_evidence_requires_an_explicit_verified_context_and_does_not_relax_legacy_callers() {
        let expected = expectation();
        let mut effect = assessment();
        let native = "f".repeat(64);
        effect.evidence.push(EffectEvidence {
            generation: effect.after_generation,
            source: "native_tool_observation".into(),
            fingerprint: native.clone(),
        });
        assert!(effect.validate_for(&expected).is_err());
        assert!(effect
            .validate_with_native_for(&expected, Some(&native))
            .is_ok());
        assert!(effect
            .validate_with_native_for(&expected, Some(&"e".repeat(64)))
            .is_err());
        let page = "b".repeat(64);
        let goal: TaskCompletionAssessment = serde_json::from_value(serde_json::json!({"task_id":"native-task", "objective_revision":1,"generation":8,"observation_fingerprint":page,
            "completed":true,"status":"complete","assessor":"local_reasoning","quote":null,"explanation":"Current native state is observed",
            "evidence":[{"generation":8,"source":"page_observation","fingerprint":page},{"generation":8,"source":"native_tool_observation","fingerprint":native}]})).unwrap();
        assert!(goal
            .validate_for("native-task", 1, None, 8, &page, "Public")
            .is_err());
        assert!(goal
            .validate_with_native_for(
                "native-task",
                1,
                None,
                8,
                CompletionObservationContext {
                    fingerprint: &page,
                    page_text: "Public",
                    native_fingerprint: Some(&native),
                    document_metadata: None,
                    structural_read_text: None
                }
            )
            .is_ok());
    }

    #[test]
    fn structural_quote_context_is_explicit_contiguous_and_still_correlated() {
        let mut goal = completion_assessment();
        goal.quote = Some("Cobalto 37 café".into());
        let valid = |goal: &TaskCompletionAssessment, source: Option<&str>| {
            goal.validate_with_native_for(
                "task-1",
                2,
                Some("finish-1"),
                8,
                CompletionObservationContext {
                    fingerprint: &"c".repeat(64),
                    page_text: "Public index",
                    native_fingerprint: None,
                    document_metadata: Some(["Atlas", "https://example.test/atlas"]),
                    structural_read_text: source,
                },
            )
        };
        assert!(valid(&goal, Some("Public row: Cobalto 37 café")).is_ok());
        assert!(valid(&goal, None).is_err());
        assert!(valid(&goal, Some("Cobalto 38 café")).is_err());
        let mut metadata = goal.clone();
        metadata.quote = Some("Atlas".into());
        metadata.answer = Some(
            serde_json::from_value(serde_json::json!({"schema_version":1,"text":"Atlas"})).unwrap(),
        );
        assert!(valid(&metadata, None).is_ok());
        metadata.answer.as_mut().unwrap().text = "An unsupported summary".into();
        assert!(valid(&metadata, None).is_err());
        goal.generation += 1;
        assert!(valid(&goal, Some("Cobalto 37 café")).is_err());
        goal.generation -= 1;
        goal.quote = Some("indexCobalto".into());
        assert!(valid(&goal, Some("Cobalto 37 café")).is_err());
    }

    #[test]
    fn goal_reconciliation_requires_bounded_advisory_next_requirement() {
        let mut assessment = completion_assessment();
        assessment.reconciliation_version = Some(1);
        assessment.completed = false;
        assessment.status = Some(TaskCompletionStatus::Pending);
        let valid = |a: &TaskCompletionAssessment| {
            a.validate_for(
                "task-1",
                2,
                Some("finish-1"),
                8,
                &"c".repeat(64),
                "Expected delivery",
            )
        };
        assert!(valid(&assessment).is_err());
        assessment.next_requirement = Some(TaskNextRequirement {
            source_id: None,
            read: None,
            kind: NextRequirementKind::Action,
            missing_delivery: "Requested results are absent".into(),
            next_step: "Submit the current query control".into(),
        });
        assert!(valid(&assessment).is_ok());
        let wire = serde_json::to_value(&assessment).unwrap();
        assert_eq!(
            serde_json::from_value::<TaskCompletionAssessment>(wire).unwrap(),
            assessment
        );
        let mut forged =
            serde_json::to_value(assessment.next_requirement.as_ref().unwrap()).unwrap();
        forged["permission"] = serde_json::json!("allow");
        assert!(serde_json::from_value::<TaskNextRequirement>(forged).is_err());
        assessment.status = Some(TaskCompletionStatus::Uncertain);
        assert!(valid(&assessment).is_err());
        assessment.next_requirement.as_mut().unwrap().kind = NextRequirementKind::Observation;
        assert!(valid(&assessment).is_ok());
        assessment.next_requirement.as_mut().unwrap().next_step = "😀".repeat(400);
        assert!(valid(&assessment).is_ok());
        assessment
            .next_requirement
            .as_mut()
            .unwrap()
            .next_step
            .push('x');
        assert!(valid(&assessment).is_err());
        assessment.next_requirement = None;
        assessment.reconciliation_version = Some(2);
        assert!(valid(&assessment).is_err());
        assessment.reconciliation_version = Some(1);
        assessment.completed = true;
        assessment.status = Some(TaskCompletionStatus::Complete);
        assert!(valid(&assessment).is_ok());
    }

    #[test]
    fn completion_answer_is_versioned_bounded_and_distinct_from_explanation() {
        let mut assessment = completion_assessment();
        let legacy = serde_json::to_value(&assessment).unwrap();
        assert!(legacy.get("answer").is_none());
        assessment.answer = Some(TaskAnswer {
            schema_version: 1,
            text: "A tarifa é 37 unidades. 🧭".into(),
        });
        let valid = |a: &TaskCompletionAssessment| {
            a.validate_for(
                "task-1",
                2,
                Some("finish-1"),
                8,
                &"c".repeat(64),
                "Expected delivery",
            )
        };
        assert!(valid(&assessment).is_ok());
        let wire = serde_json::to_value(&assessment).unwrap();
        assert_eq!(wire["answer"]["text"], "A tarifa é 37 unidades. 🧭");
        assert_ne!(wire["answer"]["text"], wire["explanation"]);
        assert_eq!(
            serde_json::from_value::<TaskCompletionAssessment>(wire).unwrap(),
            assessment
        );
        for text in ["".into(), " \n".into(), "a\0b".into(), "🧭".repeat(4001)] {
            assessment.answer.as_mut().unwrap().text = text;
            assert!(valid(&assessment).is_err());
        }
        assessment.answer.as_mut().unwrap().text = "🧭".repeat(4000);
        assert!(valid(&assessment).is_ok());
        assessment.answer.as_mut().unwrap().schema_version = 2;
        assert!(valid(&assessment).is_err());
        assessment.answer.as_mut().unwrap().schema_version = 1;
        assessment.completed = false;
        assessment.status = Some(TaskCompletionStatus::Uncertain);
        assert!(valid(&assessment).is_err());
    }

    #[test]
    fn completion_answer_rejects_unknown_authority_and_schema_types() {
        for value in [
            serde_json::json!({"schema_version":1,"text":"Public","permission":"allow"}),
            serde_json::json!({"schema_version":1.5,"text":"Public"}),
            serde_json::json!({"schema_version":1,"text":false}),
        ] {
            assert!(serde_json::from_value::<TaskAnswer>(value).is_err());
        }
    }

    #[test]
    fn test_bounding_box_center_calculation() {
        let bbox = BoundingBox::new(100.0, 200.0, 50.0, 20.0);
        assert_eq!(bbox.center_x, 125.0);
        assert_eq!(bbox.center_y, 210.0);
    }

    #[test]
    fn completion_assessment_must_match_the_current_objective_and_delivered_evidence() {
        let assessment = completion_assessment();
        assert!(assessment
            .validate_for(
                "task-1",
                2,
                Some("finish-1"),
                8,
                &"c".repeat(64),
                "Expected delivery is visible"
            )
            .is_ok());
        assert_eq!(
            assessment.validate_for(
                "task-1",
                1,
                Some("finish-1"),
                8,
                &"c".repeat(64),
                "Expected delivery is visible"
            ),
            Err("completion assessment does not match the current task observation")
        );
        assert_eq!(
            assessment.validate_for(
                "task-1",
                2,
                Some("finish-1"),
                8,
                &"c".repeat(64),
                "The query remains only in an input field"
            ),
            Err("completion quote is not present in the current page text")
        );
        let mut visual = assessment;
        visual.quote = None;
        visual.evidence.push(EffectEvidence {
            generation: 8,
            source: "visual_reasoning_model".into(),
            fingerprint: "d".repeat(64),
        });
        assert!(visual
            .validate_for(
                "task-1",
                2,
                Some("finish-1"),
                8,
                &"c".repeat(64),
                "No searchable text"
            )
            .is_ok());
    }

    #[test]
    fn effect_assessment_must_match_expectation_and_current_generations() {
        let expected = expectation();
        assert!(assessment().validate_for(&expected).is_ok());

        let mut stale = assessment();
        stale.objective_revision += 1;
        assert_eq!(
            stale.validate_for(&expected),
            Err("effect assessment does not match its pending expectation")
        );
    }

    #[test]
    fn effect_contract_rejects_unknown_sources_and_visual_claims_as_structured_observation() {
        let expected = expectation();
        let mut unknown = assessment();
        unknown.evidence[0].source = "permission_granted".into();
        assert!(unknown.validate_for(&expected).is_err());
        let mut forged_before = assessment();
        forged_before.evidence[0].source = "visual_reasoning_model".into();
        assert!(forged_before.validate_for(&expected).is_err());
        let mut forged_after = assessment();
        forged_after.evidence[1].source = "visual_reasoning_model".into();
        assert!(forged_after.validate_for(&expected).is_err());
    }

    #[test]
    fn effect_assessment_rejects_invalid_evidence_and_unsupported_uncertainty() {
        let expected = expectation();
        let mut missing_reference = assessment();
        missing_reference.evidence.clear();
        assert_eq!(
            missing_reference.validate_for(&expected),
            Err("effect assessment evidence is missing or invalid")
        );

        let mut unexplained = assessment();
        unexplained.effect = EffectStatus::Uncertain;
        assert_eq!(
            unexplained.validate_for(&expected),
            Err("uncertain effect assessment must explain its uncertainty")
        );
    }

    #[test]
    fn effect_contract_serializes_in_snake_case() {
        let encoded = serde_json::to_value(assessment()).unwrap();
        assert_eq!(encoded["effect"], "not_confirmed");
        assert_eq!(encoded["impact"], "nonblocking");
        assert_eq!(encoded["assessor"], "local_reasoning");
    }

    #[test]
    fn recovery_provider_and_assistance_states_are_distinct_and_typed() {
        assert_eq!(
            serde_json::to_string(&ExternalRecoveryStatus::ProviderUnavailable).unwrap(),
            "\"provider_unavailable\""
        );
        assert_eq!(
            serde_json::to_string(&ExternalRecoveryStatus::ProposalReceived).unwrap(),
            "\"proposal_received\""
        );
        assert_eq!(
            serde_json::to_string(&ExternalRecoveryStatus::StrategyExecuted).unwrap(),
            "\"strategy_executed\""
        );
        assert_eq!(
            serde_json::to_string(&ExternalRecoveryStatus::Verified).unwrap(),
            "\"verified\""
        );
        assert_eq!(
            serde_json::to_string(&AssistanceReason::HumanOnlyDependency).unwrap(),
            "\"human_only_dependency\""
        );
        assert_eq!(
            serde_json::to_string(&SuspensionReason::GlobalActionBudget).unwrap(),
            "\"global_action_budget\""
        );
        let counters = InferenceFailureCounters {
            local_attempts: 3,
            local_failures: 1,
            external_attempts: 2,
            external_failures: 1,
            invalid_outputs: 1,
        };
        assert_eq!(
            serde_json::from_str::<InferenceFailureCounters>(
                &serde_json::to_string(&counters).unwrap()
            )
            .unwrap(),
            counters
        );
        assert!(serde_json::from_str::<InferenceFailureCounters>(
            r#"{"local_attempts":1,"local_failures":0,"external_attempts":0,"external_failures":0,"invalid_outputs":0,"attempted":true}"#
        )
        .is_err());
    }

    #[test]
    fn effect_verification_limits_have_bounded_defaults_and_reject_inconsistent_values() {
        let defaults = EffectVerificationLimits::default();
        assert!(defaults.validate().is_ok());

        let mut invalid = defaults;
        invalid.max_capture_bytes = 4 * 1024 * 1024;
        invalid.max_payload_bytes = 128 * 1024;
        assert!(invalid.validate().is_err());

        let mut invalid_timeout = defaults;
        invalid_timeout.inference_timeout_ms = 0;
        assert!(invalid_timeout.validate().is_err());

        let round_trip: EffectVerificationLimits =
            serde_json::from_str(&serde_json::to_string(&defaults).unwrap()).unwrap();
        assert_eq!(round_trip, defaults);
    }
}

#[cfg(test)]
mod structure_read_contract_tests {
    use super::*;
    #[test]
    fn structural_read_is_bounded_typed_and_observation_only() {
        let base = serde_json::json!({"kind":"observation","missing_delivery":"Public range","next_step":"Read current table", "read":{
            "reference":"b-00000000-0000-4000-8000-000000000001-0","start_utf16":1400,"max_utf16":200}});
        let valid: TaskNextRequirement = serde_json::from_value(base.clone()).unwrap();
        assert!(valid.validate().is_ok());
        for case in 0..8 {
            let mut value = base.clone();
            match case {
                0 => value["kind"] = "action".into(),
                1 => value["read"]["reference"] = "7".into(),
                2 => value["read"]["start_utf16"] = (-1).into(),
                3 => value["read"]["start_utf16"] = 2_000_001.into(),
                4 => value["read"]["max_utf16"] = 0.into(),
                5 => value["read"]["max_utf16"] = 4097.into(),
                6 => value["read"]["selector"] = "#private".into(),
                _ => value["read"]["start_utf16"] = 1.5.into(),
            }
            assert!(
                serde_json::from_value::<TaskNextRequirement>(value)
                    .map_or(true, |next| next.validate().is_err()),
                "case {case}"
            );
        }
    }
}
