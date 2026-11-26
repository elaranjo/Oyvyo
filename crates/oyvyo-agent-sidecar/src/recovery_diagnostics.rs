//! Closed, bounded, volatile diagnostic decisions. Never instructions or authority.
use serde::{Deserialize, Serialize};
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Decision {
    Proposed,
    Investigate,
    Ask,
    Reject,
    Retry,
    Suspend,
    Escalate,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum Reason {
    AssistanceProposal,
    SafeCurrentInvestigation,
    VerifiedHumanDependency,
    UnprovenHumanDependency,
    ReviewUnavailable,
    InvalidInvestigation,
    UnverifiedExhaustion,
    RepetitionBlocked,
    ExternalPlanningRequested,
    MalformedDecision,
    ActionJsonInvalid,
    ActionEnvelopeInvalid,
    ActionKindInvalid,
    ActionEffectInvalid,
    FinishShapeInvalid,
    HelpShapeInvalid,
    NativeCommandInvalid,
    AlternativeBasisUnavailable,
    EmptyDecision,
    InvalidFinish,
    InvalidEnqueue,
    MissingEffectDependency,
    RepeatedAction,
    ModelError,
    ProviderError,
    EffectUnconfirmed,
    GroundingUnavailable,
    GoalAssessmentUnavailable,
    TargetDeferred,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Entry {
    pub sequence: u16,
    pub at_ms: u64,
    pub decision: Decision,
    pub reason: Reason,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Trace {
    pub schema_version: u8,
    pub events: Vec<Entry>,
    pub omitted: u16,
}
impl Default for Trace {
    fn default() -> Self {
        Self {
            schema_version: 1,
            events: Vec::new(),
            omitted: 0,
        }
    }
}
impl Trace {
    pub fn record(&mut self, decision: Decision, reason: Reason) {
        if self.events.len() == 32 {
            self.omitted = self.omitted.saturating_add(1);
            return;
        }
        self.events.push(Entry {
            sequence: (self.events.len() + 1) as u16,
            at_ms: crate::now_millis(),
            decision,
            reason,
        });
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounded_closed_trace_has_no_free_text_or_authority() {
        let mut trace = Trace::default();
        for _ in 0..100 {
            trace.record(Decision::Reject, Reason::UnprovenHumanDependency);
        }
        assert_eq!(trace.events.len(), 32);
        assert_eq!(trace.omitted, 68);
        assert_eq!(
            trace
                .events
                .iter()
                .map(|entry| entry.sequence)
                .collect::<Vec<_>>(),
            (1..=32).collect::<Vec<_>>()
        );
        let value = serde_json::to_value(&trace).unwrap();
        let mut invalid = value.clone();
        invalid["events"][0]["reason"] = serde_json::json!("PRIVATE_VALUE");
        assert!(serde_json::from_value::<Trace>(invalid).is_err());
        let mut invalid = value;
        invalid["events"][0]["permission"] = serde_json::json!("allow");
        assert!(serde_json::from_value::<Trace>(invalid).is_err());
    }
}
