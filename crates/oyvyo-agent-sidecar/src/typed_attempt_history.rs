//! Sanitized historical correlation only. This data cannot reconstruct a
//! proposal, native identity witness, pending binding, or permission to replay.
use crate::typed_expectation_host::PredicateStatus;
use oyvyo_core::observable_expectation::{ControlProperty, Predicate, Proposal, Subject};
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
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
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
    ControlPropertyEquals {
        property: ControlProperty,
        boolean: Option<bool>,
    },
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
struct TerminalAfter {
    evidence_sha256: String,
    status: PredicateStatus,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(super) struct History {
    schema_version: u8,
    authority: Authority,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    proposal_sha256: Option<String>,
    subject: HistoricalSubject,
    predicate: HistoricalPredicate,
    after: Option<After>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    terminal_after: Option<TerminalAfter>,
}
impl History {
    // Only called for an admitted native binding. Predicate values and proposal
    // fingerprints are not retained in historical projections.
    pub(super) fn capture(proposal: &Proposal, node_id: Option<&str>) -> Self {
        Self {
            schema_version: 1,
            authority: Authority::HistoricalOnly,
            proposal_sha256: None,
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
                Predicate::ControlPropertyEquals { property, .. } => {
                    HistoricalPredicate::ControlPropertyEquals {
                        property: *property,
                        // Even boolean values can encode sensitive preferences.
                        // Older records with this field remain readable but no new
                        // predicate value is persisted.
                        boolean: None,
                    }
                }
                Predicate::NativeState { .. } => HistoricalPredicate::NativeState,
            },
            after: None,
            terminal_after: None,
        }
    }
    /// Durable projections retire legacy raw boolean and proposal fingerprints.
    /// Old records remain readable; the stored row is rewritten only on an
    /// explicitly requested new checkpoint.
    pub(super) fn minimize_for_checkpoint(&mut self) {
        self.proposal_sha256 = None;
        if let HistoricalPredicate::ControlPropertyEquals { boolean, .. } = &mut self.predicate {
            *boolean = None;
        }
    }
    /// Data-only explanation for later planning. Never include values, URLs,
    /// reference IDs, identity hashes or observation fingerprints. Historical
    /// evidence cannot be turned back into current binding or permission.
    pub(super) fn advisory(&self) -> String {
        let predicate = match &self.predicate {
            HistoricalPredicate::TextAppears => "document text appears".to_string(),
            HistoricalPredicate::NavigationMatches => "document navigation matches".to_string(),
            HistoricalPredicate::ControlPropertyEquals { property, .. } => {
                let property = match property {
                    ControlProperty::Visible => "visible",
                    ControlProperty::Enabled => "enabled",
                    ControlProperty::Expanded => "expanded",
                    ControlProperty::Checked => "checked",
                    ControlProperty::Selected => "selected",
                    ControlProperty::Value => "value",
                    ControlProperty::Text => "text",
                };
                if matches!(property, "value" | "text") {
                    format!("control {property} equals a withheld value")
                } else {
                    format!("control {property} equals a withheld boolean")
                }
            }
            HistoricalPredicate::NativeState => "native resource state".to_string(),
        };
        let status = match self
            .after
            .as_ref()
            .map(|after| after.status)
            .or_else(|| self.terminal_after.as_ref().map(|after| after.status))
        {
            Some(PredicateStatus::Satisfied) => "satisfied",
            Some(PredicateStatus::Unsatisfied) => "unsatisfied",
            Some(PredicateStatus::Unobservable) => "unobservable",
            None => "not recorded",
        };
        format!("typed predicate (historical only)={predicate}; observed result={status}; fresh observation and independent assessment remain required\n")
    }
    pub(super) fn assessed(&mut self, generation: u64, fingerprint: &str, status: PredicateStatus) {
        // Called only after the current native and independent assessment gates
        // succeed. A rejected report never changes this historical record.
        self.after = Some(After {
            generation,
            fingerprint: fingerprint.into(),
            status,
        });
    }
    pub(super) fn terminal_assessed(&mut self, evidence_sha256: &str, status: PredicateStatus) {
        self.terminal_after = Some(TerminalAfter {
            evidence_sha256: evidence_sha256.into(),
            status,
        });
    }
    pub(super) fn validate(&self, attempt: &crate::TaskAttemptRecord) -> bool {
        let shape = match (&self.subject, &self.predicate) {
            (
                HistoricalSubject::Document,
                HistoricalPredicate::TextAppears | HistoricalPredicate::NavigationMatches,
            ) => true,
            (
                HistoricalSubject::Control { identity_sha256 },
                HistoricalPredicate::ControlPropertyEquals { property, boolean },
            ) => {
                hash(identity_sha256)
                    && (boolean.is_none()
                        || !matches!(property, ControlProperty::Text | ControlProperty::Value))
            }
            (HistoricalSubject::NativeResourceUnavailable, HistoricalPredicate::NativeState) => {
                true
            }
            _ => false,
        };
        if let Some(terminal) = &self.terminal_after {
            return self.schema_version == 1
                && self.proposal_sha256.as_deref().is_none_or(hash)
                && shape
                && self.after.is_none()
                && matches!(
                    (&self.subject, &self.predicate),
                    (
                        HistoricalSubject::NativeResourceUnavailable,
                        HistoricalPredicate::NativeState
                    )
                )
                && attempt.action_type == "native_tool"
                && hash(&terminal.evidence_sha256)
                && attempt.result_generation.is_none()
                && attempt.result_observation_fingerprint.is_none()
                && attempt.assessed_at_ms.is_some()
                && attempt.impact.is_some()
                && matches!(
                    attempt.close_reason.as_deref(),
                    Some(
                        "terminal_native_effect_assessed"
                            | "terminal_objective_complete"
                            | "terminal_objective_requires_reconciliation"
                    )
                )
                && attempt.effect.is_some_and(|effect| {
                    matches!(
                        (terminal.status, effect),
                        (PredicateStatus::Satisfied, EffectStatus::Confirmed)
                            | (PredicateStatus::Unsatisfied, EffectStatus::NotConfirmed)
                            | (_, EffectStatus::Uncertain)
                    )
                });
        }
        self.schema_version == 1
            && self.proposal_sha256.as_deref().is_none_or(hash)
            && shape
            && match &self.after {
                // Recovery cannot reconstruct the native predicate witness. It may
                // close an interrupted attempt as uncertain after fresh independent
                // reconciliation, without fabricating a predicate observation.
                None => {
                    attempt.effect.is_none()
                        || (attempt.effect == Some(EffectStatus::Uncertain)
                            && attempt.close_reason.as_deref()
                                == Some("operational_recovery_effect_uncertain")
                            && attempt.completion_status.is_some()
                            && attempt.impact.is_some())
                }
                Some(after) => {
                    hash(&after.fingerprint)
                        && after.generation > attempt.observation_generation
                        && attempt.result_generation == Some(after.generation)
                        && attempt.result_observation_fingerprint.as_deref()
                            == Some(after.fingerprint.as_str())
                        && attempt.assessed_at_ms.is_some()
                        && attempt.effect.is_some_and(|effect| {
                            matches!(
                                (after.status, effect),
                                (PredicateStatus::Satisfied, EffectStatus::Confirmed)
                                    | (PredicateStatus::Unsatisfied, EffectStatus::NotConfirmed)
                                    | (_, EffectStatus::Uncertain)
                            )
                        })
                }
            }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oyvyo_core::observable_expectation::{ControlValue, TextValue};

    #[test]
    fn advisory_omits_values_references_identity_and_fingerprints() {
        let secret = "[private-input:v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa]";
        let identity =
            "agent-element-v1:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
        let proposal = Proposal {
            schema_version: 1,
            subject: Subject::Control { target_id: 7 },
            predicate: Predicate::ControlPropertyEquals {
                property: ControlProperty::Value,
                value: ControlValue::Text {
                    value: TextValue::ProtectedReference {
                        reference_id: secret.into(),
                    },
                },
            },
        };
        let boolean = Proposal {
            schema_version: 1,
            subject: Subject::Control { target_id: 7 },
            predicate: Predicate::ControlPropertyEquals {
                property: ControlProperty::Checked,
                value: ControlValue::Boolean { value: true },
            },
        };
        let boolean_history = History::capture(&boolean, Some(identity));
        let serialized = serde_json::to_string(&boolean_history).unwrap();
        assert!(!serialized.contains("true"));
        assert!(!serialized.contains("proposal_sha256"));
        assert!(!serialized.contains(&proposal_fingerprint(&boolean)));
        let mut opposite = boolean.clone();
        if let Predicate::ControlPropertyEquals {
            value: ControlValue::Boolean { value },
            ..
        } = &mut opposite.predicate
        {
            *value = false;
        }
        assert_eq!(
            serialized,
            serde_json::to_string(&History::capture(&opposite, Some(identity))).unwrap()
        );
        let boolean_advisory = boolean_history.advisory();
        assert!(boolean_advisory.contains("control checked equals a withheld boolean"));
        assert!(!boolean_advisory.contains("true"));
        let mut history = History::capture(&proposal, Some(identity));
        let initial = history.advisory();
        assert!(initial.contains("control value equals a withheld value"));
        assert!(initial.contains("observed result=not recorded"));
        for status in [
            PredicateStatus::Satisfied,
            PredicateStatus::Unsatisfied,
            PredicateStatus::Unobservable,
        ] {
            history.assessed(2, &"f".repeat(64), status);
            let advisory = history.advisory();
            assert!(advisory.contains("historical only"));
            assert!(advisory.contains("fresh observation and independent assessment"));
            assert!(!advisory.contains(secret));
            assert!(!advisory.contains(identity));
            assert!(!advisory.contains(&"f".repeat(64)));
            assert!(history.proposal_sha256.is_none());
        }
    }
}
