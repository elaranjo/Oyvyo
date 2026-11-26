//! Model assessments of an already recorded terminal native witness; no page evidence.
use crate::{
    browser_tools::BrowserToolScope,
    types::{
        EffectStatus, NextRequirementKind, TaskCompletionStatus, TaskImpact, TaskNextRequirement,
    },
};
use serde::{Deserialize, Serialize};
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TerminalAssessor {
    LocalReasoning,
    ExternalReasoning,
    RuntimeInvalidation,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TerminalUncertainty {
    CausalAttribution,
    IncompleteNativeEvidence,
    AssessmentUnavailable,
}
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum TerminalWindowDecision {
    Effect {
        assessor: TerminalAssessor,
        effect: EffectStatus,
        impact: TaskImpact,
        #[serde(deserialize_with = "required_nullable")]
        uncertainty: Option<TerminalUncertainty>,
    },
    Goal {
        assessor: TerminalAssessor,
        status: TaskCompletionStatus,
        #[serde(deserialize_with = "required_nullable")]
        next_requirement: Option<TaskNextRequirement>,
    },
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TerminalWindowAssessment {
    pub schema_version: u8,
    pub before: BrowserToolScope,
    pub action_id: String,
    pub command_sha256: String,
    pub evidence_sha256: String,
    pub closed: bool,
    pub decision: TerminalWindowDecision,
}
fn required_nullable<'de, D, T>(decoder: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(decoder)
}
impl TerminalWindowAssessment {
    pub fn validate(&self) -> Result<(), &'static str> {
        self.before.validate()?;
        let hash = |v: &str| {
            v.len() == 64
                && v.bytes()
                    .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        };
        if self.schema_version != 1
            || self.action_id.trim().is_empty()
            || self.action_id.len() > 128
            || self.action_id.chars().any(char::is_control)
            || !hash(&self.command_sha256)
            || !hash(&self.evidence_sha256)
        {
            return Err("invalid_terminal_assessment");
        }
        match &self.decision {
            TerminalWindowDecision::Effect {
                assessor,
                effect,
                impact,
                uncertainty,
            } => {
                if (*effect == EffectStatus::Uncertain) != uncertainty.is_some()
                    || (*effect == EffectStatus::Confirmed && !self.closed)
                    || (*assessor == TerminalAssessor::RuntimeInvalidation
                        && (*effect != EffectStatus::Uncertain || *impact != TaskImpact::Uncertain))
                {
                    return Err("invalid_terminal_effect");
                }
            }
            TerminalWindowDecision::Goal {
                assessor,
                status,
                next_requirement,
            } => {
                if (*assessor == TerminalAssessor::RuntimeInvalidation
                    && *status != TaskCompletionStatus::Uncertain)
                    || (*status == TaskCompletionStatus::Complete
                        && (!self.closed || next_requirement.is_some()))
                    || (*status == TaskCompletionStatus::Pending && next_requirement.is_none())
                {
                    return Err("invalid_terminal_goal");
                }
                if let Some(next) = next_requirement {
                    next.validate()?;
                    if next.read.is_some() {
                        return Err("terminal context cannot read a retired page reference");
                    }
                    if *status == TaskCompletionStatus::Uncertain
                        && next.kind != NextRequirementKind::Observation
                    {
                        return Err("invalid_terminal_goal");
                    }
                }
            }
        }
        Ok(())
    }
    pub fn canonical_bytes(&self) -> Result<Vec<u8>, &'static str> {
        self.validate()?;
        fn ordered(value: serde_json::Value) -> serde_json::Value {
            match value {
                serde_json::Value::Object(object) => {
                    let sorted: std::collections::BTreeMap<_, _> = object
                        .into_iter()
                        .map(|(key, v)| (key, ordered(v)))
                        .collect();
                    serde_json::Value::Object(sorted.into_iter().collect())
                }
                serde_json::Value::Array(items) => {
                    serde_json::Value::Array(items.into_iter().map(ordered).collect())
                }
                value => value,
            }
        }
        serde_json::to_vec(&ordered(
            serde_json::to_value(self).map_err(|_| "invalid_terminal_assessment")?,
        ))
        .map_err(|_| "invalid_terminal_assessment")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn vectors() -> serde_json::Value {
        serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/terminal_window_assessment.v1.json"
        ))
        .unwrap()
    }
    #[test]
    fn shared_terminal_assessments_are_canonical_and_never_page_assessments() {
        for vector in vectors()["valid"].as_array().unwrap() {
            let a: TerminalWindowAssessment =
                serde_json::from_value(vector["packet"].clone()).unwrap();
            assert!(a.validate().is_ok());
            assert_eq!(
                String::from_utf8(a.canonical_bytes().unwrap()).unwrap(),
                vector["canonical"].as_str().unwrap()
            );
            assert!(serde_json::from_value::<crate::types::EffectAssessment>(
                vector["packet"].clone()
            )
            .is_err());
        }
    }
    #[test]
    fn absent_closure_untrusted_assessor_and_missing_next_delivery_cannot_complete() {
        let mut a: TerminalWindowAssessment =
            serde_json::from_value(vectors()["valid"][0]["packet"].clone()).unwrap();
        a.closed = false;
        assert!(a.validate().is_err());
        for index in [0, 2, 3] {
            let mut raw = vectors()["valid"][index]["packet"].clone();
            raw["decision"]["assessor"] = "runtime_invalidation".into();
            let a: TerminalWindowAssessment = serde_json::from_value(raw).unwrap();
            assert!(a.validate().is_err());
        }
        let mut raw = vectors()["valid"][3]["packet"].clone();
        raw["decision"]["next_requirement"] = serde_json::Value::Null;
        assert!(serde_json::from_value::<TerminalWindowAssessment>(raw)
            .unwrap()
            .validate()
            .is_err());
        for (index, field) in [(0, "uncertainty"), (2, "next_requirement")] {
            let mut raw = vectors()["valid"][index]["packet"].clone();
            raw["decision"].as_object_mut().unwrap().remove(field);
            assert!(serde_json::from_value::<TerminalWindowAssessment>(raw).is_err());
        }
        let mut raw = vectors()["valid"][2]["packet"].clone();
        raw["page_text"] = "secret".into();
        assert!(serde_json::from_value::<TerminalWindowAssessment>(raw).is_err());
    }
}
