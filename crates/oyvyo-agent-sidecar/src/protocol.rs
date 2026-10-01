use crate::model_runtime::ChatMessage;
use oyvyo_core::types::AgentRuntimeState;
use serde::{Deserialize, Serialize};

pub const PROTOCOL_VERSION: u16 = 2;
pub const MAX_LINE_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_REQUEST_ID_BYTES: usize = 128;

fn default_vision_mode() -> String {
    "answer".into()
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ActionPlannerConfig {
    pub provider: String,
    #[serde(default)]
    pub endpoint: Option<String>,
    pub model: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(
    tag = "type",
    content = "payload",
    rename_all = "snake_case",
    deny_unknown_fields
)]
pub enum Request {
    Hello {
        supported_versions: Vec<u16>,
    },
    Ping,
    GetStatus,
    ClassifyInstruction {
        instruction: String,
        cloud_enabled: bool,
    },
    AgentStart {
        task_id: String,
        instruction: String,
        cloud_enabled: bool,
        profile_id: String,
        tab_id: String,
        #[serde(default)]
        route_override: Option<String>,
        #[serde(default)]
        max_steps: Option<u32>,
        #[serde(default)]
        permission_rules: Vec<oyvyo_core::action::PermissionRule>,
    },
    AgentGetState {
        task_id: String,
    },
    AgentSetStrategy {
        task_id: String,
        strategy: String,
    },
    AgentObserve {
        task_id: String,
        profile_id: String,
        tab_id: String,
        generation: u64,
        url: String,
        title: String,
        page_text: String,
        fields: Vec<serde_json::Value>,
        nodes: Vec<oyvyo_core::types::DOMNodePayload>,
    },
    AgentNextAction {
        task_id: String,
        #[serde(default)]
        action_planner: Option<ActionPlannerConfig>,
    },
    AgentActionResult {
        task_id: String,
        generation: u64,
        action: oyvyo_core::types::AgentActionCommand,
        summary: String,
        url: String,
        success: bool,
    },
    AgentPermissionResolve {
        task_id: String,
        generation: u64,
        action_id: String,
        approved: bool,
        reason: Option<String>,
    },
    AgentDiscardAction {
        task_id: String,
        generation: u64,
        action_id: String,
        reason: String,
    },
    AgentCancel {
        task_id: String,
        reason: Option<String>,
    },
    ProfileStoreRead {
        profile_id: String,
        kind: String,
    },
    ProfileStoreWrite {
        profile_id: String,
        kind: String,
        schema_version: u32,
        data: serde_json::Value,
    },
    BrowserImportRead {
        browser: String,
        profile_path: String,
    },
    ModelLoad {
        model_id: String,
    },
    ModelGetDownloadStatus {
        model_id: String,
    },
    ModelDownloadStart {
        model_id: String,
    },
    ModelDownloadCancel {
        model_id: String,
    },
    ModelUnload {
        model_id: String,
    },
    ModelChat {
        messages: Vec<ChatMessage>,
        format: Option<String>,
        schema: Option<serde_json::Value>,
        max_tokens: Option<u32>,
        temperature: Option<f32>,
    },
    MacroPlan {
        provider: String,
        endpoint: Option<String>,
        model: String,
        messages: Vec<ChatMessage>,
        schema: Option<serde_json::Value>,
    },
    ProviderListModels {
        provider: String,
        endpoint: Option<String>,
    },
    VisionAnalyze {
        image_base64: String,
        prompt: String,
        #[serde(default = "default_vision_mode")]
        mode: String,
    },
    LayaStatus,
    LayaPrepare,
    LayaDecide {
        state: serde_json::Value,
        questions: serde_json::Value,
    },
    Cancel {
        target_request_id: String,
    },
    Shutdown,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RequestEnvelope {
    pub protocol_version: u16,
    pub request_id: String,
    #[serde(flatten)]
    pub request: Request,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", content = "payload", rename_all = "snake_case")]
pub enum Response {
    Hello {
        protocol_version: u16,
        build_version: &'static str,
        readiness: &'static str,
        capabilities: Vec<&'static str>,
    },
    Pong,
    CancelAccepted {
        target_request_id: String,
    },
    Status {
        process: &'static str,
        readiness: &'static str,
        capabilities: Vec<&'static str>,
    },
    IntentClassification {
        route: &'static str,
    },
    AgentStarted {
        route: &'static str,
        state: AgentRuntimeState,
    },
    AgentState {
        state: AgentRuntimeState,
    },
    AgentStateNotFound {
        task_id: String,
    },
    AgentObserved {
        generation: u64,
        accepted_nodes: usize,
    },
    AgentStrategyAccepted,
    AgentAction {
        action: oyvyo_core::types::AgentActionCommand,
        profile_id: String,
        tab_id: String,
        generation: u64,
        page_origin: String,
        observed_at_ms: u64,
        observation_fingerprint: String,
        latency_ms: u64,
        risk: oyvyo_core::action::ActionRisk,
        permission: oyvyo_core::action::PermissionDecision,
    },
    AgentPermissionResolved {
        authorized: bool,
        state: AgentRuntimeState,
        reason: Option<String>,
    },
    AgentActionDiscarded {
        state: AgentRuntimeState,
    },
    AgentActionResultAccepted {
        state: AgentRuntimeState,
    },
    AgentRejected {
        code: &'static str,
        message: String,
    },
    ProfileStoreData {
        profile_id: String,
        kind: String,
        schema_version: Option<u32>,
        data: Option<serde_json::Value>,
    },
    ProfileStoreWritten {
        profile_id: String,
        kind: String,
    },
    BrowserImportData {
        browser: String,
        data: serde_json::Value,
    },
    ModelLoaded {
        model_id: &'static str,
    },
    ModelUnloaded {
        model_id: String,
    },
    ModelDownloadStatus {
        status: crate::model_download::ModelDownloadStatus,
    },
    ModelOutput {
        model_id: &'static str,
        text: String,
    },
    MacroPlanOutput {
        provider: String,
        model: String,
        text: String,
    },
    ProviderModels {
        provider: String,
        models: Vec<String>,
    },
    ModelFailed {
        message: String,
    },
    LayaStatus {
        state: String,
        model: &'static str,
        version: &'static str,
        error: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        file: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        received: Option<u64>,
        #[serde(skip_serializing_if = "Option::is_none")]
        total: Option<u64>,
    },
    LayaDecision {
        result: serde_json::Value,
    },
    LayaFailed {
        message: String,
    },
    ShutdownAccepted,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResponseEnvelope {
    pub protocol_version: u16,
    pub request_id: String,
    pub response: Response,
    pub events: Vec<EventEnvelope>,
}

#[derive(Debug, Clone, Serialize)]
pub struct EventEnvelope {
    pub protocol_version: u16,
    pub event_sequence: u64,
    pub event: Event,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", content = "payload", rename_all = "snake_case")]
pub enum Event {
    Lifecycle { state: &'static str },
}

#[derive(Debug, Clone, Serialize)]
pub struct ErrorEnvelope {
    pub protocol_version: u16,
    pub request_id: Option<String>,
    pub error: ProtocolError,
}

#[derive(Debug, Clone, Serialize)]
pub struct ProtocolError {
    pub code: &'static str,
    pub message: String,
    pub retryable: bool,
}

impl ErrorEnvelope {
    pub fn new(request_id: Option<String>, code: &'static str, message: impl Into<String>) -> Self {
        Self {
            protocol_version: PROTOCOL_VERSION,
            request_id,
            error: ProtocolError {
                code,
                message: message.into(),
                retryable: false,
            },
        }
    }
}

pub fn validate_request(envelope: &RequestEnvelope) -> Result<(), ErrorEnvelope> {
    if envelope.request_id.is_empty() || envelope.request_id.len() > MAX_REQUEST_ID_BYTES {
        return Err(ErrorEnvelope::new(
            None,
            "invalid_request_id",
            "request_id must contain 1..=128 UTF-8 bytes",
        ));
    }
    if envelope.protocol_version != PROTOCOL_VERSION {
        return Err(ErrorEnvelope::new(
            Some(envelope.request_id.clone()),
            "unsupported_protocol_version",
            format!("unsupported protocol version {}", envelope.protocol_version),
        ));
    }
    if let Request::Hello { supported_versions } = &envelope.request {
        if !supported_versions.contains(&PROTOCOL_VERSION) {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "incompatible_protocol_version",
                "client and sidecar have no common protocol version",
            ));
        }
    }
    if let Request::Cancel { target_request_id } = &envelope.request {
        if target_request_id.is_empty() || target_request_id.len() > MAX_REQUEST_ID_BYTES {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_cancel_target",
                "target_request_id must contain 1..=128 UTF-8 bytes",
            ));
        }
    }
    if let Request::ClassifyInstruction { instruction, .. } = &envelope.request {
        if instruction.trim().is_empty() || instruction.len() > 16 * 1024 {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_instruction",
                "instruction must contain 1..=16384 UTF-8 bytes",
            ));
        }
    }
    let task_id = match &envelope.request {
        Request::AgentStart { task_id, .. }
        | Request::AgentGetState { task_id }
        | Request::AgentSetStrategy { task_id, .. }
        | Request::AgentObserve { task_id, .. }
        | Request::AgentNextAction { task_id, .. }
        | Request::AgentActionResult { task_id, .. }
        | Request::AgentPermissionResolve { task_id, .. }
        | Request::AgentDiscardAction { task_id, .. }
        | Request::AgentCancel { task_id, .. } => Some(task_id),
        _ => None,
    };
    if let Some(task_id) = task_id {
        if task_id.is_empty()
            || task_id.len() > MAX_REQUEST_ID_BYTES
            || !task_id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_task_id",
                "task_id must contain 1..=128 ASCII letters, digits, '-' or '_'",
            ));
        }
    }
    if let Request::AgentStart { instruction, .. } = &envelope.request {
        if instruction.trim().is_empty() || instruction.len() > 16 * 1024 {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_instruction",
                "instruction must contain 1..=16384 UTF-8 bytes",
            ));
        }
    }
    let browser_scope = match &envelope.request {
        Request::AgentStart {
            profile_id, tab_id, ..
        }
        | Request::AgentObserve {
            profile_id, tab_id, ..
        } => Some((profile_id, tab_id)),
        _ => None,
    };
    if let Some((profile_id, tab_id)) = browser_scope {
        let valid = |value: &str| {
            !value.trim().is_empty()
                && value.len() <= MAX_REQUEST_ID_BYTES
                && !value.chars().any(char::is_control)
        };
        if !valid(profile_id) || !valid(tab_id) {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_browser_scope",
                "profile_id and tab_id must be non-empty bounded identifiers",
            ));
        }
    }
    if let Request::AgentStart {
        max_steps: Some(max_steps),
        ..
    } = &envelope.request
    {
        if *max_steps == 0 || *max_steps > 100 {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_max_steps",
                "max_steps must be in 1..=100",
            ));
        }
    }
    if let Request::AgentNextAction {
        action_planner: Some(planner),
        ..
    } = &envelope.request
    {
        let provider_supported =
            matches!(planner.provider.as_str(), "ollama" | "anthropic" | "gemini");
        let endpoint_valid = planner.endpoint.as_ref().map_or(true, |value| {
            value.len() <= 2048
                && (value.starts_with("http://") || value.starts_with("https://"))
                && !value.chars().any(char::is_control)
        });
        if !provider_supported
            || !endpoint_valid
            || planner.model.trim().is_empty()
            || planner.model.len() > 256
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_action_planner",
                "action planner requires a supported provider, bounded model and HTTP endpoint",
            ));
        }
    }
    if let Request::AgentStart {
        permission_rules, ..
    } = &envelope.request
    {
        if permission_rules.len() > 256
            || permission_rules.iter().any(|rule| {
                rule.reason.len() > 1024
                    || rule.decision == oyvyo_core::action::PermissionDecision::Ask
                    || rule.host.as_ref().is_some_and(|host| {
                        host.is_empty()
                            || host.len() > 253
                            || host.contains('/')
                            || host.contains('@')
                    })
                    || rule.action_type.as_ref().is_some_and(|kind| {
                        ![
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
                        .contains(&kind.as_str())
                    })
            })
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_permission_rules",
                "permission rules exceed bounds or contain an invalid matcher",
            ));
        }
    }
    match &envelope.request {
        Request::ProfileStoreRead { profile_id, kind } => {
            if !valid_profile_store_scope(profile_id, kind) {
                return Err(ErrorEnvelope::new(
                    Some(envelope.request_id.clone()),
                    "invalid_profile_store_scope",
                    "profile_id or store kind is invalid",
                ));
            }
        }
        Request::ProfileStoreWrite {
            profile_id,
            kind,
            schema_version,
            data,
        } => {
            let data_bytes = serde_json::to_vec(data).map_or(usize::MAX, |value| value.len());
            if !valid_profile_store_scope(profile_id, kind)
                || *schema_version == 0
                || data_bytes > 4 * 1024 * 1024
            {
                return Err(ErrorEnvelope::new(
                    Some(envelope.request_id.clone()),
                    "invalid_profile_store_write",
                    "profile store write exceeds bounds or has an invalid scope/version",
                ));
            }
        }
        Request::BrowserImportRead {
            browser,
            profile_path,
        } => {
            if !["chrome", "edge", "opera", "brave", "firefox"]
                .contains(&browser.to_ascii_lowercase().as_str())
                || profile_path.trim().is_empty()
                || profile_path.len() > 4096
            {
                return Err(ErrorEnvelope::new(
                    Some(envelope.request_id.clone()),
                    "invalid_browser_import_scope",
                    "browser import source or profile path is invalid",
                ));
            }
        }
        _ => {}
    }
    if let Request::AgentSetStrategy { strategy, .. } = &envelope.request {
        if strategy.trim().is_empty() || strategy.len() > 24 * 1024 {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_strategy",
                "strategy must contain 1..=24576 UTF-8 bytes",
            ));
        }
    }
    if let Request::AgentObserve {
        url,
        title,
        page_text,
        fields,
        nodes,
        ..
    } = &envelope.request
    {
        let fields_bytes = serde_json::to_vec(fields).map_or(usize::MAX, |bytes| bytes.len());
        let nodes_bytes = serde_json::to_vec(nodes).map_or(usize::MAX, |bytes| bytes.len());
        if url.is_empty()
            || url.len() > 8 * 1024
            || title.len() > 4 * 1024
            || page_text.len() > 24 * 1024
            || fields_bytes > 16 * 1024
            || nodes_bytes > 256 * 1024
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_observation",
                "observation exceeds its URL, title, text, fields, or DOM limits",
            ));
        }
    }
    if let Request::AgentActionResult { summary, url, .. } = &envelope.request {
        if summary.len() > 4 * 1024 || url.len() > 8 * 1024 {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_action_result",
                "action result exceeds its summary or URL limit",
            ));
        }
    }
    let action_reference = match &envelope.request {
        Request::AgentPermissionResolve {
            action_id, reason, ..
        } => Some((action_id, reason.as_deref())),
        Request::AgentDiscardAction {
            action_id, reason, ..
        } => Some((action_id, Some(reason.as_str()))),
        _ => None,
    };
    if let Some((action_id, reason)) = action_reference {
        if action_id.is_empty()
            || action_id.len() > MAX_REQUEST_ID_BYTES
            || reason.is_some_and(|value| value.len() > 4 * 1024)
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_action_reference",
                "action_id or reason is outside its allowed size",
            ));
        }
    }
    if let Request::ModelLoad { model_id }
    | Request::ModelUnload { model_id }
    | Request::ModelGetDownloadStatus { model_id }
    | Request::ModelDownloadStart { model_id }
    | Request::ModelDownloadCancel { model_id } = &envelope.request
    {
        if !matches!(model_id.as_str(), "qwen2.5-0.5b" | "showui-2b") {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "unsupported_model",
                "model_id must name an item in the fixed local model catalog",
            ));
        }
    }
    if let Request::ModelChat {
        messages,
        format,
        schema,
        max_tokens,
        temperature,
    } = &envelope.request
    {
        let total_bytes: usize = messages.iter().map(|message| message.content.len()).sum();
        let valid_roles = messages
            .iter()
            .all(|message| matches!(message.role.as_str(), "system" | "user" | "assistant"));
        let valid_format = format.as_ref().map_or(true, |value| value == "json");
        let schema_bytes = schema.as_ref().map_or(0, |value| {
            serde_json::to_vec(value).map_or(usize::MAX, |bytes| bytes.len())
        });
        if messages.is_empty()
            || messages.len() > 24
            || total_bytes > 512 * 1024
            || !valid_roles
            || !valid_format
            || schema_bytes > 16 * 1024
            || max_tokens.is_some_and(|value| value == 0 || value > 4096)
            || temperature.is_some_and(|value| !value.is_finite() || !(0.0..=2.0).contains(&value))
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_model_messages",
                "model chat requires 1..=24 messages, supported roles and at most 512 KiB of text",
            ));
        }
    }
    if let Request::MacroPlan {
        provider,
        endpoint,
        model,
        messages,
        schema,
    } = &envelope.request
    {
        let provider_supported = matches!(provider.as_str(), "ollama" | "anthropic" | "gemini");
        let endpoint_valid = endpoint.as_ref().map_or(true, |value| {
            value.len() <= 2048
                && (value.starts_with("http://") || value.starts_with("https://"))
                && !value.chars().any(char::is_control)
        });
        let total_bytes: usize = messages.iter().map(|message| message.content.len()).sum();
        let valid_roles = messages
            .iter()
            .all(|message| matches!(message.role.as_str(), "system" | "user" | "assistant"));
        let schema_bytes = schema.as_ref().map_or(0, |value| {
            serde_json::to_vec(value).map_or(usize::MAX, |bytes| bytes.len())
        });
        if !provider_supported
            || !endpoint_valid
            || model.trim().is_empty()
            || model.len() > 256
            || messages.is_empty()
            || messages.len() > 24
            || total_bytes > 512 * 1024
            || !valid_roles
            || schema_bytes > 16 * 1024
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_macro_plan_request",
                "macro plan request requires a supported provider, bounded endpoint/model/messages and schema",
            ));
        }
    }
    if let Request::ProviderListModels { provider, endpoint } = &envelope.request {
        let endpoint_valid = endpoint.as_ref().map_or(true, |value| {
            value.len() <= 2048
                && (value.starts_with("http://") || value.starts_with("https://"))
                && !value.chars().any(char::is_control)
        });
        if !matches!(provider.as_str(), "ollama" | "anthropic" | "gemini") || !endpoint_valid {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_provider_model_list_request",
                "model listing requires a supported provider and bounded endpoint",
            ));
        }
    }
    if let Request::VisionAnalyze {
        image_base64,
        prompt,
        mode,
    } = &envelope.request
    {
        if image_base64.is_empty()
            || image_base64.len() > 7 * 1024 * 1024
            || prompt.trim().is_empty()
            || prompt.len() > 16 * 1024
            || !matches!(mode.as_str(), "answer" | "grounding")
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_vision_request",
                "vision request requires a bounded base64 image and prompt",
            ));
        }
    }
    if let Request::LayaDecide { state, questions } = &envelope.request {
        let state_bytes = serde_json::to_vec(state).map_or(usize::MAX, |bytes| bytes.len());
        let question_bytes = serde_json::to_vec(questions).map_or(usize::MAX, |bytes| bytes.len());
        if state_bytes > 64 * 1024 || question_bytes > 32 * 1024 {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_laya_request",
                "Laya state and questions exceed their protocol limits",
            ));
        }
    }
    Ok(())
}

fn valid_profile_store_scope(profile_id: &str, kind: &str) -> bool {
    !profile_id.is_empty()
        && profile_id.len() <= 128
        && profile_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"_-".contains(&byte))
        && matches!(kind, "session" | "recently_closed" | "history")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_valid_hello_and_rejects_incompatible_client() {
        let raw = r#"{"protocol_version":2,"request_id":"boot-1","type":"hello","payload":{"supported_versions":[2]}}"#;
        let req: RequestEnvelope = serde_json::from_str(raw).unwrap();
        assert!(validate_request(&req).is_ok());
        let incompatible = RequestEnvelope {
            protocol_version: 2,
            request_id: "boot-2".into(),
            request: Request::Hello {
                supported_versions: vec![1],
            },
        };
        assert_eq!(
            validate_request(&incompatible).unwrap_err().error.code,
            "incompatible_protocol_version"
        );
    }

    #[test]
    fn rejects_invalid_id_and_version() {
        let empty_id = RequestEnvelope {
            protocol_version: 2,
            request_id: String::new(),
            request: Request::Ping,
        };
        assert_eq!(
            validate_request(&empty_id).unwrap_err().error.code,
            "invalid_request_id"
        );
        let wrong_version = RequestEnvelope {
            protocol_version: 7,
            request_id: "r1".into(),
            request: Request::Ping,
        };
        assert_eq!(
            validate_request(&wrong_version).unwrap_err().error.code,
            "unsupported_protocol_version"
        );
    }

    #[test]
    fn rejects_unknown_fields_and_empty_cancel_target() {
        let unknown: Result<RequestEnvelope, _> = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"r1","type":"ping","surprise":true}"#,
        );
        assert!(unknown.is_err());
        let empty_target = RequestEnvelope {
            protocol_version: 2,
            request_id: "cancel-1".into(),
            request: Request::Cancel {
                target_request_id: String::new(),
            },
        };
        assert_eq!(
            validate_request(&empty_target).unwrap_err().error.code,
            "invalid_cancel_target"
        );
    }

    #[test]
    fn validates_bounded_classification_instruction() {
        let valid: RequestEnvelope = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"route-1","type":"classify_instruction","payload":{"instruction":"Oi","cloud_enabled":false}}"#,
        ).unwrap();
        assert!(validate_request(&valid).is_ok());

        let blank = RequestEnvelope {
            protocol_version: 2,
            request_id: "route-2".into(),
            request: Request::ClassifyInstruction {
                instruction: "  ".into(),
                cloud_enabled: false,
            },
        };
        assert_eq!(
            validate_request(&blank).unwrap_err().error.code,
            "invalid_instruction"
        );
    }

    #[test]
    fn rejects_task_ids_that_are_not_safe_identifiers() {
        let invalid = RequestEnvelope {
            protocol_version: 2,
            request_id: "request-1".into(),
            request: Request::AgentGetState {
                task_id: "../profile".into(),
            },
        };
        assert_eq!(
            validate_request(&invalid).unwrap_err().error.code,
            "invalid_task_id"
        );
    }

    #[test]
    fn browser_tasks_require_bounded_profile_and_tab_scope() {
        let request = RequestEnvelope {
            protocol_version: PROTOCOL_VERSION,
            request_id: "task-scope".into(),
            request: Request::AgentStart {
                task_id: "task-1".into(),
                instruction: "Open the page".into(),
                cloud_enabled: false,
                profile_id: " ".into(),
                tab_id: "tab-1".into(),
                route_override: None,
                max_steps: None,
                permission_rules: vec![],
            },
        };
        assert_eq!(
            validate_request(&request).unwrap_err().error.code,
            "invalid_browser_scope"
        );

        let missing_scope: Result<RequestEnvelope, _> = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"task-scope","type":"agent_start","payload":{"task_id":"task-1","instruction":"Open the page","cloud_enabled":false}}"#,
        );
        assert!(missing_scope.is_err());
    }

    #[test]
    fn permission_rules_are_bounded_and_cannot_use_ask_as_a_rule() {
        let request = |decision| RequestEnvelope {
            protocol_version: PROTOCOL_VERSION,
            request_id: "task-policy".into(),
            request: Request::AgentStart {
                task_id: "task-1".into(),
                instruction: "Open the page".into(),
                cloud_enabled: false,
                profile_id: "profile-1".into(),
                tab_id: "tab-1".into(),
                route_override: None,
                max_steps: None,
                permission_rules: vec![oyvyo_core::action::PermissionRule {
                    action_type: Some("click".into()),
                    host: Some("example.com".into()),
                    decision,
                    reason: "test policy".into(),
                }],
            },
        };
        assert!(validate_request(&request(oyvyo_core::action::PermissionDecision::Deny)).is_ok());
        assert_eq!(
            validate_request(&request(oyvyo_core::action::PermissionDecision::Ask))
                .unwrap_err()
                .error
                .code,
            "invalid_permission_rules"
        );
    }

    #[test]
    fn validates_fixed_model_catalog_and_bounded_inference_payloads() {
        let unknown_model = RequestEnvelope {
            protocol_version: PROTOCOL_VERSION,
            request_id: "model-1".into(),
            request: Request::ModelLoad {
                model_id: "../../outside".into(),
            },
        };
        assert_eq!(
            validate_request(&unknown_model).unwrap_err().error.code,
            "unsupported_model"
        );

        let invalid_role = RequestEnvelope {
            protocol_version: PROTOCOL_VERSION,
            request_id: "model-2".into(),
            request: Request::ModelChat {
                messages: vec![ChatMessage {
                    role: "tool".into(),
                    content: "run this".into(),
                }],
                format: None,
                schema: None,
                max_tokens: None,
                temperature: None,
            },
        };
        assert_eq!(
            validate_request(&invalid_role).unwrap_err().error.code,
            "invalid_model_messages"
        );

        let oversized_image = RequestEnvelope {
            protocol_version: PROTOCOL_VERSION,
            request_id: "model-3".into(),
            request: Request::VisionAnalyze {
                image_base64: "x".repeat(7 * 1024 * 1024 + 1),
                prompt: "inspect current page".into(),
                mode: "answer".into(),
            },
        };
        assert_eq!(
            validate_request(&oversized_image).unwrap_err().error.code,
            "invalid_vision_request"
        );

        let invalid_vision_mode = RequestEnvelope {
            protocol_version: PROTOCOL_VERSION,
            request_id: "model-4".into(),
            request: Request::VisionAnalyze {
                image_base64: "aGVsbG8=".into(),
                prompt: "find the button".into(),
                mode: "freeform".into(),
            },
        };
        assert_eq!(
            validate_request(&invalid_vision_mode)
                .unwrap_err()
                .error
                .code,
            "invalid_vision_request"
        );
    }

    #[test]
    fn macro_planning_accepts_provider_configuration_but_not_credentials() {
        let valid: RequestEnvelope = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"plan-1","type":"macro_plan","payload":{"provider":"ollama","endpoint":"http://localhost:11434","model":"gemma4:31b-cloud","messages":[{"role":"user","content":"Plan a search"}],"schema":{"type":"object"}}}"#,
        ).unwrap();
        assert!(validate_request(&valid).is_ok());

        let with_credential: Result<RequestEnvelope, _> = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"plan-2","type":"macro_plan","payload":{"provider":"anthropic","model":"claude-sonnet","messages":[{"role":"user","content":"Plan"}],"api_key":"must-not-cross-jsonl"}}"#,
        );
        assert!(with_credential.is_err());

        let unsupported = RequestEnvelope {
            protocol_version: PROTOCOL_VERSION,
            request_id: "plan-3".into(),
            request: Request::MacroPlan {
                provider: "unexpected".into(),
                endpoint: None,
                model: "m".into(),
                messages: vec![ChatMessage {
                    role: "user".into(),
                    content: "Plan".into(),
                }],
                schema: None,
            },
        };
        assert_eq!(
            validate_request(&unsupported).unwrap_err().error.code,
            "invalid_macro_plan_request"
        );
    }

    #[test]
    fn action_planner_selection_is_bounded_and_rejects_credentials() {
        let valid: RequestEnvelope = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"next-1","type":"agent_next_action","payload":{"task_id":"task-1","action_planner":{"provider":"ollama","endpoint":"http://localhost:11434","model":"qwen3:8b"}}}"#,
        )
        .unwrap();
        assert!(validate_request(&valid).is_ok());

        let with_credential: Result<RequestEnvelope, _> = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"next-2","type":"agent_next_action","payload":{"task_id":"task-1","action_planner":{"provider":"anthropic","model":"claude-sonnet","api_key":"must-not-cross-jsonl"}}}"#,
        );
        assert!(with_credential.is_err());

        let unsupported = RequestEnvelope {
            protocol_version: PROTOCOL_VERSION,
            request_id: "next-3".into(),
            request: Request::AgentNextAction {
                task_id: "task-1".into(),
                action_planner: Some(ActionPlannerConfig {
                    provider: "unknown".into(),
                    endpoint: None,
                    model: "model".into(),
                }),
            },
        };
        assert_eq!(
            validate_request(&unsupported).unwrap_err().error.code,
            "invalid_action_planner"
        );
    }

    #[test]
    fn bounds_laya_observation_and_question_frames_before_inference() {
        let valid = RequestEnvelope {
            protocol_version: PROTOCOL_VERSION,
            request_id: "laya-1".into(),
            request: Request::LayaDecide {
                state: serde_json::json!({ "stage": "pre-execution" }),
                questions: serde_json::json!({ "status": { "type": "choice", "instructions": "ready?", "options": { "ready": "yes", "blocked": "no" } } }),
            },
        };
        assert!(validate_request(&valid).is_ok());

        let oversized = RequestEnvelope {
            request: Request::LayaDecide {
                state: serde_json::json!({ "page": "x".repeat(64 * 1024 + 1) }),
                questions: serde_json::json!({}),
            },
            ..valid
        };
        assert_eq!(
            validate_request(&oversized).unwrap_err().error.code,
            "invalid_laya_request"
        );
    }

    #[test]
    fn round_trips_typed_response_and_sequence_event() {
        let envelope = ResponseEnvelope {
            protocol_version: 2,
            request_id: "r1".into(),
            response: Response::Pong,
            events: vec![EventEnvelope {
                protocol_version: 2,
                event_sequence: 1,
                event: Event::Lifecycle { state: "ready" },
            }],
        };
        let json = serde_json::to_string(&envelope).unwrap();
        assert!(json.contains("\"event_sequence\":1"));
        assert!(json.contains("\"type\":\"pong\""));
    }
}
