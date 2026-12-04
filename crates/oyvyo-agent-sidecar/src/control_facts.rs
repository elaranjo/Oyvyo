//! Read-only typed facts, bound to the host acquisition window. No execution
//! targets or authority are created by this supplementary observation.
use crate::observation_window::ObservationWindowEvidence;
use oyvyo_core::types::DOMNodePayload;
use serde::{Deserialize, Serialize};
fn object_fields<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> Result<T, D::Error> {
    struct Object<T>(std::marker::PhantomData<T>);
    impl<'de, T: Deserialize<'de>> serde::de::Visitor<'de> for Object<T> {
        type Value = T;
        fn expecting(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
            f.write_str("a closed object")
        }
        fn visit_map<M: serde::de::MapAccess<'de>>(self, map: M) -> Result<T, M::Error> {
            T::deserialize(serde::de::value::MapAccessDeserializer::new(map))
        }
    }
    d.deserialize_map(Object(std::marker::PhantomData))
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ValueStatus {
    Complete,
    Empty,
    Partial,
    Unavailable,
    Protected,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum TextStatus {
    Complete,
    Partial,
    Unavailable,
    Protected,
}
fn present_bool<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<bool>, D::Error> {
    bool::deserialize(d).map(Some)
}
fn present_text<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Option<String>, D::Error> {
    String::deserialize(d).map(Some)
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ControlFact {
    pub target_id: u32,
    pub node_id: String,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present_bool"
    )]
    pub visible: Option<bool>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present_bool"
    )]
    pub enabled: Option<bool>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present_bool"
    )]
    pub expanded: Option<bool>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present_bool"
    )]
    pub checked: Option<bool>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present_bool"
    )]
    pub selected: Option<bool>,
    pub value_status: ValueStatus,
    pub text_status: TextStatus,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present_text"
    )]
    pub text: Option<String>,
}
#[derive(Clone, Debug, Serialize)]
pub struct ControlFacts {
    pub schema_version: u8,
    pub document_id: String,
    pub capture_epoch: u64,
    pub controls: Vec<ControlFact>,
}
fn control_objects<'de, D: serde::Deserializer<'de>>(d: D) -> Result<Vec<ControlFact>, D::Error> {
    struct ObjectFact(ControlFact);
    impl<'de> Deserialize<'de> for ObjectFact {
        fn deserialize<D2: serde::Deserializer<'de>>(d: D2) -> Result<Self, D2::Error> {
            object_fields(d).map(Self)
        }
    }
    Vec::<ObjectFact>::deserialize(d).map(|facts| facts.into_iter().map(|f| f.0).collect())
}
impl<'de> Deserialize<'de> for ControlFacts {
    fn deserialize<D: serde::Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields)]
        struct Fields {
            schema_version: u8,
            document_id: String,
            capture_epoch: u64,
            #[serde(deserialize_with = "control_objects")]
            controls: Vec<ControlFact>,
        }
        let fields: Fields = object_fields(d)?;
        Ok(Self {
            schema_version: fields.schema_version,
            document_id: fields.document_id,
            capture_epoch: fields.capture_epoch,
            controls: fields.controls,
        })
    }
}
impl ControlFacts {
    pub fn validate(&self, window: Option<&ObservationWindowEvidence>) -> Result<(), &'static str> {
        let invalid = "invalid typed control observation facts";
        let Some(window) = window else {
            return Err(invalid);
        };
        if self.schema_version != 1
            || window.status != "consistent"
            || self.document_id != window.document_id
            || self.capture_epoch != window.capture_epoch
            || self.capture_epoch > 9_007_199_254_740_991
            || self.document_id.len() != 32
            || !self
                .document_id
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
            || self.controls.len() > 120
            || serde_json::to_vec(self).map_or(true, |v| v.len() > 49152)
        {
            return Err(invalid);
        }
        let mut ids = std::collections::HashSet::new();
        let mut identities = std::collections::HashSet::new();
        for fact in &self.controls {
            if !ids.insert(fact.target_id)
                || !identities.insert(&fact.node_id)
                || crate::target_identity::parse(&fact.node_id)
                    .ok()
                    .flatten()
                    .is_none_or(|(document, _)| document != self.document_id)
            {
                return Err(invalid);
            }
            match (&fact.text_status, &fact.text) {
                (TextStatus::Complete, Some(text))
                    if text.encode_utf16().count() <= 80
                        && !text.to_ascii_lowercase().contains("[redacted]")
                        && !text.to_ascii_lowercase().contains("%5bredacted%5d")
                        && !text.to_ascii_lowercase().contains("[private-input:") => {}
                (TextStatus::Complete, _) => return Err(invalid),
                (_, Some(_)) => return Err(invalid),
                _ => {}
            }
        }
        Ok(())
    }
    pub fn validate_nodes(&self, nodes: &[DOMNodePayload]) -> Result<(), &'static str> {
        for fact in &self.controls {
            let mut matches = nodes.iter().filter(|node| node.target_id == fact.target_id);
            if let Some(node) = matches.next() {
                if node.node_id != fact.node_id || matches.next().is_some() {
                    return Err("typed control identity differs from action target");
                }
            }
        }
        Ok(())
    }
    pub fn protected(&self) -> bool {
        self.controls.iter().any(|c| {
            c.value_status == ValueStatus::Protected || c.text_status == TextStatus::Protected
        })
    }
}

pub fn present_facts<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<ControlFacts>, D::Error> {
    ControlFacts::deserialize(d).map(Some)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn matches_the_shared_typescript_closed_vectors() {
        let corpus: serde_json::Value = serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/typed_control_facts.v1.json"
        ))
        .unwrap();
        for row in corpus["cases"].as_array().unwrap() {
            let window =
                serde_json::from_value::<ObservationWindowEvidence>(row["window"].clone()).ok();
            let facts = serde_json::from_value::<ControlFacts>(row["facts"].clone());
            let nodes: Vec<_> = row["nodes"]
                .as_array()
                .unwrap()
                .iter()
                .map(|n| DOMNodePayload {
                    target_id: n["targetId"].as_u64().unwrap() as u32,
                    node_id: n["nodeId"].as_str().unwrap().into(),
                    role: "button".into(),
                    name: None,
                    description: None,
                    value: None,
                    is_actionable: true,
                    interaction_context: None,
                    bounding_box: None,
                })
                .collect();
            let valid = facts.is_ok_and(|f| {
                f.validate(window.as_ref())
                    .and_then(|_| f.validate_nodes(&nodes))
                    .is_ok()
            });
            assert_eq!(valid, row["valid"].as_bool().unwrap(), "{}", row["name"]);
        }
    }
}
