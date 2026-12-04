//! Typed effect decisions, prepared and bound by the native actor. This layer
//! does not enqueue, dispatch, authorize or advertise the unfinished capability.
#![allow(dead_code)] // Activated only after wire/runtime/history migration.
use crate::{effect_expectation, AgentTask};
use oyvyo_core::action::{
    evaluate_protected_action_permission_for_intent, ActionRisk, PermissionDecision,
};
use oyvyo_core::observable_expectation::{BoundExpectation, Host, Proposal, Rejection, Validated};
use oyvyo_core::types::{ActionEffectDependency, AgentActionCommand};
use serde::Deserialize;
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    Bounds,
    Schema,
    UnsupportedDecision,
    ActionShape,
    Cancelled,
    MissingCapability,
    PermissionDenied(&'static str),
    CounterExhausted,
    Expectation(Rejection),
}

fn permission_denial_reason_code(reason: Option<&str>) -> &'static str {
    match reason {
        Some("invalid_action_destination") => "invalid_action_destination",
        Some("unsupported_action_destination") => "unsupported_action_destination",
        Some("unsupported_action_destination_scheme") => "unsupported_action_destination_scheme",
        Some("action_destination_host_missing") => "action_destination_host_missing",
        Some("action_destination_credentials_present") => "action_destination_credentials_present",
        Some("action_destination_contains_control_characters") => {
            "action_destination_contains_control_characters"
        }
        Some("redacted_destination_is_not_authority") => "redacted_destination_is_not_authority",
        Some("private_reference_destination_is_not_authority") => {
            "private_reference_destination_is_not_authority"
        }
        Some("opaque_action_destination") => "opaque_action_destination",
        Some("private_input_purpose_unsupported") => "private_input_purpose_unsupported",
        Some("native_tool_denied") => "native_tool_denied",
        Some(_) => "configured_permission_rule_denied",
        None => "native_policy_denied",
    }
}

fn object<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(d: D) -> Result<T, D::Error> {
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
// Explicit nullable fields remain required; serde's implicit Option default
// would otherwise disagree with the strict model schema.
fn nullable<'de, D: serde::Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> Result<Option<T>, D::Error> {
    Option::deserialize(d)
}
#[derive(Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
struct Action {
    action_type: String,
    #[serde(deserialize_with = "nullable")]
    target_id: Option<u32>,
    #[serde(deserialize_with = "nullable")]
    x: Option<f64>,
    #[serde(deserialize_with = "nullable")]
    y: Option<f64>,
    #[serde(deserialize_with = "nullable")]
    value: Option<String>,
    thought: String,
    effect_dependency: ActionEffectDependency,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Envelope {
    #[serde(deserialize_with = "object")]
    action: Action,
    #[serde(deserialize_with = "nullable")]
    expectation: Option<Proposal>,
}
/// Non-effect decisions are proposals only. Existing independent completion
/// and assistance reviews remain mandatory; neither variant grants a transition.
pub enum Decision {
    Effect(Prepared),
    CompletionProposal(AgentActionCommand),
    AssistanceProposal(AgentActionCommand),
}
/// Parse the complete typed planning envelope. Null is explicit only for
/// completion/help; effects cannot turn absent/null predicates into thought.
pub fn prepare_decision(
    task: &AgentTask,
    raw: &str,
    peer_supports_typed: bool,
    cancelled: &AtomicBool,
) -> Result<Decision, Error> {
    if !peer_supports_typed {
        return Err(Error::MissingCapability);
    }
    if cancelled.load(Ordering::Acquire) {
        return Err(Error::Cancelled);
    }
    let envelope = decode(raw)?;
    if ["finish", "request_help"].contains(&envelope.action.action_type.as_str()) {
        if envelope.expectation.is_some() {
            return Err(Error::Schema);
        }
        let stamp = task.stamp();
        if stamp.before_generation == 0 || stamp.window_id.is_empty() {
            return Err(Error::Expectation(Rejection::InvalidContext));
        }
        let raw = serde_json::to_string(&envelope.action).map_err(|_| Error::Schema)?;
        let action = crate::parse_action_response(&raw)
            .map_err(|_| Error::ActionShape)?
            .action;
        if action.action_type == "finish" {
            Ok(Decision::CompletionProposal(action))
        } else {
            Ok(Decision::AssistanceProposal(action))
        }
    } else {
        let (action, expectation) = effect_command(envelope)?;
        policy(task, &action)?;
        if !native_expectation_compatible(task, &action, &expectation) {
            return Err(Error::ActionShape);
        }
        let expectation = expectation.validate(task).map_err(Error::Expectation)?;
        Ok(Decision::Effect(Prepared {
            action,
            expectation,
        }))
    }
}
/// Private fields prevent replacing the command after expectation validation.
pub struct Prepared {
    action: AgentActionCommand,
    expectation: Validated,
}
pub struct Bound {
    action: AgentActionCommand,
    expectation: crate::typed_expectation_host::PendingTypedExpectation,
    risk: ActionRisk,
    permission: PermissionDecision,
}
impl Bound {
    pub fn into_parts(
        self,
    ) -> (
        AgentActionCommand,
        crate::typed_expectation_host::PendingTypedExpectation,
        ActionRisk,
        PermissionDecision,
    ) {
        (self.action, self.expectation, self.risk, self.permission)
    }
}
fn decode(raw: &str) -> Result<Envelope, Error> {
    if raw.is_empty() || raw.len() > 16384 {
        return Err(Error::Bounds);
    }
    let mut decoder = serde_json::Deserializer::from_str(raw);
    let envelope: Envelope = object(&mut decoder).map_err(|_| Error::Schema)?;
    decoder.end().map_err(|_| Error::Schema)?;
    Ok(envelope)
}
fn command(raw: &str) -> Result<(AgentActionCommand, Proposal), Error> {
    effect_command(decode(raw)?)
}
fn effect_command(envelope: Envelope) -> Result<(AgentActionCommand, Proposal), Error> {
    let fields = envelope.action;
    if ![
        "click",
        "type",
        "select",
        "key",
        "scroll",
        "navigate",
        "back",
        "wait",
        "visual_ground",
        "native_tool",
    ]
    .contains(&fields.action_type.as_str())
    {
        // Completion and help remain separate independently assessed decisions.
        return Err(Error::UnsupportedDecision);
    }
    if fields.thought.trim().is_empty()
        || fields.thought.chars().count() > 160
        || fields
            .thought
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\r' | '\t'))
    {
        return Err(Error::ActionShape);
    }
    let thought = effect_expectation::sanitize(&fields.thought);
    if thought.chars().count() > 160 {
        return Err(Error::ActionShape);
    }
    // Re-parse through the bounded proposal contract: Deserialize alone does
    // not assert subject/predicate compatibility or version/size bounds.
    let expectation = Proposal::parse(
        &serde_json::to_vec(&envelope.expectation.ok_or(Error::Schema)?)
            .map_err(|_| Error::Schema)?,
    )
    .map_err(Error::Expectation)?;
    let mut action = AgentActionCommand {
        action_id: String::new(),
        action_type: fields.action_type,
        target_id: fields.target_id,
        x: fields.x,
        y: fields.y,
        value: fields.value,
        thought: Some(thought),
        effect_dependency: Some(fields.effect_dependency),
    };
    if action.action_type == "native_tool" {
        let tool =
            oyvyo_core::browser_tools::action_command(&action).map_err(|_| Error::ActionShape)?;
        action.value = Some(
            String::from_utf8(tool.canonical_bytes().map_err(|_| Error::ActionShape)?)
                .map_err(|_| Error::ActionShape)?,
        );
    }
    Ok((action, expectation))
}
fn native_expectation_compatible(
    task: &AgentTask,
    action: &AgentActionCommand,
    proposal: &Proposal,
) -> bool {
    use oyvyo_core::browser_tools::BrowserToolCommand;
    use oyvyo_core::observable_expectation::{NativePredicate, Predicate, Subject};
    match (&proposal.subject, &proposal.predicate) {
        (
            Subject::NativeResource { resource_id },
            Predicate::NativeState {
                state: NativePredicate::ZoomEquals { factor },
            },
        ) if resource_id == "zoom" => match oyvyo_core::browser_tools::action_command(action) {
            Ok(BrowserToolCommand::ZoomSet { factor: target }) => {
                (target - factor).abs() <= 0.00001
            }
            Ok(BrowserToolCommand::ZoomReset {}) => task
                .observation
                .as_ref()
                .and_then(|o| crate::typed_expectation_host::trusted_zoom(task, o, true))
                .is_some_and(|(_, default_factor)| (default_factor - factor).abs() <= 0.00001),
            _ => false,
        },
        (
            Subject::NativeResource { resource_id },
            Predicate::NativeState {
                state: NativePredicate::TabAbsent { tab_id },
            },
        ) if resource_id == "tabs" => {
            matches!(oyvyo_core::browser_tools::action_command(action), Ok(BrowserToolCommand::TabClose { tab_id: ref target }) if target == tab_id)
        }
        (
            Subject::NativeResource { resource_id },
            Predicate::NativeState {
                state: NativePredicate::TabActive { tab_id },
            },
        ) if resource_id == "tabs" => {
            tab_id != &task.tab_id
                && matches!(oyvyo_core::browser_tools::action_command(action), Ok(BrowserToolCommand::TabActivate { tab_id: ref target }) if target == tab_id)
        }
        _ => true,
    }
}
fn known_incompatible_control(action: &str, kind: &str) -> bool {
    let kind = kind.to_ascii_lowercase();
    let cannot_select = [
        "checkbox",
        "radio",
        "text",
        "password",
        "email",
        "search",
        "url",
        "tel",
        "number",
        "date",
        "datetime-local",
        "month",
        "week",
        "time",
        "file",
        "image",
        "submit",
        "button",
        "reset",
        "hidden",
        "range",
        "color",
    ];
    let cannot_type = [
        "checkbox",
        "radio",
        "file",
        "image",
        "submit",
        "button",
        "reset",
        "hidden",
        "range",
        "color",
        "select-one",
        "select-multiple",
    ];
    action == "select" && cannot_select.contains(&kind.as_str())
        || action == "type" && cannot_type.contains(&kind.as_str())
}
fn explicitly_editable(node: &oyvyo_core::types::DOMNodePayload) -> bool {
    let Some(description) = node.description.as_deref() else {
        return false;
    };
    let facts: Vec<_> = description.split(';').map(str::trim).collect();
    facts.contains(&"editable=true") && !facts.contains(&"readonly") && !facts.contains(&"disabled")
}
fn policy(
    task: &AgentTask,
    action: &AgentActionCommand,
) -> Result<(ActionRisk, PermissionDecision), Error> {
    task.core
        .validate_action(action)
        .map_err(|_| Error::ActionShape)?;
    // The executor's select operation only accepts HTML SELECT and text
    // input cannot target checkbox/radio/select/file controls. The acquisition
    // records native control.type, independent of an ARIA label. Reject only
    // known incompatible types; unknown types still reach the existing live
    // target/actionability guard, never an inferred permission.
    if let Some(kind) = action
        .target_id
        .and_then(|id| {
            task.core
                .current_nodes()
                .iter()
                .find(|node| node.target_id == id)
        })
        .and_then(|node| node.interaction_context.as_ref())
        .map(|context| context.control_type.as_str())
    {
        if known_incompatible_control(&action.action_type, kind) {
            return Err(Error::ActionShape);
        }
    }
    let observation = task
        .observation
        .as_ref()
        .ok_or(Error::Expectation(Rejection::InvalidContext))?;
    let (risk, permission, reason) = evaluate_protected_action_permission_for_intent(
        action,
        task.core.current_nodes(),
        &observation.url,
        &task.permission_rules,
        &task.objective,
        observation.protected_data,
        task.requests_navigation(),
    );
    if permission == PermissionDecision::Deny {
        return Err(Error::PermissionDenied(permission_denial_reason_code(
            reason.as_deref(),
        )));
    }
    Ok((risk, permission))
}
/// Capability is a native peer assertion, never a field accepted from the model.
pub fn prepare(
    task: &AgentTask,
    raw: &str,
    peer_supports_typed: bool,
    cancelled: &AtomicBool,
) -> Result<Prepared, Error> {
    match prepare_decision(task, raw, peer_supports_typed, cancelled)? {
        Decision::Effect(prepared) => Ok(prepared),
        _ => Err(Error::UnsupportedDecision),
    }
}
// Commit the sequence only after the native witness was captured. An
// interrupted capture has not published or enqueued the prospective ID.
pub(super) fn capture_and_commit(
    task: &mut AgentTask,
    bound: BoundExpectation,
    next: u64,
    cancelled: &AtomicBool,
) -> Result<crate::typed_expectation_host::PendingTypedExpectation, Error> {
    if task.action_sequence.checked_add(1) != Some(next) {
        return Err(Error::CounterExhausted);
    }
    if cancelled.load(Ordering::Acquire) {
        return Err(Error::Cancelled);
    }
    let pending = crate::typed_expectation_host::PendingTypedExpectation::capture(task, bound)
        .map_err(Error::Expectation)?;
    if cancelled.load(Ordering::Acquire) || task.cancelled.load(Ordering::Acquire) {
        return Err(Error::Cancelled);
    }
    task.action_sequence = next;
    Ok(pending)
}

impl Prepared {
    pub fn action(&self) -> &AgentActionCommand {
        &self.action
    }
    pub fn expectation_fingerprint(&self) -> String {
        crate::typed_attempt_history::proposal_fingerprint(self.expectation.proposal())
    }
    /// Consumes preparation once. Revalidates policy, acquisition and scope,
    /// then commits the native counter only after binding succeeds. Ask is
    /// returned to the caller and remains unapproved; no task is enqueued.
    pub fn bind(self, task: &mut AgentTask, cancelled: &AtomicBool) -> Result<Bound, Error> {
        if cancelled.load(Ordering::Acquire) {
            return Err(Error::Cancelled);
        }
        let (risk, permission) = policy(task, &self.action)?;
        if !native_expectation_compatible(task, &self.action, self.expectation.proposal()) {
            return Err(Error::ActionShape);
        }
        let next = task
            .action_sequence
            .checked_add(1)
            .ok_or(Error::CounterExhausted)?;
        let generation = task.stamp().before_generation;
        let expectation = self
            .expectation
            .bind(task, || {
                if cancelled.load(Ordering::Acquire) {
                    String::new()
                } else {
                    format!("action-{next}-{generation}")
                }
            })
            .map_err(Error::Expectation)?;
        let expectation = capture_and_commit(task, expectation, next, cancelled)?;
        let mut action = self.action;
        action.action_id = expectation.action_id.clone();
        Ok(Bound {
            action,
            expectation,
            risk,
            permission,
        })
    }
}

/// Generation constraints only. Host validation remains authoritative for
/// subject/property compatibility, privacy, currentness, policy and before state.
pub fn schema(nodes: &[oyvyo_core::types::DOMNodePayload]) -> serde_json::Value {
    use serde_json::{json, Value};
    fn closed(properties: Value, required: &[&str]) -> Value {
        json!({"type":"object","properties":properties,"required":required,"additionalProperties":false})
    }
    let text = json!({"anyOf":[
        closed(json!({"kind":{"const":"public"},"text":{"type":"string","maxLength":240}}),&["kind","text"]),
        closed(json!({"kind":{"const":"protected_reference"},"reference_id":{"type":"string","minLength":1,"maxLength":160,"pattern":"^(?:[A-Za-z0-9_.:-]+|\\[private-input:v1:[a-f0-9]{32}\\])$"}}),&["kind","reference_id"])]});
    let mut native = Vec::new();
    for (kind, field, shape) in [
        ("clipboard_matches", "matches", json!({"type":"boolean"})),
        ("file_delivered", "delivered", json!({"type":"boolean"})),
        (
            "zoom_equals",
            "factor",
            json!({"type":"number","minimum":0.25,"maximum":5}),
        ),
        (
            "find_matches",
            "minimum",
            json!({"type":"integer","minimum":0,"maximum":1000000}),
        ),
        (
            "active_match",
            "ordinal",
            json!({"type":"integer","minimum":0,"maximum":1000000}),
        ),
        (
            "tab_present",
            "tab_id",
            json!({"type":"string","minLength":1,"maxLength":160,"pattern":"^[A-Za-z0-9_.:-]+$"}),
        ),
        (
            "tab_active",
            "tab_id",
            json!({"type":"string","minLength":1,"maxLength":160,"pattern":"^[A-Za-z0-9_.:-]+$"}),
        ),
        (
            "tab_absent",
            "tab_id",
            json!({"type":"string","minLength":1,"maxLength":160,"pattern":"^[A-Za-z0-9_.:-]+$"}),
        ),
    ] {
        let mut properties = json!({"kind":{"const":kind}});
        properties[field] = shape;
        native.push(closed(properties, &["kind", field]));
    }
    let document = closed(json!({"kind":{"const":"document"}}), &["kind"]);
    let control = closed(
        json!({"kind":{"const":"control"},"target_id":{"type":"integer","minimum":0,"maximum":4294967295u64}}),
        &["kind", "target_id"],
    );
    let resource = closed(
        json!({"kind":{"const":"native_resource"},"resource_id":{"type":"string","minLength":1,"maxLength":160,"pattern":"^[A-Za-z0-9_.:-]+$"}}),
        &["kind", "resource_id"],
    );
    let document_predicate = json!({"anyOf":[
        closed(json!({"kind":{"const":"text_appears"},"value":text.clone()}), &["kind","value"]),
        closed(json!({"kind":{"const":"navigation_matches"},"url":{"type":"string","maxLength":2048}}), &["kind","url"])]});
    let control_predicate = json!({"anyOf":[
        closed(json!({"kind":{"const":"control_property_equals"},"property":{"type":"string","enum":["visible","enabled","expanded","checked","selected"]},"value":closed(json!({"kind":{"const":"boolean"},"value":{"type":"boolean"}}), &["kind","value"])}), &["kind","property","value"]),
        closed(json!({"kind":{"const":"control_property_equals"},"property":{"type":"string","enum":["value","text"]},"value":closed(json!({"kind":{"const":"text"},"value":text}), &["kind","value"])}), &["kind","property","value"])]});
    let native_predicate = closed(
        json!({"kind":{"const":"native_state"},"state":{"anyOf":native}}),
        &["kind", "state"],
    );
    let expectation = json!({"anyOf":[
        closed(json!({"schema_version":{"const":1},"subject":document,"predicate":document_predicate}), &["schema_version","subject","predicate"]),
        closed(json!({"schema_version":{"const":1},"subject":control,"predicate":control_predicate}), &["schema_version","subject","predicate"]),
        closed(json!({"schema_version":{"const":1},"subject":resource,"predicate":native_predicate}), &["schema_version","subject","predicate"])]});
    let mut action = crate::action_proposal_schema(nodes);
    action["properties"]["action_type"]["enum"] = json!([
        "click",
        "type",
        "select",
        "key",
        "scroll",
        "navigate",
        "back",
        "wait",
        "visual_ground",
        "native_tool"
    ]);
    action["properties"]["thought"] = json!({"type":"string","minLength":1,"maxLength":160});
    // Reuse the native planner's action-shape grammar. Its refs resolve at the
    // document root, so hoist definitions when nesting the action schema.
    let mut constrained = crate::proposal_grammar::constrain(&action);
    constrained["anyOf"]
        .as_array_mut()
        .unwrap()
        .retain(|branch| {
            let kinds = branch["properties"]["action_type"]["enum"]
                .as_array()
                .unwrap();
            !kinds
                .iter()
                .any(|kind| kind == "finish" || kind == "request_help")
                && branch["properties"]["x"]["type"] == "null"
                && branch["properties"]["y"]["type"] == "null"
        });
    // A type proposal must target a control the host explicitly observed as
    // editable. Unknown controls remain usable when that fact is present;
    // missing control metadata must not make buttons or arbitrary nodes
    // eligible for text entry.
    let branches = constrained["anyOf"].as_array_mut().unwrap();
    let mut refined = Vec::new();
    for branch in branches.drain(..) {
        if branch["properties"]["action_type"]["enum"] == json!(["type", "select"]) {
            for action_type in ["type", "select"] {
                let ids: Vec<_> = nodes
                    .iter()
                    .filter(|node| {
                        node.is_actionable
                            && (action_type != "type" || explicitly_editable(node))
                            && node.interaction_context.as_ref().is_none_or(|context| {
                                !known_incompatible_control(action_type, &context.control_type)
                            })
                    })
                    .map(|node| node.target_id)
                    .collect();
                if !ids.is_empty() {
                    let mut next = branch.clone();
                    next["properties"]["action_type"]["enum"] = json!([action_type]);
                    next["properties"]["target_id"] = json!({"type":"integer", "enum":ids});
                    refined.push(next);
                }
            }
        } else {
            refined.push(branch);
        }
    }
    *branches = refined;
    let definitions = constrained
        .as_object_mut()
        .unwrap()
        .remove("$defs")
        .unwrap();
    let mut schema = closed(
        json!({"action":constrained,"expectation":expectation}),
        &["action", "expectation"],
    );
    schema["$defs"] = definitions;
    schema
}

/// Complete planning schema. The effect-only schema remains unchanged for
/// its focused diagnostics; no fallback from one envelope to another occurs.
pub fn decision_schema(nodes: &[oyvyo_core::types::DOMNodePayload]) -> serde_json::Value {
    use serde_json::json;
    let mut effect = schema(nodes);
    let definitions = effect.as_object_mut().unwrap().remove("$defs").unwrap();
    let mut branches = vec![effect];
    for kind in ["finish", "request_help"] {
        let mut action = crate::action_proposal_schema(nodes);
        action["properties"]["action_type"] = json!({"const":kind});
        for field in ["target_id", "x", "y"] {
            action["properties"][field] = json!({"type":"null"});
        }
        action["properties"]["value"] = if kind == "finish" {
            json!({"type":"string","minLength":3})
        } else {
            json!({"type":"string","minLength":8,"maxLength":400})
        };
        action["properties"]["thought"] = if kind == "finish" {
            json!({"type":"string","minLength":1})
        } else {
            json!({"type":"string","minLength":8,"maxLength":400})
        };
        branches.push(json!({"type":"object","properties":{"action":action,"expectation":{"type":"null"}},"required":["action","expectation"],"additionalProperties":false}));
    }
    json!({"anyOf":branches,"$defs":definitions})
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};
    #[test]
    fn typed_generation_constrains_only_known_incompatible_control_operations() {
        use oyvyo_core::types::{DOMNodePayload, InteractionContext};
        let make = |id, kind: Option<&str>| DOMNodePayload {
            target_id: id,
            node_id: format!("node-{id}"),
            role: "control".into(),
            name: None,
            description: matches!(kind, Some("text" | "custom-unknown"))
                .then(|| "editable=true".into()),
            value: None,
            is_actionable: true,
            bounding_box: None,
            interaction_context: kind.map(|kind| InteractionContext {
                document_origin: None,
                active: false,
                control_type: kind.into(),
                destination: None,
                form_action: None,
                form_method: None,
                form_role: None,
                form_name: None,
                form_fields: vec![],
            }),
        };
        let mut inactive = make(6, Some("text"));
        inactive.is_actionable = false;
        let nodes = vec![
            make(1, Some("checkbox")),
            make(2, Some("select-one")),
            make(3, Some("text")),
            make(4, None),
            make(5, Some("custom-unknown")),
            inactive,
        ];
        let generated = schema(&nodes);
        let branches = generated["properties"]["action"]["anyOf"]
            .as_array()
            .unwrap();
        let target_ids = |action: &str| {
            branches
                .iter()
                .find(|branch| branch["properties"]["action_type"]["enum"] == json!([action]))
                .unwrap()["properties"]["target_id"]["enum"]
                .clone()
        };
        assert_eq!(target_ids("type"), json!([3, 5]));
        assert_eq!(target_ids("select"), json!([2, 4, 5]));
        assert!(branches
            .iter()
            .any(|branch| branch["properties"]["action_type"]["enum"] == json!(["click"])));
        let unknown = schema(&[make(4, None)]);
        assert!(!unknown["properties"]["action"]["anyOf"]
            .as_array()
            .unwrap()
            .iter()
            .any(|branch| branch["properties"]["action_type"]["enum"] == json!(["type"])));
        let blocked = schema(&[make(1, Some("checkbox"))]);
        assert!(!blocked["properties"]["action"]["anyOf"]
            .as_array()
            .unwrap()
            .iter()
            .any(|branch| [json!(["type"]), json!(["select"])]
                .contains(&branch["properties"]["action_type"]["enum"])));
        if let Some(directory) = std::env::var_os("OYVYO_TYPED_CONTROL_SCHEMA_DIR") {
            let base = json!({"action":{"action_type":"type","target_id":3,"x":null,"y":null,"value":"public","thought":"Update control","effect_dependency":"independent"},"expectation":{"schema_version":1,"subject":{"kind":"document"},"predicate":{"kind":"text_appears","value":{"kind":"public","text":"Result"}}}});
            let mut valid = vec![base.clone()];
            let mut select = base.clone();
            select["action"]["action_type"] = "select".into();
            select["action"]["target_id"] = 2.into();
            valid.push(select);
            for id in [4, 5] {
                for action in ["type", "select"] {
                    let mut row = base.clone();
                    row["action"]["action_type"] = action.into();
                    row["action"]["target_id"] = id.into();
                    valid.push(row);
                }
            }
            let mut invalid = Vec::new();
            for (id, action) in [
                (1, "type"),
                (1, "select"),
                (2, "type"),
                (3, "select"),
                (6, "type"),
                (6, "select"),
            ] {
                let mut row = base.clone();
                row["action"]["action_type"] = action.into();
                row["action"]["target_id"] = id.into();
                invalid.push(row);
            }
            let file = std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(std::path::Path::new(&directory).join("schema-fixture.json"))
                .unwrap();
            serde_json::to_writer_pretty(
                file,
                &json!({"schema":generated,"valid":valid,"invalid":invalid}),
            )
            .unwrap();
        }
    }
    #[test]
    fn type_generation_requires_explicitly_editable_current_targets() {
        use oyvyo_core::types::DOMNodePayload;
        let make = |id, description: Option<&str>| DOMNodePayload {
            target_id: id,
            node_id: format!("target-{id}"),
            role: "textbox".into(),
            name: None,
            description: description.map(str::to_owned),
            value: None,
            is_actionable: true,
            bounding_box: None,
            interaction_context: None,
        };
        let generated = schema(&[
            make(1, Some("editable=true")),
            make(2, Some("editable=true; readonly")),
            make(3, Some("editable=true; disabled")),
            make(4, None),
        ]);
        let type_targets = generated["properties"]["action"]["anyOf"]
            .as_array()
            .unwrap()
            .iter()
            .find(|branch| branch["properties"]["action_type"]["enum"] == json!(["type"]))
            .unwrap()["properties"]["target_id"]["enum"]
            .clone();
        assert_eq!(type_targets, json!([1]));
    }
    #[test]
    fn typed_generation_schema_matches_parser_examples_and_can_emit_review_fixture() {
        let node=serde_json::from_value::<oyvyo_core::types::DOMNodePayload>(json!({"target_id":7,"node_id":"fixture","role":"button","name":null,"description":null,"value":null,"is_actionable":true,"bounding_box":null})).unwrap();
        let schema = schema(&[node]);
        let base = json!({"action":{"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":"Click control","effect_dependency":"independent"},"expectation":{"schema_version":1,"subject":{"kind":"document"},"predicate":{"kind":"text_appears","value":{"kind":"public","text":"New public result"}}}});
        let mut valid = vec![base.clone()];
        let mut navigation = base.clone();
        navigation["expectation"]["predicate"] =
            json!({"kind":"navigation_matches","url":"https://public.test/results"});
        valid.push(navigation);
        for property in [
            "visible", "enabled", "expanded", "checked", "selected", "value", "text",
        ] {
            let mut row = base.clone();
            row["expectation"]["subject"] = json!({"kind":"control","target_id":7});
            let value = if ["value", "text"].contains(&property) {
                json!({"kind":"text","value":{"kind":"public","text":""}})
            } else {
                json!({"kind":"boolean","value":false})
            };
            row["expectation"]["predicate"] =
                json!({"kind":"control_property_equals","property":property,"value":value});
            valid.push(row);
        }
        for state in [
            json!({"kind":"clipboard_matches","matches":true}),
            json!({"kind":"file_delivered","delivered":true}),
            json!({"kind":"zoom_equals","factor":2}),
            json!({"kind":"find_matches","minimum":1}),
            json!({"kind":"active_match","ordinal":1}),
            json!({"kind":"tab_present","tab_id":"tab"}),
            json!({"kind":"tab_active","tab_id":"tab"}),
            json!({"kind":"tab_absent","tab_id":"tab"}),
        ] {
            let mut row = base.clone();
            row["expectation"]["subject"] =
                json!({"kind":"native_resource","resource_id":"resource"});
            row["expectation"]["predicate"] = json!({"kind":"native_state","state":state});
            valid.push(row);
        }
        let mut private_handle = base.clone();
        private_handle["expectation"]["predicate"]["value"] = json!({"kind":"protected_reference","reference_id":format!("[private-input:v1:{}]","a".repeat(32))});
        valid.push(private_handle.clone());
        let mut invalid = Vec::new();
        private_handle["expectation"]["predicate"]["value"]["reference_id"] =
            json!(format!("[private-input:v1:{}]", "A".repeat(32)));
        invalid.push(private_handle);
        for field in ["action", "expectation"] {
            let mut row = base.clone();
            row.as_object_mut().unwrap().remove(field);
            invalid.push(row);
        }
        for field in [
            "target_id",
            "x",
            "y",
            "value",
            "thought",
            "effect_dependency",
        ] {
            let mut row = base.clone();
            row["action"].as_object_mut().unwrap().remove(field);
            invalid.push(row);
        }
        for location in ["", "action", "expectation"] {
            let mut row = base.clone();
            if location.is_empty() {
                row["action_id"] = json!("forged")
            } else {
                row[location]["action_id"] = json!("forged")
            };
            invalid.push(row);
        }
        let mut version = base.clone();
        version["expectation"]["schema_version"] = json!(2);
        invalid.push(version);
        let mut literal = base.clone();
        literal["expectation"] = json!("Click control");
        invalid.push(literal);
        invalid.push(json!([base["action"], base["expectation"]]));
        let mut mismatch = base.clone();
        mismatch["expectation"]["subject"] = json!({"kind":"control","target_id":7});
        invalid.push(mismatch);
        let mut mismatch = base.clone();
        mismatch["expectation"]["subject"] = json!({"kind":"control","target_id":7});
        mismatch["expectation"]["predicate"] = json!({"kind":"control_property_equals","property":"checked","value":{"kind":"text","value":{"kind":"public","text":"true"}}});
        invalid.push(mismatch);
        let mut invented_coordinates = base.clone();
        invented_coordinates["action"]["x"] = json!(100);
        invented_coordinates["action"]["y"] = json!(100);
        // Parsing retains coordinate support for other grounded execution paths;
        // this DOM-only generation schema must not propose unauthenticated pixels.
        assert!(command(&invented_coordinates.to_string()).is_ok());
        let generation_invalid = vec![invented_coordinates];
        for row in &valid {
            assert!(
                command(&row.to_string()).is_ok(),
                "valid closed contract shape"
            );
        }
        for row in &invalid {
            assert!(
                command(&row.to_string()).is_err(),
                "invalid closed contract shape"
            );
        }
        assert_eq!(valid.len(), 18);
        assert_eq!(invalid.len(), 17);
        if let Some(directory) = std::env::var_os("OYVYO_TYPED_ACTION_REVIEW_DIR") {
            let path = std::path::Path::new(&directory).join("schema-fixture.json");
            assert!(!path.exists());
            let mut file = std::fs::OpenOptions::new()
                .write(true)
                .create_new(true)
                .open(path)
                .unwrap();
            let value: Value = json!({"schema":schema,"valid":valid,"invalid":invalid,"generation_invalid":generation_invalid,"scope":"shape-only; no Host, policy, model, dispatch or effect acceptance"});
            serde_json::to_writer_pretty(&mut file, &value).unwrap();
        }
    }

    #[test]
    fn permission_denial_diagnostics_use_closed_codes() {
        assert_eq!(
            permission_denial_reason_code(Some("unsupported_action_destination")),
            "unsupported_action_destination"
        );
        assert_eq!(
            permission_denial_reason_code(Some("unsupported_action_destination_scheme")),
            "unsupported_action_destination_scheme"
        );
        assert_eq!(
            permission_denial_reason_code(Some("action_destination_credentials_present")),
            "action_destination_credentials_present"
        );
        assert_eq!(
            permission_denial_reason_code(Some("private user rule text")),
            "configured_permission_rule_denied"
        );
        assert_eq!(permission_denial_reason_code(None), "native_policy_denied");
    }
}
