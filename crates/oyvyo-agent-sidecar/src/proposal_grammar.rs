//! Local generation constraints, never action authority. Keep the provider-facing
//! schema intact; the queue/parser/current observation still validate every output.
use serde_json::{json, Value};

fn shape(
    flat: &Value,
    actions: &[&str],
    target: Value,
    coordinates: bool,
    value_min: Option<usize>,
    thought_min: usize,
) -> Value {
    let mut branch = flat.clone();
    let properties = branch["properties"]
        .as_object_mut()
        .expect("internal action schema");
    properties.insert(
        "action_type".into(),
        json!({"type":"string","enum":actions}),
    );
    properties.insert("target_id".into(), target);
    for coordinate in ["x", "y"] {
        properties.insert(
            coordinate.into(),
            if coordinates {
                json!({"type":"number","minimum":0})
            } else {
                json!({"type":"null"})
            },
        );
    }
    if let Some(minimum) = value_min {
        properties.insert("value".into(), json!({"type":"string","minLength":minimum}));
    }
    properties.insert(
        "thought".into(),
        json!({"type":"string","minLength":thought_min}),
    );
    branch
}

/// Top-level union avoids mixing properties/anyOf at the same schema node.
/// Flat local refs avoid copying all current IDs into every branch.
pub fn constrain(flat: &Value) -> Value {
    let optional = flat["properties"]["target_id"].clone();
    let ids = optional["enum"]
        .as_array()
        .expect("internal target enumeration")
        .iter()
        .filter(|id| !id.is_null())
        .cloned()
        .collect::<Vec<_>>();
    let optional_ref = json!({"$ref":"#/$defs/optional_target"});
    let mut definitions = json!({"optional_target":optional});
    let mut branches = Vec::new();
    if !ids.is_empty() {
        definitions["current_target"] = json!({"type":"integer","enum":ids});
        branches.push(shape(
            flat,
            &["click"],
            json!({"$ref":"#/$defs/current_target"}),
            false,
            None,
            1,
        ));
        for coordinates in [false, true] {
            branches.push(shape(
                flat,
                &["type", "select"],
                json!({"$ref":"#/$defs/current_target"}),
                coordinates,
                Some(1),
                1,
            ));
        }
    }
    // The click executor consumes paired coordinates. Text/select executors
    // consume DOM IDs instead; coordinates must not become a focus fallback.
    branches.push(shape(flat, &["click"], optional_ref.clone(), true, None, 1));
    for (actions, value_min) in [
        (&["key", "navigate", "visual_ground"][..], Some(1)),
        (&["scroll", "back", "wait"][..], None),
    ] {
        for coordinates in [false, true] {
            branches.push(shape(
                flat,
                actions,
                optional_ref.clone(),
                coordinates,
                value_min,
                1,
            ));
        }
    }
    branches.push(shape(
        flat,
        &["finish"],
        json!({"type":"null"}),
        false,
        Some(3),
        1,
    ));
    let mut assistance = shape(
        flat,
        &["request_help"],
        json!({"type":"null"}),
        false,
        Some(8),
        8,
    );
    assistance["properties"]["value"]["maxLength"] = 400.into();
    assistance["properties"]["thought"]["maxLength"] = 400.into();
    branches.push(assistance);
    if flat["properties"]["action_type"]["enum"]
        .as_array()
        .expect("internal actions")
        .iter()
        .any(|action| action == "native_tool")
    {
        branches.push(shape(
            flat,
            &["native_tool"],
            json!({"type":"null"}),
            false,
            Some(1),
            1,
        ));
    }
    json!({"type":"object","anyOf":branches,"$defs":definitions})
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{action_proposal_schema, DOMNodePayload};
    fn node(id: u32) -> DOMNodePayload {
        DOMNodePayload {
            target_id: id,
            node_id: format!("n-{id}"),
            role: "button".into(),
            name: Some("Public".into()),
            description: None,
            value: None,
            is_actionable: true,
            interaction_context: None,
            bounding_box: None,
        }
    }
    #[test]
    fn schema_keeps_provider_contract_unchanged_and_current_ids_in_flat_local_defs() {
        for count in [0, 1, 120, 256] {
            let flat = action_proposal_schema(&(1..=count).map(node).collect::<Vec<_>>());
            let before = flat.clone();
            let local = constrain(&flat);
            assert_eq!(flat, before);
            assert!(local.get("properties").is_none());
            assert_eq!(
                local["$defs"]["optional_target"],
                flat["properties"]["target_id"]
            );
            assert!(serde_json::to_vec(&local).unwrap().len() < 16 * 1024);
            if count == 0 {
                assert!(local["$defs"].get("current_target").is_none());
            } else {
                assert_eq!(
                    local["$defs"]["current_target"]["enum"]
                        .as_array()
                        .unwrap()
                        .len(),
                    count as usize
                );
            }
            for branch in local["anyOf"].as_array().unwrap() {
                assert_eq!(branch["additionalProperties"], false);
                assert_eq!(branch["required"], flat["required"]);
            }
        }
    }
    #[test]
    fn native_shape_is_only_added_for_a_negotiated_available_tool() {
        let mut flat = action_proposal_schema(&[node(7)]);
        let has_native =
            |schema: &Value| {
                schema["anyOf"].as_array().unwrap().iter().any(|branch| {
                    branch["properties"]["action_type"]["enum"] == json!(["native_tool"])
                })
            };
        assert!(!has_native(&constrain(&flat)));
        flat["properties"]["action_type"]["enum"]
            .as_array_mut()
            .unwrap()
            .push("native_tool".into());
        assert!(has_native(&constrain(&flat)));
    }
    #[test]
    fn export_public_grammar_for_independent_validator_when_requested() {
        let Ok(output) = std::env::var("OYVYO_ACTION_SHAPES_EXPORT") else {
            return;
        };
        let path = std::path::Path::new(&output);
        assert!(!path.exists(), "fresh public export path required");
        let none = action_proposal_schema(&[]);
        let target = action_proposal_schema(&[node(7)]);
        let mut native = target.clone();
        native["properties"]["action_type"]["enum"]
            .as_array_mut()
            .unwrap()
            .push("native_tool".into());
        std::fs::write(path,serde_json::to_vec_pretty(&json!({"noTargets":constrain(&none),"target7":constrain(&target),"native":constrain(&native)})).unwrap()).unwrap();
    }
}
