mod browser_import;
mod laya_runtime;
mod model_download;
mod model_runtime;
mod protocol;
mod providers;
mod session_storage;

use model_runtime::{LocalModel, ModelRuntime};
use oyvyo_core::action::{
    evaluate_action_permission, ActionRisk, PermissionDecision, PermissionRule,
};
use oyvyo_core::memory::ActionProvenance;
use oyvyo_core::router::{IntentRoute, LayaCoreRouter};
use oyvyo_core::runtime::AgentRuntimeCore;
use oyvyo_core::state::AgentState;
use oyvyo_core::types::{AgentActionCommand, DOMNodePayload};
use protocol::{
    validate_request, ActionPlannerConfig, ErrorEnvelope, Event, EventEnvelope, Request,
    RequestEnvelope, Response, ResponseEnvelope, MAX_LINE_BYTES, PROTOCOL_VERSION,
};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{self, BufRead, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex};

#[derive(Clone)]
struct LayaState {
    state: String,
    error: Option<String>,
    file: Option<String>,
    received: Option<u64>,
    total: Option<u64>,
}

impl Default for LayaState {
    fn default() -> Self {
        Self {
            state: "unavailable".into(),
            error: None,
            file: None,
            received: None,
            total: None,
        }
    }
}

enum LayaCommand {
    Prepare,
    Decide {
        input: serde_json::Value,
        questions: serde_json::Value,
        reply: mpsc::Sender<Result<serde_json::Value, String>>,
    },
}

#[derive(Default)]
struct LayaService {
    state: Arc<Mutex<LayaState>>,
    cancelled: Arc<AtomicBool>,
    commands: Option<mpsc::Sender<LayaCommand>>,
}

impl LayaService {
    fn start_from_env() -> Self {
        let Some(model_dir) = std::env::var_os("OYVYO_LAYA_MODEL_DIR").map(PathBuf::from) else {
            return Self::default();
        };
        let Some(runtime) = std::env::var_os("OYVYO_ONNXRUNTIME").map(PathBuf::from) else {
            return Self::default();
        };
        let (commands, receiver) = mpsc::channel();
        let cancelled = Arc::new(AtomicBool::new(false));
        let worker_cancelled = Arc::clone(&cancelled);
        let state = Arc::new(Mutex::new(LayaState {
            state: "loading".into(),
            error: None,
            file: None,
            received: None,
            total: None,
        }));
        let worker_state = Arc::clone(&state);
        let worker_model_dir = model_dir.clone();
        let worker_runtime = runtime.clone();
        let spawn_result = std::thread::Builder::new()
            .name("oyvyo-laya-runtime".into())
            // ONNX graph initialization and tokenizer setup can use deep native
            // call stacks; the platform default is too small for this model.
            .stack_size(16 * 1024 * 1024)
            .spawn(move || {
                let mut model: Option<laya_runtime::LayaModel> = None;
                while let Ok(command) = receiver.recv() {
                    match command {
                        LayaCommand::Prepare => {
                            if model.is_some() {
                                continue;
                            }
                            set_laya_state(&worker_state, "verifying", None);
                            let download_result = laya_runtime::ensure_bundle_download(
                                &worker_model_dir,
                                &worker_cancelled,
                                |file, received, total| {
                                    set_laya_progress(&worker_state, file, received, total)
                                },
                            );
                            if let Err(error) = download_result {
                                eprintln!("Laya model bundle unavailable: {error}");
                                set_laya_state(&worker_state, "error", Some(error));
                                continue;
                            }
                            set_laya_state(&worker_state, "loading", None);
                            match laya_runtime::LayaModel::load(&worker_model_dir, &worker_runtime)
                            {
                                Ok(loaded) => {
                                    model = Some(loaded);
                                    set_laya_state(&worker_state, "ready", None);
                                }
                                Err(error) => {
                                    eprintln!("Laya runtime unavailable: {error}");
                                    set_laya_state(&worker_state, "error", Some(error));
                                }
                            }
                        }
                        LayaCommand::Decide {
                            input,
                            questions,
                            reply,
                        } => {
                            let result = model
                                .as_mut()
                                .ok_or_else(|| "Laya is not ready".to_string())
                                .and_then(|model| model.system_one(&input, &questions));
                            let _ = reply.send(result);
                        }
                    }
                }
            });
        if let Err(error) = spawn_result {
            set_laya_state(
                &state,
                "error",
                Some(format!("Unable to start Laya worker: {error}")),
            );
            return Self {
                state,
                cancelled,
                commands: None,
            };
        }
        let service = Self {
            state,
            cancelled,
            commands: Some(commands),
        };
        if let Some(commands) = &service.commands {
            let _ = commands.send(LayaCommand::Prepare);
        }
        service
    }

    fn status(&self) -> LayaState {
        self.state
            .lock()
            .map(|state| state.clone())
            .unwrap_or_else(|_| LayaState {
                state: "error".into(),
                error: Some("Laya status lock was poisoned".into()),
                file: None,
                received: None,
                total: None,
            })
    }

    fn decide(
        &self,
        input: serde_json::Value,
        questions: serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        let status = self.status();
        if status.state != "ready" {
            return Err(status
                .error
                .unwrap_or_else(|| format!("Laya is {}", status.state)));
        }
        let commands = self
            .commands
            .as_ref()
            .ok_or_else(|| "Laya worker is unavailable".to_string())?;
        let (reply, response) = mpsc::channel();
        commands
            .send(LayaCommand::Decide {
                input,
                questions,
                reply,
            })
            .map_err(|_| "Laya worker stopped".to_string())?;
        response
            .recv()
            .map_err(|_| "Laya worker dropped its response".to_string())?
    }

    fn prepare(&self) {
        if matches!(self.status().state.as_str(), "error" | "unavailable") {
            self.cancelled.store(false, Ordering::Relaxed);
            if let Some(commands) = &self.commands {
                set_laya_state(&self.state, "downloading", None);
                let _ = commands.send(LayaCommand::Prepare);
            }
        }
    }

    fn cancel_inflight(&self) {
        self.cancelled.store(true, Ordering::Relaxed);
    }
}

fn set_laya_state(state: &Mutex<LayaState>, next: &str, error: Option<String>) {
    if let Ok(mut state) = state.lock() {
        state.state = next.into();
        state.error = error;
        state.file = None;
        state.received = None;
        state.total = None;
    }
}

fn set_laya_progress(state: &Mutex<LayaState>, file: &str, received: u64, total: u64) {
    if let Ok(mut state) = state.lock() {
        state.state = "downloading".into();
        state.file = Some(file.into());
        state.received = Some(received);
        state.total = Some(total);
    }
}

fn read_bounded_line<R: BufRead>(reader: &mut R) -> io::Result<Option<Vec<u8>>> {
    let mut line = Vec::new();
    loop {
        let available = reader.fill_buf()?;
        if available.is_empty() {
            return if line.is_empty() {
                Ok(None)
            } else {
                Ok(Some(line))
            };
        }
        let newline = available.iter().position(|byte| *byte == b'\n');
        let take = newline.map_or(available.len(), |idx| idx + 1);
        if line.len().saturating_add(take) > MAX_LINE_BYTES {
            reader.consume(take);
            if newline.is_none() {
                loop {
                    let (consumed, found_newline) = {
                        let chunk = reader.fill_buf()?;
                        if chunk.is_empty() {
                            break;
                        }
                        match chunk.iter().position(|byte| *byte == b'\n') {
                            Some(idx) => (idx + 1, true),
                            None => (chunk.len(), false),
                        }
                    };
                    reader.consume(consumed);
                    if found_newline {
                        break;
                    }
                }
            }
            return Err(io::Error::new(
                io::ErrorKind::InvalidData,
                "protocol line exceeds 1 MiB",
            ));
        }
        line.extend_from_slice(&available[..take]);
        reader.consume(take);
        if newline.is_some() {
            return Ok(Some(line));
        }
    }
}

fn write_json_line<W: Write, T: serde::Serialize>(writer: &mut W, value: &T) -> io::Result<()> {
    serde_json::to_writer(&mut *writer, value)?;
    writer.write_all(b"\n")?;
    writer.flush()
}

struct AgentObservation {
    profile_id: String,
    tab_id: String,
    generation: u64,
    observed_at_ms: u64,
    fingerprint: String,
    url: String,
    title: String,
    page_text: String,
    fields: Vec<serde_json::Value>,
}

struct AgentTask {
    core: AgentRuntimeCore,
    instruction: String,
    permission_rules: Vec<PermissionRule>,
    profile_id: String,
    tab_id: String,
    observation: Option<AgentObservation>,
    pending_action: Option<(AgentActionCommand, u64)>,
    pending_risk: Option<ActionRisk>,
    pending_permission: Option<PermissionDecision>,
    pending_authorized: bool,
    failures: u8,
    previous_action_signature: Option<String>,
    previous_observation_signature: Option<String>,
    repeated_without_progress: u8,
    successful_spa_target: Option<(String, String)>,
    explicit_completion_quote: Option<(String, u64)>,
    cancelled: Arc<AtomicBool>,
}

fn explicit_completion_quote(instruction: &str) -> Option<String> {
    let normalized = instruction.to_lowercase();
    if !normalized.contains("exact text")
        || !(normalized.contains("confirm")
            || normalized.contains("success")
            || normalized.contains("complete"))
    {
        return None;
    }
    for delimiter in ['\'', '"'] {
        let mut parts = instruction.split(delimiter);
        if parts.next().is_none() {
            continue;
        }
        if let Some(quote) = parts.next().map(str::trim).filter(|quote| quote.len() >= 3) {
            return Some(quote.to_string());
        }
    }
    None
}

const MAX_ACTION_PROMPT_BYTES: usize = 7_000;

fn truncate_utf8(value: &str, max_bytes: usize) -> &str {
    if value.len() <= max_bytes {
        return value;
    }
    let boundary = value
        .char_indices()
        .map(|(index, character)| index + character.len_utf8())
        .take_while(|end| *end <= max_bytes)
        .last()
        .unwrap_or(0);
    &value[..boundary]
}

fn clean_context(value: &str, max_bytes: usize) -> String {
    let collapsed = value.split_whitespace().collect::<Vec<_>>().join(" ");
    truncate_utf8(&collapsed, max_bytes).to_string()
}

fn compact_action_fields(fields: &[serde_json::Value], max_bytes: usize) -> String {
    let mut output = String::new();
    for (index, field) in fields.iter().take(20).enumerate() {
        let Some(object) = field.as_object() else {
            continue;
        };
        let values = [
            "type",
            "role",
            "name",
            "placeholder",
            "value",
            "autocomplete",
        ]
        .iter()
        .filter_map(|key| {
            object
                .get(*key)
                .and_then(|value| value.as_str())
                .map(|value| format!("{key}=\"{}\"", clean_context(value, 48)))
        })
        .collect::<Vec<_>>();
        let line = format!("[{}] {}\n", index + 1, values.join(" "));
        if output.len() + line.len() > max_bytes {
            break;
        }
        output.push_str(&line);
    }
    output
}

fn compact_action_controls(
    nodes: &[DOMNodePayload],
    instruction: &str,
    max_bytes: usize,
) -> String {
    let instruction_words = instruction
        .split(|character: char| !character.is_alphanumeric())
        .filter(|word| word.chars().count() >= 3)
        .map(str::to_lowercase)
        .collect::<std::collections::HashSet<_>>();
    let mut ranked = nodes
        .iter()
        .enumerate()
        .map(|(index, node)| {
            let text = [
                node.name.as_deref(),
                node.description.as_deref(),
                node.value.as_deref(),
            ]
            .into_iter()
            .flatten()
            .collect::<Vec<_>>()
            .join(" ");
            let score = text
                .split(|character: char| !character.is_alphanumeric())
                .filter(|word| instruction_words.contains(&word.to_lowercase()))
                .count();
            (score, index, node)
        })
        .collect::<Vec<_>>();
    ranked.sort_by(|(score_a, index_a, _), (score_b, index_b, _)| {
        score_b.cmp(score_a).then_with(|| index_a.cmp(index_b))
    });

    let mut output = String::new();
    for (_, _, node) in ranked {
        let role = clean_context(&node.role, 20);
        let name = clean_context(node.name.as_deref().unwrap_or_default(), 64);
        let description = clean_context(node.description.as_deref().unwrap_or_default(), 48);
        let value = clean_context(node.value.as_deref().unwrap_or_default(), 32);
        let mut line = format!("[{}] {}", node.target_id, role);
        if !name.is_empty() {
            line.push_str(&format!(" \"{name}\""));
        }
        if !description.is_empty() {
            line.push_str(&format!(" ({description})"));
        }
        if !value.is_empty() {
            line.push_str(&format!(" value=\"{value}\""));
        }
        line.push('\n');
        if output.len() + line.len() > max_bytes {
            continue;
        }
        output.push_str(&line);
    }
    output
}

fn compact_action_history(history_json: &str, max_bytes: usize) -> String {
    let Ok(history) = serde_json::from_str::<Vec<serde_json::Value>>(history_json) else {
        return String::new();
    };
    let mut output = String::new();
    for entry in history.iter().rev().take(4).rev() {
        let action = entry.get("action").unwrap_or(&serde_json::Value::Null);
        let action_type = action
            .get("action_type")
            .and_then(serde_json::Value::as_str)
            .unwrap_or("unknown");
        let target = action
            .get("target_id")
            .and_then(serde_json::Value::as_u64)
            .map(|id| format!(" target={id}"))
            .unwrap_or_default();
        let result = entry
            .get("result_summary")
            .and_then(serde_json::Value::as_str)
            .map(|value| clean_context(value, 48))
            .unwrap_or_default();
        let line = format!("{action_type}{target}: {result}\n");
        if output.len() + line.len() > max_bytes {
            continue;
        }
        output.push_str(&line);
    }
    output
}

fn build_action_planner_prompt(
    instruction: &str,
    observation: &AgentObservation,
    nodes: &[DOMNodePayload],
    history_json: &str,
    failures: u8,
) -> String {
    let mut prompt = String::from(
        "You are a browser action planner. Return exactly one JSON object matching the supplied schema, with action fields at the top level (or under a single `action` object). Do not add commentary or any other wrapper. For example: {\"action_type\":\"click\",\"target_id\":12,\"x\":null,\"y\":null,\"value\":null,\"thought\":\"Open the visible search field\"}. Choose one action from click,type,select,key,scroll,navigate,back,wait,visual_ground,finish. Use only target IDs in CURRENT CONTROLS; never invent coordinates. Prefer named visible controls. Use visual_ground only when the observed DOM cannot identify the target. After each action, inspect the fresh page and continue until the user's full request is done. For searches, use a relevant visible search field or choose an appropriate search engine from the user's request and current context. Then inspect results and follow any remaining request. Opening results alone is not completion when more work was requested. Do not repeat actions that made no progress. Finish only with an exact quote of at least 3 characters from current page text proving completion.\n",
    );
    prompt.push_str("TASK:\n");
    prompt.push_str(truncate_utf8(instruction, 1_800));
    prompt.push_str("\nCURRENT PAGE: ");
    prompt.push_str(&clean_context(&observation.url, 300));
    prompt.push(' ');
    prompt.push_str(&clean_context(&observation.title, 160));
    prompt.push_str("\nPAGE TEXT:\n");
    prompt.push_str(&clean_context(&observation.page_text, 1_200));
    prompt.push_str("\nFIELDS:\n");
    prompt.push_str(&compact_action_fields(&observation.fields, 350));
    prompt.push_str("\nCURRENT CONTROLS (prioritized by overlap with the task):\n");
    prompt.push_str(&compact_action_controls(nodes, instruction, 1_900));
    prompt.push_str("\nRECENT ACTION HISTORY:\n");
    prompt.push_str(&compact_action_history(history_json, 300));
    prompt.push_str(&format!("\nFAILED ACTION COUNT: {}", failures));
    debug_assert!(prompt.len() <= MAX_ACTION_PROMPT_BYTES);
    prompt
}

fn reject_denied_action(task: &mut AgentTask, reason: Option<String>) -> Option<Response> {
    if task.pending_action.is_some() {
        return Some(Response::AgentRejected {
            code: "action_pending",
            message: "cannot evaluate a new action while another action is pending".into(),
        });
    }
    let message = reason.unwrap_or_else(|| "Action denied by Rust policy".into());
    let _ = task.core.transition(AgentState::Failed(message.clone()));
    Some(Response::AgentRejected {
        code: "permission_denied",
        message,
    })
}

#[derive(Default)]
struct AgentService {
    tasks: HashMap<String, AgentTask>,
    task_cancellations: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
    models: ModelRuntime,
    model_downloads: Option<model_download::ModelDownloadManager>,
    laya: LayaService,
    profile_storage: Option<session_storage::SessionStorage>,
}

fn parse_action_response(raw: &str) -> Result<AgentActionCommand, String> {
    let start = raw
        .find('{')
        .ok_or_else(|| "model output contained no JSON object".to_string())?;
    let end = raw
        .rfind('}')
        .ok_or_else(|| "model output contained an incomplete JSON object".to_string())?;
    if end < start {
        return Err("model output contained an invalid JSON object".into());
    }
    let value = serde_json::from_str::<serde_json::Value>(&raw[start..=end])
        .map_err(|error| format!("model action JSON failed validation: {error}"))?;
    // Some providers put the single action in an `action` envelope even when
    // asked for the action object. Accept that explicit form, then keep the
    // action payload itself strict through deny_unknown_fields.
    let action_value = match &value {
        serde_json::Value::Object(object) if object.len() == 1 => object
            .get("action")
            .filter(|value| value.is_object())
            .unwrap_or(&value),
        _ => &value,
    };
    let action = serde_json::from_value::<AgentActionCommand>(action_value.clone())
        .map_err(|error| format!("model action JSON failed validation: {error}"))?;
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
        "finish",
    ]
    .contains(&action.action_type.as_str())
    {
        return Err(format!("unsupported action type: {}", action.action_type));
    }
    Ok(action)
}

fn is_duplicate_spa_activation(
    action: &AgentActionCommand,
    node: Option<&DOMNodePayload>,
    previous_target: Option<&(String, String)>,
) -> bool {
    if action.action_type != "click" {
        return false;
    }
    let (Some(node), Some((previous_role, previous_name))) = (node, previous_target) else {
        return false;
    };
    let role = node.role.trim().to_lowercase();
    if !["tab", "menuitem", "link", "a"].contains(&role.as_str()) {
        return false;
    }
    role == *previous_role
        && node
            .name
            .as_deref()
            .unwrap_or_default()
            .trim()
            .to_lowercase()
            == *previous_name
}

fn build_action_retry_prompt(
    base_prompt: &str,
    last_error: &str,
    current_page_text: &str,
) -> String {
    let suffix = if last_error.starts_with("duplicate_spa_activation:") {
        format!(
            "\nPREVIOUS ACTION REJECTED: {}\nCURRENT PAGE AFTER THAT ACTION: {}\nUse the current controls, never repeat the rejected click, and continue the original task. Finish only with exact page evidence.",
            clean_context(last_error, 240),
            clean_context(current_page_text, 500)
        )
    } else {
        format!(
            "\nPrevious output rejected: {}. Return a corrected action using the same task and current controls.",
            clean_context(last_error, 300)
        )
    };
    let base_budget = MAX_ACTION_PROMPT_BYTES.saturating_sub(suffix.len());
    format!("{}{}", truncate_utf8(base_prompt, base_budget), suffix)
}

impl AgentService {
    fn capabilities(&self) -> Vec<&'static str> {
        let mut capabilities = vec![
            "protocol.v2",
            "agent.intent-routing",
            "agent.task-state",
            "agent.action-loop",
            "models.qwen-chat",
            "models.showui-vision",
            "models.catalog-downloads",
            "providers.macro-planning",
            "providers.action-planning",
            "laya.permanent-decision",
            "browser.import",
        ];
        if self.profile_storage.is_some() {
            capabilities.push("profile.storage");
        }
        capabilities
    }

    fn start_task(
        &mut self,
        task_id: String,
        instruction: String,
        cloud_enabled: bool,
        profile_id: String,
        tab_id: String,
        route_override: Option<String>,
        max_steps: Option<u32>,
        permission_rules: Vec<PermissionRule>,
    ) -> Response {
        if let Some(existing) = self.tasks.get(&task_id) {
            return Response::AgentStarted {
                route: "existing_task",
                state: existing.core.state(),
            };
        }
        if profile_id.trim().is_empty() || tab_id.trim().is_empty() {
            return Response::AgentRejected {
                code: "browser_scope_required",
                message: "profile and tab identity are required for agent tasks".into(),
            };
        }
        if self.tasks.values().any(|task| {
            task.profile_id == profile_id
                && task.tab_id == tab_id
                && !matches!(
                    task.core.state().status.as_str(),
                    "Completed" | "Failed" | "Idle"
                )
        }) {
            return Response::AgentRejected {
                code: "tab_busy",
                message: "another active agent task already owns this profile and tab".into(),
            };
        }
        self.prune_terminal_tasks();
        if self.tasks.len() >= 32 {
            return Response::AgentRejected {
                code: "task_capacity_reached",
                message: "sidecar task capacity is full".into(),
            };
        }

        let mut core =
            AgentRuntimeCore::new(task_id.clone(), max_steps.unwrap_or(40), cloud_enabled);
        if let Some(user_data) = std::env::var_os("OYVYO_USER_DATA_DIR") {
            let database = PathBuf::from(user_data)
                .join("state")
                .join("browser-state.sqlite3");
            if let Err(error) = core.open_session_memory(&database.to_string_lossy()) {
                eprintln!("Agent session memory unavailable: {error}");
            }
        }
        let route = match route_override.as_deref() {
            Some("direct_local_action") => IntentRoute::DirectLocalAction,
            Some("complex_cloud_escalation") if cloud_enabled => {
                IntentRoute::ComplexCloudEscalation
            }
            Some("direct_chat") => IntentRoute::DirectChat,
            Some(_) => {
                return Response::AgentRejected {
                    code: "invalid_route",
                    message: "requested route is invalid or unavailable".into(),
                }
            }
            None => core.classify_instruction(&instruction),
        };
        if let Err(error) = core.transition(AgentState::Planning) {
            return Response::AgentRejected {
                code: "invalid_task_state",
                message: error,
            };
        }
        let route_name = match route {
            IntentRoute::DirectLocalAction => "direct_local_action",
            IntentRoute::ComplexCloudEscalation => "complex_cloud_escalation",
            IntentRoute::DirectChat => {
                if let Err(error) = core.transition(AgentState::Completed) {
                    return Response::AgentRejected {
                        code: "invalid_task_state",
                        message: error,
                    };
                }
                "direct_chat"
            }
        };
        let state = core.state();
        let cancelled = Arc::new(AtomicBool::new(false));
        if let Ok(mut cancellations) = self.task_cancellations.lock() {
            cancellations.insert(task_id.clone(), Arc::clone(&cancelled));
        }
        self.tasks.insert(
            task_id,
            AgentTask {
                core,
                instruction,
                permission_rules,
                profile_id,
                tab_id,
                observation: None,
                pending_action: None,
                pending_risk: None,
                pending_permission: None,
                pending_authorized: false,
                failures: 0,
                previous_action_signature: None,
                previous_observation_signature: None,
                repeated_without_progress: 0,
                successful_spa_target: None,
                explicit_completion_quote: None,
                cancelled,
            },
        );
        Response::AgentStarted {
            route: route_name,
            state,
        }
    }

    fn prune_terminal_tasks(&mut self) {
        let terminal_ids: Vec<_> = self
            .tasks
            .iter()
            .filter(|(_, task)| {
                matches!(
                    task.core.state().status.as_str(),
                    "Completed" | "Failed" | "Idle"
                )
            })
            .map(|(task_id, _)| task_id.clone())
            .collect();
        for task_id in terminal_ids {
            self.tasks.remove(&task_id);
            if let Ok(mut cancellations) = self.task_cancellations.lock() {
                cancellations.remove(&task_id);
            }
        }
    }

    fn get_state(&self, task_id: String) -> Response {
        match self.tasks.get(&task_id) {
            Some(task) => Response::AgentState {
                state: task.core.state(),
            },
            None => Response::AgentStateNotFound { task_id },
        }
    }

    fn set_strategy(&mut self, task_id: String, strategy: String) -> Response {
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist".into(),
            };
        };
        if task.pending_action.is_some() {
            return Response::AgentRejected {
                code: "action_pending",
                message: "strategy cannot change while an action is pending".into(),
            };
        }
        if !matches!(task.core.state().status.as_str(), "Planning") {
            return Response::AgentRejected {
                code: "invalid_task_state",
                message: "strategy can only be updated while planning".into(),
            };
        }
        task.instruction = strategy;
        Response::AgentStrategyAccepted
    }

    fn observe(
        &mut self,
        task_id: String,
        profile_id: String,
        tab_id: String,
        generation: u64,
        url: String,
        title: String,
        page_text: String,
        fields: Vec<serde_json::Value>,
        nodes: Vec<DOMNodePayload>,
    ) -> Response {
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist".into(),
            };
        };
        if task.pending_action.is_some() {
            return Response::AgentRejected {
                code: "action_pending",
                message: "record the pending action result before sending another observation"
                    .into(),
            };
        }
        if task.profile_id != profile_id || task.tab_id != tab_id {
            return Response::AgentRejected {
                code: "browser_scope_mismatch",
                message: "observation does not match the task profile and tab".into(),
            };
        }
        if task
            .observation
            .as_ref()
            .is_some_and(|current| generation <= current.generation)
        {
            return Response::AgentRejected {
                code: "stale_observation",
                message: "observation generation must increase monotonically".into(),
            };
        }
        let observed_at_ms = now_ms();
        let observation_bytes =
            serde_json::to_vec(&(&url, &title, &page_text, &fields, &nodes)).unwrap_or_default();
        let fingerprint = format!("{:x}", Sha256::digest(observation_bytes));
        let accepted = task.core.process_dom_nodes(nodes);
        task.core.set_active_url(url.clone());
        task.observation = Some(AgentObservation {
            profile_id,
            tab_id,
            generation,
            observed_at_ms,
            fingerprint,
            url,
            title,
            page_text,
            fields,
        });
        Response::AgentObserved {
            generation,
            accepted_nodes: accepted.len(),
        }
    }

    #[cfg(test)]
    fn next_action(&mut self, task_id: String) -> Response {
        self.next_action_with_planner(task_id, None)
    }

    fn next_action_with_planner(
        &mut self,
        task_id: String,
        action_planner: Option<ActionPlannerConfig>,
    ) -> Response {
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist".into(),
            };
        };
        if task.pending_action.is_some() {
            return Response::AgentRejected {
                code: "action_pending",
                message: "previous action has no result".into(),
            };
        }
        let Some(observation) = task.observation.as_ref() else {
            return Response::AgentRejected {
                code: "observation_required",
                message: "fresh page observation is required before planning".into(),
            };
        };
        let generation = observation.generation;
        if let Some((quote, action_generation)) = task.explicit_completion_quote.as_ref() {
            if generation > *action_generation
                && observation
                    .page_text
                    .to_lowercase()
                    .contains(&quote.to_lowercase())
                && task.failures == 0
            {
                let action = AgentActionCommand {
                    action_id: format!("explicit-completion-{generation}"),
                    action_type: "finish".into(),
                    target_id: None,
                    x: None,
                    y: None,
                    value: Some(quote.clone()),
                    thought: None,
                };
                if let Err(message) = task.core.transition(AgentState::Completed) {
                    return Response::AgentRejected {
                        code: "invalid_task_state",
                        message,
                    };
                }
                return Response::AgentAction {
                    action,
                    profile_id: observation.profile_id.clone(),
                    tab_id: observation.tab_id.clone(),
                    generation,
                    page_origin: origin_of(&observation.url),
                    observed_at_ms: observation.observed_at_ms,
                    observation_fingerprint: observation.fingerprint.clone(),
                    latency_ms: 0,
                    risk: ActionRisk::Read,
                    permission: PermissionDecision::Allow,
                };
            }
        }
        let cancelled = Arc::clone(&task.cancelled);
        let observation_signature = format!(
            "{}|{}|{}|{}",
            observation.url,
            observation.title,
            observation.page_text,
            task.core.current_nodes_json()
        );
        let prompt = build_action_planner_prompt(
            &task.instruction,
            observation,
            task.core.current_nodes(),
            &task.core.history_json(),
            task.failures,
        );
        let schema = serde_json::json!({"type":"object","properties":{
            "action_type":{"enum":["click","type","select","key","scroll","navigate","back","wait","visual_ground","finish"]},
            "target_id":{"type":["integer","null"]},"x":{"type":["number","null"]},"y":{"type":["number","null"]},
            "value":{"type":["string","null"]},"thought":{"type":["string","null"]}},
            "required":["action_type","target_id","x","y","value","thought"],"additionalProperties":false});
        let inference_started = std::time::Instant::now();
        let messages = [model_runtime::ChatMessage {
            role: "user".into(),
            content: prompt,
        }];
        let mut last_error = String::new();
        for attempt in 0..3 {
            if cancelled.load(Ordering::Relaxed) {
                return Response::AgentRejected {
                    code: "task_cancelled",
                    message: "Task cancelled during model inference".into(),
                };
            }
            let retry_messages = if attempt == 0 {
                messages.to_vec()
            } else {
                vec![model_runtime::ChatMessage {
                    role: "user".into(),
                    content: build_action_retry_prompt(
                        &messages[0].content,
                        &last_error,
                        &observation.page_text,
                    ),
                }]
            };
            let inference = if let Some(planner) = action_planner.as_ref() {
                if cancelled.load(Ordering::Relaxed) {
                    return Response::AgentRejected {
                        code: "task_cancelled",
                        message: "Task cancelled during model inference".into(),
                    };
                }
                providers::complete(
                    &planner.provider,
                    planner.endpoint.as_deref(),
                    &planner.model,
                    &retry_messages,
                    Some(&schema),
                )
            } else {
                self.models.chat_cancellable(
                    &retry_messages,
                    Some("json"),
                    Some(&schema),
                    Some(256),
                    Some(0.0),
                    &cancelled,
                )
            };
            let raw = match inference {
                Ok(raw) => raw,
                Err(message) => {
                    if cancelled.load(Ordering::Relaxed) {
                        return Response::AgentRejected {
                            code: "task_cancelled",
                            message: "Task cancelled during model inference".into(),
                        };
                    }
                    return Response::AgentRejected {
                        code: "model_unavailable",
                        message,
                    };
                }
            };
            if cancelled.load(Ordering::Relaxed) {
                return Response::AgentRejected {
                    code: "task_cancelled",
                    message: "Task cancelled during model inference".into(),
                };
            }
            let mut action = match parse_action_response(&raw) {
                Ok(action) => action,
                Err(message) => {
                    last_error = message;
                    continue;
                }
            };
            let target_node = action
                .target_id
                .and_then(|target_id| task.core.current_node(Some(target_id)));
            if is_duplicate_spa_activation(
                &action,
                target_node,
                task.successful_spa_target.as_ref(),
            ) {
                let node = target_node.expect("duplicate SPA activation has a target node");
                let role = node.role.trim().to_lowercase();
                let name = node
                    .name
                    .as_deref()
                    .unwrap_or_default()
                    .trim()
                    .to_lowercase();
                last_error = format!(
                    "duplicate_spa_activation: the same {role} '{name}' already changed the page; inspect current content and finish if the requested result is visible"
                );
                continue;
            }
            action.action_id = format!(
                "{}-{generation}",
                std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .unwrap_or_default()
                    .as_millis()
            );
            let action_signature = format!(
                "{}|{:?}|{:?}",
                action.action_type, action.target_id, action.value
            );
            if task.previous_action_signature.as_deref() == Some(action_signature.as_str())
                && task.previous_observation_signature.as_deref()
                    == Some(observation_signature.as_str())
            {
                task.repeated_without_progress = task.repeated_without_progress.saturating_add(1);
            } else {
                task.repeated_without_progress = 0;
            }
            if task.repeated_without_progress >= 2 {
                let message = "Repeated action produced no page progress".to_string();
                let _ = task.core.transition(AgentState::Failed(message.clone()));
                return Response::AgentRejected {
                    code: "stagnant_task",
                    message,
                };
            }
            task.previous_action_signature = Some(action_signature);
            task.previous_observation_signature = Some(observation_signature.clone());
            if action.action_type == "finish" {
                let quote = action.value.as_deref().unwrap_or_default().trim();
                if quote.len() < 3
                    || !observation
                        .page_text
                        .to_lowercase()
                        .contains(&quote.to_lowercase())
                    || task.failures > 0
                {
                    last_error = "completion quote did not match current page evidence".into();
                    continue;
                }
                if let Err(message) = task.core.transition(AgentState::Completed) {
                    return Response::AgentRejected {
                        code: "invalid_task_state",
                        message,
                    };
                }
                return Response::AgentAction {
                    action,
                    profile_id: observation.profile_id.clone(),
                    tab_id: observation.tab_id.clone(),
                    generation,
                    page_origin: origin_of(&observation.url),
                    observed_at_ms: observation.observed_at_ms,
                    observation_fingerprint: observation.fingerprint.clone(),
                    latency_ms: inference_started.elapsed().as_millis() as u64,
                    risk: ActionRisk::Read,
                    permission: PermissionDecision::Allow,
                };
            }
            let (risk, permission, denial_reason) = evaluate_action_permission(
                &action,
                task.core.current_node(action.target_id),
                &observation.url,
                &task.permission_rules,
            );
            if permission == PermissionDecision::Deny {
                return reject_denied_action(task, denial_reason)
                    .expect("deny decision always produces a rejection");
            }
            match task.core.enqueue_action(action.clone()) {
                Ok(()) => {
                    let action = task.core.pop_action().expect("queued action");
                    let next_state = if permission == PermissionDecision::Ask {
                        AgentState::WaitingApproval
                    } else {
                        AgentState::Executing
                    };
                    if let Err(message) = task.core.transition(next_state) {
                        return Response::AgentRejected {
                            code: "invalid_task_state",
                            message,
                        };
                    }
                    task.pending_action = Some((action.clone(), generation));
                    task.pending_risk = Some(risk);
                    task.pending_permission = Some(permission);
                    task.pending_authorized = permission != PermissionDecision::Ask;
                    return Response::AgentAction {
                        action,
                        profile_id: observation.profile_id.clone(),
                        tab_id: observation.tab_id.clone(),
                        generation,
                        page_origin: origin_of(&observation.url),
                        observed_at_ms: observation.observed_at_ms,
                        observation_fingerprint: observation.fingerprint.clone(),
                        latency_ms: inference_started.elapsed().as_millis() as u64,
                        risk,
                        permission,
                    };
                }
                Err(message) => last_error = message,
            }
        }
        Response::AgentRejected {
            code: "invalid_action",
            message: last_error,
        }
    }

    fn action_result(
        &mut self,
        task_id: String,
        generation: u64,
        action: AgentActionCommand,
        summary: String,
        url: String,
        success: bool,
    ) -> Response {
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist".into(),
            };
        };
        if task.core.state().status != "Executing" {
            return Response::AgentRejected {
                code: "action_not_authorized",
                message: "action result is accepted only after Rust authorizes execution".into(),
            };
        }
        let Some((pending, expected_generation)) = task.pending_action.take() else {
            return Response::AgentRejected {
                code: "no_pending_action",
                message: "there is no action awaiting a result".into(),
            };
        };
        if expected_generation != generation || pending.action_id != action.action_id {
            task.pending_action = Some((pending, expected_generation));
            return Response::AgentRejected {
                code: "stale_action_result",
                message: "result does not match the pending action and observation".into(),
            };
        }
        let observation = task
            .observation
            .as_ref()
            .filter(|observation| observation.generation == generation)
            .map(|observation| {
                (
                    observation.observed_at_ms,
                    observation.fingerprint.clone(),
                    observation,
                )
            });
        let page_changed = serde_json::from_str::<serde_json::Value>(&summary)
            .ok()
            .and_then(|result| {
                result
                    .get("pageChanged")
                    .and_then(serde_json::Value::as_bool)
            })
            .unwrap_or(false);
        let completion_quote = if success && page_changed && action.action_type == "click" {
            explicit_completion_quote(&task.instruction).filter(|quote| {
                observation.as_ref().is_some_and(|(_, _, observation)| {
                    !observation
                        .page_text
                        .to_lowercase()
                        .contains(&quote.to_lowercase())
                })
            })
        } else {
            None
        };
        let spa_target = if success && page_changed && action.action_type == "click" {
            observation
                .as_ref()
                .and_then(|(_, _, observation)| {
                    task.core
                        .current_node(action.target_id)
                        .and_then(|node| {
                            let role = node.role.trim().to_lowercase();
                            if ["tab", "menuitem", "link", "a"].contains(&role.as_str()) {
                                Some((
                                    role,
                                    node.name
                                        .as_deref()
                                        .unwrap_or_default()
                                        .trim()
                                        .to_lowercase(),
                                ))
                            } else {
                                None
                            }
                        })
                        .map(|target| (observation.generation, target))
                })
                .filter(|(observed_generation, _)| *observed_generation == generation)
                .map(|(_, target)| target)
        } else {
            None
        };
        let risk = task.pending_risk.take();
        let permission = task.pending_permission.take();
        let authorized = task.pending_authorized;
        task.pending_authorized = false;
        let mut safe_action = action.clone();
        // Free text can contain a query, credential or private form value.
        // Keep action identity and target, but never place those strings in task history.
        safe_action.value = None;
        safe_action.thought = None;
        let provenance =
            observation.map(|(observed_at_ms, observation_sha256, _)| ActionProvenance {
                observation_generation: generation,
                observed_at_ms,
                observation_sha256,
                risk: risk.map(risk_name).unwrap_or("unknown").into(),
                authorization: match (permission, authorized) {
                    (Some(PermissionDecision::Ask), true) => "approved",
                    (Some(PermissionDecision::Allow), true) => "not_required",
                    _ => "invalid",
                }
                .into(),
                successful: success,
                resulting_origin: origin_of(&url),
            });
        task.core.record_result_with_provenance(
            safe_action,
            format!(
                "{} action {}",
                action.action_type,
                if success { "succeeded" } else { "failed" }
            ),
            origin_of(&url),
            provenance,
        );
        if let Err(error) = task.core.save_session_checkpoint(
            &task.profile_id,
            &task_id,
            &origin_of(&url),
            action.action_type.as_str(),
            if success {
                "Action succeeded"
            } else {
                "Action failed"
            },
        ) {
            eprintln!("Agent checkpoint write failed: {error}");
        }
        task.failures = if success {
            0
        } else {
            task.failures.saturating_add(1)
        };
        task.explicit_completion_quote = completion_quote.map(|quote| (quote, generation));
        task.successful_spa_target = spa_target;
        if task.failures >= 3 {
            let _ = task.core.transition(AgentState::Failed(
                "Three consecutive actions failed".into(),
            ));
        } else {
            let _ = task.core.transition(AgentState::Planning);
        }
        Response::AgentActionResultAccepted {
            state: task.core.state(),
        }
    }

    fn resolve_permission(
        &mut self,
        task_id: String,
        generation: u64,
        action_id: String,
        approved: bool,
        reason: Option<String>,
    ) -> Response {
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist".into(),
            };
        };
        let Some((pending, expected_generation)) = task.pending_action.as_ref() else {
            return Response::AgentRejected {
                code: "no_pending_action",
                message: "there is no action awaiting permission".into(),
            };
        };
        if *expected_generation != generation
            || pending.action_id != action_id
            || task.core.state().status != "WaitingApproval"
        {
            return Response::AgentRejected {
                code: "stale_permission",
                message:
                    "permission response does not match the pending action and page generation"
                        .into(),
            };
        }
        if approved {
            task.pending_authorized = true;
            if let Err(message) = task.core.transition(AgentState::Executing) {
                return Response::AgentRejected {
                    code: "invalid_task_state",
                    message,
                };
            }
            Response::AgentPermissionResolved {
                authorized: true,
                state: task.core.state(),
                reason: None,
            }
        } else {
            task.pending_action = None;
            task.pending_risk = None;
            task.pending_permission = None;
            task.pending_authorized = false;
            let denial_reason = reason.unwrap_or_else(|| "Permission denied".into());
            let _ = task
                .core
                .transition(AgentState::Failed(denial_reason.clone()));
            Response::AgentPermissionResolved {
                authorized: false,
                state: task.core.state(),
                reason: Some(denial_reason),
            }
        }
    }

    fn discard_action(
        &mut self,
        task_id: String,
        generation: u64,
        action_id: String,
        _reason: String,
    ) -> Response {
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist".into(),
            };
        };
        let Some((pending, expected_generation)) = task.pending_action.as_ref() else {
            return Response::AgentRejected {
                code: "no_pending_action",
                message: "there is no pending action to discard".into(),
            };
        };
        if *expected_generation != generation || pending.action_id != action_id {
            return Response::AgentRejected {
                code: "stale_action",
                message: "discard request does not match the pending action".into(),
            };
        }
        task.pending_action = None;
        task.pending_risk = None;
        task.pending_permission = None;
        task.pending_authorized = false;
        if let Err(message) = task.core.transition(AgentState::Planning) {
            return Response::AgentRejected {
                code: "invalid_task_state",
                message,
            };
        }
        Response::AgentActionDiscarded {
            state: task.core.state(),
        }
    }

    fn cancel(&mut self, task_id: String, reason: Option<String>) -> Response {
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist".into(),
            };
        };
        task.cancelled.store(true, Ordering::Relaxed);
        task.pending_action = None;
        task.pending_risk = None;
        task.pending_permission = None;
        task.pending_authorized = false;
        if let Ok(mut cancellations) = self.task_cancellations.lock() {
            cancellations.remove(&task_id);
        }
        let _ = task.core.transition(AgentState::Failed(
            reason.unwrap_or_else(|| "Task cancelled".into()),
        ));
        Response::AgentActionResultAccepted {
            state: task.core.state(),
        }
    }
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn risk_name(risk: ActionRisk) -> &'static str {
    match risk {
        ActionRisk::Read => "read",
        ActionRisk::Reversible => "reversible",
        ActionRisk::Mutating => "mutating",
        ActionRisk::Sensitive => "sensitive",
    }
}

fn origin_of(url: &str) -> String {
    let Some((scheme, rest)) = url.split_once("://") else {
        return String::new();
    };
    let authority = rest
        .split(['/', '?', '#'])
        .next()
        .unwrap_or_default()
        .rsplit('@')
        .next()
        .unwrap_or_default();
    if authority.is_empty() {
        String::new()
    } else {
        format!(
            "{}://{}",
            scheme.to_ascii_lowercase(),
            authority.to_ascii_lowercase()
        )
    }
}

fn response_for_with_agent(
    request: RequestEnvelope,
    event_sequence: &mut u64,
    agent_service: &mut AgentService,
) -> (ResponseEnvelope, bool) {
    let (response, shutdown) = match request.request {
        Request::Hello { .. } => (
            Response::Hello {
                protocol_version: PROTOCOL_VERSION,
                build_version: env!("CARGO_PKG_VERSION"),
                readiness: "ready",
                capabilities: agent_service.capabilities(),
            },
            false,
        ),
        Request::Ping => (Response::Pong, false),
        Request::ClassifyInstruction {
            instruction,
            cloud_enabled,
        } => {
            let router = LayaCoreRouter::new(cloud_enabled);
            let route = match router.classify_instruction(&instruction) {
                IntentRoute::DirectLocalAction => "direct_local_action",
                IntentRoute::ComplexCloudEscalation => "complex_cloud_escalation",
                IntentRoute::DirectChat => "direct_chat",
            };
            (Response::IntentClassification { route }, false)
        }
        Request::AgentStart {
            task_id,
            instruction,
            cloud_enabled,
            profile_id,
            tab_id,
            route_override,
            max_steps,
            permission_rules,
        } => (
            agent_service.start_task(
                task_id,
                instruction,
                cloud_enabled,
                profile_id,
                tab_id,
                route_override,
                max_steps,
                permission_rules,
            ),
            false,
        ),
        Request::AgentGetState { task_id } => (agent_service.get_state(task_id), false),
        Request::AgentSetStrategy { task_id, strategy } => {
            (agent_service.set_strategy(task_id, strategy), false)
        }
        Request::AgentObserve {
            task_id,
            profile_id,
            tab_id,
            generation,
            url,
            title,
            page_text,
            fields,
            nodes,
        } => (
            agent_service.observe(
                task_id, profile_id, tab_id, generation, url, title, page_text, fields, nodes,
            ),
            false,
        ),
        Request::AgentNextAction {
            task_id,
            action_planner,
        } => (
            agent_service.next_action_with_planner(task_id, action_planner),
            false,
        ),
        Request::AgentActionResult {
            task_id,
            generation,
            action,
            summary,
            url,
            success,
        } => (
            agent_service.action_result(task_id, generation, action, summary, url, success),
            false,
        ),
        Request::AgentPermissionResolve {
            task_id,
            generation,
            action_id,
            approved,
            reason,
        } => (
            agent_service.resolve_permission(task_id, generation, action_id, approved, reason),
            false,
        ),
        Request::AgentDiscardAction {
            task_id,
            generation,
            action_id,
            reason,
        } => (
            agent_service.discard_action(task_id, generation, action_id, reason),
            false,
        ),
        Request::AgentCancel { task_id, reason } => (agent_service.cancel(task_id, reason), false),
        Request::ProfileStoreRead { profile_id, kind } => {
            let response = match agent_service.profile_storage.as_ref() {
                Some(storage) => match storage.read(&profile_id, &kind) {
                    Ok(record) => Response::ProfileStoreData {
                        profile_id,
                        kind,
                        schema_version: record.as_ref().map(|(version, _)| *version as u32),
                        data: record.map(|(_, data)| data),
                    },
                    Err(message) => Response::AgentRejected {
                        code: "profile_store_read_failed",
                        message,
                    },
                },
                None => Response::AgentRejected {
                    code: "profile_store_unavailable",
                    message: "profile database is unavailable".into(),
                },
            };
            (response, false)
        }
        Request::ProfileStoreWrite {
            profile_id,
            kind,
            schema_version,
            data,
        } => {
            let response = match agent_service.profile_storage.as_mut() {
                Some(storage) => {
                    match storage.write(&profile_id, &kind, schema_version as i64, &data) {
                        Ok(()) => Response::ProfileStoreWritten { profile_id, kind },
                        Err(message) => Response::AgentRejected {
                            code: "profile_store_write_failed",
                            message,
                        },
                    }
                }
                None => Response::AgentRejected {
                    code: "profile_store_unavailable",
                    message: "profile database is unavailable".into(),
                },
            };
            (response, false)
        }
        Request::BrowserImportRead {
            browser,
            profile_path,
        } => {
            let response = match browser_import::read_browser_profile(&browser, &profile_path) {
                Ok(data) => Response::BrowserImportData { browser, data },
                Err(message) => Response::AgentRejected {
                    code: "browser_import_failed",
                    message,
                },
            };
            (response, false)
        }
        Request::ModelLoad { model_id } => {
            let model = LocalModel::parse(&model_id).expect("validated model id");
            let response = match agent_service.models.load(model) {
                Ok(()) => Response::ModelLoaded {
                    model_id: model.label(),
                },
                Err(message) => Response::ModelFailed { message },
            };
            (response, false)
        }
        Request::ModelUnload { model_id } => {
            let model = LocalModel::parse(&model_id).expect("validated model id");
            agent_service.models.unload(model);
            (Response::ModelUnloaded { model_id }, false)
        }
        Request::ModelGetDownloadStatus { model_id } => {
            let status = agent_service
                .model_downloads
                .as_ref()
                .map(|downloads| downloads.status(&model_id))
                .unwrap_or_else(|| model_download::ModelDownloadStatus {
                    model_id,
                    status: "unavailable".into(),
                    file: None,
                    received: 0,
                    total: 0,
                    error: Some("application model directory is not configured".into()),
                });
            (Response::ModelDownloadStatus { status }, false)
        }
        Request::ModelDownloadStart { model_id } => {
            let status = agent_service
                .model_downloads
                .as_ref()
                .ok_or_else(|| "application model directory is not configured".to_string())
                .and_then(|downloads| downloads.start(&model_id));
            match status {
                Ok(status) => (Response::ModelDownloadStatus { status }, false),
                Err(message) => (Response::ModelFailed { message }, false),
            }
        }
        Request::ModelDownloadCancel { model_id } => {
            let status = agent_service
                .model_downloads
                .as_ref()
                .ok_or_else(|| "application model directory is not configured".to_string())
                .and_then(|downloads| downloads.cancel(&model_id));
            match status {
                Ok(status) => (Response::ModelDownloadStatus { status }, false),
                Err(message) => (Response::ModelFailed { message }, false),
            }
        }
        Request::ModelChat {
            messages,
            format,
            schema,
            max_tokens,
            temperature,
        } => {
            let response = match agent_service.models.chat(
                &messages,
                format.as_deref(),
                schema.as_ref(),
                max_tokens,
                temperature,
            ) {
                Ok(text) => Response::ModelOutput {
                    model_id: "qwen2.5-0.5b",
                    text,
                },
                Err(message) => Response::ModelFailed { message },
            };
            (response, false)
        }
        Request::MacroPlan {
            provider,
            endpoint,
            model,
            messages,
            schema,
        } => {
            let result = providers::macro_plan(
                &provider,
                endpoint.as_deref(),
                &model,
                &messages,
                schema.as_ref(),
            );
            let response = match result {
                Ok(text) => Response::MacroPlanOutput {
                    provider,
                    model,
                    text,
                },
                Err(message) => Response::ModelFailed { message },
            };
            (response, false)
        }
        Request::ProviderListModels { provider, endpoint } => {
            let response = match providers::list_models(&provider, endpoint.as_deref()) {
                Ok(models) => Response::ProviderModels { provider, models },
                Err(message) => Response::ModelFailed { message },
            };
            (response, false)
        }
        Request::VisionAnalyze {
            image_base64,
            prompt,
            mode,
        } => {
            let response = match agent_service
                .models
                .analyze_image(&image_base64, &prompt, &mode)
            {
                Ok(text) => Response::ModelOutput {
                    model_id: "showui-2b",
                    text,
                },
                Err(message) => Response::ModelFailed { message },
            };
            (response, false)
        }
        Request::LayaStatus | Request::LayaPrepare => {
            if matches!(&request.request, Request::LayaPrepare) {
                agent_service.laya.prepare();
            }
            let status = agent_service.laya.status();
            (
                Response::LayaStatus {
                    state: status.state,
                    model: "laya-english",
                    version: "68f27dfe5a27a54fb2b1fefc432f43f972e90868",
                    error: status.error,
                    file: status.file,
                    received: status.received,
                    total: status.total,
                },
                false,
            )
        }
        Request::LayaDecide { state, questions } => {
            let response = match agent_service.laya.decide(state, questions) {
                Ok(result) => Response::LayaDecision { result },
                Err(message) => Response::LayaFailed { message },
            };
            (response, false)
        }
        Request::Cancel { target_request_id } => {
            (Response::CancelAccepted { target_request_id }, false)
        }
        Request::GetStatus => (
            Response::Status {
                process: "oyvyo-agent",
                readiness: "ready",
                capabilities: agent_service.capabilities(),
            },
            false,
        ),
        Request::Shutdown => {
            agent_service.laya.cancel_inflight();
            (Response::ShutdownAccepted, true)
        }
    };
    *event_sequence += 1;
    let events = if matches!(response, Response::Hello { .. }) {
        vec![EventEnvelope {
            protocol_version: PROTOCOL_VERSION,
            event_sequence: *event_sequence,
            event: Event::Lifecycle { state: "ready" },
        }]
    } else {
        Vec::new()
    };
    (
        ResponseEnvelope {
            protocol_version: PROTOCOL_VERSION,
            request_id: request.request_id,
            response,
            events,
        },
        shutdown,
    )
}

fn track_request_cancellation(
    request: &RequestEnvelope,
    task_cancellations: &Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
    request_cancellations: &Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
) {
    match &request.request {
        Request::AgentNextAction { task_id, .. } => {
            if let (Ok(tasks), Ok(mut requests)) =
                (task_cancellations.lock(), request_cancellations.lock())
            {
                if let Some(cancelled) = tasks.get(task_id) {
                    requests.insert(request.request_id.clone(), Arc::clone(cancelled));
                }
            }
        }
        Request::AgentCancel { task_id, .. } => {
            if let Ok(cancellations) = task_cancellations.lock() {
                if let Some(cancelled) = cancellations.get(task_id) {
                    cancelled.store(true, Ordering::Relaxed);
                }
            }
        }
        Request::Cancel { target_request_id } => {
            if let Ok(cancellations) = request_cancellations.lock() {
                if let Some(cancelled) = cancellations.get(target_request_id) {
                    cancelled.store(true, Ordering::Relaxed);
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
fn response_for(request: RequestEnvelope, event_sequence: &mut u64) -> (ResponseEnvelope, bool) {
    response_for_with_agent(request, event_sequence, &mut AgentService::default())
}

enum Incoming {
    Request(RequestEnvelope),
    ProtocolError(ErrorEnvelope),
    IoError(io::ErrorKind, String),
    End,
}

fn serve_stream<R: BufRead + Send + 'static, W: Write>(
    mut input: R,
    output: &mut W,
) -> io::Result<()> {
    let mut sequence = 0;
    let task_cancellations = Arc::new(Mutex::new(HashMap::<String, Arc<AtomicBool>>::new()));
    let request_cancellations = Arc::new(Mutex::new(HashMap::<String, Arc<AtomicBool>>::new()));
    let mut agent_service = AgentService {
        laya: LayaService::start_from_env(),
        model_downloads: model_download::ModelDownloadManager::from_env(),
        task_cancellations: Arc::clone(&task_cancellations),
        profile_storage: match session_storage::SessionStorage::from_env() {
            Ok(storage) => Some(storage),
            Err(error) => {
                eprintln!("Profile database unavailable: {error}");
                None
            }
        },
        ..AgentService::default()
    };
    let (incoming_tx, incoming_rx) = mpsc::sync_channel(64);
    let reader_task_cancellations = Arc::clone(&task_cancellations);
    let reader_request_cancellations = Arc::clone(&request_cancellations);
    std::thread::Builder::new()
        .name("oyvyo-agent-ipc-reader".into())
        .spawn(move || {
            loop {
                let line = match read_bounded_line(&mut input) {
                    Ok(Some(line)) => line,
                    Ok(None) => break,
                    Err(error) if error.kind() == io::ErrorKind::InvalidData => {
                        if incoming_tx
                            .send(Incoming::ProtocolError(ErrorEnvelope::new(
                                None,
                                "message_too_large",
                                error.to_string(),
                            )))
                            .is_err()
                        {
                            return;
                        }
                        continue;
                    }
                    Err(error) => {
                        let _ =
                            incoming_tx.send(Incoming::IoError(error.kind(), error.to_string()));
                        break;
                    }
                };
                let line = line.strip_suffix(b"\n").unwrap_or(&line);
                let line = line.strip_suffix(b"\r").unwrap_or(line);
                let request = match serde_json::from_slice::<RequestEnvelope>(line) {
                    Ok(request) => request,
                    Err(error) => {
                        if incoming_tx
                            .send(Incoming::ProtocolError(ErrorEnvelope::new(
                                None,
                                "malformed_message",
                                error.to_string(),
                            )))
                            .is_err()
                        {
                            return;
                        }
                        continue;
                    }
                };
                if let Err(error) = validate_request(&request) {
                    if incoming_tx.send(Incoming::ProtocolError(error)).is_err() {
                        return;
                    }
                    continue;
                }
                track_request_cancellation(
                    &request,
                    &reader_task_cancellations,
                    &reader_request_cancellations,
                );
                let shutdown = matches!(&request.request, Request::Shutdown);
                if incoming_tx.send(Incoming::Request(request)).is_err() || shutdown {
                    break;
                }
            }
            let _ = incoming_tx.send(Incoming::End);
        })?;

    loop {
        let request = match incoming_rx.recv() {
            Ok(Incoming::Request(request)) => request,
            Ok(Incoming::ProtocolError(error)) => {
                write_json_line(output, &error)?;
                continue;
            }
            Ok(Incoming::IoError(kind, message)) => return Err(io::Error::new(kind, message)),
            Ok(Incoming::End) | Err(_) => break,
        };
        let request_id = request.request_id.clone();
        let (response, should_shutdown) =
            response_for_with_agent(request, &mut sequence, &mut agent_service);
        if let Ok(mut cancellations) = request_cancellations.lock() {
            cancellations.remove(&request_id);
        }
        write_json_line(output, &response)?;
        if should_shutdown {
            break;
        }
    }
    if let Some(downloads) = &agent_service.model_downloads {
        downloads.cancel_all();
    }
    Ok(())
}

fn serve() -> io::Result<()> {
    let stdin = io::stdin();
    let stdout = io::stdout();
    let input = io::BufReader::new(stdin);
    let mut output = stdout.lock();
    serve_stream(input, &mut output)
}

fn main() {
    if let Err(error) = serve() {
        let _ = writeln!(io::stderr().lock(), "oyvyo-agent IPC error: {error}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Cursor, Read, Write};

    #[test]
    fn planner_prompt_stays_inside_the_model_context_for_large_browser_observations() {
        let node = DOMNodePayload {
            target_id: 7,
            node_id: "opaque-internal-node-id".into(),
            role: "link".into(),
            name: Some("Search result for browser automation".repeat(12)),
            description: Some("Visible result description".repeat(12)),
            value: None,
            is_actionable: true,
            bounding_box: Some(oyvyo_core::types::BoundingBox::new(10.0, 20.0, 80.0, 24.0)),
        };
        let observation = AgentObservation {
            profile_id: "profile".into(),
            tab_id: "tab".into(),
            generation: 1,
            observed_at_ms: 0,
            fingerprint: "fingerprint".into(),
            url: "https://example.test/".repeat(200),
            title: "Search results".repeat(100),
            page_text: "Relevant search result text. ".repeat(2_000),
            fields: (0..100)
                .map(|index| {
                    serde_json::json!({
                        "name": format!("field-{index}"),
                        "placeholder": "Type a search query".repeat(20),
                        "value": "previous input".repeat(20),
                    })
                })
                .collect(),
        };
        let nodes = (1..=120)
            .map(|id| DOMNodePayload {
                target_id: id,
                name: node.name.clone(),
                description: node.description.clone(),
                ..node.clone()
            })
            .collect::<Vec<_>>();
        let prompt = build_action_planner_prompt(
            &"Search the web and inspect the most relevant result. ".repeat(100),
            &observation,
            &nodes,
            &"[]".repeat(2_000),
            3,
        );

        assert!(prompt.len() <= MAX_ACTION_PROMPT_BYTES);
        assert!(prompt.contains("Search the web"));
        assert!(prompt.contains("CURRENT CONTROLS"));
        assert!(prompt.contains(
            "choose an appropriate search engine from the user's request and current context"
        ));
        assert!(!prompt.contains("https://www.google.com/search?q="));
        assert!(!prompt.contains("opaque-internal-node-id"));
    }

    #[test]
    fn configured_external_reasoning_model_plans_each_action_before_rust_validation() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let provider = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            let mut request = Vec::new();
            let mut buffer = [0u8; 4096];
            let mut expected_len = None;
            loop {
                let count = stream.read(&mut buffer).unwrap();
                if count == 0 {
                    break;
                }
                request.extend_from_slice(&buffer[..count]);
                if expected_len.is_none() {
                    if let Some(headers_end) =
                        request.windows(4).position(|window| window == b"\r\n\r\n")
                    {
                        let headers = String::from_utf8_lossy(&request[..headers_end]);
                        expected_len = headers
                            .lines()
                            .find_map(|line| {
                                let (name, value) = line.split_once(':')?;
                                name.eq_ignore_ascii_case("content-length")
                                    .then(|| value.trim().parse::<usize>().ok())
                                    .flatten()
                            })
                            .map(|body_len| headers_end + 4 + body_len);
                    }
                }
                if expected_len.is_some_and(|length| request.len() >= length) {
                    break;
                }
            }
            let request_text = String::from_utf8_lossy(&request);
            assert!(request_text.contains("configured-action-model"));
            assert!(request_text.contains("CURRENT CONTROLS"));
            let body = serde_json::json!({"message":{"content":
                r#"{"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":"Use the observed search control"}"#
            }}).to_string();
            write!(
                stream,
                "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                body.len(),
                body
            ).unwrap();
        });

        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "task-external-action".into(),
                "Use the visible search control".into(),
                false,
                "profile-action".into(),
                "tab-action".into(),
                Some("direct_local_action".into()),
                Some(6),
                vec![],
            ),
            Response::AgentStarted { .. }
        ));
        service.observe(
            "task-external-action".into(),
            "profile-action".into(),
            "tab-action".into(),
            1,
            "https://example.test".into(),
            "Example".into(),
            "Search".into(),
            vec![],
            vec![DOMNodePayload {
                target_id: 7,
                node_id: "search-box".into(),
                role: "textbox".into(),
                name: Some("Search".into()),
                description: None,
                value: None,
                is_actionable: true,
                bounding_box: Some(oyvyo_core::types::BoundingBox::new(10.0, 20.0, 120.0, 32.0)),
            }],
        );

        let result = service.next_action_with_planner(
            "task-external-action".into(),
            Some(ActionPlannerConfig {
                provider: "ollama".into(),
                endpoint: Some(endpoint),
                model: "configured-action-model".into(),
            }),
        );
        provider.join().unwrap();
        assert!(matches!(
            result,
            Response::AgentAction {
                action: AgentActionCommand { action_type, target_id: Some(7), .. },
                ..
            } if action_type == "click"
        ));
    }

    #[test]
    fn recognizes_only_explicitly_declared_exact_completion_text() {
        assert_eq!(
            explicit_completion_quote(
                "Stop after success is confirmed by the exact text 'Visual target activated.'"
            ),
            Some("Visual target activated.".into())
        );
        assert_eq!(
            explicit_completion_quote("Search for the exact text 'flight deals'"),
            None
        );
    }

    #[test]
    fn completes_after_a_successful_click_reveals_the_declared_confirmation_text() {
        let mut service = AgentService::default();
        let instruction = "Click the visual target. The page confirms success by showing the exact text 'Visual target activated.' Stop after that text appears.";
        assert!(matches!(
            service.start_task(
                "task-explicit-completion".into(),
                instruction.into(),
                false,
                "profile-a".into(),
                "tab-a".into(),
                None,
                Some(6),
                vec![],
            ),
            Response::AgentStarted { .. }
        ));
        service.observe(
            "task-explicit-completion".into(),
            "profile-a".into(),
            "tab-a".into(),
            1,
            "https://example.test".into(),
            "Canvas".into(),
            "Page content".into(),
            vec![],
            vec![],
        );
        let click = AgentActionCommand {
            action_id: "visual-click-1".into(),
            action_type: "click".into(),
            target_id: None,
            x: Some(700.0),
            y: Some(400.0),
            value: None,
            thought: None,
        };
        {
            let task = service.tasks.get_mut("task-explicit-completion").unwrap();
            task.core.transition(AgentState::Executing).unwrap();
            task.pending_action = Some((click.clone(), 1));
            task.pending_risk = Some(ActionRisk::Mutating);
            task.pending_permission = Some(PermissionDecision::Ask);
            task.pending_authorized = true;
        }
        assert!(matches!(
            service.action_result(
                "task-explicit-completion".into(),
                1,
                click,
                r#"{"successful":true,"pageChanged":true}"#.into(),
                "https://example.test/activated".into(),
                true,
            ),
            Response::AgentActionResultAccepted { .. }
        ));
        service.observe(
            "task-explicit-completion".into(),
            "profile-a".into(),
            "tab-a".into(),
            2,
            "https://example.test/activated".into(),
            "Canvas".into(),
            "Visual target activated.".into(),
            vec![],
            vec![],
        );

        assert!(
            matches!(service.next_action("task-explicit-completion".into()),
            Response::AgentAction { action: AgentActionCommand { action_type, value: Some(value), .. }, risk: ActionRisk::Read, permission: PermissionDecision::Allow, .. }
            if action_type == "finish" && value == "Visual target activated.")
        );
        assert_eq!(
            service.tasks["task-explicit-completion"]
                .core
                .state()
                .status,
            "Completed"
        );
    }

    #[test]
    fn suppresses_repeat_activation_of_the_same_spa_control_after_page_progress() {
        let previous = ("tab".to_string(), "passagens".to_string());
        let repeated_tab = DOMNodePayload {
            target_id: 2,
            node_id: "2".into(),
            role: "tab".into(),
            name: Some("Passagens".into()),
            description: None,
            value: None,
            is_actionable: true,
            bounding_box: None,
        };
        let repeated_click = AgentActionCommand {
            action_id: "a".into(),
            action_type: "click".into(),
            target_id: Some(2),
            x: None,
            y: None,
            value: None,
            thought: None,
        };
        assert!(is_duplicate_spa_activation(
            &repeated_click,
            Some(&repeated_tab),
            Some(&previous)
        ));

        let other_target = DOMNodePayload {
            target_id: 3,
            role: "tab".into(),
            name: Some("Hospedagens".into()),
            ..repeated_tab.clone()
        };
        assert!(!is_duplicate_spa_activation(
            &repeated_click,
            Some(&other_target),
            Some(&previous)
        ));
        let other_action = AgentActionCommand {
            action_type: "type".into(),
            ..repeated_click
        };
        assert!(!is_duplicate_spa_activation(
            &other_action,
            Some(&repeated_tab),
            Some(&previous)
        ));
    }

    #[test]
    fn duplicate_click_retry_keeps_the_original_task_and_observed_controls() {
        let prompt = "TASK: search for koalas\nCURRENT CONTROLS: [7] <input name=Search>";
        let retry = build_action_retry_prompt(
            prompt,
            "duplicate_spa_activation: the same link already changed the page",
            "Gmail home page",
        );

        assert!(retry.contains("TASK: search for koalas"));
        assert!(retry.contains("[7] <input name=Search>"));
        assert!(retry.contains("CURRENT PAGE AFTER THAT ACTION: Gmail home page"));
        assert!(retry.contains("never repeat the rejected click"));
        assert!(retry.len() <= MAX_ACTION_PROMPT_BYTES);
    }

    #[test]
    fn reads_fragmented_lines_and_preserves_following_message() {
        let data = b"{\"protocol_version\":1}\nsecond\n";
        let mut reader = Cursor::new(data);
        assert_eq!(
            read_bounded_line(&mut reader).unwrap().unwrap(),
            b"{\"protocol_version\":1}\n"
        );
        assert_eq!(
            read_bounded_line(&mut reader).unwrap().unwrap(),
            b"second\n"
        );
    }

    #[test]
    fn rejects_oversized_line_and_recovers_at_next_frame() {
        let mut data = vec![b'a'; MAX_LINE_BYTES + 1];
        data.extend_from_slice(b"\nnext\n");
        let mut reader = Cursor::new(data);
        assert_eq!(
            read_bounded_line(&mut reader).unwrap_err().kind(),
            io::ErrorKind::InvalidData
        );
        assert_eq!(read_bounded_line(&mut reader).unwrap().unwrap(), b"next\n");
    }

    #[test]
    fn handles_ping_and_shutdown_without_side_effects() {
        let hello = RequestEnvelope {
            protocol_version: 2,
            request_id: "h".into(),
            request: Request::Hello {
                supported_versions: vec![2],
            },
        };
        let (hello_response, should_shutdown) = response_for(hello, &mut 0);
        assert!(!should_shutdown);
        match hello_response.response {
            Response::Hello { capabilities, .. } => {
                assert_eq!(
                    capabilities,
                    vec![
                        "protocol.v2",
                        "agent.intent-routing",
                        "agent.task-state",
                        "agent.action-loop",
                        "models.qwen-chat",
                        "models.showui-vision",
                        "models.catalog-downloads",
                        "providers.macro-planning",
                        "providers.action-planning",
                        "laya.permanent-decision",
                        "browser.import"
                    ]
                )
            }
            other => panic!("unexpected handshake response: {other:?}"),
        }

        let ping = RequestEnvelope {
            protocol_version: 2,
            request_id: "p".into(),
            request: Request::Ping,
        };
        let (pong, should_shutdown) = response_for(ping, &mut 0);
        assert!(matches!(pong.response, Response::Pong));
        assert!(!should_shutdown);
        let shutdown = RequestEnvelope {
            protocol_version: 2,
            request_id: "s".into(),
            request: Request::Shutdown,
        };
        let (accepted, should_shutdown) = response_for(shutdown, &mut 0);
        assert!(matches!(accepted.response, Response::ShutdownAccepted));
        assert!(should_shutdown);
    }

    #[test]
    fn agent_observations_are_monotonic_and_results_must_correlate() {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "task-a".into(),
                "Open the page".into(),
                false,
                "profile-a".into(),
                "tab-a".into(),
                None,
                None,
                vec![]
            ),
            Response::AgentStarted { .. }
        ));
        let observed = service.observe(
            "task-a".into(),
            "profile-a".into(),
            "tab-a".into(),
            1,
            "https://example.test".into(),
            "Example".into(),
            "Continue".into(),
            vec![],
            vec![],
        );
        assert!(matches!(
            observed,
            Response::AgentObserved { generation: 1, .. }
        ));
        let other_tab = service.observe(
            "task-a".into(),
            "profile-a".into(),
            "tab-other".into(),
            2,
            "https://other.example".into(),
            "Other".into(),
            "Wrong tab".into(),
            vec![],
            vec![],
        );
        assert!(matches!(
            other_tab,
            Response::AgentRejected {
                code: "browser_scope_mismatch",
                ..
            }
        ));
        let stale = service.observe(
            "task-a".into(),
            "profile-a".into(),
            "tab-a".into(),
            1,
            "https://example.test".into(),
            "Example".into(),
            "Continue".into(),
            vec![],
            vec![],
        );
        assert!(matches!(
            stale,
            Response::AgentRejected {
                code: "stale_observation",
                ..
            }
        ));
        let action = AgentActionCommand {
            action_id: "missing".into(),
            action_type: "click".into(),
            target_id: Some(1),
            x: None,
            y: None,
            value: None,
            thought: None,
        };
        let result = service.action_result(
            "task-a".into(),
            1,
            action,
            "clicked".into(),
            "https://example.test".into(),
            true,
        );
        assert!(matches!(
            result,
            Response::AgentRejected {
                code: "action_not_authorized",
                ..
            }
        ));
    }

    #[test]
    fn rust_permission_decision_requires_matching_action_and_page_generation() {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "task-permission".into(),
                "Submit form".into(),
                false,
                "profile-p".into(),
                "tab-p".into(),
                None,
                Some(4),
                vec![]
            ),
            Response::AgentStarted { .. }
        ));
        let action = AgentActionCommand {
            action_id: "a-1".into(),
            action_type: "type".into(),
            target_id: Some(7),
            x: None,
            y: None,
            value: Some("value".into()),
            thought: None,
        };
        service.observe(
            "task-permission".into(),
            "profile-p".into(),
            "tab-p".into(),
            12,
            "https://user:url-secret@example.test/form?token=url-secret".into(),
            "Checkout".into(),
            "private page text".into(),
            vec![serde_json::json!({"name":"password","value":"field-secret"})],
            vec![],
        );
        let task = service.tasks.get_mut("task-permission").unwrap();
        task.core.transition(AgentState::WaitingApproval).unwrap();
        task.pending_action = Some((action.clone(), 12));
        task.pending_risk = Some(ActionRisk::Sensitive);
        task.pending_permission = Some(PermissionDecision::Ask);
        let premature = service.action_result(
            "task-permission".into(),
            12,
            action.clone(),
            "typed".into(),
            "https://example.test".into(),
            true,
        );
        assert!(matches!(
            premature,
            Response::AgentRejected {
                code: "action_not_authorized",
                ..
            }
        ));
        let stale =
            service.resolve_permission("task-permission".into(), 11, "a-1".into(), true, None);
        assert!(matches!(
            stale,
            Response::AgentRejected {
                code: "stale_permission",
                ..
            }
        ));
        let allowed =
            service.resolve_permission("task-permission".into(), 12, "a-1".into(), true, None);
        assert!(
            matches!(allowed, Response::AgentPermissionResolved { authorized: true, ref state, .. } if state.status == "Executing")
        );
        let result = service.action_result(
            "task-permission".into(),
            12,
            action,
            "secret-result-must-not-be-stored".into(),
            "https://user:url-secret@example.test/thanks?token=url-secret".into(),
            true,
        );
        assert!(
            matches!(result, Response::AgentActionResultAccepted { state } if state.status == "Planning")
        );
        let history = service.tasks["task-permission"].core.history_json();
        let parsed: serde_json::Value = serde_json::from_str(&history).unwrap();
        let record = &parsed[0];
        assert!(record["action"]["value"].is_null());
        assert!(record["action"]["thought"].is_null());
        assert_eq!(record["result_summary"], "type action succeeded");
        assert_eq!(record["provenance"]["observation_generation"], 12);
        assert!(record["provenance"]["observed_at_ms"].as_u64().is_some());
        assert_eq!(
            record["provenance"]["observation_sha256"]
                .as_str()
                .unwrap()
                .len(),
            64
        );
        assert_eq!(record["provenance"]["risk"], "sensitive");
        assert_eq!(record["provenance"]["authorization"], "approved");
        assert_eq!(record["provenance"]["successful"], true);
        assert_eq!(
            record["provenance"]["resulting_origin"],
            "https://example.test"
        );
        for secret in [
            "private page text",
            "field-secret",
            "url-secret",
            "secret-result",
        ] {
            assert!(
                !history.contains(secret),
                "history unexpectedly contains {secret}"
            );
        }
    }

    #[test]
    fn deny_policy_is_rejected_inside_rust_before_an_action_response_exists() {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "task-deny".into(),
                "Click continue".into(),
                false,
                "profile-deny".into(),
                "tab-deny".into(),
                None,
                Some(4),
                vec![],
            ),
            Response::AgentStarted { .. }
        ));
        let task = service.tasks.get_mut("task-deny").unwrap();
        let rejected = reject_denied_action(task, Some("rule denied this click".into()));
        assert!(matches!(
            rejected,
            Some(Response::AgentRejected { code: "permission_denied", ref message })
                if message == "rule denied this click"
        ));
        assert!(task.pending_action.is_none());
        assert_eq!(task.core.state().status, "Failed");
    }

    #[test]
    fn profile_store_protocol_reads_and_writes_transactional_rust_sqlite() {
        let mut service = AgentService {
            profile_storage: Some(
                session_storage::SessionStorage::open(std::path::Path::new(":memory:")).unwrap(),
            ),
            ..AgentService::default()
        };
        let snapshot = serde_json::json!({
            "schemaVersion": 1,
            "profileId": "profile-a",
            "timestamp": 123,
            "windows": [],
            "cleanExit": false
        });
        let write = RequestEnvelope {
            protocol_version: 2,
            request_id: "store-write".into(),
            request: Request::ProfileStoreWrite {
                profile_id: "profile-a".into(),
                kind: "session".into(),
                schema_version: 1,
                data: snapshot.clone(),
            },
        };
        let (written, _) = response_for_with_agent(write, &mut 0, &mut service);
        assert!(matches!(
            written.response,
            Response::ProfileStoreWritten { .. }
        ));
        let read = RequestEnvelope {
            protocol_version: 2,
            request_id: "store-read".into(),
            request: Request::ProfileStoreRead {
                profile_id: "profile-a".into(),
                kind: "session".into(),
            },
        };
        let (loaded, _) = response_for_with_agent(read, &mut 0, &mut service);
        assert!(matches!(
            loaded.response,
            Response::ProfileStoreData { schema_version: Some(1), data: Some(data), .. } if data == snapshot
        ));
    }

    #[test]
    fn rust_task_start_applies_only_allowlisted_available_routes_and_step_limits() {
        let mut service = AgentService::default();
        let direct_chat = service.start_task(
            "task-chat".into(),
            "Hello".into(),
            false,
            "profile-a".into(),
            "tab-a".into(),
            Some("direct_chat".into()),
            Some(7),
            vec![],
        );
        assert!(
            matches!(direct_chat, Response::AgentStarted { route: "direct_chat", ref state } if state.status == "Completed")
        );
        let unavailable_cloud = service.start_task(
            "task-cloud".into(),
            "Research".into(),
            false,
            "profile-a".into(),
            "tab-a".into(),
            Some("complex_cloud_escalation".into()),
            Some(7),
            vec![],
        );
        assert!(matches!(
            unavailable_cloud,
            Response::AgentRejected {
                code: "invalid_route",
                ..
            }
        ));
        let invalid_route = service.start_task(
            "task-invalid".into(),
            "Do something".into(),
            true,
            "profile-a".into(),
            "tab-a".into(),
            Some("shell".into()),
            Some(7),
            vec![],
        );
        assert!(matches!(
            invalid_route,
            Response::AgentRejected {
                code: "invalid_route",
                ..
            }
        ));
    }

    #[test]
    fn serializes_active_tasks_per_profile_and_tab_and_releases_terminal_tasks() {
        let mut service = AgentService::default();
        let started = service.start_task(
            "task-owner".into(),
            "Open the page".into(),
            false,
            "profile-a".into(),
            "tab-a".into(),
            Some("direct_local_action".into()),
            Some(4),
            vec![],
        );
        assert!(matches!(started, Response::AgentStarted { .. }));

        let overlapping = service.start_task(
            "task-overlap".into(),
            "Click another control".into(),
            false,
            "profile-a".into(),
            "tab-a".into(),
            Some("direct_local_action".into()),
            Some(4),
            vec![],
        );
        assert!(matches!(
            overlapping,
            Response::AgentRejected {
                code: "tab_busy",
                ..
            }
        ));

        let other_tab = service.start_task(
            "task-other-tab".into(),
            "Open another tab".into(),
            false,
            "profile-a".into(),
            "tab-b".into(),
            Some("direct_local_action".into()),
            Some(4),
            vec![],
        );
        assert!(matches!(other_tab, Response::AgentStarted { .. }));

        service.cancel("task-owner".into(), Some("test cancellation".into()));
        let replacement = service.start_task(
            "task-replacement".into(),
            "Continue after cancellation".into(),
            false,
            "profile-a".into(),
            "tab-a".into(),
            Some("direct_local_action".into()),
            Some(4),
            vec![],
        );
        assert!(matches!(replacement, Response::AgentStarted { .. }));
        assert!(!service.tasks.contains_key("task-owner"));
    }

    #[test]
    fn local_model_action_json_is_typed_and_rejects_extra_commands() {
        let action = parse_action_response(r#"prefix {"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":"Open Continue"} suffix"#).unwrap();
        assert_eq!(action.action_type, "click");
        assert_eq!(action.target_id, Some(7));
        assert!(action.action_id.is_empty());
        assert!(parse_action_response(r#"{"action_type":"run_shell","target_id":null,"x":null,"y":null,"value":"rm -rf","thought":""}"#).is_err());
        assert!(parse_action_response(r#"{"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":"","command":"shell"}"#).is_err());
    }

    #[test]
    fn provider_action_envelope_is_normalized_and_still_validated_strictly() {
        let action = parse_action_response(
            r#"{"action":{"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":"Open search"}}"#,
        )
        .unwrap();
        assert_eq!(action.action_type, "click");
        assert_eq!(action.target_id, Some(7));
        assert!(parse_action_response(
            r#"{"action":{"action_type":"run_shell","target_id":null,"x":null,"y":null,"value":"rm -rf","thought":""}}"#
        )
        .is_err());
        assert!(parse_action_response(
            r#"{"action":{"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":""},"extra":true}"#
        )
        .is_err());
    }

    #[test]
    fn routes_intents_through_the_shared_rust_core() {
        let complex = RequestEnvelope {
            protocol_version: 2,
            request_id: "route-1".into(),
            request: Request::ClassifyInstruction {
                instruction: "pesquise e encontre a melhor opção custo-benefício".into(),
                cloud_enabled: true,
            },
        };
        let (response, should_shutdown) = response_for(complex, &mut 0);
        assert!(!should_shutdown);
        assert!(matches!(
            response.response,
            Response::IntentClassification {
                route: "complex_cloud_escalation"
            }
        ));

        let direct_chat = RequestEnvelope {
            protocol_version: 2,
            request_id: "route-2".into(),
            request: Request::ClassifyInstruction {
                instruction: "Oi!".into(),
                cloud_enabled: false,
            },
        };
        let (response, _) = response_for(direct_chat, &mut 0);
        assert!(matches!(
            response.response,
            Response::IntentClassification {
                route: "direct_chat"
            }
        ));
    }

    #[test]
    fn sidecar_owns_task_state_across_requests() {
        let mut service = AgentService::default();
        let start = RequestEnvelope {
            protocol_version: 2,
            request_id: "start-1".into(),
            request: Request::AgentStart {
                task_id: "task-1".into(),
                instruction: "Clique no botão Continuar".into(),
                cloud_enabled: false,
                profile_id: "profile-a".into(),
                tab_id: "tab-a".into(),
                route_override: None,
                max_steps: None,
                permission_rules: vec![],
            },
        };
        let (started, _) = response_for_with_agent(start, &mut 0, &mut service);
        assert!(matches!(
            started.response,
            Response::AgentStarted {
                route: "direct_local_action",
                ref state,
            } if state.task_id == "task-1" && state.status == "Planning"
        ));

        let read = RequestEnvelope {
            protocol_version: 2,
            request_id: "state-1".into(),
            request: Request::AgentGetState {
                task_id: "task-1".into(),
            },
        };
        let (state, _) = response_for_with_agent(read, &mut 0, &mut service);
        assert!(matches!(
            state.response,
            Response::AgentState { ref state }
                if state.task_id == "task-1" && state.status == "Planning"
        ));
    }

    #[test]
    fn cancellation_request_signals_inference_before_service_dispatch() {
        let mut service = AgentService::default();
        let start = RequestEnvelope {
            protocol_version: 2,
            request_id: "start-cancel-test".into(),
            request: Request::AgentStart {
                task_id: "task-cancel-test".into(),
                instruction: "Find the next page".into(),
                cloud_enabled: false,
                profile_id: "profile-a".into(),
                tab_id: "tab-a".into(),
                route_override: Some("direct_local_action".into()),
                max_steps: None,
                permission_rules: vec![],
            },
        };
        response_for_with_agent(start, &mut 0, &mut service);
        let cancelled = Arc::clone(
            service
                .task_cancellations
                .lock()
                .unwrap()
                .get("task-cancel-test")
                .unwrap(),
        );
        let cancel = RequestEnvelope {
            protocol_version: 2,
            request_id: "cancel-cancel-test".into(),
            request: Request::AgentCancel {
                task_id: "task-cancel-test".into(),
                reason: Some("user stopped the task".into()),
            },
        };

        let request_cancellations = Arc::new(Mutex::new(HashMap::new()));
        track_request_cancellation(&cancel, &service.task_cancellations, &request_cancellations);

        assert!(cancelled.load(Ordering::Relaxed));
        let (response, _) = response_for_with_agent(cancel, &mut 0, &mut service);
        assert!(matches!(
            response.response,
            Response::AgentActionResultAccepted { ref state } if state.status == "Failed"
        ));
    }

    #[test]
    fn protocol_cancel_targets_the_active_agent_inference_request() {
        let task_cancellations = Arc::new(Mutex::new(HashMap::new()));
        let request_cancellations = Arc::new(Mutex::new(HashMap::new()));
        let cancelled = Arc::new(AtomicBool::new(false));
        task_cancellations
            .lock()
            .unwrap()
            .insert("task-1".into(), Arc::clone(&cancelled));
        let next = RequestEnvelope {
            protocol_version: 2,
            request_id: "request-next-action".into(),
            request: Request::AgentNextAction {
                task_id: "task-1".into(),
                action_planner: None,
            },
        };
        track_request_cancellation(&next, &task_cancellations, &request_cancellations);
        let cancel = RequestEnvelope {
            protocol_version: 2,
            request_id: "request-cancel".into(),
            request: Request::Cancel {
                target_request_id: "request-next-action".into(),
            },
        };

        track_request_cancellation(&cancel, &task_cancellations, &request_cancellations);

        assert!(cancelled.load(Ordering::Relaxed));
    }

    #[test]
    fn oversized_frame_is_rejected_without_stopping_the_protocol() {
        let mut input = vec![b'x'; MAX_LINE_BYTES + 1];
        input.extend_from_slice(b"\n{\"protocol_version\":2,\"request_id\":\"p\",\"type\":\"ping\"}\n{\"protocol_version\":2,\"request_id\":\"s\",\"type\":\"shutdown\"}\n");
        let reader = Cursor::new(input);
        let mut output = Vec::new();
        serve_stream(reader, &mut output).unwrap();
        let messages: Vec<serde_json::Value> = String::from_utf8(output)
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect();
        assert_eq!(messages.len(), 3);
        assert_eq!(messages[0]["error"]["code"], "message_too_large");
        assert_eq!(messages[1]["response"]["type"], "pong");
        assert_eq!(messages[2]["response"]["type"], "shutdown_accepted");
    }

    #[test]
    fn accepts_unit_requests_without_an_empty_payload_object() {
        let input = b"{\"protocol_version\":2,\"request_id\":\"status\",\"type\":\"laya_status\"}\n{\"protocol_version\":2,\"request_id\":\"stop\",\"type\":\"shutdown\"}\n";
        let reader = Cursor::new(input);
        let mut output = Vec::new();
        serve_stream(reader, &mut output).unwrap();
        let messages: Vec<serde_json::Value> = String::from_utf8(output)
            .unwrap()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect();
        assert_eq!(messages[0]["response"]["type"], "laya_status");
        assert_eq!(messages[0]["response"]["payload"]["state"], "unavailable");
        assert_eq!(messages[1]["response"]["type"], "shutdown_accepted");
    }
}
