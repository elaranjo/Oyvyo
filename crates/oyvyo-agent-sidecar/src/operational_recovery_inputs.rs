//! Read-only, exact-source templates. They do not restore input or grant a task.
use super::*;
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct InputSelection {
    pub profile_id: String,
    pub task_id: String,
    pub objective_revision: u64,
    pub revision: u64,
    pub record_sha256: String,
}
impl InputSelection {
    pub fn validate(&self) -> Result<(), &'static str> {
        let id = |value: &str| {
            !value.is_empty()
                && value.len() <= 128
                && value
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
        };
        if !id(&self.profile_id)
            || !id(&self.task_id)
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
            return Err("invalid recovery input selection");
        }
        Ok(())
    }
}
pub(crate) type InputField = oyvyo_core::runtime::RecoveryInputTemplate;
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub(crate) enum InputAvailability {
    Available,
    LegacyCoverageUnavailable,
}
#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub(crate) struct InputCatalog {
    pub schema_version: u8,
    pub selection: InputSelection,
    pub availability: InputAvailability,
    pub fields: Vec<InputField>,
}
