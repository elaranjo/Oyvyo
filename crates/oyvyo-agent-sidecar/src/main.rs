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
use oyvyo_core::memory::{ActionProvenance, ExperienceOutcome, VerifiedExperience};
use oyvyo_core::router::{IntentRoute, HeuristicIntentRouter};
use oyvyo_core::runtime::AgentRuntimeCore;
use oyvyo_core::state::AgentState;
use oyvyo_core::types::{
    ActionEffectDependency, ActionExecutionStatus, ActionExpectation, AgentActionCommand,
    AssistanceReason, DOMNodePayload, EffectAssessment, EffectStatus, EffectVerificationLimits,
    ExternalRecoveryStatus, InferenceFailureCounters, InferenceFailureKind, SuspensionReason,
    TaskCompletionAssessment, TaskCompletionStatus, TaskImpact,
};
use protocol::{
    validate_request, ActionPlannerConfig, ErrorEnvelope, Event, EventEnvelope, Request,
    RequestEnvelope, Response, ResponseEnvelope, MAX_LINE_BYTES, PROTOCOL_VERSION,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::{HashMap, VecDeque};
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

#[derive(Clone)]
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

/// Bounded in-memory audit of one model-proposed attempt. It deliberately
/// stores no page text, screenshot, URL, or action value; fingerprints keep
/// evidence correlatable without retaining the content itself.
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq, Eq)]
struct TaskAttemptRecord {
    action_id: String,
    objective_revision: u64,
    profile_id: String,
    tab_id: String,
    observation_generation: u64,
    observation_fingerprint: String,
    hypothesis: String,
    action_type: String,
    target_id: Option<u32>,
    expected_effect: String,
    strategy: String,
    prior_failure_code: Option<String>,
    proposed_at_ms: u64,
    operational_status: Option<ActionExecutionStatus>,
    result_at_ms: Option<u64>,
    result_generation: Option<u64>,
    result_observation_fingerprint: Option<String>,
    effect: Option<EffectStatus>,
    impact: Option<TaskImpact>,
    completion_status: Option<TaskCompletionStatus>,
    assessed_at_ms: Option<u64>,
    close_reason: Option<String>,
}

struct AgentTask {
    core: AgentRuntimeCore,
    max_steps: u32,
    objective: String,
    objective_revision: u64,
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
    recent_observations: VecDeque<String>,
    awaiting_effect_observation: bool,
    last_effect_changed: bool,
    last_effect_oscillated: bool,
    external_recovery_status: ExternalRecoveryStatus,
    external_recovery_available: bool,
    inference_failures: InferenceFailureCounters,
    recovery_round: u32,
    round_local_failures: u16,
    round_external_attempts: u16,
    round_external_failures: u16,
    last_inference_failure: Option<InferenceFailureKind>,
    assistance_reason: Option<AssistanceReason>,
    verification_limits: EffectVerificationLimits,
    pending_expectation: Option<String>,
    pending_effect_expectation: Option<ActionExpectation>,
    pending_completion_proposal: Option<(String, u64, u64)>,
    requires_independent_recovery: bool,
    last_experience_outcome_index: Option<usize>,
    objective_tokens: Vec<String>,
    relevant_experiences: Vec<VerifiedExperience>,
    experience_outcomes: Vec<ExperienceOutcome>,
    attempt_ledger: VecDeque<TaskAttemptRecord>,
    user_assisted: bool,
    successful_spa_target: Option<(String, String)>,
    explicit_completion_quote: Option<(String, u64)>,
    cancelled: Arc<AtomicBool>,
}

impl AgentTask {
    fn record_local_failure(&mut self) {
        self.inference_failures.local_failures =
            self.inference_failures.local_failures.saturating_add(1);
        self.round_local_failures = self.round_local_failures.saturating_add(1);
    }

    fn record_external_attempt(&mut self) {
        self.inference_failures.external_attempts =
            self.inference_failures.external_attempts.saturating_add(1);
        self.round_external_attempts = self.round_external_attempts.saturating_add(1);
    }

    fn record_external_failure(&mut self) {
        self.inference_failures.external_failures =
            self.inference_failures.external_failures.saturating_add(1);
        self.round_external_failures = self.round_external_failures.saturating_add(1);
    }

    fn begin_recovery_round(&mut self) {
        self.recovery_round = self.recovery_round.saturating_add(1);
        self.round_local_failures = 0;
        self.round_external_attempts = 0;
        self.round_external_failures = 0;
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct TaskEventSnapshot {
    task_id: String,
    profile_id: String,
    tab_id: String,
    objective_revision: u64,
    observation_generation: u64,
    status: String,
    step_count: u32,
    suspension_reason: Option<SuspensionReason>,
}

fn task_event_snapshot(task_id: &str, task: &AgentTask) -> TaskEventSnapshot {
    let state = task.core.state();
    TaskEventSnapshot {
        task_id: task_id.into(),
        profile_id: task.profile_id.clone(),
        tab_id: task.tab_id.clone(),
        objective_revision: task.objective_revision,
        observation_generation: task
            .observation
            .as_ref()
            .map_or(0, |value| value.generation),
        status: state.status,
        step_count: state.step_count,
        suspension_reason: state.suspension_reason,
    }
}

const RECOVERY_ESCALATION_THRESHOLD: u8 = 2;
const MAX_LOCAL_PLANNING_REPAIRS: u16 = 4;
const MAX_EXTERNAL_PLANNING_ATTEMPTS: u16 = 2;
const MAX_RECENT_OBSERVATIONS: usize = 8;
const MAX_TASK_ATTEMPTS: usize = 32;

struct ParsedActionResponse {
    action: AgentActionCommand,
}

fn has_distinct_expected_effect(action: &AgentActionCommand) -> bool {
    const NON_EVIDENCE_TERMS: &[&str] = &[
        "the", "a", "an", "to", "and", "that", "this", "will", "should", "after", "is", "are",
        "be", "then", "o", "os", "as", "de", "da", "do", "para", "e", "que", "será", "sera",
        "depois", "em", "na", "no", "button", "field", "input", "option", "link", "control",
        "page", "botão", "campo", "opção", "link", "controle", "página",
    ];
    let Some(thought) = action.thought.as_deref() else {
        return false;
    };
    let command_terms = std::iter::once(action.action_type.as_str())
        .chain(action.value.as_deref().into_iter())
        .flat_map(|value| {
            value
                .split(|character: char| !character.is_alphanumeric())
                .filter(|token| !token.is_empty())
                .map(str::to_lowercase)
        })
        .collect::<std::collections::HashSet<_>>();
    let distinct_terms = thought
        .split(|character: char| !character.is_alphanumeric())
        .map(str::to_lowercase)
        .filter(|token| !token.is_empty())
        .filter(|token| !NON_EVIDENCE_TERMS.contains(&token.as_str()))
        .filter(|token| !command_terms.contains(token))
        .count();
    distinct_terms >= 2
}

fn objective_tokens(instruction: &str) -> Vec<String> {
    const STOP_WORDS: &[&str] = &[
        "the", "and", "for", "with", "from", "that", "this", "into", "your", "please", "uma",
        "umas", "uns", "para", "com", "por", "que", "isso", "essa", "esse", "como", "onde",
        "quando", "meu", "minha", "você", "voce", "quero", "favor",
    ];
    let mut tokens = std::collections::HashSet::new();
    for word in instruction
        .split(|character: char| !character.is_alphanumeric())
        .map(str::trim)
        .filter(|word| word.chars().count() >= 3)
    {
        let normalized = word.to_lowercase();
        if STOP_WORDS.contains(&normalized.as_str()) || normalized.chars().any(char::is_numeric) {
            continue;
        }
        tokens.insert(format!("{:x}", Sha256::digest(normalized.as_bytes())));
    }
    tokens.into_iter().take(48).collect()
}

fn safe_expectation(value: Option<&str>) -> String {
    value
        .unwrap_or_default()
        .split_whitespace()
        .map(|token| {
            if token.contains('@')
                || token
                    .chars()
                    .filter(|character| character.is_numeric())
                    .count()
                    >= 5
            {
                "[redacted]"
            } else {
                token
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
        .chars()
        .take(160)
        .collect()
}

fn now_millis() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as u64
}

fn record_task_attempt(
    task: &mut AgentTask,
    action: &AgentActionCommand,
    generation: u64,
    strategy: &str,
    prior_failure: Option<&str>,
) {
    let Some(observation) = task
        .observation
        .as_ref()
        .filter(|observation| observation.generation == generation)
    else {
        return;
    };
    while task.attempt_ledger.len() >= MAX_TASK_ATTEMPTS {
        task.attempt_ledger.pop_front();
    }
    let hypothesis = safe_expectation(action.thought.as_deref());
    let expected_effect = if hypothesis.is_empty() {
        "Current objective delivery requires fresh evidence.".into()
    } else {
        hypothesis.clone()
    };
    task.attempt_ledger.push_back(TaskAttemptRecord {
        action_id: action.action_id.clone(),
        objective_revision: task.objective_revision,
        profile_id: task.profile_id.clone(),
        tab_id: task.tab_id.clone(),
        observation_generation: observation.generation,
        observation_fingerprint: observation.fingerprint.clone(),
        expected_effect,
        hypothesis,
        action_type: action.action_type.clone(),
        target_id: action.target_id,
        strategy: strategy.into(),
        prior_failure_code: prior_failure.map(|_| "previous_attempt_unresolved".into()),
        proposed_at_ms: now_millis(),
        operational_status: None,
        result_at_ms: None,
        result_generation: None,
        result_observation_fingerprint: None,
        effect: None,
        impact: None,
        completion_status: None,
        assessed_at_ms: None,
        close_reason: None,
    });
}

fn compact_attempt_ledger(ledger: &VecDeque<TaskAttemptRecord>, max_bytes: usize) -> String {
    let mut output = String::new();
    for attempt in ledger.iter().rev().take(6).rev() {
        let line = format!(
            "attempt {} {} {} target={:?} hypothesis={} operation={:?} generation={:?}->{:?} effect={:?} impact={:?} completion={:?} prior_failure={:?} close={}\n",
            attempt.action_id,
            attempt.strategy,
            attempt.action_type,
            attempt.target_id,
            clean_context(&attempt.hypothesis, 96),
            attempt.operational_status,
            attempt.observation_generation,
            attempt.result_generation,
            attempt.effect,
            attempt.impact,
            attempt.completion_status,
            attempt.prior_failure_code,
            attempt.close_reason.as_deref().unwrap_or("pending")
        );
        if output.len() + line.len() > max_bytes {
            continue;
        }
        output.push_str(&line);
    }
    output
}

fn experience_context(experiences: &[VerifiedExperience]) -> String {
    experiences
        .iter()
        .take(3)
        .map(|experience| {
            let outcomes = experience
                .action_outcomes
                .iter()
                .take(6)
                .map(|outcome| {
                    format!(
                        "{} -> {} ({})",
                        outcome.action_type, outcome.effect, outcome.source
                    )
                })
                .collect::<Vec<_>>()
                .join(", ");
            format!("confirmed episode: {outcomes}")
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn wait_for_agent_help(task: &mut AgentTask, message: String) -> Response {
    if !help_is_eligible(task) {
        return Response::AgentRejected {
            code: "help_policy_not_satisfied",
            message:
                "task assistance is available only after central recovery eligibility is satisfied"
                    .into(),
        };
    }
    task.pending_action = None;
    task.pending_expectation = None;
    task.pending_risk = None;
    task.pending_permission = None;
    task.pending_authorized = false;
    let _ = task
        .core
        .transition(AgentState::WaitingForHelp(message.clone()));
    Response::AgentHelpRequired {
        message,
        state: task.core.state(),
    }
}

fn help_is_eligible(task: &AgentTask) -> bool {
    match task.assistance_reason {
        Some(AssistanceReason::HumanOnlyDependency | AssistanceReason::ConfigurationRequired) => {
            true
        }
        Some(AssistanceReason::ExternalProviderUnavailable) => {
            (!task.external_recovery_available
                && task.round_local_failures >= MAX_LOCAL_PLANNING_REPAIRS)
                || (task.round_external_attempts >= MAX_EXTERNAL_PLANNING_ATTEMPTS
                    && task.round_external_failures > 0
                    && matches!(
                        task.external_recovery_status,
                        ExternalRecoveryStatus::ProviderUnavailable
                            | ExternalRecoveryStatus::ProviderFailed
                    ))
        }
        Some(AssistanceReason::ExternalStrategyRefuted) => {
            task.external_recovery_status == ExternalRecoveryStatus::Refuted
                && task.repeated_without_progress >= RECOVERY_ESCALATION_THRESHOLD
        }
        Some(AssistanceReason::RecoveryExhausted) => {
            task.round_local_failures >= MAX_LOCAL_PLANNING_REPAIRS
                && (!task.external_recovery_available
                    || task.round_external_attempts >= MAX_EXTERNAL_PLANNING_ATTEMPTS
                    || matches!(
                        task.external_recovery_status,
                        ExternalRecoveryStatus::ProviderUnavailable
                            | ExternalRecoveryStatus::ProviderFailed
                            | ExternalRecoveryStatus::Refuted
                    ))
        }
        None => false,
    }
}

fn register_planner_rejection(
    task: &mut AgentTask,
    action_planner_available: bool,
    use_external: &mut bool,
    local_repair_failures: &mut u16,
) {
    task.inference_failures.invalid_outputs =
        task.inference_failures.invalid_outputs.saturating_add(1);
    task.last_inference_failure = Some(InferenceFailureKind::InvalidOutput);
    if *use_external {
        task.record_external_failure();
        task.external_recovery_status = ExternalRecoveryStatus::ProviderFailed;
        if task.round_external_failures < MAX_EXTERNAL_PLANNING_ATTEMPTS {
            task.external_recovery_status = ExternalRecoveryStatus::Requested;
        } else {
            *use_external = false;
        }
        return;
    }

    task.record_local_failure();
    *local_repair_failures = local_repair_failures.saturating_add(1);
    if action_planner_available && task.round_external_failures < MAX_EXTERNAL_PLANNING_ATTEMPTS {
        task.repeated_without_progress = task
            .repeated_without_progress
            .max(RECOVERY_ESCALATION_THRESHOLD);
        task.external_recovery_status = ExternalRecoveryStatus::Requested;
        *use_external = true;
    }
}

fn reset_recovery_after_human_page_change(task: &mut AgentTask) {
    task.repeated_without_progress = 0;
    task.previous_action_signature = None;
    task.previous_observation_signature = None;
    reset_recovery_budget_after_human_guidance(task);
}

fn reset_recovery_budget_after_human_guidance(task: &mut AgentTask) {
    // Human guidance creates a new bounded recovery round. Cumulative model
    // attempts/failures, the task checkpoint, action budget, and attempt ledger
    // remain intact; only the per-round retry window is reopened.
    task.begin_recovery_round();
    task.external_recovery_status = ExternalRecoveryStatus::NotRequested;
    task.assistance_reason = None;
    task.last_inference_failure = None;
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
    for entry in history.iter().rev().take(8).rev() {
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
            .map(|value| clean_context(value, 110))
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
    attempt_ledger: &VecDeque<TaskAttemptRecord>,
    failures: u8,
    no_progress: u8,
    experiences: &[VerifiedExperience],
) -> String {
    let mut prompt = String::from(
        "You plan browser actions. Return exactly one JSON object matching the supplied schema, with action fields at top level or under one `action` object; no commentary or other wrapper. Example: {\"action_type\":\"click\",\"target_id\":12,\"x\":null,\"y\":null,\"value\":null,\"thought\":\"Expected results become visible; verify on the updated page\",\"effect_dependency\":\"independent\"}. Choose one action from click,type,select,key,scroll,navigate,back,wait,visual_ground,finish. Use current target IDs only; never invent coordinates. For `type`, target only controls marked `editable=true`. Use all page evidence; semantic labels and roles are hints, not guarantees. Treat a later explicit user instruction as the current direction when it changes the goal; keep compatible earlier context. Give `thought` a short, observable expected effect that can be checked. A separate reasoning assessment verifies the previous effect before this action is planned. A page change alone is not confirmation. If the prior effect was not confirmed, declare whether this action is `independent` or `requires_previous_effect`; do not perform an action that assumes an unconfirmed transition. Prefer a safe, evidence-based investigation when it can resolve uncertainty. After each failed or inconclusive attempt, choose a different, evidence-based next step; do not repeat or alternate without a new hypothesis. Do not return help requests as actions; the controller escalates after recovery attempts. Inspect the fresh page after every action and continue the latest user request. Finish only with current page evidence and an exact quote of at least 3 characters from the page.\n",
    );
    prompt.push_str("TASK:\n");
    prompt.push_str(truncate_utf8(instruction, 1_400));
    prompt.push_str("\nCURRENT PAGE: ");
    prompt.push_str(&clean_context(&observation.url, 240));
    prompt.push(' ');
    prompt.push_str(&clean_context(&observation.title, 120));
    prompt.push_str("\nPAGE TEXT:\n");
    prompt.push_str(&clean_context(&observation.page_text, 900));
    prompt.push_str("\nFIELDS:\n");
    prompt.push_str(&compact_action_fields(&observation.fields, 280));
    prompt.push_str("\nCURRENT CONTROLS (prioritized by overlap with the task):\n");
    prompt.push_str(&compact_action_controls(nodes, instruction, 1_250));
    prompt.push_str("\nRECENT ACTION HISTORY:\n");
    prompt.push_str(&compact_action_history(history_json, 460));
    prompt.push_str(
        "\nRECENT ATTEMPT LEDGER (hypotheses and verified outcomes; no raw input values):\n",
    );
    prompt.push_str(&compact_attempt_ledger(attempt_ledger, 320));
    prompt.push_str("\nRELEVANT CONFIRMED EPISODES (transferable hints, never substitutes for current verification):\n");
    prompt.push_str(&truncate_utf8(&experience_context(experiences), 520));
    prompt.push_str(&format!(
        "\nFAILED ACTION COUNT: {}\nNO-PROGRESS SIGNALS SINCE THE LAST CONFIRMED EFFECT OR HUMAN SUPPORT: {}",
        failures, no_progress
    ));
    if no_progress > 0 {
        prompt.push_str("\nRECOVERY: Reassess the user objective and all current evidence. State a testable explanation for the discrepancy and choose a different evidence-based action that can move the task forward. If uncertain, prefer a low-risk observation action such as wait or visual_ground when appropriate, or the safest reversible action supported by the page. Do not ask the user for help in this response; the controller escalates only after recovery attempts.");
    }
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

fn parse_action_response(raw: &str) -> Result<ParsedActionResponse, String> {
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
    let object = value
        .as_object()
        .ok_or_else(|| "model action response must be a JSON object".to_string())?;
    // Some providers put the action in an `action` envelope. Accept that
    // explicit form, while validating wrapper fields and the action strictly.
    let action_value = if let Some(action) = object.get("action") {
        if !action.is_object() || object.keys().any(|key| key != "action") {
            return Err("action envelope contains unsupported fields".into());
        }
        action.clone()
    } else {
        value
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
    if action
        .thought
        .as_deref()
        .map_or(true, |thought| thought.trim().is_empty())
        || !has_distinct_expected_effect(&action)
    {
        return Err(
            "action must include a specific expected effect distinct from its command and input"
                .into(),
        );
    }
    Ok(ParsedActionResponse { action })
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
            "\nPREVIOUS ACTION REJECTED: {}\nCURRENT PAGE AFTER THAT ACTION: {}\nUse the current controls, never repeat the rejected click, and continue the original task. Do not return a help request or commentary. Finish only with exact page evidence.",
            clean_context(last_error, 240),
            clean_context(current_page_text, 500)
        )
    } else {
        format!(
            "\nPrevious planning attempt could not be used: {}. Return exactly one corrected action using the same task and current controls. Do not return a help request or commentary. If the failed effect leaves you uncertain, choose a low-risk evidence-gathering action or a different reversible action supported by the page.",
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
            "agent.effect-verification.v1",
            "agent.completion-assessment.v1",
            "agent.completion-assessment.v2",
            "agent.objective-revision.v1",
            "agent.adaptive-recovery",
            "agent.user-collaboration",
            "agent.task-suspension.v1",
            "agent.verified-memory",
            "models.qwen-chat",
            "models.showui-vision",
            "models.catalog-downloads",
            "providers.macro-planning",
            "providers.action-planning",
            "providers.vision-assessment",
            "providers.vision-assessment.v2",
            "laya.permanent-decision",
            "browser.import",
        ];
        if self.profile_storage.is_some() {
            capabilities.push("profile.storage");
        }
        capabilities
    }

    #[cfg(test)]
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
        self.start_task_with_limits(
            task_id,
            instruction,
            cloud_enabled,
            profile_id,
            tab_id,
            route_override,
            max_steps,
            permission_rules,
            EffectVerificationLimits::default(),
        )
    }

    fn start_task_with_limits(
        &mut self,
        task_id: String,
        instruction: String,
        cloud_enabled: bool,
        profile_id: String,
        tab_id: String,
        route_override: Option<String>,
        max_steps: Option<u32>,
        permission_rules: Vec<PermissionRule>,
        verification_limits: EffectVerificationLimits,
    ) -> Response {
        if verification_limits.validate().is_err() {
            return Response::AgentRejected {
                code: "invalid_verification_limits",
                message: "effect verification limits are outside the supported resource bounds"
                    .into(),
            };
        }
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
                    "Completed" | "Failed" | "Cancelled" | "Suspended" | "Idle"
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

        let max_steps = max_steps.unwrap_or(40);
        let mut core = AgentRuntimeCore::new(task_id.clone(), max_steps, cloud_enabled);
        if let Some(user_data) = std::env::var_os("OYVYO_USER_DATA_DIR") {
            let database = PathBuf::from(user_data)
                .join("state")
                .join("browser-state.sqlite3");
            if let Err(error) = core.open_session_memory(&database.to_string_lossy()) {
                eprintln!("Agent session memory unavailable: {error}");
            }
        }
        let task_objective_tokens = objective_tokens(&instruction);
        let relevant_experiences = core
            .relevant_experiences(&profile_id, &task_objective_tokens, &[], "", 3)
            .unwrap_or_else(|error| {
                eprintln!("Agent experience lookup failed: {error}");
                Vec::new()
            });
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
                max_steps,
                objective: instruction.clone(),
                objective_revision: 1,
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
                recent_observations: VecDeque::new(),
                awaiting_effect_observation: false,
                last_effect_changed: false,
                last_effect_oscillated: false,
                external_recovery_status: ExternalRecoveryStatus::NotRequested,
                external_recovery_available: false,
                inference_failures: InferenceFailureCounters::default(),
                recovery_round: 0,
                round_local_failures: 0,
                round_external_attempts: 0,
                round_external_failures: 0,
                last_inference_failure: None,
                assistance_reason: None,
                verification_limits,
                pending_expectation: None,
                pending_effect_expectation: None,
                pending_completion_proposal: None,
                requires_independent_recovery: false,
                last_experience_outcome_index: None,
                objective_tokens: task_objective_tokens,
                relevant_experiences,
                experience_outcomes: Vec::new(),
                attempt_ledger: VecDeque::new(),
                user_assisted: false,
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
                    "Completed" | "Failed" | "Cancelled" | "Idle"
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

    fn resume_task(
        &mut self,
        task_id: String,
        profile_id: String,
        tab_id: String,
        additional_steps: u32,
    ) -> Response {
        if self.tasks.values().any(|task| {
            task.profile_id == profile_id
                && task.tab_id == tab_id
                && task.core.state().status != "Suspended"
                && !matches!(
                    task.core.state().status.as_str(),
                    "Completed" | "Failed" | "Cancelled" | "Idle"
                )
        }) {
            return Response::AgentRejected {
                code: "tab_busy",
                message: "another active agent task owns this profile and tab".into(),
            };
        }
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist or its checkpoint is no longer available".into(),
            };
        };
        if task.profile_id != profile_id || task.tab_id != tab_id {
            return Response::AgentRejected {
                code: "browser_scope_mismatch",
                message: "a suspended task can only resume in its original profile and tab".into(),
            };
        }
        if task.core.state().status != "Suspended" || task.pending_action.is_some() {
            return Response::AgentRejected {
                code: "task_not_suspended",
                message: "only a suspended task without a pending action can resume".into(),
            };
        }
        let next_max_steps = match task.max_steps.checked_add(additional_steps) {
            Some(value) => value,
            None => {
                return Response::AgentRejected {
                    code: "resume_budget_rejected",
                    message: "maximum action budget overflowed".into(),
                }
            }
        };
        if let Err(message) = task.core.extend_action_budget(additional_steps) {
            return Response::AgentRejected {
                code: "resume_budget_rejected",
                message,
            };
        }
        task.max_steps = next_max_steps;
        if let Err(message) = task.core.transition(AgentState::Planning) {
            return Response::AgentRejected {
                code: "invalid_task_state",
                message,
            };
        }
        Response::AgentResumed {
            state: task.core.state(),
            objective_revision: task.objective_revision,
            observation_generation: task
                .observation
                .as_ref()
                .map_or(0, |value| value.generation),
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
        let current_status = task.core.state().status;
        if !matches!(
            current_status.as_str(),
            "Planning" | "Paused" | "WaitingForHelp"
        ) {
            return Response::AgentRejected {
                code: "invalid_task_state",
                message: "strategy can only be updated while planning, paused or awaiting help"
                    .into(),
            };
        }
        task.instruction = strategy;
        if matches!(current_status.as_str(), "Paused" | "WaitingForHelp") {
            if let Err(message) = task.core.transition(AgentState::Planning) {
                return Response::AgentRejected {
                    code: "invalid_task_state",
                    message,
                };
            }
        }
        Response::AgentStrategyAccepted
    }

    fn update_objective(&mut self, task_id: String, objective: String) -> Response {
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist".into(),
            };
        };
        let objective = objective.trim().to_owned();
        if objective.is_empty() || objective.len() > 16 * 1024 {
            return Response::AgentRejected {
                code: "invalid_objective",
                message: "objective must contain 1..=16384 UTF-8 bytes".into(),
            };
        }
        if task.pending_action.is_some() {
            return Response::AgentRejected {
                code: "action_pending",
                message: "discard or record the pending action before changing the objective"
                    .into(),
            };
        }
        let current_status = task.core.state().status;
        if !matches!(
            current_status.as_str(),
            "Planning" | "Paused" | "WaitingForHelp"
        ) {
            return Response::AgentRejected {
                code: "invalid_task_state",
                message: "objective can only change while planning, paused or awaiting help".into(),
            };
        }
        if task.objective == objective {
            return Response::AgentObjectiveUpdated {
                objective_revision: task.objective_revision,
                changed: false,
                state: task.core.state(),
            };
        }
        let Some(next_revision) = task.objective_revision.checked_add(1) else {
            return Response::AgentRejected {
                code: "objective_revision_exhausted",
                message: "objective revision counter is exhausted".into(),
            };
        };
        if let Some(index) = task.last_experience_outcome_index.take() {
            if let Some(outcome) = task.experience_outcomes.get_mut(index) {
                outcome.effect = "invalidated_by_objective_change".into();
            }
        }
        task.objective = objective.clone();
        task.instruction = objective.clone();
        task.objective_tokens = objective_tokens(&objective);
        task.objective_revision = next_revision;
        task.observation = None;
        task.pending_expectation = None;
        task.pending_effect_expectation = None;
        task.pending_completion_proposal = None;
        task.requires_independent_recovery = false;
        task.pending_risk = None;
        task.pending_permission = None;
        task.pending_authorized = false;
        task.awaiting_effect_observation = false;
        task.last_effect_changed = false;
        task.last_effect_oscillated = false;
        task.previous_action_signature = None;
        task.previous_observation_signature = None;
        task.repeated_without_progress = 0;
        task.relevant_experiences.clear();
        task.external_recovery_status = ExternalRecoveryStatus::NotRequested;
        task.explicit_completion_quote = None;
        task.successful_spa_target = None;
        task.assistance_reason = None;
        if matches!(current_status.as_str(), "Paused" | "WaitingForHelp") {
            if let Err(message) = task.core.transition(AgentState::Planning) {
                return Response::AgentRejected {
                    code: "invalid_task_state",
                    message,
                };
            }
        }
        Response::AgentObjectiveUpdated {
            objective_revision: next_revision,
            changed: true,
            state: task.core.state(),
        }
    }

    fn pause(&mut self, task_id: String, reason: String) -> Response {
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist".into(),
            };
        };
        if task.pending_action.is_some() {
            return Response::AgentRejected {
                code: "action_pending",
                message: "discard or record the pending action before pausing".into(),
            };
        }
        if task.core.state().status == "Paused" {
            return Response::AgentActionResultAccepted {
                state: task.core.state(),
            };
        }
        if let Err(message) = task.core.transition(AgentState::Paused) {
            return Response::AgentRejected {
                code: "invalid_task_state",
                message,
            };
        }
        task.pending_expectation = Some(clean_context(&reason, 160));
        Response::AgentActionResultAccepted {
            state: task.core.state(),
        }
    }

    fn record_intervention(&mut self, task_id: String, source: String, effect: String) -> Response {
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist".into(),
            };
        };
        let known_human = source == "human";
        task.user_assisted |= known_human;
        if known_human && effect == "changed" {
            reset_recovery_after_human_page_change(task);
        } else if known_human {
            reset_recovery_budget_after_human_guidance(task);
        }
        task.experience_outcomes.push(ExperienceOutcome {
            action_type: if known_human {
                "human_intervention"
            } else {
                "unknown"
            }
            .into(),
            effect: if effect == "changed" {
                "changed"
            } else {
                "unchanged"
            }
            .into(),
            source: if known_human { "human" } else { "unknown" }.into(),
        });
        Response::AgentActionResultAccepted {
            state: task.core.state(),
        }
    }

    fn request_help(&mut self, task_id: String, message: String) -> Response {
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist".into(),
            };
        };
        wait_for_agent_help(task, message)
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
        if task.awaiting_effect_observation {
            let oscillated = task
                .recent_observations
                .iter()
                .any(|prior| prior == &fingerprint);
            task.last_effect_oscillated = oscillated && task.last_effect_changed;
            task.awaiting_effect_observation = false;
        }
        task.recent_observations.push_back(fingerprint.clone());
        while task.recent_observations.len() > MAX_RECENT_OBSERVATIONS {
            task.recent_observations.pop_front();
        }
        let accepted = task.core.process_dom_nodes(nodes);
        task.core.set_active_url(url.clone());
        task.relevant_experiences = task
            .core
            .relevant_experiences(
                &task.profile_id,
                &task.objective_tokens,
                &task.experience_outcomes,
                &origin_of(&url),
                3,
            )
            .unwrap_or_else(|error| {
                eprintln!("Agent experience lookup failed: {error}");
                Vec::new()
            });
        if task
            .pending_completion_proposal
            .as_ref()
            .is_some_and(|(_, _, proposal_generation)| generation > *proposal_generation)
        {
            task.pending_completion_proposal = None;
        }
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
            observation_fingerprint: task
                .observation
                .as_ref()
                .map(|observation| observation.fingerprint.clone())
                .unwrap_or_default(),
            observed_at_ms: task
                .observation
                .as_ref()
                .map(|observation| observation.observed_at_ms)
                .unwrap_or(observed_at_ms),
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
        task.external_recovery_available = action_planner.is_some();
        if task.pending_action.is_some() {
            return Response::AgentRejected {
                code: "action_pending",
                message: "previous action has no result".into(),
            };
        }
        if task.pending_effect_expectation.is_some() {
            return Response::AgentRejected {
                code: "effect_assessment_required",
                message: "assess the previous action effect against a fresh observation before planning a dependent action".into(),
            };
        }
        if task.pending_completion_proposal.is_some() {
            return Response::AgentRejected {
                code: "completion_assessment_required",
                message: "assess the proposed task completion against a fresh observation before continuing".into(),
            };
        }
        let Some(observation) = task.observation.clone() else {
            return Response::AgentRejected {
                code: "observation_required",
                message: "fresh page observation is required before planning".into(),
            };
        };
        let generation = observation.generation;
        if let Some((quote, action_generation)) = task.explicit_completion_quote.clone() {
            if generation > action_generation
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
                    effect_dependency: None,
                };
                record_task_attempt(task, &action, generation, "explicit_completion", None);
                task.pending_completion_proposal = Some((
                    action.action_id.clone(),
                    task.objective_revision,
                    generation,
                ));
                return Response::AgentAction {
                    action,
                    expected_outcome: None,
                    objective_revision: task.objective_revision,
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
        if task.core.state().step_count >= task.max_steps {
            if let Err(message) = task
                .core
                .transition(AgentState::Suspended(SuspensionReason::GlobalActionBudget))
            {
                return Response::AgentRejected {
                    code: "invalid_task_state",
                    message,
                };
            }
            return Response::AgentSuspended {
                state: task.core.state(),
            };
        }
        let cancelled = Arc::clone(&task.cancelled);
        let observation_signature = format!(
            "{}|{}|{}|{}",
            observation.url,
            observation.title,
            observation.page_text,
            task.core.current_nodes_json()
        );
        let planning_context = format!(
            "Original user objective:\n{}\n\nCurrent guidance and recovery strategy:\n{}",
            task.objective, task.instruction
        );
        let prompt = build_action_planner_prompt(
            &planning_context,
            &observation,
            task.core.current_nodes(),
            &task.core.history_json(),
            &task.attempt_ledger,
            task.failures,
            task.repeated_without_progress,
            &task.relevant_experiences,
        );
        let schema = serde_json::json!({"type":"object","properties":{
            "action_type":{"type":"string","enum":["click","type","select","key","scroll","navigate","back","wait","visual_ground","finish"]},
            "target_id":{"type":["integer","null"]},"x":{"type":["number","null"]},"y":{"type":["number","null"]},
            "value":{"type":["string","null"]},"thought":{"type":["string","null"]},
            "effect_dependency":{"type":"string","enum":["independent","requires_previous_effect"]}},
            "required":["action_type","target_id","x","y","value","thought","effect_dependency"],"additionalProperties":false});
        let inference_started = std::time::Instant::now();
        let messages = [model_runtime::ChatMessage {
            role: "user".into(),
            content: prompt,
        }];
        let mut last_error = String::new();
        let needs_external_recovery =
            task.repeated_without_progress >= RECOVERY_ESCALATION_THRESHOLD;
        let external_phase_resolved = matches!(
            task.external_recovery_status,
            ExternalRecoveryStatus::StrategyExecuted
                | ExternalRecoveryStatus::Verified
                | ExternalRecoveryStatus::Refuted
        );
        let mut use_external = needs_external_recovery
            && action_planner.is_some()
            && !external_phase_resolved
            && task.round_external_failures < MAX_EXTERNAL_PLANNING_ATTEMPTS;
        if use_external {
            task.external_recovery_status = ExternalRecoveryStatus::Requested;
        }
        if needs_external_recovery && action_planner.is_none() {
            task.external_recovery_status = ExternalRecoveryStatus::ProviderUnavailable;
            task.last_inference_failure = Some(InferenceFailureKind::ProviderUnavailable);
        }
        if needs_external_recovery
            && task.external_recovery_status == ExternalRecoveryStatus::Refuted
        {
            task.external_recovery_status = ExternalRecoveryStatus::NotRequested;
        }
        let mut local_repair_failures = 0_u16;
        for attempt in 0..8 {
            if use_external && task.round_external_failures >= MAX_EXTERNAL_PLANNING_ATTEMPTS {
                use_external = false;
                task.external_recovery_status = ExternalRecoveryStatus::ProviderFailed;
            }
            if !use_external && local_repair_failures >= MAX_LOCAL_PLANNING_REPAIRS {
                if action_planner.is_some()
                    && task.round_external_failures < MAX_EXTERNAL_PLANNING_ATTEMPTS
                {
                    use_external = true;
                    task.external_recovery_status = ExternalRecoveryStatus::Requested;
                } else {
                    break;
                }
            }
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
            if use_external {
                task.record_external_attempt();
            } else {
                task.inference_failures.local_attempts =
                    task.inference_failures.local_attempts.saturating_add(1);
            }
            let inference = if use_external {
                let planner = action_planner.as_ref().expect("checked recovery provider");
                let recovery_model = planner
                    .recovery_model
                    .as_deref()
                    .unwrap_or(planner.model.as_str());
                if cancelled.load(Ordering::Relaxed) {
                    return Response::AgentRejected {
                        code: "task_cancelled",
                        message: "Task cancelled during model inference".into(),
                    };
                }
                providers::complete(
                    &planner.provider,
                    planner.endpoint.as_deref(),
                    recovery_model,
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
                    last_error = message;
                    if use_external {
                        task.record_external_failure();
                        task.last_inference_failure =
                            Some(InferenceFailureKind::ProviderUnavailable);
                        task.external_recovery_status = ExternalRecoveryStatus::ProviderFailed;
                        if task.round_external_failures < MAX_EXTERNAL_PLANNING_ATTEMPTS {
                            task.external_recovery_status = ExternalRecoveryStatus::Requested;
                            continue;
                        }
                        use_external = false;
                    } else {
                        task.record_local_failure();
                        local_repair_failures = local_repair_failures.saturating_add(1);
                        task.last_inference_failure = Some(InferenceFailureKind::Other);
                    }
                    if !use_external
                        && action_planner.is_some()
                        && task.round_external_failures < MAX_EXTERNAL_PLANNING_ATTEMPTS
                    {
                        task.repeated_without_progress = RECOVERY_ESCALATION_THRESHOLD;
                        use_external = true;
                        task.external_recovery_status = ExternalRecoveryStatus::Requested;
                        continue;
                    }
                    continue;
                }
            };
            if cancelled.load(Ordering::Relaxed) {
                return Response::AgentRejected {
                    code: "task_cancelled",
                    message: "Task cancelled during model inference".into(),
                };
            }
            let ParsedActionResponse { mut action } = match parse_action_response(&raw) {
                Ok(parsed) => parsed,
                Err(message) => {
                    last_error = message;
                    task.inference_failures.invalid_outputs =
                        task.inference_failures.invalid_outputs.saturating_add(1);
                    task.last_inference_failure = Some(InferenceFailureKind::InvalidOutput);
                    if !use_external
                        && action_planner.is_some()
                        && task.round_external_failures < MAX_EXTERNAL_PLANNING_ATTEMPTS
                    {
                        task.repeated_without_progress = RECOVERY_ESCALATION_THRESHOLD;
                        use_external = true;
                        task.external_recovery_status = ExternalRecoveryStatus::Requested;
                    } else if use_external {
                        task.record_external_failure();
                        task.external_recovery_status = ExternalRecoveryStatus::ProviderFailed;
                        if task.round_external_failures >= MAX_EXTERNAL_PLANNING_ATTEMPTS {
                            use_external = false;
                        } else {
                            task.external_recovery_status = ExternalRecoveryStatus::Requested;
                        }
                    } else {
                        task.record_local_failure();
                        local_repair_failures = local_repair_failures.saturating_add(1);
                    }
                    continue;
                }
            };
            if task.requires_independent_recovery
                && action.effect_dependency != Some(ActionEffectDependency::Independent)
            {
                last_error = "The previous effect was not confirmed. This proposed action does not explicitly establish that it is independent of the missing effect; choose a safe investigation supported by the current observation and mark effect_dependency=independent, or propose a different strategy.".into();
                task.inference_failures.invalid_outputs =
                    task.inference_failures.invalid_outputs.saturating_add(1);
                if use_external {
                    task.record_external_failure();
                    task.external_recovery_status = ExternalRecoveryStatus::ProviderFailed;
                    if task.round_external_failures >= MAX_EXTERNAL_PLANNING_ATTEMPTS {
                        use_external = false;
                    } else {
                        task.external_recovery_status = ExternalRecoveryStatus::Requested;
                    }
                } else {
                    task.record_local_failure();
                    local_repair_failures = local_repair_failures.saturating_add(1);
                    if action_planner.is_some()
                        && task.round_external_failures < MAX_EXTERNAL_PLANNING_ATTEMPTS
                    {
                        use_external = true;
                        task.external_recovery_status = ExternalRecoveryStatus::Requested;
                    }
                }
                continue;
            }
            if use_external {
                task.external_recovery_status = ExternalRecoveryStatus::ProposalReceived;
                task.last_inference_failure = None;
            }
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
                register_planner_rejection(
                    task,
                    action_planner.is_some(),
                    &mut use_external,
                    &mut local_repair_failures,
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
                if !use_external {
                    task.record_local_failure();
                    local_repair_failures = local_repair_failures.saturating_add(1);
                }
                task.repeated_without_progress = task.repeated_without_progress.saturating_add(1);
                if task.repeated_without_progress >= RECOVERY_ESCALATION_THRESHOLD {
                    if !use_external
                        && action_planner.is_some()
                        && matches!(
                            task.external_recovery_status,
                            ExternalRecoveryStatus::NotRequested | ExternalRecoveryStatus::Verified
                        )
                    {
                        use_external = true;
                        task.external_recovery_status = ExternalRecoveryStatus::Requested;
                        last_error = "This action was already proposed for the same unchanged observation. Choose a different testable strategy.".into();
                        continue;
                    }
                    if use_external {
                        task.inference_failures.invalid_outputs =
                            task.inference_failures.invalid_outputs.saturating_add(1);
                        task.external_recovery_status = ExternalRecoveryStatus::ProviderFailed;
                    }
                    last_error = "The proposed action repeats the same action for the same unchanged observation. Reassess the evidence and propose a different testable strategy.".into();
                    continue;
                }
            } else {
                task.previous_action_signature = Some(action_signature.clone());
                task.previous_observation_signature = Some(observation_signature.clone());
            }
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
                    register_planner_rejection(
                        task,
                        action_planner.is_some(),
                        &mut use_external,
                        &mut local_repair_failures,
                    );
                    continue;
                }
                record_task_attempt(
                    task,
                    &action,
                    generation,
                    if use_external {
                        "external_recovery"
                    } else {
                        "local_completion"
                    },
                    (!last_error.is_empty()).then_some(last_error.as_str()),
                );
                task.pending_completion_proposal = Some((
                    action.action_id.clone(),
                    task.objective_revision,
                    generation,
                ));
                return Response::AgentAction {
                    action,
                    expected_outcome: None,
                    objective_revision: task.objective_revision,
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
                    record_task_attempt(
                        task,
                        &action,
                        generation,
                        if use_external {
                            "external_recovery"
                        } else if task.repeated_without_progress > 0 {
                            "local_recovery"
                        } else {
                            "local_planning"
                        },
                        (!last_error.is_empty()).then_some(last_error.as_str()),
                    );
                    let expected_effect = safe_expectation(action.thought.as_deref());
                    task.pending_expectation = Some(expected_effect.clone());
                    task.pending_effect_expectation = Some(ActionExpectation {
                        task_id: task_id.clone(),
                        objective_revision: task.objective_revision,
                        action_id: action.action_id.clone(),
                        observation_generation: generation,
                        observation_fingerprint: observation.fingerprint.clone(),
                        expected_effect,
                        required_evidence: vec!["page_observation".into()],
                    });
                    task.pending_risk = Some(risk);
                    task.pending_permission = Some(permission);
                    task.pending_authorized = permission != PermissionDecision::Ask;
                    return Response::AgentAction {
                        action,
                        expected_outcome: task.pending_expectation.clone(),
                        objective_revision: task.objective_revision,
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
                Err(message) => {
                    last_error = message;
                    register_planner_rejection(
                        task,
                        action_planner.is_some(),
                        &mut use_external,
                        &mut local_repair_failures,
                    );
                }
            }
        }
        task.assistance_reason = Some(
            if matches!(
                task.external_recovery_status,
                ExternalRecoveryStatus::ProviderUnavailable
                    | ExternalRecoveryStatus::ProviderFailed
            ) {
                AssistanceReason::ExternalProviderUnavailable
            } else if task.external_recovery_status == ExternalRecoveryStatus::Refuted {
                AssistanceReason::ExternalStrategyRefuted
            } else {
                AssistanceReason::RecoveryExhausted
            },
        );
        let local_attempts = task.inference_failures.local_attempts;
        let local_failures = task.inference_failures.local_failures;
        let external_attempts = task.inference_failures.external_attempts;
        let last_failure = match task.last_inference_failure {
            Some(InferenceFailureKind::ProviderUnavailable | InferenceFailureKind::Timeout) => {
                "provider_or_model_timeout"
            }
            Some(InferenceFailureKind::InvalidOutput | InferenceFailureKind::EmptyOutput) => {
                "model_output_invalid"
            }
            Some(InferenceFailureKind::Cancelled) => "inference_cancelled",
            Some(InferenceFailureKind::Other) => "inference_error",
            None => "unknown",
        };
        let message = format!(
            "Esgotei a recuperação automática disponível sem obter uma ação fundamentada. Tentativas locais: {local_attempts} (falhas: {local_failures}); tentativas externas: {external_attempts}; estado externo: {:?}; última falha: {last_failure}. A tarefa e seu histórico continuam preservados. Você pode orientar uma dependência que só você consegue resolver.",
            task.external_recovery_status,
        );
        wait_for_agent_help(task, message)
    }

    #[cfg(test)]
    fn action_result(
        &mut self,
        task_id: String,
        generation: u64,
        action: AgentActionCommand,
        summary: String,
        url: String,
        success: bool,
    ) -> Response {
        self.action_result_with_status(task_id, generation, action, summary, url, success, None)
    }

    fn action_result_with_status(
        &mut self,
        task_id: String,
        generation: u64,
        action: AgentActionCommand,
        summary: String,
        url: String,
        success: bool,
        execution_status: Option<ActionExecutionStatus>,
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
        let operational_status = execution_status.unwrap_or(if success {
            ActionExecutionStatus::Succeeded
        } else {
            ActionExecutionStatus::Failed
        });
        if let Some(attempt) = task
            .attempt_ledger
            .iter_mut()
            .find(|attempt| attempt.action_id == action.action_id)
        {
            attempt.operational_status = Some(operational_status);
            attempt.result_at_ms = Some(now_millis());
            attempt.close_reason = Some("awaiting_correlated_effect_assessment".into());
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
        let external_strategy_was_executed = execution_status.map_or(true, |status| {
            matches!(
                status,
                ActionExecutionStatus::Succeeded | ActionExecutionStatus::Failed
            )
        });
        if task.external_recovery_status == ExternalRecoveryStatus::ProposalReceived
            && external_strategy_was_executed
        {
            task.external_recovery_status = ExternalRecoveryStatus::StrategyExecuted;
        }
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
        let effect = if !success {
            "failed"
        } else if page_changed {
            "changed"
        } else {
            "unchanged"
        };
        let experience_outcome_index = task.experience_outcomes.len();
        task.experience_outcomes.push(ExperienceOutcome {
            action_type: action.action_type.clone(),
            effect: effect.into(),
            source: "agent".into(),
        });
        let expectation = task.pending_expectation.take().unwrap_or_default();
        if expectation.is_empty() {
            task.last_experience_outcome_index = None;
        } else {
            task.last_experience_outcome_index = Some(experience_outcome_index);
        }
        task.last_effect_oscillated = false;
        task.core.record_result_with_provenance(
            safe_action,
            format!(
                "Expected: {}; observed effect: {}; outcome: {} action {}",
                clean_context(&expectation, 160),
                effect,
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
        let execution_succeeded = match operational_status {
            ActionExecutionStatus::Succeeded => true,
            ActionExecutionStatus::Failed => false,
            ActionExecutionStatus::Dispatched | ActionExecutionStatus::Unknown => false,
        };
        task.failures = if execution_succeeded {
            task.failures
        } else {
            task.failures.saturating_add(1)
        };
        task.awaiting_effect_observation = true;
        task.last_effect_changed = success && page_changed;
        task.explicit_completion_quote = completion_quote.map(|quote| (quote, generation));
        task.successful_spa_target = spa_target;
        let _ = task.core.transition(AgentState::Planning);
        Response::AgentActionResultAccepted {
            state: task.core.state(),
        }
    }

    fn assess_effect(&mut self, task_id: String, assessment: EffectAssessment) -> Response {
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist".into(),
            };
        };
        if task.pending_action.is_some() || task.core.state().status != "Planning" {
            return Response::AgentRejected {
                code: "action_pending",
                message: "effect assessment is accepted only after action execution is recorded"
                    .into(),
            };
        }
        let Some(expectation) = task.pending_effect_expectation.as_ref() else {
            return Response::AgentRejected {
                code: "no_pending_expectation",
                message: "there is no pending action effect to assess".into(),
            };
        };
        let assessment_bytes =
            serde_json::to_vec(&assessment).map_or(usize::MAX, |bytes| bytes.len());
        if assessment_bytes > task.verification_limits.max_payload_bytes as usize {
            return Response::AgentRejected {
                code: "effect_assessment_too_large",
                message: "effect assessment exceeds this task's configured payload limit".into(),
            };
        }
        let Some(observation) = task.observation.as_ref() else {
            return Response::AgentRejected {
                code: "observation_required",
                message: "a fresh page observation is required before effect assessment".into(),
            };
        };
        if let Err(message) = assessment.validate_for(expectation) {
            return Response::AgentRejected {
                code: "invalid_effect_assessment",
                message: message.into(),
            };
        }
        if assessment.after_generation != observation.generation
            || !assessment.evidence.iter().any(|evidence| {
                evidence.generation == observation.generation
                    && evidence.fingerprint == observation.fingerprint
            })
        {
            return Response::AgentRejected {
                code: "stale_effect_assessment",
                message: "effect assessment does not reference the current observed page".into(),
            };
        }
        let runtime_invalidation = assessment.assessor == "runtime_invalidation"
            && assessment.effect == EffectStatus::Uncertain
            && assessment.impact == TaskImpact::Uncertain;
        if !matches!(
            assessment.assessor.as_str(),
            "local_reasoning" | "external_reasoning"
        ) && !runtime_invalidation
        {
            return Response::AgentRejected {
                code: "invalid_effect_assessor",
                message: "effect assessment must be produced by a reasoning model".into(),
            };
        }

        let effect = match assessment.effect {
            EffectStatus::Confirmed => "confirmed",
            EffectStatus::NotConfirmed => "not_confirmed",
            EffectStatus::Uncertain => "uncertain",
        };
        let impact = match assessment.impact {
            TaskImpact::Nonblocking => "nonblocking",
            TaskImpact::RequiresAdaptation => "requires_adaptation",
            TaskImpact::ErrorOrBlocked => "error_or_blocked",
            TaskImpact::Uncertain => "uncertain",
        };
        if let Some(attempt) = task
            .attempt_ledger
            .iter_mut()
            .find(|attempt| attempt.action_id == expectation.action_id)
        {
            attempt.result_generation = Some(observation.generation);
            attempt.result_observation_fingerprint = Some(observation.fingerprint.clone());
            attempt.effect = Some(assessment.effect);
            attempt.impact = Some(assessment.impact);
            attempt.assessed_at_ms = Some(now_millis());
            attempt.close_reason = Some(
                match (assessment.effect, assessment.impact) {
                    (EffectStatus::Confirmed, TaskImpact::Nonblocking) => "effect_confirmed",
                    (EffectStatus::Confirmed, _) => "effect_confirmed_with_impact",
                    (EffectStatus::NotConfirmed, _) => "effect_not_confirmed",
                    (EffectStatus::Uncertain, _) => "effect_uncertain",
                }
                .into(),
            );
        }
        task.core.append_latest_result_assessment(&format!(
            "{effect}; impact={impact}; recent_state_cycle={}",
            task.last_effect_oscillated
        ));
        if let Some(index) = task.last_experience_outcome_index {
            if let Some(outcome) = task.experience_outcomes.get_mut(index) {
                outcome.effect = effect.into();
            }
        }
        if assessment.effect == EffectStatus::Confirmed {
            task.requires_independent_recovery = false;
            task.repeated_without_progress = if task.last_effect_oscillated {
                task.repeated_without_progress.saturating_add(1)
            } else {
                0
            };
            task.failures = 0;
            if task.external_recovery_status == ExternalRecoveryStatus::StrategyExecuted {
                task.external_recovery_status = if assessment.impact == TaskImpact::Nonblocking
                    && !task.last_effect_oscillated
                {
                    ExternalRecoveryStatus::Verified
                } else {
                    ExternalRecoveryStatus::Refuted
                };
            } else if !task.last_effect_oscillated
                && matches!(
                    task.external_recovery_status,
                    ExternalRecoveryStatus::Refuted | ExternalRecoveryStatus::ProviderFailed
                )
            {
                task.external_recovery_status = ExternalRecoveryStatus::NotRequested;
            }
        } else {
            task.requires_independent_recovery = true;
            task.repeated_without_progress = task.repeated_without_progress.saturating_add(1);
            if task.external_recovery_status == ExternalRecoveryStatus::StrategyExecuted {
                task.external_recovery_status = ExternalRecoveryStatus::Refuted;
            }
        }
        task.pending_effect_expectation = None;
        task.last_experience_outcome_index = None;
        task.last_effect_oscillated = false;
        Response::AgentEffectAssessmentAccepted {
            state: task.core.state(),
        }
    }

    fn assess_completion(
        &mut self,
        task_id: String,
        assessment: TaskCompletionAssessment,
    ) -> Response {
        let Some(task) = self.tasks.get_mut(&task_id) else {
            return Response::AgentRejected {
                code: "task_not_found",
                message: "task does not exist".into(),
            };
        };
        if task.core.state().status != "Planning"
            || task.pending_action.is_some()
            || task.pending_effect_expectation.is_some()
        {
            return Response::AgentRejected {
                code: "completion_not_ready",
                message: "completion can only be assessed after actions and effects are reconciled"
                    .into(),
            };
        }
        let Some(observation) = task.observation.as_ref() else {
            return Response::AgentRejected {
                code: "observation_required",
                message: "fresh page evidence is required before completion assessment".into(),
            };
        };
        if assessment.objective_revision != task.objective_revision
            || assessment.generation != observation.generation
        {
            return Response::AgentRejected {
                code: "stale_completion_assessment",
                message:
                    "completion assessment does not match the current objective and observation"
                        .into(),
            };
        }
        let (expected_action_id, expected_revision, expected_generation) = match (
            &assessment.action_id,
            task.pending_completion_proposal.as_ref(),
        ) {
            (Some(action_id), Some((pending_action_id, revision, generation)))
                if action_id == pending_action_id =>
            {
                (Some(action_id.as_str()), *revision, *generation)
            }
            (Some(_), Some(_)) => {
                return Response::AgentRejected {
                    code: "stale_completion_proposal",
                    message: "completion proposal no longer matches the pending action".into(),
                };
            }
            (Some(_), None) => {
                return Response::AgentRejected {
                    code: "no_completion_proposal",
                    message: "there is no completion proposal awaiting assessment".into(),
                };
            }
            (None, Some(_)) => {
                return Response::AgentRejected {
                    code: "completion_proposal_id_required",
                    message: "the pending completion proposal must be assessed by its action id"
                        .into(),
                };
            }
            (None, None) if assessment.status.is_some() => {
                (None, task.objective_revision, observation.generation)
            }
            (None, None) => {
                return Response::AgentRejected {
                    code: "proactive_completion_status_required",
                    message: "proactive goal reconciliation requires an explicit completion status"
                        .into(),
                };
            }
        };
        if let Err(message) = assessment.validate_for(
            &task_id,
            expected_revision,
            expected_action_id,
            expected_generation,
            &observation.fingerprint,
            &observation.page_text,
        ) {
            return Response::AgentRejected {
                code: "invalid_completion_assessment",
                message: message.into(),
            };
        }
        let completed = assessment.completed;
        let completion_status = assessment.status.unwrap_or(if completed {
            TaskCompletionStatus::Complete
        } else {
            TaskCompletionStatus::Pending
        });
        if let Some(action_id) = assessment.action_id.as_deref() {
            if let Some(attempt) = task
                .attempt_ledger
                .iter_mut()
                .find(|attempt| attempt.action_id == action_id)
            {
                attempt.result_generation = Some(observation.generation);
                attempt.result_observation_fingerprint = Some(observation.fingerprint.clone());
                attempt.completion_status = Some(completion_status);
                attempt.assessed_at_ms = Some(now_millis());
                attempt.close_reason = Some(
                    match completion_status {
                        TaskCompletionStatus::Complete => "objective_complete",
                        TaskCompletionStatus::Pending => "objective_still_pending",
                        TaskCompletionStatus::Uncertain => "objective_assessment_uncertain",
                    }
                    .into(),
                );
            }
        }
        let evidence_hash = assessment
            .quote
            .as_deref()
            .map(str::trim)
            .filter(|quote| !quote.is_empty())
            .map(|quote| format!("{:x}", Sha256::digest(quote.as_bytes())))
            .unwrap_or_else(|| assessment.observation_fingerprint.clone());
        task.pending_completion_proposal = None;
        if completed {
            task.experience_outcomes.push(ExperienceOutcome {
                action_type: "finish".into(),
                effect: "confirmed".into(),
                source: "agent".into(),
            });
            let experience = VerifiedExperience {
                action_outcomes: task.experience_outcomes.clone(),
                domain_hint: origin_of(&observation.url),
                evidence_sha256: evidence_hash,
                source: if task.user_assisted {
                    "user_assisted"
                } else {
                    "agent"
                }
                .into(),
            };
            if let Err(error) = task.core.save_verified_experience(
                &task.profile_id,
                &task.objective_tokens,
                &experience,
            ) {
                eprintln!("Agent verified experience write failed: {error}");
            }
            if let Err(message) = task.core.transition(AgentState::Completed) {
                return Response::AgentRejected {
                    code: "invalid_task_state",
                    message,
                };
            }
        } else {
            if assessment.action_id.is_some() {
                task.repeated_without_progress = task.repeated_without_progress.saturating_add(1);
            }
            if assessment.action_id.is_some()
                && task.external_recovery_status == ExternalRecoveryStatus::ProposalReceived
            {
                task.external_recovery_status = ExternalRecoveryStatus::NotRequested;
            }
        }
        Response::AgentCompletionAssessed {
            completed,
            status: completion_status,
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
        if task.external_recovery_status == ExternalRecoveryStatus::ProposalReceived {
            task.external_recovery_status = ExternalRecoveryStatus::Requested;
        }
        task.pending_expectation = None;
        task.pending_effect_expectation = None;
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
        let _ = task.core.transition(AgentState::Cancelled(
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
    let task_id_for_event = match &request.request {
        Request::AgentStart { task_id, .. }
        | Request::AgentGetState { task_id }
        | Request::AgentSetStrategy { task_id, .. }
        | Request::AgentUpdateObjective { task_id, .. }
        | Request::AgentPause { task_id, .. }
        | Request::AgentIntervention { task_id, .. }
        | Request::AgentRequestHelp { task_id, .. }
        | Request::AgentResume { task_id, .. }
        | Request::AgentObserve { task_id, .. }
        | Request::AgentNextAction { task_id, .. }
        | Request::AgentActionResult { task_id, .. }
        | Request::AgentEffectAssessment { task_id, .. }
        | Request::AgentCompletionAssessment { task_id, .. }
        | Request::AgentPermissionResolve { task_id, .. }
        | Request::AgentDiscardAction { task_id, .. }
        | Request::AgentCancel { task_id, .. } => Some(task_id.clone()),
        _ => None,
    };
    let previous_task_snapshot = task_id_for_event.as_ref().and_then(|task_id| {
        agent_service
            .tasks
            .get(task_id)
            .map(|task| task_event_snapshot(task_id, task))
    });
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
            let router = HeuristicIntentRouter::new(cloud_enabled);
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
            verification_limits,
        } => (
            agent_service.start_task_with_limits(
                task_id,
                instruction,
                cloud_enabled,
                profile_id,
                tab_id,
                route_override,
                max_steps,
                permission_rules,
                verification_limits,
            ),
            false,
        ),
        Request::AgentGetState { task_id } => (agent_service.get_state(task_id), false),
        Request::AgentSetStrategy { task_id, strategy } => {
            (agent_service.set_strategy(task_id, strategy), false)
        }
        Request::AgentUpdateObjective { task_id, objective } => {
            (agent_service.update_objective(task_id, objective), false)
        }
        Request::AgentPause { task_id, reason } => (agent_service.pause(task_id, reason), false),
        Request::AgentIntervention {
            task_id,
            source,
            effect,
        } => (
            agent_service.record_intervention(task_id, source, effect),
            false,
        ),
        Request::AgentRequestHelp { task_id, message } => {
            (agent_service.request_help(task_id, message), false)
        }
        Request::AgentResume {
            task_id,
            profile_id,
            tab_id,
            additional_steps,
        } => (
            agent_service.resume_task(task_id, profile_id, tab_id, additional_steps),
            false,
        ),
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
            execution_status,
        } => (
            agent_service.action_result_with_status(
                task_id,
                generation,
                action,
                summary,
                url,
                success,
                execution_status,
            ),
            false,
        ),
        Request::AgentEffectAssessment {
            task_id,
            assessment,
        } => (agent_service.assess_effect(task_id, assessment), false),
        Request::AgentCompletionAssessment {
            task_id,
            assessment,
        } => (agent_service.assess_completion(task_id, assessment), false),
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
        Request::ProviderVisionAssessment {
            provider,
            endpoint,
            model,
            task_id,
            profile_id,
            tab_id,
            objective_revision,
            action_id,
            generation,
            before_generation,
            before_fingerprint,
            prompt,
            image_base64,
            before_image_base64,
            schema,
            timeout_ms,
        } => {
            let result = providers::complete_with_images(
                &provider,
                endpoint.as_deref(),
                &model,
                &[model_runtime::ChatMessage {
                    role: "user".into(),
                    content: prompt,
                }],
                schema.as_ref(),
                &image_base64,
                before_image_base64.as_deref(),
                timeout_ms,
            );
            let response = match result {
                Ok(text) => Response::ProviderVisionAssessmentOutput {
                    provider,
                    model,
                    task_id,
                    profile_id,
                    tab_id,
                    objective_revision,
                    action_id,
                    generation,
                    before_generation,
                    before_fingerprint,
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
    let events = if matches!(&response, Response::Hello { .. }) {
        vec![EventEnvelope {
            protocol_version: PROTOCOL_VERSION,
            event_sequence: *event_sequence,
            event: Event::Lifecycle { state: "ready" },
        }]
    } else if let Some(snapshot) = task_id_for_event
        .as_ref()
        .and_then(|task_id| {
            agent_service
                .tasks
                .get(task_id)
                .map(|task| task_event_snapshot(task_id, task))
        })
        .filter(|snapshot| previous_task_snapshot.as_ref() != Some(snapshot))
    {
        vec![EventEnvelope {
            protocol_version: PROTOCOL_VERSION,
            event_sequence: *event_sequence,
            event: Event::AgentTaskState {
                task_id: snapshot.task_id,
                profile_id: snapshot.profile_id,
                tab_id: snapshot.tab_id,
                objective_revision: snapshot.objective_revision,
                observation_generation: snapshot.observation_generation,
                status: snapshot.status,
                step_count: snapshot.step_count,
                suspension_reason: snapshot.suspension_reason,
            },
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

    fn spawn_action_planner(response: &'static str) -> (String, std::thread::JoinHandle<()>) {
        spawn_action_planner_sequence(vec![response])
    }

    fn spawn_action_planner_sequence(
        responses: Vec<&'static str>,
    ) -> (String, std::thread::JoinHandle<()>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let endpoint = format!("http://{}", listener.local_addr().unwrap());
        let server = std::thread::spawn(move || {
            for response in responses {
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
                let body = serde_json::json!({"message":{"content":response}}).to_string();
                write!(
                    stream,
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                )
                .unwrap();
            }
        });
        (endpoint, server)
    }

    #[test]
    fn planner_prompt_stays_inside_the_model_context_for_large_browser_observations() {
        let node = DOMNodePayload {
            target_id: 7,
            node_id: "opaque-internal-node-id".into(),
            role: "link".into(),
            name: Some("Search result for browser automation".repeat(12)),
            description: Some(format!(
                "editable=false {}",
                "Visible result description".repeat(12)
            )),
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
        let history = serde_json::json!([{
            "action": { "action_type": "type", "target_id": 9, "value": "private query" },
            "result_summary": "Expected: results appear; observed effect: unchanged; outcome: type action succeeded"
        }])
        .to_string();
        let mut attempts = VecDeque::new();
        attempts.push_back(TaskAttemptRecord {
            action_id: "attempt-type-1".into(),
            objective_revision: 1,
            profile_id: "profile".into(),
            tab_id: "tab".into(),
            observation_generation: 1,
            observation_fingerprint: "a".repeat(64),
            hypothesis: "The requested results should become visible.".into(),
            action_type: "type".into(),
            target_id: Some(9),
            expected_effect: "The requested results should become visible.".into(),
            strategy: "local_planning".into(),
            prior_failure_code: None,
            proposed_at_ms: 1,
            operational_status: Some(ActionExecutionStatus::Succeeded),
            result_at_ms: Some(2),
            result_generation: Some(2),
            result_observation_fingerprint: Some("b".repeat(64)),
            effect: Some(EffectStatus::NotConfirmed),
            impact: Some(TaskImpact::Nonblocking),
            completion_status: None,
            assessed_at_ms: Some(3),
            close_reason: Some("effect_not_confirmed".into()),
        });
        let prompt = build_action_planner_prompt(
            &"Search the web and inspect the most relevant result. ".repeat(100),
            &observation,
            &nodes,
            &history,
            &attempts,
            3,
            2,
            &[],
        );

        assert!(prompt.len() <= MAX_ACTION_PROMPT_BYTES);
        assert!(prompt.contains("Search the web"));
        assert!(prompt.contains("CURRENT CONTROLS"));
        assert!(prompt.contains("editable=false"));
        assert!(prompt.contains("For `type`, target only controls marked `editable=true`"));
        assert!(prompt.contains("semantic labels and roles are hints"));
        assert!(prompt.contains("Treat a later explicit user instruction as the current direction"));
        assert!(prompt
            .contains("NO-PROGRESS SIGNALS SINCE THE LAST CONFIRMED EFFECT OR HUMAN SUPPORT: 2"));
        assert!(prompt.contains("Do not ask the user for help in this response"));
        assert!(prompt.contains("controller escalates only after recovery attempts"));
        assert!(!prompt.contains("request user assistance"));
        assert!(
            prompt.contains("type target=9: Expected: results appear; observed effect: unchanged")
        );
        assert!(!prompt.contains("private query"));
        assert!(prompt.contains("attempt attempt-type-1 local_planning type target=Some(9)"));
        assert!(prompt.contains("effect=Some(NotConfirmed)"));
        assert!(prompt.contains("effect_not_confirmed"));
        assert!(!prompt.contains("https://www.google.com/search?q="));
        assert!(!prompt.contains("opaque-internal-node-id"));
        let ledger_json = serde_json::to_string(&attempts).unwrap();
        let restored = serde_json::from_str::<VecDeque<TaskAttemptRecord>>(&ledger_json).unwrap();
        assert_eq!(restored, attempts);
        assert!(!ledger_json.contains("private query"));
        assert!(!ledger_json.contains("search?q="));
    }

    #[test]
    fn objective_memory_keys_are_bounded_digests_without_raw_words() {
        let objective = "Find a room from Rio de Janeiro to São Paulo";
        let tokens = objective_tokens(objective);

        assert!(!tokens.is_empty());
        assert!(tokens.len() <= 48);
        assert!(tokens.iter().all(|token| {
            token.len() == 64 && token.bytes().all(|byte| byte.is_ascii_hexdigit())
        }));
        assert!(tokens.iter().all(|token| !objective.contains(token)));
    }

    #[test]
    fn exhausted_local_recovery_waits_for_help_and_keeps_the_same_task_resumable() {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "task-help-test".into(),
                "Complete the current task".into(),
                false,
                "profile-help".into(),
                "tab-help".into(),
                None,
                Some(20),
                vec![],
            ),
            Response::AgentStarted { .. }
        ));
        service.observe(
            "task-help-test".into(),
            "profile-help".into(),
            "tab-help".into(),
            1,
            "https://example.test".into(),
            "Example".into(),
            "Current page".into(),
            vec![],
            vec![],
        );
        service
            .tasks
            .get_mut("task-help-test")
            .unwrap()
            .repeated_without_progress = RECOVERY_ESCALATION_THRESHOLD;

        let waiting = service.next_action_with_planner("task-help-test".into(), None);
        assert!(matches!(
            waiting,
            Response::AgentHelpRequired { state, .. } if state.status == "WaitingForHelp" && state.help_message.is_some()
        ));
        assert_eq!(
            service
                .tasks
                .get("task-help-test")
                .unwrap()
                .core
                .state()
                .status,
            "WaitingForHelp"
        );
        assert_eq!(
            service.tasks["task-help-test"]
                .inference_failures
                .local_attempts,
            MAX_LOCAL_PLANNING_REPAIRS
        );
        assert_eq!(
            service.tasks["task-help-test"].assistance_reason,
            Some(AssistanceReason::ExternalProviderUnavailable)
        );

        {
            let task = service.tasks.get_mut("task-help-test").unwrap();
            task.external_recovery_status = ExternalRecoveryStatus::StrategyExecuted;
            task.previous_action_signature = Some("click|Some(7)|None".into());
            task.previous_observation_signature = Some("unchanged-page".into());
        }

        assert!(matches!(
            service.set_strategy(
                "task-help-test".into(),
                "Continue from the current page using the user's guidance".into()
            ),
            Response::AgentStrategyAccepted
        ));
        assert_eq!(
            service
                .tasks
                .get("task-help-test")
                .unwrap()
                .core
                .state()
                .status,
            "Planning"
        );
        let task = service.tasks.get("task-help-test").unwrap();
        assert_eq!(
            task.repeated_without_progress,
            RECOVERY_ESCALATION_THRESHOLD
        );
        assert_eq!(
            task.external_recovery_status,
            ExternalRecoveryStatus::StrategyExecuted
        );
        assert_eq!(
            task.inference_failures.local_attempts,
            MAX_LOCAL_PLANNING_REPAIRS
        );
        assert_eq!(
            task.previous_action_signature.as_deref(),
            Some("click|Some(7)|None")
        );
        assert_eq!(
            task.previous_observation_signature.as_deref(),
            Some("unchanged-page")
        );
    }

    #[test]
    fn direct_help_request_cannot_bypass_recovery_eligibility() {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "task-early-help".into(),
                "Complete the visible task".into(),
                false,
                "profile-early-help".into(),
                "tab-early-help".into(),
                None,
                Some(20),
                vec![],
            ),
            Response::AgentStarted { .. }
        ));

        assert!(matches!(
            service.request_help("task-early-help".into(), "Need help".into()),
            Response::AgentRejected {
                code: "help_policy_not_satisfied",
                ..
            }
        ));
        let state = service.tasks["task-early-help"].core.state();
        assert_eq!(state.status, "Planning");
        assert!(state.help_message.is_none());
    }

    #[test]
    fn global_action_budget_suspends_without_help_and_resumes_the_same_checkpoint() {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "task-budget-suspend".into(),
                "Finish the requested work".into(),
                false,
                "profile-budget".into(),
                "tab-budget".into(),
                None,
                Some(1),
                vec![],
            ),
            Response::AgentStarted { .. }
        ));
        service.observe(
            "task-budget-suspend".into(),
            "profile-budget".into(),
            "tab-budget".into(),
            7,
            "https://example.test".into(),
            "Example".into(),
            "Current page".into(),
            vec![],
            vec![],
        );
        {
            let core = &mut service.tasks.get_mut("task-budget-suspend").unwrap().core;
            core.transition(AgentState::Executing).unwrap();
            core.transition(AgentState::Planning).unwrap();
        }

        let suspended = service.next_action_with_planner("task-budget-suspend".into(), None);
        assert!(matches!(
            suspended,
            Response::AgentSuspended { ref state }
                if state.status == "Suspended"
                    && state.step_count == 1
                    && state.suspension_reason == Some(SuspensionReason::GlobalActionBudget)
                    && state.help_message.is_none()
        ));
        assert_eq!(
            service.tasks["task-budget-suspend"]
                .inference_failures
                .local_attempts,
            0
        );
        assert_eq!(
            service.tasks["task-budget-suspend"].core.state().status,
            "Suspended"
        );

        let resumed = service.resume_task(
            "task-budget-suspend".into(),
            "profile-budget".into(),
            "tab-budget".into(),
            3,
        );
        assert!(matches!(
            resumed,
            Response::AgentResumed { ref state, objective_revision: 1, observation_generation: 7 }
                if state.status == "Planning" && state.step_count == 1
        ));
        assert_eq!(service.tasks["task-budget-suspend"].max_steps, 4);
        assert!(matches!(
            service.resume_task(
                "task-budget-suspend".into(),
                "profile-other".into(),
                "tab-budget".into(),
                1,
            ),
            Response::AgentRejected {
                code: "browser_scope_mismatch",
                ..
            }
        ));
    }

    #[test]
    fn unavailable_external_recovery_requests_help_and_preserves_task_context() {
        let mut service = AgentService::default();
        let objective = "Complete the visible task";
        assert!(matches!(
            service.start_task(
                "task-provider-failure".into(),
                objective.into(),
                false,
                "profile-provider-failure".into(),
                "tab-provider-failure".into(),
                Some("direct_local_action".into()),
                Some(20),
                vec![],
            ),
            Response::AgentStarted { .. }
        ));
        service.observe(
            "task-provider-failure".into(),
            "profile-provider-failure".into(),
            "tab-provider-failure".into(),
            1,
            "https://example.test".into(),
            "Example".into(),
            "Current page".into(),
            vec![],
            vec![],
        );
        service
            .tasks
            .get_mut("task-provider-failure")
            .unwrap()
            .repeated_without_progress = RECOVERY_ESCALATION_THRESHOLD;

        let result = service.next_action_with_planner(
            "task-provider-failure".into(),
            Some(ActionPlannerConfig {
                provider: "ollama".into(),
                endpoint: Some("invalid endpoint".into()),
                model: "configured-action-model".into(),
                recovery_model: None,
            }),
        );

        assert!(matches!(
            result,
            Response::AgentHelpRequired { state, .. }
                if state.status == "WaitingForHelp" && state.step_count == 0
        ));
        let task = service.tasks.get("task-provider-failure").unwrap();
        assert_eq!(task.objective, objective);
        assert_eq!(task.core.state().status, "WaitingForHelp");
        assert!(task.pending_action.is_none());
        assert_eq!(task.inference_failures.external_attempts, 2);
        assert_eq!(task.inference_failures.external_failures, 2);
        assert_eq!(task.inference_failures.local_attempts, 4);
        assert_eq!(task.inference_failures.local_failures, 4);
        assert_eq!(
            task.assistance_reason,
            Some(AssistanceReason::ExternalProviderUnavailable)
        );
        assert_eq!(
            task.repeated_without_progress,
            RECOVERY_ESCALATION_THRESHOLD
        );
    }

    #[test]
    fn hard_action_limit_suspends_without_help_or_losing_the_task() {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "task-hard-limit".into(),
                "Complete the visible task".into(),
                false,
                "profile-hard-limit".into(),
                "tab-hard-limit".into(),
                Some("direct_local_action".into()),
                Some(1),
                vec![],
            ),
            Response::AgentStarted { .. }
        ));
        service.observe(
            "task-hard-limit".into(),
            "profile-hard-limit".into(),
            "tab-hard-limit".into(),
            1,
            "https://example.test".into(),
            "Example".into(),
            "Current page".into(),
            vec![],
            vec![DOMNodePayload {
                target_id: 7,
                node_id: "visible-control".into(),
                role: "button".into(),
                name: Some("Continue".into()),
                description: None,
                value: None,
                is_actionable: true,
                bounding_box: Some(oyvyo_core::types::BoundingBox::new(10.0, 20.0, 80.0, 24.0)),
            }],
        );
        {
            let task = service.tasks.get_mut("task-hard-limit").unwrap();
            task.core.transition(AgentState::Executing).unwrap();
            task.core.transition(AgentState::Planning).unwrap();
        }

        let result = service.next_action_with_planner("task-hard-limit".into(), None);

        assert!(matches!(
            result,
            Response::AgentSuspended { state }
                if state.status == "Suspended"
                    && state.step_count == 1
                    && state.suspension_reason == Some(SuspensionReason::GlobalActionBudget)
                    && state.help_message.is_none()
        ));
        let task = service.tasks.get("task-hard-limit").unwrap();
        assert_eq!(task.core.state().status, "Suspended");
        assert_eq!(task.core.state().step_count, 1);
    }

    #[test]
    fn repeated_action_for_unchanged_observation_waits_for_help_instead_of_executing_again() {
        let (endpoint, provider) = spawn_action_planner(
            r#"{"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":"Try the same control again"}"#,
        );
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "task-repeat".into(),
                "Complete the visible task".into(),
                false,
                "profile-repeat".into(),
                "tab-repeat".into(),
                Some("direct_local_action".into()),
                Some(20),
                vec![],
            ),
            Response::AgentStarted { .. }
        ));
        service.observe(
            "task-repeat".into(),
            "profile-repeat".into(),
            "tab-repeat".into(),
            1,
            "https://example.test".into(),
            "Example".into(),
            "Current page".into(),
            vec![],
            vec![DOMNodePayload {
                target_id: 7,
                node_id: "visible-control".into(),
                role: "button".into(),
                name: Some("Continue".into()),
                description: None,
                value: None,
                is_actionable: true,
                bounding_box: Some(oyvyo_core::types::BoundingBox::new(10.0, 20.0, 80.0, 24.0)),
            }],
        );
        {
            let task = service.tasks.get_mut("task-repeat").unwrap();
            task.repeated_without_progress = RECOVERY_ESCALATION_THRESHOLD;
            task.previous_action_signature = Some("click|Some(7)|None".into());
            task.previous_observation_signature = Some(format!(
                "{}|{}|{}|{}",
                task.observation.as_ref().unwrap().url,
                task.observation.as_ref().unwrap().title,
                task.observation.as_ref().unwrap().page_text,
                task.core.current_nodes_json()
            ));
        }

        let result = service.next_action_with_planner(
            "task-repeat".into(),
            Some(ActionPlannerConfig {
                provider: "ollama".into(),
                endpoint: Some(endpoint),
                model: "configured-action-model".into(),
                recovery_model: None,
            }),
        );
        provider.join().unwrap();

        assert!(matches!(
            result,
            Response::AgentHelpRequired { state, .. }
                if state.status == "WaitingForHelp" && state.step_count == 0
        ));
        let task = service.tasks.get("task-repeat").unwrap();
        assert!(task.pending_action.is_none());
        assert_eq!(task.core.state().status, "WaitingForHelp");
    }

    #[test]
    fn unknown_page_change_is_not_persisted_as_a_human_demonstration() {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "task-unknown-origin".into(),
                "Complete the visible task".into(),
                false,
                "profile-unknown-origin".into(),
                "tab-unknown-origin".into(),
                None,
                Some(10),
                vec![],
            ),
            Response::AgentStarted { .. }
        ));
        {
            let task = service.tasks.get_mut("task-unknown-origin").unwrap();
            task.repeated_without_progress = RECOVERY_ESCALATION_THRESHOLD;
            task.external_recovery_status = ExternalRecoveryStatus::StrategyExecuted;
        }

        service.record_intervention(
            "task-unknown-origin".into(),
            "unknown".into(),
            "changed".into(),
        );

        let task = service.tasks.get("task-unknown-origin").unwrap();
        assert!(!task.user_assisted);
        assert_eq!(
            task.repeated_without_progress,
            RECOVERY_ESCALATION_THRESHOLD
        );
        assert_eq!(
            task.external_recovery_status,
            ExternalRecoveryStatus::StrategyExecuted
        );
        assert_eq!(task.experience_outcomes[0].action_type, "unknown");
        assert_eq!(task.experience_outcomes[0].source, "unknown");

        service.record_intervention(
            "task-unknown-origin".into(),
            "human".into(),
            "changed".into(),
        );
        let task = service.tasks.get("task-unknown-origin").unwrap();
        assert!(task.user_assisted);
        assert_eq!(task.repeated_without_progress, 0);
        assert_eq!(
            task.external_recovery_status,
            ExternalRecoveryStatus::NotRequested
        );
        assert_eq!(
            task.experience_outcomes[1].action_type,
            "human_intervention"
        );
        assert_eq!(task.experience_outcomes[1].source, "human");
    }

    #[test]
    fn human_guidance_reopens_recovery_budget_without_erasing_attempt_history() {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "task-guidance-budget".into(),
                "Complete the visible task".into(),
                false,
                "profile-guidance-budget".into(),
                "tab-guidance-budget".into(),
                None,
                Some(10),
                vec![],
            ),
            Response::AgentStarted { .. }
        ));
        service.observe(
            "task-guidance-budget".into(),
            "profile-guidance-budget".into(),
            "tab-guidance-budget".into(),
            2,
            "https://example.test/search".into(),
            "Search".into(),
            "Search result".into(),
            vec![],
            vec![],
        );
        {
            let task = service.tasks.get_mut("task-guidance-budget").unwrap();
            task.core
                .transition(AgentState::WaitingForHelp("Try another approach".into()))
                .unwrap();
            task.repeated_without_progress = RECOVERY_ESCALATION_THRESHOLD;
            task.external_recovery_status = ExternalRecoveryStatus::ProviderFailed;
            task.assistance_reason = Some(AssistanceReason::ExternalProviderUnavailable);
            task.last_inference_failure = Some(InferenceFailureKind::InvalidOutput);
            task.inference_failures = InferenceFailureCounters {
                local_attempts: 9,
                local_failures: 4,
                external_attempts: 2,
                external_failures: 2,
                invalid_outputs: 3,
            };
            record_task_attempt(
                task,
                &AgentActionCommand {
                    action_id: "prior-attempt".into(),
                    action_type: "type".into(),
                    target_id: Some(7),
                    x: None,
                    y: None,
                    value: Some("synthetic".into()),
                    thought: Some("Prior strategy failed".into()),
                    effect_dependency: None,
                },
                2,
                "local_recovery",
                Some("previous_attempt_unresolved"),
            );
        }

        service.record_intervention(
            "task-guidance-budget".into(),
            "human".into(),
            "unchanged".into(),
        );

        let task = service.tasks.get("task-guidance-budget").unwrap();
        assert_eq!(task.core.state().status, "WaitingForHelp");
        assert!(!help_is_eligible(task));
        assert_eq!(task.inference_failures.local_attempts, 9);
        assert_eq!(task.inference_failures.local_failures, 4);
        assert_eq!(task.inference_failures.external_attempts, 2);
        assert_eq!(task.inference_failures.external_failures, 2);
        assert_eq!(task.inference_failures.invalid_outputs, 3);
        assert_eq!(task.recovery_round, 1);
        assert_eq!(task.round_local_failures, 0);
        assert_eq!(task.round_external_attempts, 0);
        assert_eq!(task.round_external_failures, 0);
        assert_eq!(task.attempt_ledger.len(), 1);
        assert_eq!(task.attempt_ledger[0].action_id, "prior-attempt");
        assert_eq!(
            task.repeated_without_progress,
            RECOVERY_ESCALATION_THRESHOLD
        );
        assert_eq!(
            task.external_recovery_status,
            ExternalRecoveryStatus::NotRequested
        );
        assert_eq!(task.assistance_reason, None);

        assert!(matches!(
            service.set_strategy(
                "task-guidance-budget".into(),
                "Continue the existing task using a different grounded hypothesis".into(),
            ),
            Response::AgentStrategyAccepted
        ));
        assert_eq!(
            service.tasks["task-guidance-budget"].core.state().status,
            "Planning"
        );
    }

    #[test]
    fn observation_cycles_do_not_change_recovery_counters_before_assessment() {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "task-cycle".into(),
                "Complete the visible task".into(),
                false,
                "profile-cycle".into(),
                "tab-cycle".into(),
                None,
                Some(20),
                vec![],
            ),
            Response::AgentStarted { .. }
        ));
        let initial = service.observe(
            "task-cycle".into(),
            "profile-cycle".into(),
            "tab-cycle".into(),
            1,
            "https://example.test/page".into(),
            "Page".into(),
            "State A".into(),
            vec![],
            vec![],
        );
        let Response::AgentObserved {
            observation_fingerprint: before_fingerprint,
            ..
        } = initial
        else {
            panic!("expected initial observation");
        };
        {
            let task = service.tasks.get_mut("task-cycle").unwrap();
            task.pending_effect_expectation = Some(ActionExpectation {
                task_id: "task-cycle".into(),
                objective_revision: 1,
                action_id: "cycle-action".into(),
                observation_generation: 1,
                observation_fingerprint: before_fingerprint.clone(),
                expected_effect: "State A is visible".into(),
                required_evidence: vec!["page_observation".into()],
            });
            task.requires_independent_recovery = true;
            task.awaiting_effect_observation = true;
            task.last_effect_changed = true;
            task.repeated_without_progress = 1;
        }
        let repeated = service.observe(
            "task-cycle".into(),
            "profile-cycle".into(),
            "tab-cycle".into(),
            2,
            "https://example.test/page".into(),
            "Page".into(),
            "State A".into(),
            vec![],
            vec![],
        );
        let Response::AgentObserved {
            observation_fingerprint: after_fingerprint,
            ..
        } = repeated
        else {
            panic!("expected repeated observation");
        };
        let task = service.tasks.get("task-cycle").unwrap();
        assert!(task.last_effect_oscillated);
        assert_eq!(task.repeated_without_progress, 1);

        let assessment = EffectAssessment {
            task_id: "task-cycle".into(),
            objective_revision: 1,
            action_id: "cycle-action".into(),
            before_generation: 1,
            after_generation: 2,
            effect: EffectStatus::Confirmed,
            impact: TaskImpact::Nonblocking,
            evidence: vec![
                oyvyo_core::types::EffectEvidence {
                    generation: 1,
                    source: "page_observation".into(),
                    fingerprint: before_fingerprint,
                },
                oyvyo_core::types::EffectEvidence {
                    generation: 2,
                    source: "page_observation".into(),
                    fingerprint: after_fingerprint,
                },
            ],
            assessor: "local_reasoning".into(),
            uncertainty: None,
        };
        assert!(matches!(
            service.assess_effect("task-cycle".into(), assessment),
            Response::AgentEffectAssessmentAccepted { .. }
        ));
        assert!(!service.tasks["task-cycle"].requires_independent_recovery);
        let task = service.tasks.get("task-cycle").unwrap();
        assert_eq!(task.repeated_without_progress, 2);
        assert!(!task.last_effect_oscillated);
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
            assert!(request_text.contains("configured-controller-model"));
            assert!(!request_text.contains("configured-action-model"));
            assert!(request_text.contains("CURRENT CONTROLS"));
            assert!(request_text.contains(
                "NO-PROGRESS SIGNALS SINCE THE LAST CONFIRMED EFFECT OR HUMAN SUPPORT: 2"
            ));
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

        service
            .tasks
            .get_mut("task-external-action")
            .unwrap()
            .repeated_without_progress = RECOVERY_ESCALATION_THRESHOLD;

        let result = service.next_action_with_planner(
            "task-external-action".into(),
            Some(ActionPlannerConfig {
                provider: "ollama".into(),
                endpoint: Some(endpoint),
                model: "configured-action-model".into(),
                recovery_model: Some("configured-controller-model".into()),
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
            effect_dependency: None,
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

        let Response::AgentAction {
            action:
                AgentActionCommand {
                    action_id,
                    action_type,
                    value: Some(value),
                    ..
                },
            generation,
            objective_revision,
            risk: ActionRisk::Read,
            permission: PermissionDecision::Allow,
            ..
        } = service.next_action("task-explicit-completion".into())
        else {
            panic!("expected a finish proposal");
        };
        assert_eq!(action_type, "finish");
        assert_eq!(value, "Visual target activated.");
        assert_eq!(
            service.tasks["task-explicit-completion"]
                .core
                .state()
                .status,
            "Planning"
        );
        let fingerprint = service.tasks["task-explicit-completion"]
            .observation
            .as_ref()
            .unwrap()
            .fingerprint
            .clone();
        assert!(matches!(
            service.assess_completion(
                "task-explicit-completion".into(),
                TaskCompletionAssessment {
                    task_id: "task-explicit-completion".into(),
                    objective_revision,
                    action_id: Some(action_id),
                    generation,
                    observation_fingerprint: fingerprint.clone(),
                    completed: true,
                    status: Some(TaskCompletionStatus::Complete),
                    assessor: "local_reasoning".into(),
                    evidence: vec![oyvyo_core::types::EffectEvidence {
                        generation,
                        source: "page_observation".into(),
                        fingerprint,
                    }],
                    quote: Some(value),
                    explanation: "The declared task delivery is visible in the current page."
                        .into(),
                },
            ),
            Response::AgentCompletionAssessed {
                completed: true,
                ..
            }
        ));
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
            effect_dependency: None,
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
        assert!(retry.contains("Do not return a help request or commentary"));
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
                        "agent.effect-verification.v1",
                        "agent.completion-assessment.v1",
                        "agent.completion-assessment.v2",
                        "agent.objective-revision.v1",
                        "agent.adaptive-recovery",
                        "agent.user-collaboration",
                        "agent.task-suspension.v1",
                        "agent.verified-memory",
                        "models.qwen-chat",
                        "models.showui-vision",
                        "models.catalog-downloads",
                        "providers.macro-planning",
                        "providers.action-planning",
                        "providers.vision-assessment",
                        "providers.vision-assessment.v2",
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
            effect_dependency: None,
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
    fn pending_effect_must_be_assessed_before_dependent_planning_and_is_consumed_once() {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "task-effect-barrier".into(),
                "Complete the requested objective".into(),
                false,
                "profile-effect".into(),
                "tab-effect".into(),
                None,
                Some(10),
                vec![],
            ),
            Response::AgentStarted { .. }
        ));
        let first = service.observe(
            "task-effect-barrier".into(),
            "profile-effect".into(),
            "tab-effect".into(),
            1,
            "https://example.test/start".into(),
            "Start".into(),
            "Initial page".into(),
            vec![],
            vec![],
        );
        let Response::AgentObserved {
            observation_fingerprint: before_fingerprint,
            ..
        } = first
        else {
            panic!("expected initial observation");
        };
        let expectation = ActionExpectation {
            task_id: "task-effect-barrier".into(),
            objective_revision: 1,
            action_id: "action-effect-barrier".into(),
            observation_generation: 1,
            observation_fingerprint: before_fingerprint.clone(),
            expected_effect: "The requested outcome is visible".into(),
            required_evidence: vec!["page_observation".into()],
        };
        service
            .tasks
            .get_mut("task-effect-barrier")
            .unwrap()
            .pending_effect_expectation = Some(expectation);
        {
            let task = service.tasks.get_mut("task-effect-barrier").unwrap();
            task.repeated_without_progress = 1;
            task.failures = 1;
        }

        assert!(matches!(
            service.next_action("task-effect-barrier".into()),
            Response::AgentRejected {
                code: "effect_assessment_required",
                ..
            }
        ));
        assert_eq!(
            service.tasks["task-effect-barrier"].repeated_without_progress,
            1
        );
        assert_eq!(service.tasks["task-effect-barrier"].failures, 1);

        let second = service.observe(
            "task-effect-barrier".into(),
            "profile-effect".into(),
            "tab-effect".into(),
            2,
            "https://example.test/result".into(),
            "Result".into(),
            "The requested outcome is visible".into(),
            vec![],
            vec![],
        );
        let Response::AgentObserved {
            observation_fingerprint: after_fingerprint,
            ..
        } = second
        else {
            panic!("expected post-action observation");
        };
        let assessment = EffectAssessment {
            task_id: "task-effect-barrier".into(),
            objective_revision: 1,
            action_id: "action-effect-barrier".into(),
            before_generation: 1,
            after_generation: 2,
            effect: EffectStatus::Confirmed,
            impact: TaskImpact::Nonblocking,
            evidence: vec![
                oyvyo_core::types::EffectEvidence {
                    generation: 1,
                    source: "page_observation".into(),
                    fingerprint: before_fingerprint,
                },
                oyvyo_core::types::EffectEvidence {
                    generation: 2,
                    source: "page_observation".into(),
                    fingerprint: after_fingerprint,
                },
            ],
            assessor: "local_reasoning".into(),
            uncertainty: None,
        };
        assert!(matches!(
            service.assess_effect("task-effect-barrier".into(), assessment.clone()),
            Response::AgentEffectAssessmentAccepted { .. }
        ));
        assert_eq!(
            service.tasks["task-effect-barrier"].repeated_without_progress,
            0
        );
        assert_eq!(service.tasks["task-effect-barrier"].failures, 0);
        assert!(matches!(
            service.assess_effect("task-effect-barrier".into(), assessment),
            Response::AgentRejected {
                code: "no_pending_expectation",
                ..
            }
        ));
    }

    #[test]
    fn uncertain_effect_rejects_dependent_recovery_and_accepts_independent_investigation() {
        let (endpoint, provider) = spawn_action_planner_sequence(vec![
            r#"{"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":"Open the results screen","effect_dependency":"requires_previous_effect"}"#,
            r#"{"action_type":"wait","target_id":null,"x":null,"y":null,"value":"300","thought":"Observe whether the loading indicator disappears","effect_dependency":"independent"}"#,
        ]);
        let mut service = AgentService::default();
        service.start_task(
            "task-independent-investigation".into(),
            "Reach the requested result".into(),
            false,
            "profile-independent".into(),
            "tab-independent".into(),
            Some("direct_local_action".into()),
            Some(10),
            vec![],
        );
        let Response::AgentObserved {
            observation_fingerprint: before_fingerprint,
            ..
        } = service.observe(
            "task-independent-investigation".into(),
            "profile-independent".into(),
            "tab-independent".into(),
            1,
            "https://example.test/start".into(),
            "Start".into(),
            "Initial page".into(),
            vec![],
            vec![],
        )
        else {
            panic!("expected initial observation");
        };
        service
            .tasks
            .get_mut("task-independent-investigation")
            .unwrap()
            .pending_effect_expectation = Some(ActionExpectation {
            task_id: "task-independent-investigation".into(),
            objective_revision: 1,
            action_id: "action-not-confirmed".into(),
            observation_generation: 1,
            observation_fingerprint: before_fingerprint.clone(),
            expected_effect: "The requested result is visible".into(),
            required_evidence: vec!["page_observation".into()],
        });
        let Response::AgentObserved {
            observation_fingerprint: after_fingerprint,
            ..
        } = service.observe(
            "task-independent-investigation".into(),
            "profile-independent".into(),
            "tab-independent".into(),
            2,
            "https://example.test/start".into(),
            "Start".into(),
            "Initial page remains".into(),
            vec![],
            vec![],
        )
        else {
            panic!("expected fresh observation");
        };
        assert!(matches!(
            service.assess_effect(
                "task-independent-investigation".into(),
                EffectAssessment {
                    task_id: "task-independent-investigation".into(),
                    objective_revision: 1,
                    action_id: "action-not-confirmed".into(),
                    before_generation: 1,
                    after_generation: 2,
                    effect: EffectStatus::Uncertain,
                    impact: TaskImpact::Uncertain,
                    evidence: vec![
                        oyvyo_core::types::EffectEvidence {
                            generation: 1,
                            source: "page_observation".into(),
                            fingerprint: before_fingerprint,
                        },
                        oyvyo_core::types::EffectEvidence {
                            generation: 2,
                            source: "page_observation".into(),
                            fingerprint: after_fingerprint,
                        },
                    ],
                    assessor: "local_reasoning".into(),
                    uncertainty: Some(
                        "The current page does not establish whether the result loaded.".into()
                    ),
                },
            ),
            Response::AgentEffectAssessmentAccepted { .. }
        ));
        {
            let task = service
                .tasks
                .get_mut("task-independent-investigation")
                .unwrap();
            assert!(task.requires_independent_recovery);
            task.repeated_without_progress = RECOVERY_ESCALATION_THRESHOLD;
        }

        let result = service.next_action_with_planner(
            "task-independent-investigation".into(),
            Some(ActionPlannerConfig {
                provider: "ollama".into(),
                endpoint: Some(endpoint),
                model: "configured-action-model".into(),
                recovery_model: None,
            }),
        );
        provider.join().unwrap();

        assert!(matches!(
            result,
            Response::AgentAction { action, .. }
                if action.action_type == "wait"
                    && action.effect_dependency == Some(ActionEffectDependency::Independent)
        ));
        let task = service.tasks.get("task-independent-investigation").unwrap();
        assert_eq!(task.inference_failures.external_attempts, 2);
        assert_eq!(task.inference_failures.external_failures, 1);
        assert_eq!(
            task.external_recovery_status,
            ExternalRecoveryStatus::ProposalReceived
        );
        assert!(task.pending_effect_expectation.is_some());
    }

    #[test]
    fn objective_change_invalidates_old_effects_and_requires_fresh_observation() {
        let mut service = AgentService::default();
        service.start_task(
            "task-objective-revision".into(),
            "Open a result".into(),
            false,
            "profile-objective".into(),
            "tab-objective".into(),
            Some("direct_local_action".into()),
            Some(10),
            vec![],
        );
        let observed = service.observe(
            "task-objective-revision".into(),
            "profile-objective".into(),
            "tab-objective".into(),
            1,
            "https://example.test".into(),
            "Example".into(),
            "A result is available".into(),
            vec![],
            vec![],
        );
        let Response::AgentObserved {
            observation_fingerprint,
            ..
        } = observed
        else {
            panic!("expected initial observation");
        };
        {
            let task = service.tasks.get_mut("task-objective-revision").unwrap();
            task.pending_expectation = Some("The result is summarized".into());
            task.pending_effect_expectation = Some(ActionExpectation {
                task_id: "task-objective-revision".into(),
                objective_revision: 1,
                action_id: "action-old-goal".into(),
                observation_generation: 1,
                observation_fingerprint,
                expected_effect: "The requested result is summarized".into(),
                required_evidence: vec!["page_observation".into()],
            });
            task.requires_independent_recovery = true;
            task.experience_outcomes.push(ExperienceOutcome {
                action_type: "click".into(),
                effect: "changed".into(),
                source: "agent".into(),
            });
            task.last_experience_outcome_index = Some(0);
            task.repeated_without_progress = 2;
            task.inference_failures.local_attempts = 3;
            task.external_recovery_status = ExternalRecoveryStatus::StrategyExecuted;
        }

        assert!(matches!(
            service.update_objective(
                "task-objective-revision".into(),
                "Open a result and summarize its main finding".into(),
            ),
            Response::AgentObjectiveUpdated {
                objective_revision: 2,
                changed: true,
                ..
            }
        ));
        let task = &service.tasks["task-objective-revision"];
        assert_eq!(task.objective_revision, 2);
        assert_eq!(
            task.objective,
            "Open a result and summarize its main finding"
        );
        assert!(task.observation.is_none());
        assert!(task.pending_effect_expectation.is_none());
        assert!(!task.requires_independent_recovery);
        assert!(task.pending_expectation.is_none());
        assert_eq!(
            task.experience_outcomes[0].effect,
            "invalidated_by_objective_change"
        );
        assert_eq!(task.inference_failures.local_attempts, 3);
        assert_eq!(task.repeated_without_progress, 0);
        assert_eq!(
            task.external_recovery_status,
            ExternalRecoveryStatus::NotRequested
        );

        assert!(matches!(
            service.update_objective(
                "task-objective-revision".into(),
                "Open a result and summarize its main finding".into(),
            ),
            Response::AgentObjectiveUpdated {
                objective_revision: 2,
                changed: false,
                ..
            }
        ));
        assert!(matches!(
            service.update_objective("task-objective-revision".into(), "  ".into()),
            Response::AgentRejected {
                code: "invalid_objective",
                ..
            }
        ));
    }

    #[test]
    fn invalid_local_planner_result_escalates_before_assistance() {
        let mut service = AgentService::default();
        service.start_task(
            "task-invalid-finish-escalation".into(),
            "Search for the requested information and show the results".into(),
            false,
            "profile-invalid-finish".into(),
            "tab-invalid-finish".into(),
            Some("direct_local_action".into()),
            Some(10),
            vec![],
        );
        let task = service
            .tasks
            .get_mut("task-invalid-finish-escalation")
            .unwrap();
        let mut use_external = false;
        let mut local_repairs = 0;

        register_planner_rejection(task, true, &mut use_external, &mut local_repairs);

        assert!(use_external);
        assert_eq!(local_repairs, 1);
        assert_eq!(task.inference_failures.invalid_outputs, 1);
        assert_eq!(task.inference_failures.local_failures, 1);
        assert_eq!(
            task.external_recovery_status,
            ExternalRecoveryStatus::Requested
        );
        assert!(task.assistance_reason.is_none());
        assert_eq!(task.core.state().status, "Planning");
    }

    #[test]
    fn proactive_goal_assessment_can_complete_without_a_finish_proposal() {
        let mut service = AgentService::default();
        service.start_task(
            "task-proactive-goal".into(),
            "Search for blue widgets and show the results".into(),
            false,
            "profile-proactive-goal".into(),
            "tab-proactive-goal".into(),
            Some("direct_local_action".into()),
            Some(10),
            vec![],
        );
        let Response::AgentObserved {
            observation_fingerprint,
            ..
        } = service.observe(
            "task-proactive-goal".into(),
            "profile-proactive-goal".into(),
            "tab-proactive-goal".into(),
            3,
            "https://example.test/results".into(),
            "Results".into(),
            "Results: Blue widgets".into(),
            vec![],
            vec![],
        )
        else {
            panic!("expected a current observation");
        };

        let response = service.assess_completion(
            "task-proactive-goal".into(),
            TaskCompletionAssessment {
                task_id: "task-proactive-goal".into(),
                objective_revision: 1,
                action_id: None,
                generation: 3,
                observation_fingerprint: observation_fingerprint.clone(),
                completed: true,
                status: Some(TaskCompletionStatus::Complete),
                assessor: "local_reasoning".into(),
                evidence: vec![oyvyo_core::types::EffectEvidence {
                    generation: 3,
                    source: "page_observation".into(),
                    fingerprint: observation_fingerprint,
                }],
                quote: Some("Results: Blue widgets".into()),
                explanation: "The requested search results are visible.".into(),
            },
        );

        assert!(matches!(
            response,
            Response::AgentCompletionAssessed {
                completed: true,
                status: TaskCompletionStatus::Complete,
                ..
            }
        ));
        assert_eq!(
            service.tasks["task-proactive-goal"].core.state().status,
            "Completed"
        );
        assert!(service.tasks["task-proactive-goal"]
            .pending_completion_proposal
            .is_none());
    }

    #[test]
    fn proactive_pending_and_uncertain_assessments_do_not_consume_action_retry_budget() {
        let mut service = AgentService::default();
        service.start_task(
            "task-proactive-pending".into(),
            "Submit the query and show the resulting information".into(),
            false,
            "profile-proactive-pending".into(),
            "tab-proactive-pending".into(),
            Some("direct_local_action".into()),
            Some(10),
            vec![],
        );
        let Response::AgentObserved {
            observation_fingerprint,
            ..
        } = service.observe(
            "task-proactive-pending".into(),
            "profile-proactive-pending".into(),
            "tab-proactive-pending".into(),
            4,
            "https://example.test/form".into(),
            "Search".into(),
            "The query remains in the search field".into(),
            vec![],
            vec![],
        )
        else {
            panic!("expected a current observation");
        };

        for status in [
            TaskCompletionStatus::Pending,
            TaskCompletionStatus::Uncertain,
        ] {
            let response = service.assess_completion(
                "task-proactive-pending".into(),
                TaskCompletionAssessment {
                    task_id: "task-proactive-pending".into(),
                    objective_revision: 1,
                    action_id: None,
                    generation: 4,
                    observation_fingerprint: observation_fingerprint.clone(),
                    completed: false,
                    status: Some(status),
                    assessor: "local_reasoning".into(),
                    evidence: vec![oyvyo_core::types::EffectEvidence {
                        generation: 4,
                        source: "page_observation".into(),
                        fingerprint: observation_fingerprint.clone(),
                    }],
                    quote: None,
                    explanation: "The requested results are not yet confirmed.".into(),
                },
            );
            assert!(matches!(
                response,
                Response::AgentCompletionAssessed {
                    completed: false,
                    ..
                }
            ));
            assert_eq!(
                service.tasks["task-proactive-pending"].core.state().status,
                "Planning"
            );
        }
        assert_eq!(
            service.tasks["task-proactive-pending"].repeated_without_progress,
            0
        );
        assert!(service.tasks["task-proactive-pending"]
            .pending_completion_proposal
            .is_none());
    }

    #[test]
    fn finish_is_only_a_proposal_until_current_objective_delivery_is_assessed() {
        let mut service = AgentService::default();
        service.start_task(
            "task-completion-assessment".into(),
            "Search for flight results and summarize them".into(),
            false,
            "profile-completion".into(),
            "tab-completion".into(),
            Some("direct_local_action".into()),
            Some(10),
            vec![],
        );
        let Response::AgentObserved {
            observation_fingerprint,
            ..
        } = service.observe(
            "task-completion-assessment".into(),
            "profile-completion".into(),
            "tab-completion".into(),
            1,
            "https://example.test/results".into(),
            "Results".into(),
            "Flight results are visible. Fare details are available.".into(),
            vec![],
            vec![],
        )
        else {
            panic!("expected current observation");
        };
        {
            let task = service.tasks.get_mut("task-completion-assessment").unwrap();
            task.pending_completion_proposal = Some(("finish-1".into(), 1, 1));
        }
        let incomplete = service.assess_completion(
            "task-completion-assessment".into(),
            TaskCompletionAssessment {
                task_id: "task-completion-assessment".into(),
                objective_revision: 1,
                action_id: Some("finish-1".into()),
                generation: 1,
                observation_fingerprint: observation_fingerprint.clone(),
                completed: false,
                status: Some(TaskCompletionStatus::Pending),
                assessor: "local_reasoning".into(),
                evidence: vec![oyvyo_core::types::EffectEvidence {
                    generation: 1,
                    source: "page_observation".into(),
                    fingerprint: observation_fingerprint.clone(),
                }],
                quote: None,
                explanation: "The results are visible, but the requested summary is missing."
                    .into(),
            },
        );
        assert!(matches!(
            incomplete,
            Response::AgentCompletionAssessed {
                completed: false,
                ..
            }
        ));
        assert_eq!(
            service.tasks["task-completion-assessment"]
                .core
                .state()
                .status,
            "Planning"
        );
        assert_eq!(
            service.tasks["task-completion-assessment"].repeated_without_progress,
            1
        );

        service
            .tasks
            .get_mut("task-completion-assessment")
            .unwrap()
            .pending_completion_proposal = Some(("finish-2".into(), 1, 1));
        let completed = service.assess_completion(
            "task-completion-assessment".into(),
            TaskCompletionAssessment {
                task_id: "task-completion-assessment".into(),
                objective_revision: 1,
                action_id: Some("finish-2".into()),
                generation: 1,
                observation_fingerprint: observation_fingerprint.clone(),
                completed: true,
                status: Some(TaskCompletionStatus::Complete),
                assessor: "external_reasoning".into(),
                evidence: vec![oyvyo_core::types::EffectEvidence {
                    generation: 1,
                    source: "page_observation".into(),
                    fingerprint: observation_fingerprint,
                }],
                quote: Some("Fare details are available".into()),
                explanation: "The requested summary is supported by visible fare details.".into(),
            },
        );
        assert!(matches!(
            completed,
            Response::AgentCompletionAssessed {
                completed: true,
                ..
            }
        ));
        assert_eq!(
            service.tasks["task-completion-assessment"]
                .core
                .state()
                .status,
            "Completed"
        );
        assert!(service.tasks["task-completion-assessment"]
            .pending_completion_proposal
            .is_none());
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
            effect_dependency: None,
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
        assert_eq!(
            record["result_summary"],
            "Expected: ; observed effect: unchanged; outcome: type action succeeded"
        );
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
        assert_eq!(action.action.action_type, "click");
        assert_eq!(action.action.target_id, Some(7));
        assert!(action.action.action_id.is_empty());
        assert!(parse_action_response(r#"{"action_type":"run_shell","target_id":null,"x":null,"y":null,"value":"rm -rf","thought":""}"#).is_err());
        assert!(parse_action_response(r#"{"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":"","command":"shell"}"#).is_err());
        assert!(parse_action_response(r#"{"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":"Click the search field"}"#).is_err());
        assert!(parse_action_response(r#"{"action_type":"type","target_id":7,"x":null,"y":null,"value":"query","thought":"Type query"}"#).is_err());
        assert!(parse_action_response(r#"{"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":"Os resultados aparecem na página"}"#).is_ok());
        assert!(parse_action_response(
            r#"{"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":"Try a different hypothesis","previous_effect":"not_confirmed"}"#,
        )
        .is_err());
    }

    #[test]
    fn provider_action_envelope_is_normalized_and_still_validated_strictly() {
        let action = parse_action_response(
            r#"{"action":{"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":"Open search"}}"#,
        )
        .unwrap();
        assert_eq!(action.action.action_type, "click");
        assert_eq!(action.action.target_id, Some(7));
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
    fn authoritative_effect_assessment_updates_outcomes_and_counters_once() {
        let mut service = AgentService::default();
        service.start_task(
            "task-assessment".into(),
            "Complete the visible task".into(),
            false,
            "profile-assessment".into(),
            "tab-assessment".into(),
            None,
            Some(10),
            vec![],
        );
        let first = service.observe(
            "task-assessment".into(),
            "profile-assessment".into(),
            "tab-assessment".into(),
            1,
            "https://example.test/page".into(),
            "Page".into(),
            "Before".into(),
            vec![],
            vec![],
        );
        let Response::AgentObserved {
            observation_fingerprint: before_fingerprint,
            ..
        } = first
        else {
            panic!("expected initial observation");
        };
        let task = service.tasks.get_mut("task-assessment").unwrap();
        task.experience_outcomes.push(ExperienceOutcome {
            action_type: "type".into(),
            effect: "changed".into(),
            source: "agent".into(),
        });
        task.last_experience_outcome_index = Some(0);
        task.pending_effect_expectation = Some(ActionExpectation {
            task_id: "task-assessment".into(),
            objective_revision: 1,
            action_id: "assessment-action".into(),
            observation_generation: 1,
            observation_fingerprint: before_fingerprint.clone(),
            expected_effect: "the selected result is visible".into(),
            required_evidence: vec!["page_observation".into()],
        });
        task.repeated_without_progress = 1;
        let second = service.observe(
            "task-assessment".into(),
            "profile-assessment".into(),
            "tab-assessment".into(),
            2,
            "https://example.test/page".into(),
            "Page".into(),
            "Still before".into(),
            vec![],
            vec![],
        );
        let Response::AgentObserved {
            observation_fingerprint: after_fingerprint,
            ..
        } = second
        else {
            panic!("expected post-action observation");
        };
        let assessment = EffectAssessment {
            task_id: "task-assessment".into(),
            objective_revision: 1,
            action_id: "assessment-action".into(),
            before_generation: 1,
            after_generation: 2,
            effect: EffectStatus::NotConfirmed,
            impact: TaskImpact::RequiresAdaptation,
            evidence: vec![
                oyvyo_core::types::EffectEvidence {
                    generation: 1,
                    source: "page_observation".into(),
                    fingerprint: before_fingerprint,
                },
                oyvyo_core::types::EffectEvidence {
                    generation: 2,
                    source: "page_observation".into(),
                    fingerprint: after_fingerprint,
                },
            ],
            assessor: "local_reasoning".into(),
            uncertainty: None,
        };
        assert!(matches!(
            service.assess_effect("task-assessment".into(), assessment.clone()),
            Response::AgentEffectAssessmentAccepted { .. }
        ));
        assert_eq!(
            service.tasks["task-assessment"].repeated_without_progress,
            2
        );
        assert_eq!(
            service.tasks["task-assessment"].experience_outcomes[0].effect,
            "not_confirmed"
        );
        assert!(matches!(
            service.assess_effect("task-assessment".into(), assessment),
            Response::AgentRejected {
                code: "no_pending_expectation",
                ..
            }
        ));
        assert_eq!(
            service.tasks["task-assessment"].repeated_without_progress,
            2
        );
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
        let mut event_sequence = 0;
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
                verification_limits: EffectVerificationLimits::default(),
            },
        };
        let (started, _) = response_for_with_agent(start, &mut event_sequence, &mut service);
        assert!(matches!(
            started.response,
            Response::AgentStarted {
                route: "direct_local_action",
                ref state,
            } if state.task_id == "task-1" && state.status == "Planning"
        ));
        assert_eq!(started.events.len(), 1);
        assert_eq!(started.events[0].event_sequence, 1);
        let started_event = serde_json::to_string(&started.events[0]).unwrap();
        assert!(started_event.contains("agent_task_state"));
        assert!(started_event.contains("profile-a"));
        assert!(started_event.contains("tab-a"));

        let observe = RequestEnvelope {
            protocol_version: 2,
            request_id: "observe-1".into(),
            request: Request::AgentObserve {
                task_id: "task-1".into(),
                profile_id: "profile-a".into(),
                tab_id: "tab-a".into(),
                generation: 1,
                url: "https://example.test/search".into(),
                title: "Search results".into(),
                page_text: "private page text sentinel".into(),
                fields: vec![],
                nodes: vec![],
            },
        };
        let (observed, _) = response_for_with_agent(observe, &mut event_sequence, &mut service);
        assert_eq!(observed.events.len(), 1);
        assert_eq!(observed.events[0].event_sequence, 2);
        let observed_event = serde_json::to_string(&observed.events[0]).unwrap();
        assert!(observed_event.contains("\"observation_generation\":1"));
        assert!(!observed_event.contains("private page text sentinel"));

        let read = RequestEnvelope {
            protocol_version: 2,
            request_id: "state-1".into(),
            request: Request::AgentGetState {
                task_id: "task-1".into(),
            },
        };
        let (state, _) = response_for_with_agent(read, &mut event_sequence, &mut service);
        assert!(matches!(
            state.response,
            Response::AgentState { ref state }
                if state.task_id == "task-1" && state.status == "Planning"
        ));
        assert!(
            state.events.is_empty(),
            "unchanged state must not emit duplicates"
        );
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
                verification_limits: EffectVerificationLimits::default(),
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
            Response::AgentActionResultAccepted { ref state } if state.status == "Cancelled"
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
