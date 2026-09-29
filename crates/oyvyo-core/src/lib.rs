#![deny(clippy::all)]

pub mod action;
pub mod dom;
pub mod memory;
pub mod router;
pub mod state;
pub mod types;

use action::{ActionQueue, SafetyPolicy};
use dom::DOMParserEngine;
use memory::{SessionMemoryL2, WorkingMemoryL1, StepMemoryRecord};
use napi_derive::napi;
use router::{IntentRoute, LayaCoreRouter};
use serde::{Deserialize, Serialize};
use state::{AgentState, AgentStateMachine};
use std::collections::HashSet;
use types::{AgentActionCommand, AgentRuntimeState, DOMNodePayload};

#[derive(Serialize, Deserialize, Debug, Clone)]
#[napi(object)]
pub struct NativeAXNode {
    pub node_id: String,
    pub role: String,
    pub name: Option<String>,
    pub description: Option<String>,
    pub value: Option<String>,
    pub is_actionable: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[napi(object)]
pub struct ScoredAXNode {
    pub node_id: String,
    pub score: f64,
    pub match_reason: String,
}

#[napi]
pub fn normalize_ax_node(role: String, name: Option<String>) -> bool {
    let actionable_roles = [
        "button",
        "link",
        "textbox",
        "searchbox",
        "checkbox",
        "combobox",
        "menuitem",
        "radio",
        "tab",
        "switch",
        "slider",
    ];
    let lower_role = role.to_lowercase();
    actionable_roles.contains(&lower_role.as_str())
        || (name.is_some() && lower_role != "generic" && lower_role != "none")
}

fn tokenize(text: &str) -> HashSet<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() >= 2)
        .map(|s| s.to_string())
        .collect()
}

fn calculate_token_similarity(text: &str, query: &str) -> f64 {
    let text_tokens = tokenize(text);
    let query_tokens = tokenize(query);

    if text_tokens.is_empty() || query_tokens.is_empty() {
        return 0.0;
    }

    let intersection_count = text_tokens.intersection(&query_tokens).count();
    let union_count = text_tokens.union(&query_tokens).count();

    if union_count == 0 {
        return 0.0;
    }

    let jaccard = (intersection_count as f64) / (union_count as f64);
    let query_coverage = (intersection_count as f64) / (query_tokens.len() as f64);

    0.7 * query_coverage + 0.3 * jaccard
}

#[napi]
pub fn calculate_semantic_relevance(text: String, query: String) -> f64 {
    let text_lower = text.trim().to_lowercase();
    let query_lower = query.trim().to_lowercase();

    if text_lower.is_empty() || query_lower.is_empty() {
        return 0.0;
    }

    if text_lower == query_lower {
        return 1.0;
    }

    if text_lower.contains(&query_lower) {
        return 0.8;
    }

    if query_lower.contains(&text_lower) {
        return 0.8;
    }

    calculate_token_similarity(&text_lower, &query_lower)
}

#[napi]
pub fn rank_ax_nodes_by_relevance(
    nodes: Vec<NativeAXNode>,
    query: String,
    limit: Option<u32>,
    min_score: Option<f64>,
) -> Vec<ScoredAXNode> {
    let threshold = min_score.unwrap_or(0.25);
    let max_results = limit.unwrap_or(10) as usize;

    let mut scored: Vec<ScoredAXNode> = nodes
        .into_iter()
        .filter_map(|node| {
            let mut highest_score = 0.0;
            let mut best_reason = String::from("none");

            if let Some(ref name) = node.name {
                let name_score = calculate_semantic_relevance(name.clone(), query.clone());
                if name_score > highest_score {
                    highest_score = name_score;
                    best_reason = format!("name_match: {}", name);
                }
            }

            if let Some(ref desc) = node.description {
                let desc_score = calculate_semantic_relevance(desc.clone(), query.clone()) * 0.95;
                if desc_score > highest_score {
                    highest_score = desc_score;
                    best_reason = format!("description_match: {}", desc);
                }
            }

            if let Some(ref val) = node.value {
                let val_score = calculate_semantic_relevance(val.clone(), query.clone()) * 0.85;
                if val_score > highest_score {
                    highest_score = val_score;
                    best_reason = format!("value_match: {}", val);
                }
            }

            let role_score = calculate_semantic_relevance(node.role.clone(), query.clone()) * 0.7;
            if role_score > highest_score {
                highest_score = role_score;
                best_reason = format!("role_match: {}", node.role);
            }

            if node.is_actionable && highest_score > 0.3 {
                highest_score = (highest_score + 0.05).min(1.0);
            }

            if highest_score >= threshold {
                Some(ScoredAXNode {
                    node_id: node.node_id,
                    score: (highest_score * 1000.0).round() / 1000.0,
                    match_reason: best_reason,
                })
            } else {
                None
            }
        })
        .collect();

    scored.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    scored.truncate(max_results);
    scored
}

/// NAPI Native Agent Runtime Wrapper for Node.js / Electron
#[napi]
pub struct NativeAgenticRuntime {
    state_machine: AgentStateMachine,
    action_queue: ActionQueue,
    l1_memory: WorkingMemoryL1,
    l2_session: SessionMemoryL2,
    router: LayaCoreRouter,
    active_url: String,
    targets: HashSet<u32>,
    last_action: Option<AgentActionCommand>,
}

#[napi]
impl NativeAgenticRuntime {
    #[napi(constructor)]
    pub fn new(task_id: String, max_steps: Option<u32>, is_cloud_enabled: Option<bool>) -> Self {
        Self {
            state_machine: AgentStateMachine::new(task_id, max_steps.unwrap_or(25)),
            action_queue: ActionQueue::new(SafetyPolicy::default()),
            l1_memory: WorkingMemoryL1::new(50),
            l2_session: SessionMemoryL2::in_memory().unwrap(),
            router: LayaCoreRouter::new(is_cloud_enabled.unwrap_or(true)),
            active_url: String::new(),
            targets: HashSet::new(),
            last_action: None,
        }
    }

    #[napi]
    pub fn classify_instruction(&self, instruction: String) -> String {
        match self.router.classify_instruction(&instruction) {
            IntentRoute::DirectLocalAction => "DirectLocalAction".into(),
            IntentRoute::ComplexCloudEscalation => "ComplexCloudEscalation".into(),
            IntentRoute::DirectChat => "DirectChat".into(),
        }
    }

    #[napi]
    pub fn process_dom_nodes(&mut self, nodes: Vec<DOMNodePayload>) -> Vec<DOMNodePayload> {
        let nodes = DOMParserEngine::filter_and_index_nodes(nodes);
        self.targets = nodes.iter().map(|n| n.target_id).collect();
        self.action_queue.clear();
        nodes
    }

    #[napi]
    pub fn push_action(&mut self, action: AgentActionCommand) -> Result<(), napi::Error> {
        if let Some(id) = action.target_id {
            if !self.targets.contains(&id) { return Err(napi::Error::from_reason("Target absent from current observation")); }
        }
        self.action_queue
            .push(action)
            .map_err(|e| napi::Error::from_reason(e))
    }

    #[napi]
    pub fn pop_action(&mut self) -> Option<AgentActionCommand> {
        self.action_queue.pop()
    }

    #[napi]
    pub fn get_state(&self) -> AgentRuntimeState {
        AgentRuntimeState {
            task_id: self.state_machine.task_id().to_string(),
            status: self.state_machine.current_state().as_str().to_string(),
            step_count: self.state_machine.step_count(),
            active_url: self.active_url.clone(),
            last_action: self.last_action.clone(),
            error_message: match self.state_machine.current_state() {
                AgentState::Failed(msg) => Some(msg.clone()),
                _ => None,
            },
        }
    }

    #[napi]
    pub fn save_session_checkpoint(
        &mut self,
        session_id: String,
        url: String,
        title: String,
        summary: String,
    ) -> Result<i64, napi::Error> {
        self.l2_session
            .save_checkpoint(&session_id, &url, &title, &summary)
            .map_err(|e| napi::Error::from_reason(e.to_string()))
    }

    #[napi]
    pub fn record_result(&mut self, action: AgentActionCommand, summary: String, url: String) {
        self.active_url = url;
        self.last_action = Some(action.clone());
        self.l1_memory.push(StepMemoryRecord {
            step_index: self.state_machine.step_count(), action,
            result_summary: summary,
            timestamp_ms: std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap_or_default().as_millis() as u64,
        });
    }

    #[napi]
    pub fn get_history(&self) -> String {
        serde_json::to_string(self.l1_memory.get_history()).unwrap_or_else(|_| "[]".into())
    }

    #[napi]
    pub fn open_session_memory(&mut self, db_path: String) -> Result<(), napi::Error> {
        self.l2_session = SessionMemoryL2::open(&db_path).map_err(|e| napi::Error::from_reason(e.to_string()))?;
        Ok(())
    }

    #[napi]
    pub fn get_l1_step_count(&self) -> u32 {
        self.l1_memory.get_history().len() as u32
    }

    #[napi]
    pub fn transition_state(&mut self, next_state: String) -> Result<(), napi::Error> {
        let state = match next_state.as_str() {
            "Planning" => AgentState::Planning,
            "Executing" => AgentState::Executing,
            "WaitingApproval" => AgentState::WaitingApproval,
            "Paused" => AgentState::Paused,
            "Completed" => AgentState::Completed,
            "Idle" => AgentState::Idle,
            s if s.starts_with("Failed") => AgentState::Failed(s.to_string()),
            _ => return Err(napi::Error::from_reason("Invalid state name")),
        };

        self.state_machine
            .transition(state)
            .map_err(|e| napi::Error::from_reason(e))
    }
}
