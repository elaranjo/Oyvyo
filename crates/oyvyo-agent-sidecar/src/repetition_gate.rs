//! In-memory repetition history is separate from the short explanatory ledger.
//! Only typed evidence changes can distinguish retries; a new thought cannot.
use oyvyo_core::types::{AgentActionCommand, DOMNodePayload, TaskNextRequirement};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};

const MAX_ENTRIES: usize = 4096;
fn canonical(value: &Value) -> Value {
    match value {
        Value::Object(fields) => {
            let mut keys: Vec<_> = fields.keys().collect();
            keys.sort();
            Value::Object(
                keys.into_iter()
                    .map(|key| (key.clone(), canonical(&fields[key])))
                    .collect(),
            )
        }
        Value::Array(items) => Value::Array(items.iter().map(canonical).collect()),
        _ => value.clone(),
    }
}
fn digest(value: &Value) -> String {
    format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(&canonical(value)).expect("typed evidence serializes"))
    )
}
fn ordered(values: impl Iterator<Item = Value>) -> Vec<Value> {
    let mut values: Vec<_> = values.map(|value| canonical(&value)).collect();
    values.sort_by_cached_key(Value::to_string);
    values
}
fn target(node: &DOMNodePayload) -> Value {
    // Collection-local IDs and enumeration order are not a new target/state.
    json!({"private_identity":crate::target_identity::parse(&node.node_id).ok().flatten().map(|_| &node.node_id),"role":node.role,"name":node.name,"description":node.description,"value":node.value,
        "actionable":node.is_actionable,"context":node.interaction_context,
        "rect":node.bounding_box.as_ref().map(|r| [r.x,r.y,r.width,r.height].map(|n| (n / 2.0).round()))})
}
fn structure(value: &crate::page_structure::PageStructureEvidence) -> Value {
    let fragments = |items: &[crate::page_structure::StructureFragment]| {
        ordered(items.iter().map(|item|
        json!({"kind":item.kind,"text":item.text,"states":item.states,
            "rect":item.rect.as_ref().map(|r| [r.x,r.y,r.width,r.height].map(|n| (n / 2.0).round()))})))
    };
    json!({"status":value.status,"limitations":value.limitations,"regions":fragments(&value.regions),
        "blocks":fragments(&value.blocks),"controls":fragments(&value.controls),"ax":fragments(&value.accessibility)})
}
pub fn material_state(observation: &super::AgentObservation, nodes: &[DOMNodePayload]) -> String {
    material_state_for_contract(observation, nodes, false)
}
pub fn typed_material_state(
    observation: &super::AgentObservation,
    nodes: &[DOMNodePayload],
) -> String {
    material_state_for_contract(observation, nodes, true)
}
fn material_state_for_contract(
    observation: &super::AgentObservation,
    nodes: &[DOMNodePayload],
    typed: bool,
) -> String {
    let content = observation.content.as_ref();
    let mut value = json!({"url":observation.url,"title":observation.title,"text":observation.page_text,
        "fields":ordered(observation.fields.iter().cloned()),"nodes":ordered(nodes.iter().map(target)),
        "document":content.map(|c| &c.document_sha256),
        "roots":content.and_then(|c| c.window.as_ref()).map(|w| (&w.document_id,&w.document_graph_sha256)),
        "structure":content.and_then(|c| c.structure.as_ref()).map(structure),
        "native_tool":observation.native_tool.as_ref().map(|native| native.material_state())});
    if typed {
        let facts = content
            .and_then(|c| {
                c.control_facts.as_ref().filter(|facts| {
                    facts.validate(c.window.as_ref()).is_ok() && facts.validate_nodes(nodes).is_ok()
                })
            })
            .map(|facts| {
                ordered(facts.controls.iter().map(|fact| json!({
                "identity":fact.node_id,"visible":fact.visible,"enabled":fact.enabled,
                "expanded":fact.expanded,"checked":fact.checked,"selected":fact.selected,
                "value_status":fact.value_status,"text_status":fact.text_status,"text":fact.text
            })))
            });
        value["control_facts"] = json!(facts);
    }
    digest(&value)
}

fn semantic_target(node: &DOMNodePayload) -> Value {
    let normalized_name = node.name.as_ref().map(|name| {
        name.split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .to_lowercase()
    });
    json!({"role":node.role.trim().to_lowercase(),"name":normalized_name,
        "context":node.interaction_context.as_ref().map(|context|json!({"document_origin":context.document_origin,
            "control_type":context.control_type,"destination":context.destination,"form_action":context.form_action,
            "form_method":context.form_method,"form_role":context.form_role,"form_name":context.form_name})),
        "rect":node.bounding_box.as_ref().map(|r|[r.x,r.y,r.width,r.height].map(|n|(n/2.0).round()))})
}
pub fn action_key(action: &AgentActionCommand, nodes: &[DOMNodePayload]) -> String {
    action_signature(
        action,
        json!(action.target_id.map(|id| nodes
            .iter()
            .find(|node| node.target_id == id)
            .map(semantic_target)
            .unwrap_or_else(|| json!({"unresolved":id})))),
    )
}
pub fn observed_action_key(
    action: &AgentActionCommand,
    nodes: &[DOMNodePayload],
    offset_y: Option<u32>,
) -> String {
    let key = action_key(action, nodes);
    match (action.action_type.as_str(), offset_y) {
        ("scroll", Some(offset)) => digest(&json!([key, offset])),
        _ => key,
    }
}

pub fn stable_action_key(action: &AgentActionCommand, nodes: &[DOMNodePayload]) -> Option<String> {
    let node = nodes
        .iter()
        .find(|node| Some(node.target_id) == action.target_id)?;
    crate::target_identity::parse(&node.node_id)
        .ok()
        .flatten()?;
    Some(action_signature(
        action,
        json!({"private_dom_identity":node.node_id}),
    ))
}
fn action_signature(action: &AgentActionCommand, target: Value) -> String {
    let value = if action.action_type == "native_tool" {
        oyvyo_core::browser_tools::action_command(action)
            .ok()
            .and_then(|command| serde_json::to_value(command).ok())
            .unwrap_or_else(|| json!(action.value))
    } else if action.action_type == "key" {
        oyvyo_core::action_destination::parse_key(action.value.as_deref().unwrap_or_default())
            .ok()
            .map(|key| json!({"key":key.key,"modifiers":key.modifiers}))
            .unwrap_or_else(|| json!(action.value))
    } else if action.action_type == "navigate" {
        reqwest::Url::parse(action.value.as_deref().unwrap_or_default())
            .ok()
            .map(|url| json!(url.to_string()))
            .unwrap_or_else(|| json!(action.value))
    } else {
        json!(action.value)
    };
    let target_resolves_point = action.target_id.is_some()
        && ["click", "type", "select"].contains(&action.action_type.as_str());
    digest(&json!({"type":action.action_type,"target":target,
        "x":if target_resolves_point {None}else{action.x},"y":if target_resolves_point {None}else{action.y},"value":value}))
}
#[derive(Clone)]
struct Entry {
    visual_witness: Option<VisualWitness>,
    action_id: String,
    revision: u64,
    state: String,
    legacy_state: Option<String>,
    unknown_typed_legacy: bool,
    expectation_recovered: bool,
    action: String,
    stable_action: Option<String>,
    expectation: String,
    requirement: String,
    visual_pixels_sha256: Option<String>,
    context: Option<crate::retry_justification::EvidenceContext>,
}
#[derive(Clone)]
pub struct VisualWitness {
    pub generation: u64,
    pub fingerprint: String,
    pub policy_revision: String,
    pub capability_proof_id: String,
    pub file_sha256: String,
    pub pixels_sha256: String,
}
#[derive(Default)]
pub struct RepetitionGate {
    entries: Vec<Entry>,
}

/// Historical comparison keys only. Live DOM/retry context and visual policy
/// witnesses are never reconstructed from a journal.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RecoveryEntry {
    action_id: String,
    revision: u64,
    state: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    legacy_state: Option<String>,
    action: String,
    stable_action: Option<String>,
    expectation: String,
    requirement: String,
    visual_pixels_sha256: Option<String>,
}
impl RecoveryEntry {
    pub fn validate_all(
        entries: &[Self],
        revision: u64,
        sequence: u64,
    ) -> Result<(), &'static str> {
        let hash = |s: &str| {
            s.len() == 64
                && s.bytes()
                    .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
        };
        let mut ids = std::collections::HashSet::new();
        if entries.len() > MAX_ENTRIES || entries.len() as u64 > sequence {
            return Err("invalid recovered repetition capacity");
        }
        for entry in entries {
            if entry.action_id.is_empty()
                || entry.action_id.len() > 128
                || !entry
                    .action_id
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
                || !ids.insert(&entry.action_id)
                || entry.revision == 0
                || entry.revision > revision
                || ![
                    &entry.state,
                    &entry.action,
                    &entry.expectation,
                    &entry.requirement,
                ]
                .iter()
                .all(|s| hash(s))
                || entry.legacy_state.as_deref().is_some_and(|s| !hash(s))
                || entry.stable_action.as_deref().is_some_and(|s| !hash(s))
                || entry
                    .visual_pixels_sha256
                    .as_deref()
                    .is_some_and(|s| !hash(s))
            {
                return Err("invalid recovered repetition entry");
            }
        }
        Ok(())
    }
}
pub struct RepeatedAttempt {
    pub action_id: String,
    pub expectation_changed: bool,
    pub expectation_comparable: bool,
    pub requirement_changed: bool,
}
pub struct PriorAttempt {
    pub action_id: String,
    pub context: Option<crate::retry_justification::EvidenceContext>,
}
impl RepetitionGate {
    pub fn retire_unapproved_proposal(&mut self, id: &str) {
        self.entries.retain(|entry| entry.action_id != id);
    }

    pub fn recovery_entries(&self) -> Vec<RecoveryEntry> {
        self.entries
            .iter()
            .map(|entry| RecoveryEntry {
                action_id: entry.action_id.clone(),
                revision: entry.revision,
                state: entry.state.clone(),
                legacy_state: entry.legacy_state.clone(),
                action: entry.action.clone(),
                stable_action: entry.stable_action.clone(),
                // Predicate fingerprints may expose small-domain values.
                // No expectation identity is persisted across a restart.
                expectation: digest(&json!(null)),
                requirement: entry.requirement.clone(),
                visual_pixels_sha256: entry.visual_pixels_sha256.clone(),
            })
            .collect()
    }
    pub fn from_recovery_entries(
        entries: &[RecoveryEntry],
        revision: u64,
        sequence: u64,
    ) -> Result<Self, &'static str> {
        RecoveryEntry::validate_all(entries, revision, sequence)?;
        Ok(Self {
            entries: entries
                .iter()
                .map(|entry| Entry {
                    visual_witness: None,
                    context: None,
                    action_id: entry.action_id.clone(),
                    revision: entry.revision,
                    state: entry.state.clone(),
                    legacy_state: entry.legacy_state.clone(),
                    unknown_typed_legacy: false,
                    expectation_recovered: true,
                    action: entry.action.clone(),
                    stable_action: entry.stable_action.clone(),
                    expectation: entry.expectation.clone(),
                    requirement: entry.requirement.clone(),
                    visual_pixels_sha256: entry.visual_pixels_sha256.clone(),
                })
                .collect(),
        })
    }
    pub fn attach_visual_witness(&mut self, action_id: &str, witness: VisualWitness) {
        if let Some(entry) = self
            .entries
            .iter_mut()
            .rev()
            .find(|entry| entry.action_id == action_id)
        {
            entry.visual_pixels_sha256 = Some(witness.pixels_sha256.clone());
            entry.visual_witness = Some(witness);
        }
    }
    pub fn visual_witness(&self, action_id: &str, revision: u64) -> Option<VisualWitness> {
        self.entries
            .iter()
            .rev()
            .find(|entry| entry.action_id == action_id && entry.revision == revision)?
            .visual_witness
            .clone()
    }
    pub fn prior_for_action(&self, revision: u64, action: &str) -> Option<PriorAttempt> {
        self.prior_for_target(revision, action, None)
    }
    pub fn prior_for_target(
        &self,
        revision: u64,
        action: &str,
        stable: Option<&str>,
    ) -> Option<PriorAttempt> {
        self.entries
            .iter()
            .rev()
            .find(|entry| {
                entry.revision == revision
                    && (entry.action == action
                        || stable.is_some_and(|key| entry.stable_action.as_deref() == Some(key)))
            })
            .map(|entry| PriorAttempt {
                action_id: entry.action_id.clone(),
                context: entry.context.clone(),
            })
    }
    pub fn context_for_attempt(
        &self,
        action_id: &str,
        revision: u64,
    ) -> Option<crate::retry_justification::EvidenceContext> {
        self.entries
            .iter()
            .rev()
            .find(|entry| entry.action_id == action_id && entry.revision == revision)
            .and_then(|entry| entry.context.clone())
    }
    pub fn attach_context(
        &mut self,
        action_id: &str,
        context: crate::retry_justification::EvidenceContext,
    ) {
        if let Some(entry) = self
            .entries
            .iter_mut()
            .rev()
            .find(|entry| entry.action_id == action_id)
        {
            entry.context = Some(context);
        }
        let retained = self.entries.len().saturating_sub(8);
        for entry in &mut self.entries[..retained] {
            entry.context = None;
        }
    }
    pub fn clear_contexts(&mut self) {
        for entry in &mut self.entries {
            entry.context = None;
        }
    }
    #[cfg(test)]
    pub fn repeated(
        &self,
        revision: u64,
        state: &str,
        action: &str,
        expected: Option<&str>,
        requirement: Option<&TaskNextRequirement>,
    ) -> Option<RepeatedAttempt> {
        self.repeated_with_visual(revision, state, action, expected, requirement, None)
    }
    #[cfg(test)]
    pub fn repeated_with_visual(
        &self,
        revision: u64,
        state: &str,
        action: &str,
        expected: Option<&str>,
        requirement: Option<&TaskNextRequirement>,
        visual_pixels_sha256: Option<&str>,
    ) -> Option<RepeatedAttempt> {
        self.repeated_with_target(
            revision,
            state,
            action,
            expected,
            requirement,
            visual_pixels_sha256,
            None,
        )
    }
    pub fn repeated_with_target(
        &self,
        revision: u64,
        state: &str,
        action: &str,
        expected: Option<&str>,
        requirement: Option<&TaskNextRequirement>,
        visual_pixels_sha256: Option<&str>,
        stable: Option<&str>,
    ) -> Option<RepeatedAttempt> {
        self.repeated_with_states(
            revision,
            state,
            None,
            action,
            expected,
            requirement,
            visual_pixels_sha256,
            stable,
        )
    }

    /// Unknown older records compare against both projections conservatively.
    /// New typed records carry their legacy projection separately, so a real
    /// change to typed facts can distinguish retries in the same contract.
    pub fn repeated_with_states(
        &self,
        revision: u64,
        legacy: &str,
        typed: Option<&str>,
        action: &str,
        expected: Option<&str>,
        requirement: Option<&TaskNextRequirement>,
        visual_pixels_sha256: Option<&str>,
        stable: Option<&str>,
    ) -> Option<RepeatedAttempt> {
        let expectation = digest(&json!(expected));
        let requirement = digest(&json!(requirement));
        self.entries
            .iter()
            .rev()
            .find(|entry| {
                entry.revision == revision
                    && match (typed, entry.legacy_state.as_deref()) {
                        (Some(current), Some(_)) => entry.state == current,
                        (Some(current), None) => entry.state == current || entry.state == legacy,
                        (None, Some(old_legacy)) => old_legacy == legacy,
                        (None, None) => entry.unknown_typed_legacy || entry.state == legacy,
                    }
                    && (entry.action == action
                        || stable.is_some_and(|key| entry.stable_action.as_deref() == Some(key)))
                    && (visual_pixels_sha256.is_none()
                        || entry.visual_pixels_sha256.as_deref() == visual_pixels_sha256)
            })
            .map(|entry| RepeatedAttempt {
                action_id: entry.action_id.clone(),
                expectation_changed: !entry.expectation_recovered
                    && entry.expectation != expectation,
                expectation_comparable: !entry.expectation_recovered,
                requirement_changed: entry.requirement != requirement,
            })
    }
    pub fn full(&self) -> bool {
        self.entries.len() >= MAX_ENTRIES
    }
    #[cfg(test)]
    pub fn remember(
        &mut self,
        action_id: &str,
        revision: u64,
        state: &str,
        action: &str,
        expected: Option<&str>,
        requirement: Option<&TaskNextRequirement>,
    ) {
        self.remember_with_visual(
            action_id,
            revision,
            state,
            action,
            expected,
            requirement,
            None,
        )
    }
    #[cfg(test)]
    pub fn remember_with_visual(
        &mut self,
        action_id: &str,
        revision: u64,
        state: &str,
        action: &str,
        expected: Option<&str>,
        requirement: Option<&TaskNextRequirement>,
        visual_pixels_sha256: Option<&str>,
    ) {
        self.remember_with_identity(
            action_id,
            revision,
            state,
            action,
            expected,
            requirement,
            visual_pixels_sha256,
            None,
        )
    }
    pub fn remember_with_identity(
        &mut self,
        action_id: &str,
        revision: u64,
        state: &str,
        action: &str,
        expected: Option<&str>,
        requirement: Option<&TaskNextRequirement>,
        visual_pixels_sha256: Option<&str>,
        stable: Option<&str>,
    ) {
        assert!(
            !self.full(),
            "caller must suspend before repetition history capacity"
        );
        self.entries.push(Entry {
            visual_witness: None,
            action_id: action_id.into(),
            revision,
            state: state.into(),
            legacy_state: None,
            unknown_typed_legacy: false,
            expectation_recovered: false,
            action: action.into(),
            stable_action: stable.map(str::to_owned),
            expectation: digest(&json!(expected)),
            requirement: digest(&json!(requirement)),
            visual_pixels_sha256: visual_pixels_sha256.map(str::to_owned),
            context: None,
        });
    }
    /// An old typed row has no legacy projection. Without one a changed hash
    /// cannot prove a changed page when switching contracts after restart.
    pub fn mark_old_typed_history(&mut self, action_id: &str) {
        if let Some(entry) = self
            .entries
            .iter_mut()
            .find(|entry| entry.action_id == action_id && entry.legacy_state.is_none())
        {
            entry.unknown_typed_legacy = true;
        }
    }
    pub fn attach_legacy_material(&mut self, action_id: &str, state: &str) {
        if let Some(entry) = self
            .entries
            .iter_mut()
            .rev()
            .find(|entry| entry.action_id == action_id)
        {
            entry.legacy_state = Some(state.to_owned());
        }
    }
    // Only the natively correlated no-delivery/no-dispatch receipt can forget a proposal.
    pub fn discard_undelivered(&mut self, action_id: &str) {
        self.entries.retain(|entry| entry.action_id != action_id);
    }

    /// A human can interrupt a read-only wait before its bounded window ends.
    /// Reobserving and waiting again is not replaying a mutating operation.
    /// The task's action budget and independent attempt history are unchanged.
    pub fn release_wait_after_human_intervention(&mut self, action: &AgentActionCommand) {
        if action.action_type == "wait" {
            self.entries
                .retain(|entry| entry.action_id != action.action_id);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oyvyo_core::types::{BoundingBox, NextRequirementKind};
    fn node(id: u32) -> DOMNodePayload {
        DOMNodePayload {
            target_id: id,
            node_id: format!("ephemeral-{id}"),
            role: "button".into(),
            name: Some("Inspect".into()),
            description: None,
            value: None,
            is_actionable: true,
            interaction_context: None,
            bounding_box: Some(BoundingBox::new(20.0, 40.0, 80.0, 24.0)),
        }
    }
    fn observation() -> crate::AgentObservation {
        crate::AgentObservation {
            native_tool: None,
            native_tool_fingerprint: None,
            protected_data: false,
            profile_id: "profile".into(),
            tab_id: "tab".into(),
            generation: 1,
            observed_at_ms: 1,
            fingerprint: "transport-only".into(),
            url: "https://example.test".into(),
            title: "Details".into(),
            page_text: "Public details".into(),
            fields: vec![json!({"name":"query","value":"public"})],
            content: None,
        }
    }
    fn action(value: &str) -> AgentActionCommand {
        AgentActionCommand {
            action_id: "attempt-1".into(),
            action_type: "key".into(),
            target_id: None,
            x: None,
            y: None,
            value: Some(value.into()),
            thought: Some("Visible details appear".into()),
            effect_dependency: None,
        }
    }
    #[test]
    fn human_intervention_releases_only_the_identified_wait() {
        let mut gate = RepetitionGate::default();
        let mut wait = action("");
        wait.action_type = "wait".into();
        wait.action_id = "wait-1".into();
        wait.value = None;
        let mut click = action("");
        click.action_type = "click".into();
        click.action_id = "click-1".into();
        click.value = None;
        let wait_key = action_key(&wait, &[]);
        let click_key = action_key(&click, &[]);
        gate.remember(&wait.action_id, 1, "same", &wait_key, None, None);
        gate.remember(&click.action_id, 1, "same", &click_key, None, None);
        gate.release_wait_after_human_intervention(&click);
        assert!(gate.repeated(1, "same", &click_key, None, None).is_some());
        assert!(gate.repeated(1, "same", &wait_key, None, None).is_some());
        gate.release_wait_after_human_intervention(&wait);
        assert!(gate.repeated(1, "same", &wait_key, None, None).is_none());
        assert!(gate.repeated(1, "same", &click_key, None, None).is_some());
    }
    #[test]
    fn native_json_reordering_does_not_reset_the_material_action_identity() {
        let mut first = action(r#"{"tool":"zoom_set","factor":1.25}"#);
        first.action_type = "native_tool".into();
        let mut second = first.clone();
        second.value = Some(r#"{ "factor": 1.25, "tool": "zoom_set" }"#.into());
        assert_eq!(action_key(&first, &[]), action_key(&second, &[]));
        second.value = Some(r#"{"tool":"zoom_set","factor":1.5}"#.into());
        assert_ne!(action_key(&first, &[]), action_key(&second, &[]));
    }

    #[test]
    fn equivalent_keys_and_ephemeral_target_ids_do_not_distinguish_retries() {
        assert_eq!(
            action_key(&action("Ctrl+Shift+KeyV"), &[]),
            action_key(&action("shift+control+v"), &[])
        );
        let mut one = action("public");
        one.action_type = "type".into();
        one.target_id = Some(7);
        let mut two = one.clone();
        two.target_id = Some(71);
        two.action_id = "new-id".into();
        two.thought = Some("A different wording".into());
        assert_eq!(action_key(&one, &[node(7)]), action_key(&two, &[node(71)]));
        two.value = Some(" public".into());
        assert_ne!(action_key(&one, &[node(7)]), action_key(&two, &[node(71)]));
    }
    #[test]
    fn redundant_target_coordinates_and_equivalent_urls_do_not_release_a_retry() {
        let mut one = action("public");
        one.action_type = "click".into();
        one.target_id = Some(7);
        let mut two = one.clone();
        two.x = Some(80.0);
        two.y = Some(30.0);
        assert_eq!(action_key(&one, &[node(7)]), action_key(&two, &[node(7)]));
        one.target_id = None;
        two.target_id = None;
        assert_ne!(action_key(&one, &[]), action_key(&two, &[]));
        one.action_type = "navigate".into();
        one.value = Some("https://EXAMPLE.test:443".into());
        two = one.clone();
        two.value = Some("https://example.test/".into());
        assert_eq!(action_key(&one, &[]), action_key(&two, &[]));
        two.value = Some("https://example.test/?query=other".into());
        assert_ne!(action_key(&one, &[]), action_key(&two, &[]));
    }
    #[test]
    fn repeated_scroll_is_compared_at_its_observed_offset_only() {
        let mut action = AgentActionCommand {
            action_id: "scroll-id".into(),
            action_type: "scroll".into(),
            target_id: None,
            x: None,
            y: None,
            value: Some("600".into()),
            thought: None,
            effect_dependency: None,
        };
        let at =
            |action: &AgentActionCommand, offset| observed_action_key(action, &[], Some(offset));
        assert_ne!(at(&action, 0), at(&action, 600));
        assert_eq!(at(&action, 600), at(&action, 600));
        action.action_type = "click".into();
        assert_eq!(at(&action, 0), at(&action, 600));
    }

    #[test]
    fn material_state_ignores_transport_identity_but_preserves_values_and_readonly_evidence() {
        let one = observation();
        let mut two = one.clone();
        two.generation = 99;
        two.observed_at_ms = 88;
        two.fingerprint = "new-fingerprint".into();
        two.fields = vec![serde_json::from_str(r#"{"value":"public","name":"query"}"#).unwrap()];
        assert_eq!(
            material_state(&one, &[node(7)]),
            material_state(&two, &[node(71)])
        );
        two.fields[0]["value"] = json!("changed");
        assert_ne!(
            material_state(&one, &[node(7)]),
            material_state(&two, &[node(71)])
        );
        let make_structure = || crate::page_structure::PageStructureEvidence {
            read: None,
            schema_version: 1,
            capture_epoch: 1,
            document_sha256: "a".repeat(64),
            read_only: true,
            status: "available".into(),
            limitations: vec![],
            regions: vec![],
            blocks: vec![],
            accessibility: vec![],
            controls: vec![crate::page_structure::StructureFragment {
                reference: "old-capture-ref".into(),
                region_reference: None,
                kind: "control".into(),
                text: "Inspect".into(),
                rect: None,
                states: vec!["readonly".into()],
                sources: vec!["dom".into()],
                confidence: 1.0,
            }],
        };
        let mut one = one;
        one.content = Some(crate::page_content::PageContentEvidence {
            viewport: None,
            native_tabs_baseline: None,
            native_zoom_baseline: None,
            control_facts: None,
            schema_version: 1,
            window: None,
            structure: Some(make_structure()),
            source_utf16_units: 14,
            observed_utf16_units: 14,
            selected_utf16_units: 14,
            selection: "prefix".into(),
            document_sha256: "a".repeat(64),
            query_sha256: "b".repeat(64),
            limitations: vec![],
            omitted_fields: 0,
        });
        let mut two = one.clone();
        let content = two.content.as_mut().unwrap();
        content.query_sha256 = "c".repeat(64);
        let structure = content.structure.as_mut().unwrap();
        structure.capture_epoch = 99;
        structure.controls[0].reference = "new-capture-ref".into();
        structure.controls[0].confidence = 0.7;
        assert_eq!(
            material_state(&one, &[node(7)]),
            material_state(&two, &[node(71)])
        );
        two.content
            .as_mut()
            .unwrap()
            .structure
            .as_mut()
            .unwrap()
            .controls[0]
            .states
            .clear();
        assert_ne!(
            material_state(&one, &[node(7)]),
            material_state(&two, &[node(71)])
        );
    }
    #[test]
    fn migration_compares_old_records_conservatively_and_preserves_typed_changes() {
        let legacy = "a".repeat(64);
        let typed = "b".repeat(64);
        let changed = "c".repeat(64);
        let action = "d".repeat(64);
        let mut old = RepetitionGate::default();
        old.remember("a", 1, &legacy, &action, Some("thought"), None);
        let old_wire = serde_json::to_string(&old.recovery_entries()).unwrap();
        assert!(!old_wire.contains("legacy_state"));
        let old_entries: Vec<RecoveryEntry> = serde_json::from_str(&old_wire).unwrap();
        let old = RepetitionGate::from_recovery_entries(&old_entries, 1, 1).unwrap();
        assert!(old
            .repeated_with_states(
                1,
                &legacy,
                Some(&typed),
                &action,
                Some("typed:new"),
                None,
                None,
                None
            )
            .is_some());
        assert!(old
            .repeated_with_states(
                1,
                &"e".repeat(64),
                Some(&changed),
                &action,
                None,
                None,
                None,
                None
            )
            .is_none());
        let mut old_typed = RepetitionGate::default();
        old_typed.remember("oldtyped", 1, &typed, &action, None, None);
        let entries = old_typed.recovery_entries();
        let mut old_typed = RepetitionGate::from_recovery_entries(&entries, 1, 1).unwrap();
        old_typed.mark_old_typed_history("oldtyped");
        assert!(old_typed
            .repeated_with_states(1, &legacy, None, &action, None, None, None, None)
            .is_some());
        assert!(old_typed
            .repeated_with_states(1, &legacy, Some(&typed), &action, None, None, None, None)
            .is_some());

        let mut current = RepetitionGate::default();
        current.remember("b", 1, &typed, &action, Some("typed:one"), None);
        current.attach_legacy_material("b", &legacy);
        let wire = serde_json::to_string(&current.recovery_entries()).unwrap();
        let entries: Vec<RecoveryEntry> = serde_json::from_str(&wire).unwrap();
        let restored = RepetitionGate::from_recovery_entries(&entries, 1, 1).unwrap();
        assert!(restored
            .repeated_with_states(
                1,
                &legacy,
                Some(&typed),
                &action,
                Some("typed:two"),
                None,
                None,
                None
            )
            .is_some());
        assert!(restored
            .repeated_with_states(1, &legacy, Some(&changed), &action, None, None, None, None)
            .is_none());
        assert!(restored
            .repeated_with_states(1, &legacy, None, &action, None, None, None, None)
            .is_some());
        let mut forged: serde_json::Value = serde_json::from_str(&wire).unwrap();
        forged[0]["legacy_state"] = "bad".into();
        let forged: Vec<RecoveryEntry> = serde_json::from_value(forged).unwrap();
        assert!(RepetitionGate::from_recovery_entries(&forged, 1, 1).is_err());
    }

    #[test]
    fn recovered_expectation_is_unknown_without_persisting_its_fingerprint() {
        let mut gate = RepetitionGate::default();
        let state = "a".repeat(64);
        let action = "b".repeat(64);
        gate.remember("a", 1, &state, &action, Some("typed:sensitive"), None);
        let fingerprint = gate.entries[0].expectation.clone();
        let changed = gate
            .repeated(1, &state, &action, Some("different"), None)
            .unwrap();
        assert!(changed.expectation_comparable && changed.expectation_changed);
        let entries = gate.recovery_entries();
        assert!(!serde_json::to_string(&entries)
            .unwrap()
            .contains(&fingerprint));
        let restored = RepetitionGate::from_recovery_entries(&entries, 1, 1).unwrap();
        let repeated = restored
            .repeated(1, &state, &action, Some("different"), None)
            .unwrap();
        assert!(!repeated.expectation_comparable);
        assert!(!repeated.expectation_changed);
    }

    #[test]
    fn nonconsecutive_repeats_and_reworded_hypotheses_require_new_evidence() {
        let mut gate = RepetitionGate::default();
        let requirement = TaskNextRequirement {
            source_id: None,
            read: None,
            kind: NextRequirementKind::Action,
            missing_delivery: "Details not open".into(),
            next_step: "Inspect details".into(),
        };
        gate.remember(
            "a",
            1,
            "same-state",
            "click-a",
            Some("Open details"),
            Some(&requirement),
        );
        gate.remember("b", 1, "same-state", "click-b", None, None);
        let changed = TaskNextRequirement {
            next_step: "Try opening details again".into(),
            ..requirement
        };
        let repeat = gate
            .repeated(
                1,
                "same-state",
                "click-a",
                Some("Reveal details"),
                Some(&changed),
            )
            .unwrap();
        assert_eq!(repeat.action_id, "a");
        assert!(repeat.expectation_changed && repeat.requirement_changed);
        assert!(gate
            .repeated(1, "new-evidence", "click-a", None, None)
            .is_none());
        assert!(gate
            .repeated(2, "same-state", "click-a", None, None)
            .is_none());
        assert!(gate
            .repeated(1, "same-state", "new-action", None, None)
            .is_none());
        gate.discard_undelivered("b");
        assert!(gate
            .repeated(1, "same-state", "click-a", None, None)
            .is_some());
        assert!(gate
            .repeated(1, "same-state", "click-b", None, None)
            .is_none());
    }
    #[test]
    fn capacity_is_finite_without_evicting_old_repetition_evidence() {
        let mut gate = RepetitionGate::default();
        for index in 0..MAX_ENTRIES {
            assert!(!gate.full());
            gate.remember(
                &index.to_string(),
                1,
                "state",
                &index.to_string(),
                None,
                None,
            );
        }
        assert!(gate.full());
        assert!(gate.repeated(1, "state", "0", None, None).is_some());
    }
    #[test]
    fn current_visual_evidence_is_distinct_but_reusing_or_withdrawing_it_cannot_erase_a_repeat() {
        let mut gate = RepetitionGate::default();
        gate.remember("text-attempt", 1, "state", "action", None, None);
        assert!(gate
            .repeated_with_visual(1, "state", "action", None, None, Some("frame-a"))
            .is_none());
        gate.remember_with_visual(
            "image-attempt",
            1,
            "state",
            "action",
            None,
            None,
            Some("frame-a"),
        );
        assert!(gate
            .repeated_with_visual(1, "state", "action", None, None, Some("frame-a"))
            .is_some());
        assert!(gate
            .repeated_with_visual(1, "state", "action", None, None, Some("frame-b"))
            .is_none());
        gate.remember_with_visual(
            "changed-image",
            1,
            "state",
            "action",
            None,
            None,
            Some("frame-b"),
        );
        assert!(gate
            .repeated_with_visual(1, "state", "action", None, None, Some("frame-a"))
            .is_some());
        assert!(gate.repeated(1, "state", "action", None, None).is_some());
        gate.discard_undelivered("changed-image");
        assert!(gate
            .repeated_with_visual(1, "state", "action", None, None, Some("frame-a"))
            .is_some());
    }
    #[test]
    fn retry_source_cache_is_bounded_and_cleared_without_forgetting_old_attempts() {
        let mut gate = RepetitionGate::default();
        for index in 0..12 {
            let id = index.to_string();
            gate.remember(&id, 1, "state", &id, None, None);
            gate.attach_context(
                &id,
                crate::retry_justification::EvidenceContext {
                    generation: index,
                    fingerprint: "f".repeat(64),
                    source: "Observed public context".into(),
                    partial: false,
                },
            );
        }
        assert_eq!(
            gate.entries
                .iter()
                .filter(|entry| entry.context.is_some())
                .count(),
            8
        );
        assert!(gate.prior_for_action(1, "0").unwrap().context.is_none());
        assert!(gate.prior_for_action(1, "11").unwrap().context.is_some());
        gate.clear_contexts();
        assert!(gate.prior_for_action(1, "11").unwrap().context.is_none());
        assert!(gate.repeated(1, "state", "0", None, None).is_some());
    }
    #[test]
    fn same_dom_element_remains_correlated_when_values_labels_focus_or_geometry_change() {
        let mut old = node(7);
        old.node_id = format!("agent-element-v1:{}:{}", "a".repeat(32), "b".repeat(32));
        let mut command = action("public");
        command.action_type = "type".into();
        command.target_id = Some(7);
        let semantic = action_key(&command, &[old.clone()]);
        let stable = stable_action_key(&command, &[old.clone()]).unwrap();
        let mut gate = RepetitionGate::default();
        gate.remember_with_identity(
            "prior",
            1,
            "old-state",
            &semantic,
            None,
            None,
            None,
            Some(&stable),
        );
        let mut current = old;
        current.target_id = 71;
        current.name = Some("Updated label".into());
        current.value = Some("public".into());
        current.is_actionable = false;
        current.bounding_box = Some(BoundingBox::new(100.0, 200.0, 80.0, 24.0));
        command.target_id = Some(71);
        let next_semantic = action_key(&command, &[current.clone()]);
        let next_stable = stable_action_key(&command, &[current]).unwrap();
        assert_ne!(semantic, next_semantic);
        assert_eq!(stable, next_stable);
        assert_eq!(
            gate.prior_for_target(1, &next_semantic, Some(&next_stable))
                .unwrap()
                .action_id,
            "prior"
        );
        assert!(gate
            .repeated_with_target(
                1,
                "old-state",
                &next_semantic,
                None,
                None,
                None,
                Some(&next_stable)
            )
            .is_some());
    }
    #[test]
    fn dom_replacement_does_not_erase_semantic_history_or_merge_different_parameters() {
        let mut old = node(7);
        old.node_id = format!("agent-element-v1:{}:{}", "a".repeat(32), "b".repeat(32));
        let mut command = action("public");
        command.action_type = "type".into();
        command.target_id = Some(7);
        let semantic = action_key(&command, &[old.clone()]);
        let stable = stable_action_key(&command, &[old.clone()]).unwrap();
        let mut gate = RepetitionGate::default();
        gate.remember_with_identity(
            "prior",
            1,
            "old-state",
            &semantic,
            None,
            None,
            None,
            Some(&stable),
        );
        let mut replacement = old;
        replacement.node_id = format!("agent-element-v1:{}:{}", "a".repeat(32), "c".repeat(32));
        replacement.value = Some("changed".into());
        let next_semantic = action_key(&command, &[replacement.clone()]);
        let next_stable = stable_action_key(&command, &[replacement.clone()]).unwrap();
        assert_eq!(semantic, next_semantic);
        assert_ne!(stable, next_stable);
        assert!(gate
            .prior_for_target(1, &next_semantic, Some(&next_stable))
            .is_some());
        command.value = Some("different input".into());
        assert!(gate
            .prior_for_target(
                1,
                &action_key(&command, &[replacement.clone()]),
                stable_action_key(&command, &[replacement]).as_deref()
            )
            .is_none());
    }
}
