use crate::action::{ActionQueue, SafetyPolicy};
use crate::dom::DOMParserEngine;
use crate::memory::{
    ActionProvenance, SessionMemoryL2, StepMemoryRecord, VerifiedExperience, WorkingMemoryL1,
};
use crate::router::{HeuristicIntentRouter, IntentRoute};
use crate::state::{AgentState, AgentStateMachine};
use crate::types::{AgentActionCommand, AgentRuntimeState, DOMNodePayload};
use std::collections::HashSet;

/// Restores only private-reference slots in the sanitized original objective.
/// Never accepts raw values or permission/goal changes.
pub fn validate_recovery_input_objective(
    original: &str,
    restored: &str,
) -> Result<(), &'static str> {
    if restored.len() > 16384 || restored.contains('\0') {
        return Err("invalid recovery input references");
    }
    let mut remaining = restored;
    let mut pieces = original.split("[redacted]");
    let first = pieces.next().unwrap_or_default();
    remaining = remaining
        .strip_prefix(first)
        .ok_or("recovery input changed original objective")?;
    let mut slots = 0;
    for suffix in pieces {
        let reference = remaining
            .get(..51)
            .ok_or("recovery input reference missing")?;
        if !reference.starts_with("[private-input:v1:")
            || !reference.ends_with(']')
            || !reference.as_bytes()[18..50]
                .iter()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(b))
        {
            return Err("invalid recovery input reference");
        }
        remaining = remaining[51..]
            .strip_prefix(suffix)
            .ok_or("recovery input changed original objective")?;
        slots += 1;
    }
    if slots == 0 || !remaining.is_empty() {
        return Err("recovery input does not restore original slots");
    }
    Ok(())
}

/// Sanitized immutable source context. Private values are never accepted here.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RecoveryInputTemplate {
    pub id: String,
    pub text: String,
    pub needs_user_input: bool,
}
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RecoveryInputRestoration {
    pub id: String,
    pub text: String,
}

fn validate_input_template_order(fields: &[RecoveryInputTemplate]) -> Result<(), String> {
    if fields.len() < 2
        || fields.len() > 106
        || fields[0].id != "objective"
        || fields[1].id != "strategy"
    {
        return Err("invalid recovery input field roots".into());
    }
    let mut seen = HashSet::new();
    for field in fields {
        if !seen.insert(&field.id)
            || field.text.len() > 16384
            || field.text.contains('\0')
            || field.text.to_ascii_lowercase().contains("[private-input:")
            || field.text.trim().is_empty() && !field.id.ends_with(":hypothesis")
        {
            return Err("invalid recovery input template".into());
        }
    }
    let mut index = 2;
    if fields
        .get(index)
        .is_some_and(|f| f.id == "pending_expectation")
    {
        index += 1;
    }
    while fields
        .get(index)
        .is_some_and(|f| f.id.starts_with("attempt:"))
    {
        let parts: Vec<_> = fields[index].id.split(':').collect();
        if parts.len() != 3
            || parts[2] != "hypothesis"
            || parts[1].is_empty()
            || parts[1].len() > 128
            || !parts[1]
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
            || fields
                .get(index + 1)
                .is_none_or(|f| f.id != format!("attempt:{}:expected_effect", parts[1]))
            || fields
                .get(index + 2)
                .is_none_or(|f| f.id != format!("attempt:{}:strategy", parts[1]))
        {
            return Err("invalid recovery attempt input fields".into());
        }
        index += 3;
    }
    if fields
        .get(index)
        .is_some_and(|f| f.id == "next_requirement:missing_delivery")
        && fields
            .get(index + 1)
            .is_some_and(|f| f.id == "next_requirement:next_step")
    {
        index += 2;
    }
    if index != fields.len() {
        return Err("unknown recovery input field".into());
    }
    Ok(())
}

/// Shared Rust-owned task state and action queue used by the sidecar and the
/// transitional N-API adapter. The adapter exposes this core; it does not own
/// a second copy of task or action state.
pub struct AgentRuntimeCore {
    state_machine: AgentStateMachine,
    action_queue: ActionQueue,
    l1_memory: WorkingMemoryL1,
    l2_session: SessionMemoryL2,
    router: HeuristicIntentRouter,
    active_url: String,
    targets: HashSet<u32>,
    current_nodes: Vec<DOMNodePayload>,
    last_action: Option<AgentActionCommand>,
    recovery_gate: RecoveryGate,
    recovery_information_missing: bool,
    recovery_additional_information_missing: bool,
    recovery_objective_template: Option<String>,
    recovery_strategy_template: Option<String>,
    recovery_field_templates: Option<Vec<RecoveryInputTemplate>>,
    recovery_required_templates: Vec<RecoveryInputTemplate>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RecoveryGate {
    Clear,
    AwaitingDecision,
    AwaitingObservation,
}

impl AgentRuntimeCore {
    pub fn new(task_id: impl Into<String>, max_steps: u32, cloud_enabled: bool) -> Self {
        Self {
            state_machine: AgentStateMachine::new(task_id, max_steps),
            action_queue: ActionQueue::new(SafetyPolicy::default()),
            l1_memory: WorkingMemoryL1::new(50),
            l2_session: SessionMemoryL2::in_memory().expect("in-memory SQLite should initialize"),
            router: HeuristicIntentRouter::new(cloud_enabled),
            active_url: String::new(),
            targets: HashSet::new(),
            current_nodes: Vec::new(),
            last_action: None,
            recovery_gate: RecoveryGate::Clear,
            recovery_information_missing: false,
            recovery_additional_information_missing: false,
            recovery_objective_template: None,
            recovery_strategy_template: None,
            recovery_field_templates: None,
            recovery_required_templates: Vec::new(),
        }
    }

    /// Stops authority after unconfirmed persistence while preserving live
    /// budgets/history. Only explicit decision plus fresh observation can open
    /// the gate; ordinary resume/budget extension cannot bypass it.
    pub fn suspend_for_operational_recovery(&mut self) -> Result<(), String> {
        if matches!(
            self.state_machine.current_state(),
            AgentState::Cancelled(_) | AgentState::Failed(_)
        ) {
            return Err("terminal task cannot enter operational recovery".into());
        }
        self.state_machine.suspend_for_operational_recovery()?;
        self.action_queue.clear();
        self.targets.clear();
        self.current_nodes.clear();
        self.active_url.clear();
        self.last_action = None;
        self.recovery_gate = RecoveryGate::AwaitingDecision;
        Ok(())
    }

    /// Reconstitutes only the core, never the sidecar's AgentTask or consent.
    /// The host must still restore its operational ledger/counters and validate
    /// profile ownership before admitting an explicit decision and fresh scope.
    pub fn recover_checkpoint(
        loaded: &crate::operational_checkpoint::LoadedCheckpoint,
        cloud_enabled: bool,
    ) -> Result<Self, String> {
        use crate::operational_checkpoint::CheckpointDisposition;
        let checkpoint = &loaded.checkpoint;
        checkpoint.validate().map_err(str::to_string)?;
        if loaded.recovered_previous
            || !matches!(
                checkpoint.disposition,
                CheckpointDisposition::Active | CheckpointDisposition::Suspended
            )
        {
            return Err("checkpoint is historical only".into());
        }
        let mut core = Self::new(
            checkpoint.task_id.clone(),
            checkpoint.budget.action_limit,
            cloud_enabled,
        );
        core.state_machine = AgentStateMachine::recover_suspended(
            checkpoint.task_id.clone(),
            checkpoint.budget.action_used,
            checkpoint.budget.action_limit,
        )?;
        core.recovery_gate = RecoveryGate::AwaitingDecision;
        core.recovery_objective_template = Some(checkpoint.objective.text.clone());
        core.recovery_strategy_template = Some(checkpoint.strategy.text.clone());
        core.recovery_required_templates
            .push(RecoveryInputTemplate {
                id: "strategy".into(),
                text: checkpoint.strategy.text.clone(),
                needs_user_input: checkpoint.strategy.needs_user_input,
            });
        if let Some(expected) = &checkpoint.pending_expectation {
            core.recovery_required_templates
                .push(RecoveryInputTemplate {
                    id: "pending_expectation".into(),
                    text: expected.text.clone(),
                    needs_user_input: expected.needs_user_input,
                });
        }
        for attempt in &checkpoint.attempts {
            for (part, text) in [
                ("hypothesis", &attempt.hypothesis),
                ("expected_effect", &attempt.expected_effect),
                ("strategy", &attempt.strategy),
            ] {
                core.recovery_required_templates
                    .push(RecoveryInputTemplate {
                        id: format!("attempt:{}:{part}", attempt.action_id),
                        text: text.text.clone(),
                        needs_user_input: text.needs_user_input,
                    });
            }
        }
        // Restoring objective slots does not supply a different strategy,
        // pending expectation or historical attempt. Keep that dependency
        // separate so the objective-only API cannot clear the aggregate gate.
        core.recovery_additional_information_missing = checkpoint.strategy.needs_user_input
            || checkpoint
                .pending_expectation
                .as_ref()
                .is_some_and(|text| text.needs_user_input)
            || checkpoint.attempts.iter().any(|attempt| {
                attempt.hypothesis.needs_user_input
                    || attempt.strategy.needs_user_input
                    || attempt.expected_effect.needs_user_input
            });
        core.recovery_information_missing = checkpoint.objective.needs_user_input
            || checkpoint.strategy.needs_user_input
            || checkpoint
                .pending_expectation
                .as_ref()
                .is_some_and(|text| text.needs_user_input)
            || checkpoint.attempts.iter().any(|attempt| {
                attempt.hypothesis.needs_user_input
                    || attempt.strategy.needs_user_input
                    || attempt.expected_effect.needs_user_input
            });
        Ok(core)
    }

    /// Called only after the host accepts an explicit recovery decision. It
    /// grants no action and cannot release the fresh-observation barrier.
    pub fn validate_recovery_decision(&self) -> Result<(), String> {
        if self.recovery_information_missing {
            return Err("recovery requires information removed by redaction".into());
        }
        if self.recovery_gate != RecoveryGate::AwaitingDecision
            || self.state().status != "Suspended"
        {
            return Err("task is not awaiting recovery decision".into());
        }
        Ok(())
    }

    pub fn accept_recovery_decision(&mut self) -> Result<(), String> {
        self.validate_recovery_decision()?;
        self.recovery_gate = RecoveryGate::AwaitingObservation;
        self.recovery_objective_template = None;
        Ok(())
    }

    /// The sidecar must first reconcile the historical effect as uncertain and
    /// independently assess the current goal, then commit/read back its minimized
    /// checkpoint before accepting this decision. This validates restored slots
    /// only; it grants no action and cannot release the observation barrier.
    pub fn validate_recovery_decision_with_input(&self, objective: &str) -> Result<(), String> {
        if self.recovery_gate != RecoveryGate::AwaitingDecision
            || self.state().status != "Suspended"
        {
            return Err("task is not awaiting recovery decision".into());
        }
        if self.recovery_additional_information_missing || self.recovery_field_templates.is_some() {
            return Err("recovery requires additional removed information".into());
        }
        let original = self
            .recovery_objective_template
            .as_deref()
            .ok_or("recovery input template unavailable")?;
        validate_recovery_input_objective(original, objective).map_err(str::to_string)
    }
    pub fn accept_recovery_decision_with_input(&mut self, objective: &str) -> Result<(), String> {
        self.validate_recovery_decision_with_input(objective)?;
        self.recovery_information_missing = false;
        self.recovery_objective_template = None;
        self.recovery_gate = RecoveryGate::AwaitingObservation;
        Ok(())
    }

    /// Bind the native checkpoint's complete per-field provenance once, before
    /// accepting input. No caller-supplied replacement can redefine templates.
    pub fn bind_recovery_input_fields(
        &mut self,
        fields: Vec<RecoveryInputTemplate>,
    ) -> Result<(), String> {
        if self.recovery_gate != RecoveryGate::AwaitingDecision
            || self.state().status != "Suspended"
            || self.recovery_field_templates.is_some()
        {
            return Err("recovery input fields cannot be rebound".into());
        }
        validate_input_template_order(&fields)?;
        if Some(fields[0].text.as_str()) != self.recovery_objective_template.as_deref()
            || Some(fields[1].text.as_str()) != self.recovery_strategy_template.as_deref()
            || fields.iter().any(|f| f.needs_user_input) != self.recovery_information_missing
        {
            return Err("recovery input fields do not match checkpoint".into());
        }
        if self.recovery_required_templates.iter().any(|required| {
            fields
                .iter()
                .find(|field| field.id == required.id)
                .is_none_or(|field| {
                    field.text != required.text
                        || required.needs_user_input && !field.needs_user_input
                })
        }) {
            return Err("recovery input fields changed checkpoint context".into());
        }
        self.recovery_field_templates = Some(fields);
        Ok(())
    }
    pub fn validate_recovery_decision_with_fields(
        &self,
        objective: &str,
        fields: &[RecoveryInputRestoration],
    ) -> Result<(), String> {
        if self.recovery_gate != RecoveryGate::AwaitingDecision
            || self.state().status != "Suspended"
        {
            return Err("task is not awaiting recovery decision".into());
        }
        let source = self
            .recovery_field_templates
            .as_ref()
            .ok_or("recovery input field provenance unavailable")?;
        if fields.len() != source.len()
            || fields.first().is_none_or(|f| f.text != objective)
            || !source.iter().any(|f| f.needs_user_input)
        {
            return Err("recovery input field set incomplete".into());
        }
        for (template, restored) in source.iter().zip(fields) {
            if restored.id != template.id {
                return Err("recovery input field identity changed".into());
            }
            if template.needs_user_input {
                validate_recovery_input_objective(&template.text, &restored.text)
                    .map_err(str::to_string)?;
            } else if restored.text != template.text {
                return Err("recovery input changed public field".into());
            }
        }
        Ok(())
    }
    pub fn accept_recovery_decision_with_fields(
        &mut self,
        objective: &str,
        fields: &[RecoveryInputRestoration],
    ) -> Result<(), String> {
        self.validate_recovery_decision_with_fields(objective, fields)?;
        self.recovery_information_missing = false;
        self.recovery_additional_information_missing = false;
        self.recovery_objective_template = None;
        self.recovery_strategy_template = None;
        self.recovery_field_templates = None;
        self.recovery_required_templates.clear();
        self.recovery_gate = RecoveryGate::AwaitingObservation;
        Ok(())
    }

    /// The sidecar must supply an independently validated NEW scope/observation;
    /// process_dom_nodes alone deliberately cannot reopen a recovered task.
    pub fn reconcile_recovery_observation(
        &mut self,
        nodes: Vec<DOMNodePayload>,
    ) -> Result<Vec<DOMNodePayload>, String> {
        if self.recovery_gate != RecoveryGate::AwaitingObservation
            || self.state().status != "Suspended"
        {
            return Err("explicit recovery decision required".into());
        }
        let nodes = self.process_dom_nodes(nodes);
        self.recovery_gate = RecoveryGate::Clear;
        // Remain suspended: a sidecar must check its preserved planning budget
        // and reconcile any unknown effect before allowing Planning.
        Ok(nodes)
    }

    pub fn classify_instruction(&self, instruction: &str) -> IntentRoute {
        self.router.classify_instruction(instruction)
    }

    pub fn process_dom_nodes(&mut self, nodes: Vec<DOMNodePayload>) -> Vec<DOMNodePayload> {
        let nodes = DOMParserEngine::filter_and_index_nodes(nodes);
        self.targets = nodes.iter().map(|node| node.target_id).collect();
        self.current_nodes = nodes.clone();
        self.action_queue.clear();
        nodes
    }

    /// Read-only preflight shared with enqueue; never reserves an action or budget.
    pub fn validate_action(&self, action: &AgentActionCommand) -> Result<(), String> {
        if self.recovery_gate != RecoveryGate::Clear {
            return Err("recovered task requires decision and fresh observation".into());
        }
        if let Some(id) = action.target_id {
            if !self.targets.contains(&id) {
                return Err("Target absent from current observation".into());
            }
        }
        self.action_queue.validate_action(action)
    }

    pub fn enqueue_action(&mut self, action: AgentActionCommand) -> Result<(), String> {
        self.validate_action(&action)?;
        self.action_queue.push(action)
    }

    pub fn pop_action(&mut self) -> Option<AgentActionCommand> {
        self.action_queue.pop()
    }

    pub fn state(&self) -> AgentRuntimeState {
        AgentRuntimeState {
            task_id: self.state_machine.task_id().to_string(),
            status: self.state_machine.current_state().as_str().to_string(),
            step_count: self.state_machine.step_count(),
            active_url: self.active_url.clone(),
            last_action: self.last_action.clone(),
            error_message: match self.state_machine.current_state() {
                AgentState::Failed(message) => Some(message.clone()),
                AgentState::Cancelled(reason) => Some(reason.clone()),
                _ => None,
            },
            help_message: match self.state_machine.current_state() {
                AgentState::WaitingForHelp(message) => Some(message.clone()),
                _ => None,
            },
            suspension_reason: match self.state_machine.current_state() {
                AgentState::Suspended(reason) => Some(*reason),
                _ => None,
            },
        }
    }

    pub fn set_active_url(&mut self, url: String) {
        self.active_url = url;
    }

    pub fn current_nodes_json(&self) -> String {
        serde_json::to_string(&self.current_nodes).unwrap_or_else(|_| "[]".into())
    }

    pub fn current_nodes(&self) -> &[DOMNodePayload] {
        &self.current_nodes
    }

    pub fn current_node(&self, target_id: Option<u32>) -> Option<&DOMNodePayload> {
        let id = target_id?;
        self.current_nodes.iter().find(|node| node.target_id == id)
    }

    pub fn save_session_checkpoint(
        &mut self,
        profile_id: &str,
        session_id: &str,
        url: &str,
        title: &str,
        summary: &str,
    ) -> Result<i64, String> {
        self.l2_session
            .save_checkpoint(profile_id, session_id, url, title, summary)
            .map_err(|error| error.to_string())
    }

    pub fn record_result(&mut self, action: AgentActionCommand, summary: String, url: String) {
        self.record_result_with_provenance(action, summary, url, None);
    }

    pub fn record_result_with_provenance(
        &mut self,
        action: AgentActionCommand,
        summary: String,
        url: String,
        provenance: Option<ActionProvenance>,
    ) {
        self.active_url = url;
        self.last_action = Some(action.clone());
        self.l1_memory.push(StepMemoryRecord {
            step_index: self.state_machine.step_count(),
            action,
            result_summary: summary,
            timestamp_ms: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_millis() as u64,
            provenance,
        });
    }

    pub fn history_json(&self) -> String {
        serde_json::to_string(self.l1_memory.get_history()).unwrap_or_else(|_| "[]".into())
    }

    pub fn append_latest_result_assessment(&mut self, assessment: &str) {
        self.l1_memory.append_latest_result_assessment(assessment);
    }

    pub fn open_session_memory(&mut self, db_path: &str) -> Result<(), String> {
        self.l2_session = SessionMemoryL2::open(db_path).map_err(|error| error.to_string())?;
        Ok(())
    }

    pub fn save_verified_experience(
        &self,
        profile_id: &str,
        objective_tokens: &[String],
        experience: &VerifiedExperience,
    ) -> Result<i64, String> {
        self.l2_session
            .save_verified_experience(profile_id, objective_tokens, experience)
            .map_err(|error| error.to_string())
    }

    pub fn save_verified_experience_once(
        &self,
        profile_id: &str,
        objective_tokens: &[String],
        experience: &VerifiedExperience,
    ) -> Result<i64, String> {
        self.l2_session
            .save_verified_experience_once(profile_id, objective_tokens, experience)
            .map_err(|error| error.to_string())
    }

    pub fn relevant_experiences(
        &self,
        profile_id: &str,
        objective_tokens: &[String],
        observed_action_outcomes: &[crate::memory::ExperienceOutcome],
        domain_hint: &str,
        limit: usize,
    ) -> Result<Vec<VerifiedExperience>, String> {
        self.l2_session
            .get_relevant_experiences(
                profile_id,
                objective_tokens,
                observed_action_outcomes,
                domain_hint,
                limit,
            )
            .map_err(|error| error.to_string())
    }

    pub fn history_len(&self) -> u32 {
        self.l1_memory.get_history().len() as u32
    }

    pub fn transition(&mut self, next_state: AgentState) -> Result<(), String> {
        if self.recovery_gate != RecoveryGate::Clear
            && !matches!(
                next_state,
                AgentState::Cancelled(_) | AgentState::Suspended(_)
            )
        {
            return Err("recovered task requires decision and fresh observation".into());
        }
        self.state_machine.transition(next_state)
    }

    pub fn extend_action_budget(&mut self, additional_steps: u32) -> Result<(), String> {
        if self.recovery_gate != RecoveryGate::Clear {
            return Err("recovered task requires decision and fresh observation".into());
        }
        self.state_machine.extend_max_steps(additional_steps)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::BoundingBox;

    fn node(target_id: u32) -> DOMNodePayload {
        DOMNodePayload {
            target_id,
            node_id: format!("node-{target_id}"),
            role: "button".into(),
            name: Some("Continue".into()),
            description: None,
            value: None,
            is_actionable: true,
            interaction_context: None,
            bounding_box: Some(BoundingBox::new(10.0, 20.0, 80.0, 24.0)),
        }
    }

    fn click(target_id: u32) -> AgentActionCommand {
        AgentActionCommand {
            action_id: "action-1".into(),
            action_type: "click".into(),
            target_id: Some(target_id),
            x: None,
            y: None,
            value: None,
            thought: None,
            effect_dependency: None,
        }
    }

    #[test]
    fn core_owns_state_and_only_queues_targets_from_the_latest_observation() {
        let mut core = AgentRuntimeCore::new("task-1", 10, false);
        core.transition(AgentState::Planning).unwrap();
        assert_eq!(core.state().status, "Planning");

        let nodes = core.process_dom_nodes(vec![node(7)]);
        assert_eq!(nodes.len(), 1);
        assert!(core.enqueue_action(click(7)).is_ok());
        assert_eq!(core.pop_action().unwrap().target_id, Some(7));
        assert_eq!(
            core.enqueue_action(click(8)).unwrap_err(),
            "Target absent from current observation"
        );

        core.process_dom_nodes(vec![node(9)]);
        assert_eq!(
            core.enqueue_action(click(7)).unwrap_err(),
            "Target absent from current observation"
        );
    }
    #[test]
    fn operational_suspension_preserves_used_budget_and_requires_explicit_recovery() {
        let mut core = AgentRuntimeCore::new("task", 4, false);
        core.transition(AgentState::Planning).unwrap();
        core.transition(AgentState::Executing).unwrap();
        let used = core.state().step_count;
        core.suspend_for_operational_recovery().unwrap();
        assert_eq!(core.state().step_count, used);
        assert_eq!(core.state().status, "Suspended");
        assert!(core.extend_action_budget(4).is_err());
        assert!(core.transition(AgentState::Planning).is_err());
        assert!(core.current_nodes().is_empty());
        assert!(core.state().last_action.is_none());
    }
    #[test]
    fn read_only_action_preflight_preserves_queue_budget_and_recovery_gate() {
        let mut core=AgentRuntimeCore::new("preflight",4,false);
        core.process_dom_nodes(vec![node(7)]);
        let action=click(7);let before=core.state();
        assert!(core.validate_action(&action).is_ok());
        assert_eq!(core.state().step_count,before.step_count);assert!(core.pop_action().is_none());
        assert!(core.validate_action(&click(99)).is_err());
        core.enqueue_action(action.clone()).unwrap();assert_eq!(core.pop_action().unwrap(),action);
        core.recovery_gate=RecoveryGate::AwaitingObservation;
        assert!(core.validate_action(&action).is_err());assert!(core.enqueue_action(action).is_err());assert!(core.pop_action().is_none());
    }

}
