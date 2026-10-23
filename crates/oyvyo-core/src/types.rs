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
    GlobalActionBudget,
    ResourceUnavailable,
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
                ) || evidence.source.trim().is_empty()
                    || evidence.fingerprint.len() != 64
                    || !evidence.fingerprint.bytes().all(|byte| byte.is_ascii_hexdigit())
            })
        {
            return Err("effect assessment evidence is missing or invalid");
        }
        if !self.evidence.iter().any(|evidence| {
            evidence.generation == self.before_generation
                && evidence.fingerprint == expectation.observation_fingerprint
        }) {
            return Err("effect assessment does not reference its starting observation");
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
    pub assessor: String,
    pub evidence: Vec<EffectEvidence>,
    pub quote: Option<String>,
    pub explanation: String,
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
                if quote.chars().count() < 3
                    || !page_text.to_lowercase().contains(&quote.to_lowercase())
                {
                    return Err("completion quote is not present in the current page text");
                }
            } else if !self
                .evidence
                .iter()
                .any(|evidence| evidence.source == "visual_reasoning_model")
            {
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
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct DOMNodePayload {
    pub target_id: u32,
    pub node_id: String,
    pub role: String,
    pub name: Option<String>,
    pub description: Option<String>,
    pub value: Option<String>,
    pub is_actionable: bool,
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
            required_evidence: vec!["page_text".into()],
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
                    source: "dom_snapshot".into(),
                    fingerprint: "b".repeat(64),
                },
                EffectEvidence {
                    generation: 5,
                    source: "dom_snapshot".into(),
                    fingerprint: "a".repeat(64),
                },
            ],
            assessor: "local_reasoning".into(),
            uncertainty: None,
        }
    }

    fn completion_assessment() -> TaskCompletionAssessment {
        TaskCompletionAssessment {
            task_id: "task-1".into(),
            objective_revision: 2,
            action_id: Some("finish-1".into()),
            generation: 8,
            observation_fingerprint: "c".repeat(64),
            completed: true,
            status: Some(TaskCompletionStatus::Complete),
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
