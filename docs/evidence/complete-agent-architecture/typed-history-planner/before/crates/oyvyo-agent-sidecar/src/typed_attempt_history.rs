//! Sanitized historical correlation only. This data cannot reconstruct a
//! proposal, native identity witness, pending binding, or permission to replay.
use crate::typed_expectation_host::PredicateStatus;
use oyvyo_core::observable_expectation::{ControlProperty, ControlValue, Predicate, Proposal, Subject};
use oyvyo_core::types::EffectStatus;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

fn digest(value: &[u8]) -> String {
    format!("{:x}", Sha256::digest(value))
}
pub(super) fn proposal_fingerprint(proposal: &Proposal) -> String {
    digest(&serde_json::to_vec(proposal).expect("proposal serializes"))
}
fn hash(value: &str) -> bool {
    value.len() == 64 && value.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
enum Authority {
    HistoricalOnly,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
enum HistoricalSubject {
    Document,
    Control { identity_sha256: String },
    NativeResourceUnavailable,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
enum HistoricalPredicate {
    TextAppears,
    NavigationMatches,
    ControlPropertyEquals { property: ControlProperty, boolean: Option<bool> },
    NativeState,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct After {
    generation: u64,
    fingerprint: String,
    status: PredicateStatus,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct History {
    schema_version: u8,
    authority: Authority,
    proposal_sha256: String,
    subject: HistoricalSubject,
    predicate: HistoricalPredicate,
    after: Option<After>,
}
impl History {
    // Only called for an admitted native binding. Hashes distinguish proposals
    // without retaining URLs, public text, private reference IDs or node IDs.
    pub(super) fn capture(proposal: &Proposal, node_id: Option<&str>) -> Self {
        Self {
            schema_version: 1,
            authority: Authority::HistoricalOnly,
            proposal_sha256: proposal_fingerprint(proposal),
            subject: match &proposal.subject {
                Subject::Document {} => HistoricalSubject::Document,
                Subject::Control { .. } => HistoricalSubject::Control {
                    identity_sha256: digest(node_id.expect("native control witness").as_bytes()),
                },
                Subject::NativeResource { .. } => HistoricalSubject::NativeResourceUnavailable,
            },
            predicate: match &proposal.predicate {
                Predicate::TextAppears { .. } => HistoricalPredicate::TextAppears,
                Predicate::NavigationMatches { .. } => HistoricalPredicate::NavigationMatches,
                Predicate::ControlPropertyEquals { property, value } => HistoricalPredicate::ControlPropertyEquals {
                    property: *property,
                    boolean: match value { ControlValue::Boolean { value } => Some(*value), _ => None },
                },
                Predicate::NativeState { .. } => HistoricalPredicate::NativeState,
            },
            after: None,
        }
    }
    pub(super) fn assessed(&mut self, generation: u64, fingerprint: &str, status: PredicateStatus) {
        // Called only after the current native and independent assessment gates
        // succeed. A rejected report never changes this historical record.
        self.after = Some(After { generation, fingerprint: fingerprint.into(), status });
    }
    pub(super) fn validate(&self, attempt: &crate::TaskAttemptRecord) -> bool {
        let shape = match (&self.subject, &self.predicate) {
            (HistoricalSubject::Document, HistoricalPredicate::TextAppears | HistoricalPredicate::NavigationMatches) => true,
            (HistoricalSubject::Control { identity_sha256 }, HistoricalPredicate::ControlPropertyEquals { property, boolean }) => {
                hash(identity_sha256) && boolean.is_some() == !matches!(property, ControlProperty::Text | ControlProperty::Value)
            }
            (HistoricalSubject::NativeResourceUnavailable, HistoricalPredicate::NativeState) => true,
            _ => false,
        };
        self.schema_version == 1 && hash(&self.proposal_sha256) && shape && match &self.after {
            // Recovery cannot reconstruct the native predicate witness. It may
            // close an interrupted attempt as uncertain after fresh independent
            // reconciliation, without fabricating a predicate observation.
            None => attempt.effect.is_none() || (attempt.effect == Some(EffectStatus::Uncertain)
                && attempt.close_reason.as_deref() == Some("operational_recovery_effect_uncertain")
                && attempt.completion_status.is_some()
                && attempt.impact.is_some()),
            Some(after) => hash(&after.fingerprint)
                && after.generation > attempt.observation_generation
                && attempt.result_generation == Some(after.generation)
                && attempt.result_observation_fingerprint.as_deref() == Some(after.fingerprint.as_str())
                && attempt.assessed_at_ms.is_some()
                && attempt.effect.is_some_and(|effect| matches!((after.status, effect),
                    (PredicateStatus::Satisfied, EffectStatus::Confirmed)
                    | (PredicateStatus::Unsatisfied, EffectStatus::NotConfirmed)
                    | (_, EffectStatus::Uncertain))),
        }
    }
}
