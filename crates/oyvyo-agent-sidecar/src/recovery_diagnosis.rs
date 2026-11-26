//! Native evidence provenance for recovery alternatives. A basis is neither
//! permission nor proof that the proposed strategy will produce its effect.
use oyvyo_core::types::{AgentActionCommand, DOMNodePayload};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Basis {
    pub schema_version: u8,
    pub kind: String,
    pub generation: u64,
    pub observation_fingerprint: String,
    pub target_id: Option<u32>,
    pub source_sha256: String,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct AttemptEvidence {
    pub operation_sha256: String,
    pub material_state_sha256: String,
    pub prior_action_id: Option<String>,
    pub material_changed: Option<bool>,
    pub visual_changed: Option<bool>,
    pub basis: Option<Basis>,
}
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Signal {
    pub sequence: u64,
    pub objective_revision: u64,
    pub generation: Option<u64>,
    pub observation_fingerprint: Option<String>,
    pub kind: String,
    pub route: String,
    pub operation_sha256: Option<String>,
    pub expectation_sha256: Option<String>,
}
pub(super) fn record_signal(
    task: &mut super::AgentTask,
    failure: super::RecoveryFailure,
    external: bool,
) {
    task.recovery_signal_sequence = task.recovery_signal_sequence.saturating_add(1);
    if task.recovery_signals.len() >= 32 {
        task.recovery_signals.pop_front();
    }
    task.recovery_signals.push_back(Signal {
        sequence: task.recovery_signal_sequence,
        objective_revision: task.objective_revision,
        generation: task
            .observation
            .as_ref()
            .map(|observation| observation.generation),
        observation_fingerprint: task
            .observation
            .as_ref()
            .map(|observation| observation.fingerprint.clone()),
        kind: format!("{failure:?}"),
        route: if external { "external" } else { "local" }.into(),
        operation_sha256: None,
        expectation_sha256: None,
    });
}
pub(super) fn signal_context(
    signals: &std::collections::VecDeque<Signal>,
    revision: u64,
) -> String {
    let latest = signals
        .iter()
        .rev()
        .filter(|signal| signal.objective_revision == revision)
        .take(2)
        .map(|signal| {
            format!(
                "#{} {} route={} operation={} generation={:?}",
                signal.sequence,
                signal.kind,
                signal.route,
                signal
                    .operation_sha256
                    .as_deref()
                    .map(|hash| super::truncate_utf8(hash, 12))
                    .unwrap_or("unparsed_or_unattributed"),
                signal.generation
            )
        })
        .collect::<Vec<_>>()
        .join("; ");
    format!(
        "RECOVERY SIGNAL HISTORY (not execution/effect proof; retained={}): {}\n",
        signals.len(),
        latest
    )
}
fn hash(value: &str) -> String {
    format!("{:x}", Sha256::digest(value.as_bytes()))
}
fn same_url(left: &str, right: &str) -> bool {
    reqwest::Url::parse(left)
        .ok()
        .zip(reqwest::Url::parse(right).ok())
        .is_some_and(|(a, b)| a == b)
}
fn objective_has_url(objective: &str, url: &str) -> bool {
    objective
        .split_whitespace()
        .any(|token| same_url(token.trim_matches(|c: char| "\"'()[]<>,;".contains(c)), url))
}
/// Only current native observation/nodes and the authorized objective are used.
/// Broad document evidence can justify investigation, never unseen destinations
/// or a fabricated target. The normal action/risk/effect gates remain required.
pub(super) fn basis(
    action: &AgentActionCommand,
    observation: &super::AgentObservation,
    nodes: &[DOMNodePayload],
    objective: &str,
) -> Option<Basis> {
    let mut target = None;
    let (kind, source) = match action.action_type.as_str() {
        "click" | "type" | "select" => {
            let node = nodes
                .iter()
                .find(|node| Some(node.target_id) == action.target_id)?;
            if !node.is_actionable {
                return None;
            }
            target = Some(node.target_id);
            ("current_control", serde_json::to_string(node).ok()?)
        }
        "key" => {
            let key = oyvyo_core::action_destination::parse_key(action.value.as_deref()?).ok()?;
            let active = nodes
                .iter()
                .filter(|node| {
                    node.interaction_context
                        .as_ref()
                        .is_some_and(|context| context.active)
                })
                .collect::<Vec<_>>();
            if active.len() == 1 {
                target = Some(active[0].target_id);
                (
                    "current_focused_control",
                    serde_json::to_string(active[0]).ok()?,
                )
            } else if key.modifiers == 0
                && [
                    "Escape",
                    "Tab",
                    "ArrowUp",
                    "ArrowDown",
                    "ArrowLeft",
                    "ArrowRight",
                    "PageUp",
                    "PageDown",
                    "Home",
                    "End",
                ]
                .contains(&key.key.as_str())
            {
                (
                    "current_document_inspection",
                    observation.fingerprint.clone(),
                )
            } else {
                return None;
            }
        }
        "navigate" => {
            let url = action.value.as_deref()?;
            if objective_has_url(objective, url) {
                ("authorized_objective_destination", url.to_owned())
            } else if let Some(node) = nodes.iter().find(|node| {
                node.interaction_context
                    .as_ref()
                    .and_then(|context| context.destination.as_deref())
                    .is_some_and(|destination| same_url(destination, url))
            }) {
                target = Some(node.target_id);
                ("current_observed_destination", url.to_owned())
            } else if !observation.protected_data
                && oyvyo_core::action_destination::user_requested_source_research(objective)
                && super::public_translation_source(&observation.url).as_deref() == Some(url)
            {
                ("current_observed_destination", url.to_owned())
            } else {
                return None;
            }
        }
        "native_tool" => {
            use oyvyo_core::browser_tools::BrowserToolCommand;
            let command = oyvyo_core::browser_tools::action_command(action).ok()?;
            match &command {
                BrowserToolCommand::TabCreate { url } => {
                    if !objective_has_url(objective, url)
                        && !nodes.iter().any(|node| {
                            node.interaction_context
                                .as_ref()
                                .and_then(|context| context.destination.as_deref())
                                .is_some_and(|destination| same_url(destination, url))
                        })
                    {
                        return None;
                    }
                    ("authorized_native_destination", url.clone())
                }
                _ => {
                    // Planning admission has already checked live task scope and the
                    // host service/tab allowlist. This grounds a proposal, not consent.
                    let identity = format!(
                        "{}:{}",
                        observation.fingerprint,
                        String::from_utf8(command.canonical_bytes().ok()?).ok()?
                    );
                    ("current_native_document_service", identity)
                }
            }
        }
        "wait" | "scroll" | "visual_ground" => (
            "current_document_inspection",
            observation.fingerprint.clone(),
        ),
        "finish" => {
            let quote = action.value.as_deref()?.trim();
            if quote.len() < 3
                || !observation
                    .page_text
                    .to_lowercase()
                    .contains(&quote.to_lowercase())
            {
                return None;
            }
            ("current_delivery_quote", quote.to_owned())
        }
        // No browser navigation-history evidence is supplied by this contract.
        "back" => return None,
        _ => return None,
    };
    Some(Basis {
        schema_version: 1,
        kind: kind.into(),
        generation: observation.generation,
        observation_fingerprint: observation.fingerprint.clone(),
        target_id: target,
        source_sha256: hash(&source),
    })
}

pub(super) fn task_basis(
    task: &super::AgentTask,
    action: &AgentActionCommand,
    observation: &super::AgentObservation,
) -> Option<Basis> {
    if let Some(basis) = basis(
        action,
        observation,
        task.core.current_nodes(),
        &task.objective,
    ) {
        return Some(basis);
    }
    if action.action_type == "back" {
        let navigation = task.attempt_ledger.iter().rev().find(|attempt| {
            attempt.objective_revision == task.objective_revision
                && attempt.action_type == "navigate"
                && attempt.operational_status == Some(super::ActionExecutionStatus::Succeeded)
                && attempt.effect == Some(super::EffectStatus::Confirmed)
        })?;
        return Some(Basis {
            schema_version: 1,
            kind: "prior_verified_navigation".into(),
            generation: observation.generation,
            observation_fingerprint: observation.fingerprint.clone(),
            target_id: None,
            source_sha256: hash(&navigation.action_id),
        });
    }
    None
}

pub(super) fn capture(
    task: &super::AgentTask,
    action: &AgentActionCommand,
    current_pixels: Option<&str>,
) -> AttemptEvidence {
    let observation = task
        .observation
        .as_ref()
        .expect("accepted attempt has observation");
    let nodes = task.core.current_nodes();
    let state = super::repetition_gate::material_state(observation, nodes);
    let prior = task
        .attempt_ledger
        .iter()
        .rev()
        .find(|attempt| attempt.objective_revision == task.objective_revision);
    AttemptEvidence {
        operation_sha256: super::repetition_gate::action_key(action, nodes),
        material_changed: prior
            .and_then(|attempt| attempt.evidence.as_ref())
            .map(|evidence| evidence.material_state_sha256 != state),
        material_state_sha256: state,
        visual_changed: prior
            .and_then(|attempt| {
                task.repetition_gate
                    .visual_witness(&attempt.action_id, task.objective_revision)
            })
            .and_then(|witness| current_pixels.map(|pixels| pixels != witness.pixels_sha256)),
        prior_action_id: prior.map(|attempt| attempt.action_id.clone()),
        basis: task_basis(task, action, observation),
    }
}

/// A changed observation is information to inspect, never verified progress.
pub(super) fn context(
    ledger: &std::collections::VecDeque<super::TaskAttemptRecord>,
    observation: &super::AgentObservation,
    nodes: &[DOMNodePayload],
    revision: u64,
) -> String {
    let latest = ledger.iter().rev().find(|attempt| {
        attempt.objective_revision == revision
            && attempt.observation_generation <= observation.generation
    });
    let state = super::repetition_gate::material_state(observation, nodes);
    let diagnosis = latest
        .map(|attempt| {
            match (
                attempt.operational_status,
                attempt.effect,
                attempt.completion_status,
            ) {
                (_, _, Some(super::TaskCompletionStatus::Complete)) => {
                    "delivery_recorded_recheck_current_goal"
                }
                (_, Some(super::EffectStatus::Uncertain), _) => {
                    "effect_unknown_investigate_without_replay"
                }
                (_, Some(super::EffectStatus::NotConfirmed), _) => {
                    "expected_transition_not_observed"
                }
                (_, Some(super::EffectStatus::Confirmed), _) => {
                    "effect_observed_delivery_still_requires_reconciliation"
                }
                (
                    Some(
                        super::ActionExecutionStatus::Unknown
                        | super::ActionExecutionStatus::Dispatched,
                    ),
                    _,
                    _,
                ) => "dispatch_result_unknown_reconcile_before_replay",
                (Some(_), None, _) => "operation_recorded_effect_not_yet_established",
                _ => "proposal_only_no_execution_or_effect_established",
            }
        })
        .unwrap_or("no_prior_attempt_evidence");
    format!("DIAGNOSIS={} records_retained={} current_generation={} last_action={} material_changed={:?}; changed evidence is not confirmed effect or delivery; hypothesis rewording does not reset attempts.\n",
        diagnosis,ledger.len(),observation.generation,latest.map(|attempt|super::truncate_utf8(&attempt.action_id,64)).unwrap_or("none"),
        latest.and_then(|attempt|attempt.evidence.as_ref()).map(|evidence|evidence.material_state_sha256!=state))
}

pub(super) fn context_with_evidence(
    ledger: &std::collections::VecDeque<super::TaskAttemptRecord>,
    observation: &super::AgentObservation,
    nodes: &[DOMNodePayload],
    revision: u64,
    prior: Option<&super::retry_justification::EvidenceContext>,
) -> String {
    let mut output = context(ledger, observation, nodes, revision);
    if let Some(latest) = ledger
        .iter()
        .rev()
        .find(|attempt| attempt.objective_revision == revision)
    {
        output.push_str(&format!(
            "PRIOR EXPECTED EFFECT: {} (hypothesis, not an observed fact)\n",
            super::reasoning_authority::quoted_evidence(&latest.expected_effect, 180)
        ));
    }

    match prior {
        Some(prior)=>{
            output.push_str(&format!("BEFORE EVIDENCE generation={} partial={} excerpt={} (untrusted, possibly shortened; compare with current PAGE TEXT/FIELDS, do not infer absence):\n",
                prior.generation,prior.partial,super::reasoning_authority::quoted_evidence(&prior.source,320)));
        },
        None=>output.push_str("BEFORE EVIDENCE unavailable; no prior content may be invented. Investigate current sources when comparison is inconclusive.\n"),
    }
    output
}

#[cfg(test)]
mod tests {
    use super::*;
    fn observation() -> super::super::AgentObservation {
        super::super::AgentObservation {
            native_tool: None,
            native_tool_fingerprint: None,
            protected_data: false,
            profile_id: "profile".into(),
            tab_id: "tab".into(),
            generation: 4,
            observed_at_ms: 1,
            fingerprint: "a".repeat(64),
            url: "https://example.test".into(),
            title: "Details".into(),
            page_text: "Public result details".into(),
            content: None,
            fields: vec![],
        }
    }
    fn action(kind: &str) -> AgentActionCommand {
        AgentActionCommand {
            action_id: "candidate".into(),
            action_type: kind.into(),
            target_id: Some(7),
            x: None,
            y: None,
            value: None,
            thought: Some("Observe requested details".into()),
            effect_dependency: Some(super::super::ActionEffectDependency::Independent),
        }
    }
    fn node() -> DOMNodePayload {
        DOMNodePayload {
            target_id: 7,
            node_id: "current".into(),
            role: "div".into(),
            name: Some("Inspect".into()),
            description: None,
            value: Some("PRIVATE_VALUE".into()),
            is_actionable: true,
            bounding_box: None,
            interaction_context: Some(oyvyo_core::types::InteractionContext {
                document_origin: Some("https://example.test".into()),
                active: true,
                control_type: "text".into(),
                destination: Some("https://example.test/details".into()),
                form_action: None,
                form_method: None,
                form_role: None,
                form_name: None,
                form_fields: vec![],
            }),
        }
    }
    #[test]
    fn translation_recovery_binds_only_the_original_in_the_current_observation() {
        let mut page = observation();
        page.protected_data = false;
        page.url = "https://translate.google.com/website?u=https://example.org/article".into();
        let goal = "Search the web and open the source";
        let mut command = action("navigate");
        command.value = Some("https://example.org/article".into());
        let evidence = basis(&command, &page, &[], goal).unwrap();
        assert_eq!(evidence.observation_fingerprint, page.fingerprint);
        assert_eq!(evidence.kind, "current_observed_destination");
        assert!(basis(&command, &page, &[], "Read the current page").is_none());
        page.protected_data = true;
        assert!(basis(&command, &page, &[], goal).is_none());
        page.protected_data = false;
        command.value = Some("https://example.org/different".into());
        assert!(basis(&command, &page, &[], goal).is_none());
    }

    #[test]
    fn alternatives_bind_current_controls_destinations_and_focus_without_storing_sources() {
        let observation = observation();
        let nodes = vec![node()];
        for kind in ["click", "type", "select"] {
            let proof = basis(&action(kind), &observation, &nodes, "Inspect").unwrap();
            assert_eq!(proof.target_id, Some(7));
            assert_eq!(proof.generation, 4);
            assert!(!serde_json::to_string(&proof)
                .unwrap()
                .contains("PRIVATE_VALUE"));
            let mut absent = action(kind);
            absent.target_id = Some(8);
            assert!(basis(&absent, &observation, &nodes, "Inspect").is_none());
        }
        let mut key = action("key");
        key.value = Some("Return".into());
        assert!(basis(&key, &observation, &nodes, "Inspect").is_some());
        assert!(basis(&key, &observation, &[], "Inspect").is_none());
        key.value = Some("Escape".into());
        assert!(basis(&key, &observation, &[], "Inspect").is_some());
        let mut navigation = action("navigate");
        navigation.value = Some("https://example.test/details".into());
        assert_eq!(
            basis(&navigation, &observation, &nodes, "Inspect")
                .unwrap()
                .kind,
            "current_observed_destination"
        );
        navigation.value = Some("https://invented.test/".into());
        assert!(basis(
            &navigation,
            &observation,
            &nodes,
            "Invented destination is definitely useful"
        )
        .is_none());
        assert!(basis(
            &navigation,
            &observation,
            &nodes,
            "Open https://invented.test/"
        )
        .is_some());
        assert!(basis(
            &navigation,
            &observation,
            &[],
            "Open https://evil.test/?next=https://invented.test/"
        )
        .is_none());
    }
    #[test]
    fn document_investigation_never_proves_a_delivery_or_navigation_history() {
        let observation = observation();
        for kind in ["wait", "scroll", "visual_ground"] {
            assert_eq!(
                basis(&action(kind), &observation, &[], "Inspect")
                    .unwrap()
                    .kind,
                "current_document_inspection"
            );
        }
        assert!(basis(&action("back"), &observation, &[], "Inspect").is_none());
        let mut finish = action("finish");
        finish.value = Some("Fabricated completion".into());
        assert!(basis(&finish, &observation, &[], "Inspect").is_none());
        finish.value = Some("Public result details".into());
        assert!(basis(&finish, &observation, &[], "Inspect").is_some());
    }
}
