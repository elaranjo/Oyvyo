//! Two-phase minimized recovery checkpoint; never carries commands or reusable approval.
use super::*;
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct DeliverySelection {
    pub window_id: String,
    pub scope: operational_persistence::CheckpointScope,
    pub revision: u64,
    pub record_sha256: String,
}
impl DeliverySelection {
    pub fn validate(&self) -> Result<(), &'static str> {
        let id = |s: &str| {
            !s.is_empty()
                && s.len() <= 128
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
        };
        let hash = |s: &str| {
            s.len() == 64
                && s.bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        };
        if !id(&self.window_id)
            || !id(&self.scope.task_id)
            || !id(&self.scope.profile_id)
            || !id(&self.scope.tab_id)
            || self.scope.objective_revision == 0
            || self.scope.objective_revision > 9_007_199_254_740_991
            || self.scope.generation == 0
            || self.scope.generation > 9_007_199_254_740_991
            || !self
                .scope
                .observation_fingerprint
                .as_deref()
                .is_some_and(hash)
            || self.revision == 0
            || self.revision >= 9_007_199_254_740_991
            || !hash(&self.record_sha256)
        {
            return Err("invalid recovery delivery selection");
        }
        Ok(())
    }
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct Selection {
    pub binding: operational_recovery_admission::ObservationBinding,
    pub generation: u64,
    pub observation_fingerprint: String,
    pub goal_assessment_sha256: String,
    pub goal_status: TaskCompletionStatus,
    pub effect_assessment_sha256: Option<String>,
}
impl Selection {
    pub fn validate(&self) -> Result<(), &'static str> {
        self.binding.validate()?;
        let hash = |s: &str| {
            s.len() == 64
                && s.bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        };
        if self.generation == 0
            || self.generation > 9_007_199_254_740_991
            || !hash(&self.observation_fingerprint)
            || !hash(&self.goal_assessment_sha256)
            || self
                .effect_assessment_sha256
                .as_ref()
                .is_some_and(|s| !hash(s))
        {
            return Err("invalid recovery finalization selection");
        }
        Ok(())
    }
}
#[derive(Debug, Clone)]
pub(crate) struct Finalized {
    pub admission_source: operational_recovery_admission::AdmissionRequest,
    pub delivery: Option<Delivery>,
    pub selection: Selection,
    pub commit_sha256: String,
    pub scope: operational_persistence::CheckpointScope,
    pub result: operational_persistence::CheckpointReply,
    pub state_sha256: String,
    pub planning_used: u32,
    pub live_source_sha256: String,
}
/// Volatile metadata snapshot. AdmissionContext distinguishes an intended
/// write from a confirmed readback. Neither placement authorizes execution
/// or persists this snapshot as user/task history.
#[derive(Debug, Clone)]
pub(crate) struct FinalizationSnapshot {
    pub scope: operational_persistence::CheckpointScope,
    pub revision: u64,
    pub record_sha256: String,
    pub state_sha256: String,
    pub planning_used: u32,
    pub live_source_sha256: String,
}
#[derive(Debug, Clone)]
pub(crate) struct Delivery {
    pub scope: operational_persistence::CheckpointScope,
    pub result: operational_persistence::CheckpointReply,
    pub state_sha256: String,
    pub planning_used: u32,
    pub live_source_sha256: String,
}

/// Administrative reconciliation never writes or changes disposition.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum ReleaseDisposition {
    Recoverable,
    Delivered,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct DeliveryRelease {
    pub schema_version: u8,
    pub selection: DeliverySelection,
    pub disposition: ReleaseDisposition,
    pub revision: u64,
    pub record_sha256: String,
}
