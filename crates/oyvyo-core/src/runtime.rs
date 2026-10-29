use crate::action::{ActionQueue, SafetyPolicy};
use crate::dom::DOMParserEngine;
use crate::memory::{
    ActionProvenance, SessionMemoryL2, StepMemoryRecord, VerifiedExperience, WorkingMemoryL1,
};
use crate::router::{IntentRoute, HeuristicIntentRouter};
use crate::state::{AgentState, AgentStateMachine};
use crate::types::{AgentActionCommand, AgentRuntimeState, DOMNodePayload};
use std::collections::HashSet;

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
        }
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

    pub fn enqueue_action(&mut self, action: AgentActionCommand) -> Result<(), String> {
        if let Some(id) = action.target_id {
            if !self.targets.contains(&id) {
                return Err("Target absent from current observation".into());
            }
        }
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
        self.state_machine.transition(next_state)
    }

    pub fn extend_action_budget(&mut self, additional_steps: u32) -> Result<(), String> {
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
}
