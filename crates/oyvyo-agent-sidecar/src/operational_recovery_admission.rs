//! Host-selected recovery admission. This never resumes execution or restores consent.
use super::*;
use oyvyo_core::{
    operational_checkpoint::{DispatchStage, RecoveryBudget},
    terminal_task_continuation::TerminalContinuationTarget,
};
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct AdmissionRequest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attempt_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reentry: Option<ReentryReferences>,
    pub profile_id: String,
    pub objective_revision: u64,
    pub revision: u64,
    pub record_sha256: String,
    pub target: TerminalContinuationTarget,
    pub cloud_enabled: bool,
    pub decision: AdmissionDecision,
    pub expected_budget: RecoveryBudget,
    pub expected_stage: DispatchStage,
    pub expected_missing_input: bool,
}
/// Volatile host-prepared references only. Raw values never cross this boundary.
/// Restores slots in the original objective; cannot revise its public wording.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct ReentryReferences {
    pub objective: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fields: Option<Vec<oyvyo_core::runtime::RecoveryInputRestoration>>,
}
impl ReentryReferences {
    /// Only the exact source-validated references can be retired again during
    /// durable finalization. New private values or unknown references still block.
    pub fn permits_minimized(
        &self,
        original: &str,
        minimized: &oyvyo_core::operational_checkpoint::RecoveryText,
    ) -> bool {
        fn references(value: &str) -> Option<Vec<&str>> {
            let mut refs = Vec::new();
            let mut at = 0;
            let lower = value.to_ascii_lowercase();
            while let Some(offset) = lower[at..].find("[private-input:") {
                let start = at + offset;
                let reference = value.get(start..start + 51)?;
                if !reference.starts_with("[private-input:v1:")
                    || !reference.ends_with(']')
                    || !reference.as_bytes()[18..50]
                        .iter()
                        .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(b))
                {
                    return None;
                }
                refs.push(reference);
                at = start + 51;
            }
            Some(refs)
        }
        let Some(fields) = &self.fields else {
            return false;
        };
        let mut allowed = std::collections::HashSet::new();
        for field in fields {
            let Some(refs) = references(&field.text) else {
                return false;
            };
            allowed.extend(refs);
        }
        let Some(actual) = references(original) else {
            return false;
        };
        !actual.is_empty()
            && actual.iter().all(|reference| allowed.contains(reference))
            && operational_persistence::retire_references(original).text == minimized.text
    }

    pub fn validate_against(&self, original: &str) -> Result<(), &'static str> {
        oyvyo_core::runtime::validate_recovery_input_objective(original, &self.objective)
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum AdmissionDecision {
    Recover,
}
/// Administrative outcome only: no claim, execution or durable disposition.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum AbandonStage {
    NotAdmitted,
    Admitted,
    Finalized,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct AbandonReceipt {
    pub schema_version: u8,
    pub task_id: String,
    pub admission: AdmissionRequest,
    pub stage: AbandonStage,
    pub revision: u64,
    pub record_sha256: String,
}
/// Bounded transient intent; no objective, command, consent or raw checkpoint.
#[derive(Debug, Clone)]
pub(crate) struct AdmissionWriteIntent {
    pub source: AdmissionRequest,
    pub revision: u64,
    pub record_sha256: String,
}
impl AdmissionRequest {
    pub fn validate(&self) -> Result<(), &'static str> {
        let id = |v: &str| {
            !v.is_empty()
                && v.len() <= 128
                && v.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
        };
        if self.attempt_id.as_deref().is_some_and(|value| !id(value))
            || !id(&self.profile_id)
            || self.target.profile_id != self.profile_id
            || !id(&self.target.tab_id)
            || !id(&self.target.window_id)
            || self.objective_revision == 0
            || self.objective_revision > 9_007_199_254_740_991
            || self.revision == 0
            || self.revision >= 9_007_199_254_740_991
            || self.record_sha256.len() != 64
            || !self
                .record_sha256
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err("invalid recovery admission scope");
        }
        if self.reentry.is_some() && !self.expected_missing_input {
            return Err("recovery input requires missing information");
        }
        if self
            .reentry
            .as_ref()
            .and_then(|input| input.fields.as_ref())
            .is_some_and(|fields| {
                fields.len() < 2
                    || fields.len() > 106
                    || fields.iter().any(|field| {
                        field.id.is_empty()
                            || field.id.len() > 180
                            || field.text.len() > 16384
                            || field.text.contains('\0')
                    })
            })
        {
            return Err("invalid recovery input fields");
        }
        self.expected_budget.validate()?;
        Ok(())
    }
}
#[derive(Debug, Clone, Serialize)]
pub(crate) struct AdmissionReceipt {
    pub schema_version: u8,
    pub task_id: String,
    pub source: AdmissionRequest,
    pub claimed_revision: u64,
    pub claimed_sha256: String,
    pub prior_stage: DispatchStage,
    pub observation_floor: u64,
    pub needs_user_input: bool,
    pub budget: RecoveryBudget,
}
#[derive(Debug, Clone)]
pub(crate) struct AdmissionContext {
    pub receipt: AdmissionReceipt,
    pub historical_expectation: Option<ActionExpectation>,
    // Transient, bounded and invalidated by every newer observation. Never journal raw evidence.
    pub goal_assessment: Option<TaskCompletionAssessment>,
    pub effect_assessment: Option<EffectAssessment>,
    pub durable_finalization: Option<operational_recovery_finalization::FinalizationSnapshot>,
    pub finalization_write: Option<operational_recovery_finalization::FinalizationSnapshot>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct ObservationBinding {
    pub schema_version: u8,
    pub window_id: String,
    pub objective_revision: u64,
    pub claimed_revision: u64,
    pub claimed_sha256: String,
}
impl ObservationBinding {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.schema_version != 1
            || self.window_id.is_empty()
            || self.window_id.len() > 128
            || !self
                .window_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
            || self.objective_revision == 0
            || self.objective_revision > 9_007_199_254_740_991
            || self.claimed_revision == 0
            || self.claimed_revision > 9_007_199_254_740_991
            || self.claimed_sha256.len() != 64
            || !self
                .claimed_sha256
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err("invalid recovery observation binding");
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize)]
pub(crate) struct AssessmentContext {
    pub schema_version: u8,
    pub binding: ObservationBinding,
    pub task_id: String,
    pub objective: String,
    pub needs_user_input: bool,
    pub generation: u64,
    pub observation_fingerprint: String,
    pub historical_expectation: Option<ActionExpectation>,
    pub historical_expectation_sha256: Option<String>,
    pub historical_before_available: bool,
    pub awaiting_historical_effect: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub restored_fields: Option<Vec<oyvyo_core::runtime::RecoveryInputRestoration>>,
}
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct EffectBinding {
    pub binding: ObservationBinding,
    pub historical_expectation_sha256: String,
}
impl EffectBinding {
    pub fn validate(&self) -> Result<(), &'static str> {
        self.binding.validate()?;
        if self.historical_expectation_sha256.len() != 64
            || !self
                .historical_expectation_sha256
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        {
            return Err("invalid historical expectation digest");
        }
        Ok(())
    }
}

#[cfg(test)]
mod reentry_tests {
    use super::*;
    fn reference() -> String {
        format!("[private-input:v1:{}]", "a".repeat(32))
    }
    #[test]
    fn restores_only_opaque_slots_with_exact_public_wording() {
        let r = reference();
        assert!(ReentryReferences {
            fields: None,
            objective: format!("Find {r} and {r}")
        }
        .validate_against("Find [redacted] and [redacted]")
        .is_ok());
        assert!(ReentryReferences {
            fields: None,
            objective: r.clone()
        }
        .validate_against("[redacted]")
        .is_ok());
        assert!(ReentryReferences {
            fields: None,
            objective: format!("é {r} 🧭")
        }
        .validate_against("é [redacted] 🧭")
        .is_ok());
    }
    #[test]
    fn rejects_raw_values_stale_syntax_changed_goal_extra_slots_and_missing_input() {
        let r = reference();
        for text in [
            "Find raw-secret".into(),
            format!("Buy {r}"),
            format!("Find {r} extra"),
            "Find [redacted]".into(),
            "Find [private-input:expired]".into(),
            format!("Find {}", r.replace('a', "A")),
            format!("Find {r}{r}"),
        ] {
            assert!(ReentryReferences {
                fields: None,
                objective: text
            }
            .validate_against("Find [redacted]")
            .is_err());
        }
        assert!(ReentryReferences {
            fields: None,
            objective: "Find public".into()
        }
        .validate_against("Find public")
        .is_err());
        assert!(ReentryReferences {
            fields: None,
            objective: format!("Find {r}")
        }
        .validate_against("Find [redacted] and [redacted]")
        .is_err());
    }
    #[test]
    fn rejects_bounds_and_multibyte_prefix_without_panicking() {
        for text in [
            "é".repeat(8193),
            "Find \0".into(),
            format!("Find {}", "é".repeat(40)),
        ] {
            assert!(ReentryReferences {
                fields: None,
                objective: text
            }
            .validate_against("Find [redacted]")
            .is_err());
        }
    }
}
