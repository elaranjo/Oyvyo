//! Explicit host-selected binding after a reconciled terminal action. No action or budget grant.
use crate::browser_tools::BrowserToolScope;
use serde::{Deserialize, Serialize};
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TerminalContinuationTarget {
    pub profile_id: String,
    pub tab_id: String,
    pub window_id: String,
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TerminalTaskContinuation {
    pub schema_version: u8,
    pub before: BrowserToolScope,
    pub action_id: String,
    pub command_sha256: String,
    pub evidence_sha256: String,
    pub target: TerminalContinuationTarget,
}
impl TerminalTaskContinuation {
    pub fn validate(&self) -> Result<(), &'static str> {
        self.before.validate()?;
        let id = |v: &str| {
            !v.is_empty()
                && v.len() <= 128
                && v.bytes()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
        };
        let hash = |v: &str| {
            v.len() == 64
                && v.bytes()
                    .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        };
        if self.schema_version != 1
            || !id(&self.action_id)
            || !hash(&self.command_sha256)
            || !hash(&self.evidence_sha256)
            || self.target.profile_id != self.before.profile_id
            || !id(&self.target.profile_id)
            || !id(&self.target.tab_id)
            || !id(&self.target.window_id)
        {
            return Err("invalid_terminal_task_continuation");
        }
        Ok(())
    }
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TerminalBindingReceipt {
    pub continuation: TerminalTaskContinuation,
    pub awaiting_observation: bool,
    pub action_budget_used: u32,
    pub action_budget_limit: u32,
    pub planning_calls_used: u32,
    pub planning_calls_limit: u32,
}
#[cfg(test)]
mod tests {
    use super::*;
    fn packet() -> serde_json::Value {
        serde_json::json!({"schema_version":1,"before":{"task_id":"task","profile_id":"profile","window_id":"old-window","tab_id":"old-tab","objective_revision":1,"generation":4,"observation_fingerprint":"a".repeat(64)},"action_id":"action","command_sha256":"b".repeat(64),"evidence_sha256":"c".repeat(64),"target":{"profile_id":"profile","window_id":"new-window","tab_id":"new-tab"}})
    }
    #[test]
    fn closed_packet_contains_no_reusable_approval_or_budget_extension() {
        let value = packet();
        let valid: TerminalTaskContinuation = serde_json::from_value(value.clone()).unwrap();
        assert!(valid.validate().is_ok());
        for field in ["authorized", "additional_steps", "objective", "old_page"] {
            let mut bad = value.clone();
            bad[field] = serde_json::json!(true);
            assert!(serde_json::from_value::<TerminalTaskContinuation>(bad).is_err());
        }
    }
    #[test]
    fn profile_transfer_and_unsafe_destination_are_rejected() {
        for (field, value) in [
            ("profile_id", "other"),
            ("window_id", "https://host.invalid"),
            ("tab_id", ""),
        ] {
            let mut bad = packet();
            bad["target"][field] = serde_json::json!(value);
            assert!(serde_json::from_value::<TerminalTaskContinuation>(bad)
                .unwrap()
                .validate()
                .is_err());
        }
    }
}
