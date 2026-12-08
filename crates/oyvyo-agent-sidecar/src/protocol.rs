use crate::model_runtime::ChatMessage;
use crate::page_content::PageContentEvidence;
use oyvyo_core::types::{
    ActionExecutionStatus, AgentRuntimeState, EffectAssessment, EffectStatus,
    EffectVerificationLimits, TaskCompletionAssessment, TaskCompletionStatus, TaskImpact,
};
use serde::{Deserialize, Serialize};
use zeroize::Zeroize;

#[derive(Debug, Clone, Copy, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ConsentOutcome {
    Approved,
    Declined,
    Expired,
    Unavailable,
    Invalidated,
    Cancelled,
}

pub const PROTOCOL_VERSION: u16 = 2;
// Keep false until typed runtime, private/native resources, recovery and real
// acceptance gates are complete. The same gate controls advertisement and use.
pub const TYPED_EFFECT_WIRE_READY: bool = false;
pub const MAX_LINE_BYTES: usize = 8 * 1024 * 1024;
pub const MAX_REQUEST_ID_BYTES: usize = 128;
const MAX_PROVIDER_VISION_PAYLOAD_BYTES: usize = 6 * 1024 * 1024;
const MAX_PROVIDER_VISION_IMAGE_BYTES: usize = 4 * 1024 * 1024;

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
    /// Larger reasoning/controller model used for recovery after local planning
    /// fails to make progress. Older clients may omit it.
    #[serde(default)]
    pub recovery_model: Option<String>,
}

#[derive(Debug, Clone, Copy, Default, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RecoveryEvidenceReason {
    #[default]
    GroundingUnavailable,
    EffectInconclusive,
    GoalInconclusive,
    AssessmentUnavailable,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct BeforeFrameWitness {
    pub schema_version: u8,
    pub task_id: String,
    pub profile_id: String,
    pub tab_id: String,
    pub objective_revision: u64,
    pub action_id: String,
    pub generation: u64,
    pub observation_fingerprint: String,
    pub image_sha256: String,
    pub capability_proof_id: String,
    pub policy_revision: String,
}
/// One current frame for an independently warranted external recovery call.
/// Never persisted in the task, attempt ledger, or diagnostic events.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct RecoveryImage {
    #[serde(default)]
    pub reason: RecoveryEvidenceReason,
    #[serde(default)]
    pub previous: Option<PreviousRecoveryFrame>,
    pub image_base64: String,
    pub image_sha256: String,
    pub profile_id: String,
    pub tab_id: String,
    pub objective_revision: u64,
    pub generation: u64,
    pub observation_fingerprint: String,
    pub capability_proof_id: String,
    pub image_exposure: ImageExposure,
}
impl RecoveryImage {
    fn zeroize_frame_data(&mut self) {
        self.image_base64.zeroize();
        self.image_sha256.zeroize();
        if let Some(previous) = self.previous.as_mut() {
            previous.zeroize_frame_data();
        }
    }
}
impl Drop for RecoveryImage {
    fn drop(&mut self) {
        self.zeroize_frame_data();
    }
}
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PreviousRecoveryFrame {
    pub action_id: String,
    pub generation: u64,
    pub observation_fingerprint: String,
    pub image_base64: String,
    pub image_sha256: String,
}
impl PreviousRecoveryFrame {
    fn zeroize_frame_data(&mut self) {
        self.image_base64.zeroize();
        self.image_sha256.zeroize();
    }
}
impl Drop for PreviousRecoveryFrame {
    fn drop(&mut self) {
        self.zeroize_frame_data();
    }
}

/// Main-process profile-scoped consent. Missing/legacy envelopes never grant egress.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ImageExposure {
    pub profile_id: String,
    pub revision: String,
    pub allow_remote_screenshots: bool,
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
    GetPlanningActivity {
        target_request_id: String,
    },
    ClassifyInstruction {
        instruction: String,
        cloud_enabled: bool,
    },
    AgentStart {
        #[serde(default)]
        completion_delivery: bool,
        task_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        storage_scope: Option<crate::operational_persistence::StorageScope>,
        instruction: String,
        cloud_enabled: bool,
        profile_id: String,
        tab_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        window_id: Option<String>,
        #[serde(default)]
        route_override: Option<String>,
        #[serde(default)]
        max_steps: Option<u32>,
        #[serde(default)]
        permission_rules: Vec<oyvyo_core::action::PermissionRule>,
        #[serde(default)]
        verification_limits: EffectVerificationLimits,
    },
    AgentGetState {
        task_id: String,
        #[serde(default)]
        recovery: Option<crate::operational_recovery_admission::ObservationBinding>,
    },
    AgentRecoveryAdmit {
        task_id: String,
        admission: crate::operational_recovery_admission::AdmissionRequest,
    },
    OperationalRecoveryList {
        profile_id: String,
    },
    OperationalRecoveryDiscard {
        selection: crate::operational_persistence::RecoveryDiscardSelection,
    },
    OperationalRecoveryInputs {
        selection: crate::operational_recovery_inputs::InputSelection,
    },
    OperationalRecoveryRelease {
        task_id: String,
        binding: crate::operational_recovery_admission::ObservationBinding,
    },
    OperationalRecoveryDeliveryRelease {
        selection: crate::operational_recovery_finalization::DeliverySelection,
    },
    OperationalRecoveryAbandon {
        task_id: String,
        admission: crate::operational_recovery_admission::AdmissionRequest,
    },
    OperationalStorageRelease {
        storage: crate::operational_persistence::StorageScope,
    },
    AgentCheckpoint {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        dispatch_action_id: Option<String>,
        task_id: String,
        checkpoint: crate::operational_persistence::CheckpointRequest,
        #[serde(default)]
        recovery: Option<crate::operational_recovery_finalization::Selection>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        recovery_delivery: Option<crate::operational_recovery_finalization::DeliverySelection>,
    },
    AgentAssessWindowClose {
        task_id: String,
        assessment: oyvyo_core::terminal_window_assessment::TerminalWindowAssessment,
    },
    AgentRecordWindowClose {
        task_id: String,
        evidence: oyvyo_core::terminal_window_close::TerminalWindowCloseEvidence,
    },
    AgentTransitionTab {
        task_id: String,
        readback: oyvyo_core::native_tool_observation::NativeToolObservation,
    },
    AgentBeginNativeTool {
        task_id: String,
        dispatch: oyvyo_core::browser_tools::BrowserToolDispatchRequest,
    },
    AgentReviewBrowserTool {
        task_id: String,
        proposal: oyvyo_core::browser_tools::BrowserToolProposal,
        available_tools: Vec<oyvyo_core::browser_tools::BrowserToolId>,
        scoped_tabs: Vec<String>,
    },
    AgentSetStrategy {
        task_id: String,
        strategy: String,
        #[serde(default)]
        conversation_references: Option<String>,
        #[serde(default)]
        attachment_fields: Option<Vec<crate::attachment_capabilities::TaskField>>,
        #[serde(default)]
        opening_source_url: Option<String>,
        #[serde(default)]
        initial_search_url: Option<String>,
        #[serde(default)]
        reading_source_urls: Option<Vec<String>>,
        #[serde(default)]
        navigation_requested: Option<bool>,
        #[serde(default)]
        recovery_failure: Option<oyvyo_core::types::RecoveryFailureReport>,
    },
    AgentUpdateObjective {
        task_id: String,
        objective: String,
    },
    AgentPause {
        #[serde(default)]
        observation_only: bool,
        #[serde(default)]
        operational_failure: bool,
        task_id: String,
        reason: String,
    },
    AgentIntervention {
        task_id: String,
        source: String,
        effect: String,
    },
    AgentRequestHelp {
        task_id: String,
        message: String,
    },
    AgentResume {
        task_id: String,
        profile_id: String,
        tab_id: String,
        additional_steps: u32,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        terminal: Option<oyvyo_core::terminal_task_continuation::TerminalTaskContinuation>,
    },
    AgentObserve {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        recovery: Option<crate::operational_recovery_admission::ObservationBinding>,
        task_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        native_tool: Option<oyvyo_core::native_tool_observation::NativeToolObservation>,
        profile_id: String,
        tab_id: String,
        generation: u64,
        url: String,
        title: String,
        page_text: String,
        #[serde(default)]
        protected_data: Option<bool>,
        #[serde(default)]
        content: Option<PageContentEvidence>,
        fields: Vec<serde_json::Value>,
        nodes: Vec<oyvyo_core::types::DOMNodePayload>,
    },
    AgentReconcilePlanningRequest {
        task_id: String,
        profile_id: String,
        tab_id: String,
        objective_revision: u64,
        planning_request_id: String,
        response_delivered: bool,
        dispatched: bool,
    },
    AgentNextAction {
        task_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        grounding_available: Option<bool>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        visual_hint_contract: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        expectation_contract: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        native_tools: Option<oyvyo_core::browser_tools::BrowserToolPlanningContext>,
        #[serde(default)]
        action_planner: Option<ActionPlannerConfig>,
        #[serde(default)]
        recovery_image: Option<RecoveryImage>,
    },
    AgentActionResult {
        task_id: String,
        generation: u64,
        action: oyvyo_core::types::AgentActionCommand,
        summary: String,
        url: String,
        success: bool,
        #[serde(default)]
        execution_status: Option<ActionExecutionStatus>,
        #[serde(default)]
        result_version: Option<u8>,
    },
    AgentEffectAssessment {
        task_id: String,
        assessment: EffectAssessment,
        #[serde(default)]
        recovery: Option<crate::operational_recovery_admission::EffectBinding>,
    },
    AgentCompletionAssessment {
        task_id: String,
        assessment: TaskCompletionAssessment,
        #[serde(default)]
        recovery: Option<crate::operational_recovery_admission::ObservationBinding>,
    },
    AgentPermissionResolve {
        task_id: String,
        generation: u64,
        action_id: String,
        approved: bool,
        outcome: Option<ConsentOutcome>,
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
    AttachmentRead {
        grant: crate::attachment_capabilities::Grant,
        destination: crate::attachment_capabilities::Destination,
        proof_id: String,
        question: String,
        part: crate::attachment_capabilities::Part,
    },
    AttachmentProbe {
        destination: crate::attachment_capabilities::Destination,
        mode: crate::attachment_capabilities::Mode,
        timeout_ms: u32,
    },
    ProviderModelCapabilities {
        provider: String,
        endpoint: Option<String>,
        model: String,
        profile_id: String,
        #[serde(default)]
        image_exposure: Option<ImageExposure>,
        timeout_ms: u32,
    },
    ProviderVisionAssessment {
        #[serde(default)]
        bind_before_frame: bool,
        #[serde(default)]
        capability_proof_id: Option<String>,
        #[serde(default)]
        image_exposure: Option<ImageExposure>,
        provider: String,
        endpoint: Option<String>,
        model: String,
        task_id: String,
        #[serde(default)]
        profile_id: Option<String>,
        #[serde(default)]
        tab_id: Option<String>,
        objective_revision: u64,
        action_id: String,
        generation: u64,
        #[serde(default)]
        before_generation: Option<u64>,
        #[serde(default)]
        before_fingerprint: Option<String>,
        #[serde(default)]
        visual_capture_id: Option<String>,
        #[serde(default)]
        visual_request_stage: Option<String>,
        prompt: String,
        image_base64: String,
        #[serde(default)]
        before_image_base64: Option<String>,
        schema: Option<serde_json::Value>,
        timeout_ms: u32,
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
    #[serde(default)]
    pub include_recovery_diagnostics: bool,
    #[serde(default)]
    pub include_recovery_counters: bool,
    #[serde(default)]
    pub include_recovery_context: bool,
    #[serde(default)]
    pub include_task_acknowledgement: bool,
    pub protocol_version: u16,
    pub request_id: String,
    #[serde(flatten)]
    pub request: Request,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct AssessmentCorrelation {
    pub task_id: String,
    pub objective_revision: u64,
    pub action_id: Option<String>,
    pub before_generation: Option<u64>,
    pub generation: u64,
    pub observation_fingerprint: String,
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
    PlanningActivity {
        target_request_id: String,
        activity: Option<crate::planning_activity::Snapshot>,
    },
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
        #[serde(skip_serializing_if = "Option::is_none")]
        completion_delivery: Option<bool>,
        route: &'static str,
        state: AgentRuntimeState,
        #[serde(skip_serializing_if = "Option::is_none")]
        storage_scope: Option<crate::operational_persistence::StorageScope>,
    },
    AgentState {
        state: AgentRuntimeState,
    },
    AgentRecoveryFinalization {
        selection: crate::operational_recovery_finalization::Selection,
        result: crate::operational_persistence::CheckpointReply,
        state: AgentRuntimeState,
    },
    AgentRecoveryAssessmentContext {
        context: crate::operational_recovery_admission::AssessmentContext,
        state: AgentRuntimeState,
    },
    AgentRecoveryEffectAssessed {
        recovery: crate::operational_recovery_admission::EffectBinding,
        generation: u64,
        observation_fingerprint: String,
        assessment_sha256: String,
        effect: EffectStatus,
        impact: TaskImpact,
        state: AgentRuntimeState,
    },
    AgentRecoveryGoalAssessed {
        binding: crate::operational_recovery_admission::ObservationBinding,
        generation: u64,
        observation_fingerprint: String,
        assessment_sha256: String,
        status: oyvyo_core::types::TaskCompletionStatus,
        state: AgentRuntimeState,
    },
    AgentRecoveryObserved {
        binding: crate::operational_recovery_admission::ObservationBinding,
        generation: u64,
        observation_fingerprint: String,
        observed_at_ms: u64,
        accepted_nodes: usize,
        state: AgentRuntimeState,
    },
    AgentRecoveryAdmitted {
        receipt: crate::operational_recovery_admission::AdmissionReceipt,
        state: oyvyo_core::types::AgentRuntimeState,
    },
    OperationalRecoveryCatalog {
        catalog: crate::operational_persistence::RecoveryCatalog,
    },
    OperationalRecoveryDiscarded {
        selection: crate::operational_persistence::RecoveryDiscardSelection,
    },
    OperationalRecoveryInputs {
        inputs: crate::operational_recovery_inputs::InputCatalog,
    },
    OperationalRecoveryReleased {
        task_id: String,
        binding: crate::operational_recovery_admission::ObservationBinding,
        released: bool,
    },
    OperationalRecoveryDeliveryReleased {
        release: crate::operational_recovery_finalization::DeliveryRelease,
    },
    OperationalRecoveryAbandoned {
        receipt: crate::operational_recovery_admission::AbandonReceipt,
    },
    OperationalStorageReleased {
        schema_version: u8,
        storage: crate::operational_persistence::StorageScope,
    },
    AgentCheckpointResult {
        result: crate::operational_persistence::CheckpointReply,
        #[serde(skip_serializing_if = "Option::is_none")]
        recovered_delivery: Option<crate::operational_recovery_finalization::DeliverySelection>,
    },
    AgentStateNotFound {
        task_id: String,
    },
    AgentWindowCloseAssessed {
        schema_version: u8,
        scope: oyvyo_core::browser_tools::BrowserToolScope,
        action_id: String,
        command_sha256: String,
        evidence_sha256: String,
        assessment_sha256: String,
        stage: &'static str,
        effect: Option<oyvyo_core::types::EffectStatus>,
        impact: Option<oyvyo_core::types::TaskImpact>,
        status: Option<oyvyo_core::types::TaskCompletionStatus>,
        operational_status: oyvyo_core::types::ActionExecutionStatus,
        state: AgentRuntimeState,
    },
    AgentWindowCloseRecorded {
        schema_version: u8,
        scope: oyvyo_core::browser_tools::BrowserToolScope,
        action_id: String,
        command_sha256: String,
        evidence_sha256: String,
        stage: &'static str,
        closed: bool,
        state: AgentRuntimeState,
    },
    AgentTabTransitioned {
        before: oyvyo_core::browser_tools::BrowserToolScope,
        action_id: String,
        command_sha256: String,
        tab_id: String,
    },
    AgentNativeToolDispatchStarted {
        schema_version: u8,
        scope: oyvyo_core::browser_tools::BrowserToolScope,
        action_id: String,
        command_sha256: String,
        dispatch_authorized: bool,
    },
    AgentBrowserToolReviewed {
        schema_version: u8,
        scope: oyvyo_core::browser_tools::BrowserToolScope,
        tool: oyvyo_core::browser_tools::BrowserToolId,
        command_sha256: String,
        risk: oyvyo_core::action::ActionRisk,
        permission: oyvyo_core::action::PermissionDecision,
        execution_authorized: bool,
    },
    AgentObserved {
        generation: u64,
        #[serde(skip_serializing_if = "Option::is_none")]
        native_tool_fingerprint: Option<String>,
        observation_fingerprint: String,
        observed_at_ms: u64,
        accepted_nodes: usize,
    },
    AgentPlanningReconciled {
        planning_request_id: String,
        disposition: &'static str,
        action_id: Option<String>,
        proposal_generation: Option<u64>,
        state: AgentRuntimeState,
    },
    AgentStrategyAccepted,
    AgentObjectiveUpdated {
        objective_revision: u64,
        changed: bool,
        state: AgentRuntimeState,
    },
    AgentAction {
        #[serde(skip_serializing_if = "Option::is_none")]
        visual_comparison_hint: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        typed_expectation: Option<oyvyo_core::observable_expectation::BoundExpectationReceipt>,
        action: oyvyo_core::types::AgentActionCommand,
        expected_outcome: Option<String>,
        objective_revision: u64,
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
    AgentEffectAssessmentAccepted {
        correlation: AssessmentCorrelation,
        state: AgentRuntimeState,
    },
    AgentCompletionAssessed {
        correlation: AssessmentCorrelation,
        completed: bool,
        status: TaskCompletionStatus,
        state: AgentRuntimeState,
    },
    AgentHelpRequired {
        dependency: String,
        message: String,
        state: AgentRuntimeState,
    },
    AgentSuspended {
        state: AgentRuntimeState,
    },
    AgentResumed {
        state: AgentRuntimeState,
        objective_revision: u64,
        observation_generation: u64,
        #[serde(skip_serializing_if = "Option::is_none")]
        terminal_binding: Option<oyvyo_core::terminal_task_continuation::TerminalBindingReceipt>,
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
    ProviderVisionAssessmentOutput {
        #[serde(skip_serializing_if = "Option::is_none")]
        before_frame_witness: Option<BeforeFrameWitness>,
        capability_proof_id: String,
        provider: String,
        model: String,
        task_id: String,
        profile_id: Option<String>,
        tab_id: Option<String>,
        objective_revision: u64,
        action_id: String,
        generation: u64,
        before_generation: Option<u64>,
        before_fingerprint: Option<String>,
        text: String,
    },
    AttachmentReading { source_id: String, page: Option<u16>, text: String },
    AttachmentCapability {
        capability: crate::attachment_capabilities::Capability,
    },
    ProviderModelCapabilitiesOutput {
        capabilities: crate::model_capabilities::ModelCapabilities,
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

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum AgentOperation {
    AgentRecoveryAdmit,
    AgentStart,
    AgentGetState,
    AgentCheckpoint,
    AgentReviewBrowserTool,
    AgentBeginNativeTool,
    AgentAssessWindowClose,
    AgentRecordWindowClose,
    AgentTransitionTab,
    AgentSetStrategy,
    AgentUpdateObjective,
    AgentPause,
    AgentIntervention,
    AgentRequestHelp,
    AgentResume,
    AgentObserve,
    AgentNextAction,
    AgentReconcilePlanningRequest,
    AgentActionResult,
    AgentEffectAssessment,
    AgentCompletionAssessment,
    AgentPermissionResolve,
    AgentDiscardAction,
    AgentCancel,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct TaskAcknowledgement {
    pub operation: AgentOperation,
    pub task_id: String,
    pub profile_id: String,
    pub tab_id: String,
    pub objective_revision: u64,
    pub observation_generation: u64,
    pub observation_fingerprint: Option<String>,
    pub action_id: Option<String>,
    pub action_generation: Option<u64>,
}

pub struct TaskAcknowledgementReference {
    pub operation: AgentOperation,
    pub task_id: String,
    pub action_id: Option<String>,
    pub action_generation: Option<u64>,
}

pub fn task_acknowledgement_reference(request: &Request) -> Option<TaskAcknowledgementReference> {
    use AgentOperation::*;
    let (operation, task_id, action_id, action_generation) = match request {
        Request::AgentStart { task_id, .. } => (AgentStart, task_id, None, None),
        Request::AgentGetState { task_id, .. } => (AgentGetState, task_id, None, None),
        Request::AgentRecoveryAdmit { task_id, .. } => (AgentRecoveryAdmit, task_id, None, None),
        Request::AgentCheckpoint { task_id, .. } => (AgentCheckpoint, task_id, None, None),
        Request::AgentReviewBrowserTool { task_id, .. } => {
            (AgentReviewBrowserTool, task_id, None, None)
        }
        Request::AgentAssessWindowClose {
            task_id,
            assessment,
        } => (
            AgentAssessWindowClose,
            task_id,
            Some(assessment.action_id.clone()),
            Some(assessment.before.generation),
        ),
        Request::AgentRecordWindowClose { task_id, evidence } => (
            AgentRecordWindowClose,
            task_id,
            Some(evidence.action_id.clone()),
            Some(evidence.before.generation),
        ),
        Request::AgentTransitionTab { task_id, readback } => (
            AgentTransitionTab,
            task_id,
            Some(readback.action_id.clone()),
            Some(readback.before.generation),
        ),
        Request::AgentBeginNativeTool { task_id, dispatch } => (
            AgentBeginNativeTool,
            task_id,
            Some(dispatch.action_id.clone()),
            Some(dispatch.context.scope.generation),
        ),
        Request::AgentReconcilePlanningRequest { task_id, .. } => {
            (AgentReconcilePlanningRequest, task_id, None, None)
        }
        Request::AgentSetStrategy {
            task_id,
            recovery_failure,
            ..
        } => (
            AgentSetStrategy,
            task_id,
            recovery_failure
                .as_ref()
                .and_then(|failure| failure.action_id.clone()),
            recovery_failure
                .as_ref()
                .and_then(|failure| failure.action_id.as_ref().map(|_| failure.generation)),
        ),
        Request::AgentUpdateObjective { task_id, .. } => {
            (AgentUpdateObjective, task_id, None, None)
        }
        Request::AgentPause { task_id, .. } => (AgentPause, task_id, None, None),
        Request::AgentIntervention { task_id, .. } => (AgentIntervention, task_id, None, None),
        Request::AgentRequestHelp { task_id, .. } => (AgentRequestHelp, task_id, None, None),
        Request::AgentResume {
            task_id, terminal, ..
        } => (
            AgentResume,
            task_id,
            terminal.as_ref().map(|value| value.action_id.clone()),
            terminal.as_ref().map(|value| value.before.generation),
        ),
        Request::AgentObserve { task_id, .. } => (AgentObserve, task_id, None, None),
        Request::AgentNextAction { task_id, .. } => (AgentNextAction, task_id, None, None),
        Request::AgentActionResult {
            task_id,
            generation,
            action,
            ..
        } => (
            AgentActionResult,
            task_id,
            Some(action.action_id.clone()),
            Some(*generation),
        ),
        Request::AgentEffectAssessment {
            task_id,
            assessment,
            recovery,
        } => (
            AgentEffectAssessment,
            task_id,
            if recovery.is_some() {
                None
            } else {
                Some(assessment.action_id.clone())
            },
            if recovery.is_some() {
                None
            } else {
                Some(assessment.before_generation)
            },
        ),
        Request::AgentCompletionAssessment {
            task_id,
            assessment,
            ..
        } => (
            AgentCompletionAssessment,
            task_id,
            assessment.action_id.clone(),
            assessment.action_id.as_ref().map(|_| assessment.generation),
        ),
        Request::AgentPermissionResolve {
            task_id,
            generation,
            action_id,
            ..
        } => (
            AgentPermissionResolve,
            task_id,
            Some(action_id.clone()),
            Some(*generation),
        ),
        Request::AgentDiscardAction {
            task_id,
            generation,
            action_id,
            ..
        } => (
            AgentDiscardAction,
            task_id,
            Some(action_id.clone()),
            Some(*generation),
        ),
        Request::AgentCancel { task_id, .. } => (AgentCancel, task_id, None, None),
        _ => return None,
    };
    Some(TaskAcknowledgementReference {
        operation,
        task_id: task_id.clone(),
        action_id,
        action_generation,
    })
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum RecoveryCounterScope {
    ActionPlanning,
}

/// Planning failures only: capability probes, verification, execution and
/// strategy refutation are not classified as planning-provider failures.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RecoveryFailureBreakdown {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub diagnostic_trace: Option<crate::recovery_diagnostics::Trace>,
    pub schema_version: u8,
    pub total_provider_failures: u16,
    pub round_provider_failures: u16,
    pub total_proposal_rejections: u16,
    pub round_proposal_rejections: u16,
}
impl Default for RecoveryFailureBreakdown {
    fn default() -> Self {
        Self {
            diagnostic_trace: None,
            schema_version: 1,
            total_provider_failures: 0,
            round_provider_failures: 0,
            total_proposal_rejections: 0,
            round_proposal_rejections: 0,
        }
    }
}
/// Read-only recovery metadata; never an execution or consent grant.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RecoveryContext {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub failure_breakdown: Option<RecoveryFailureBreakdown>,
    pub schema_version: u16,
    pub task_id: String,
    pub objective_revision: u64,
    pub observation_generation: u64,
    pub counter_scope: RecoveryCounterScope,
    pub recovery_round: u32,
    pub round_local_failures: u16,
    pub round_external_attempts: u16,
    pub round_external_failures: u16,
    pub total_inference: oyvyo_core::types::InferenceFailureCounters,
    pub external_status: oyvyo_core::types::ExternalRecoveryStatus,
    pub last_inference_failure: Option<oyvyo_core::types::InferenceFailureKind>,
    pub assistance_reason: Option<oyvyo_core::types::AssistanceReason>,
    pub requires_independent_recovery: bool,
    pub repeated_without_progress: u8,
    pub execution_failures: u8,
    pub action_budget_used: u32,
    pub action_budget_limit: u32,
    pub help_eligible: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct ResponseEnvelope {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recovery_context: Option<RecoveryContext>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub task_acknowledgement: Option<TaskAcknowledgement>,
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
    Lifecycle {
        state: &'static str,
    },
    AgentTaskState {
        task_id: String,
        profile_id: String,
        tab_id: String,
        objective_revision: u64,
        observation_generation: u64,
        status: String,
        step_count: u32,
        suspension_reason: Option<oyvyo_core::types::SuspensionReason>,
    },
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

/// Recover only an unambiguous, bounded request ID from a complete JSON
/// object whose typed payload did not deserialize. Unknown fields are ignored,
/// duplicate request_id fields and malformed JSON fail closed. No payload or
/// parser diagnostic is reflected back to the caller.
pub fn malformed_request_id(line: &[u8]) -> Option<String> {
    #[derive(Deserialize)]
    struct Identity {
        request_id: String,
    }
    if line.iter().copied().find(|b| !b.is_ascii_whitespace()) != Some(b'{') {
        return None;
    }
    let id = serde_json::from_slice::<Identity>(line).ok()?.request_id;
    (!id.is_empty() && id.len() <= MAX_REQUEST_ID_BYTES).then_some(id)
}

pub fn validate_request(envelope: &RequestEnvelope) -> Result<(), ErrorEnvelope> {
    if envelope.include_recovery_diagnostics
        && (!envelope.include_recovery_counters
            || !matches!(&envelope.request, Request::AgentNextAction { .. }))
    {
        return Err(ErrorEnvelope::new(
            Some(envelope.request_id.clone()),
            "invalid_diagnostic_request",
            "Recovery diagnostics require next-action counters and acknowledgement context",
        ));
    }
    if envelope.include_recovery_counters && !envelope.include_recovery_context {
        return Err(ErrorEnvelope::new(
            Some(envelope.request_id.clone()),
            "recovery_counters_requires_context",
            "recovery failure counters require correlated recovery context",
        ));
    }

    if envelope.include_recovery_context && !envelope.include_task_acknowledgement {
        return Err(ErrorEnvelope::new(
            Some(envelope.request_id.clone()),
            "recovery_context_requires_acknowledgement",
            "recovery context requires correlated operation acknowledgement",
        ));
    }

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
    if matches!(&envelope.request, Request::LayaStatus)
        && (envelope.include_task_acknowledgement
            || envelope.include_recovery_context
            || envelope.include_recovery_counters
            || envelope.include_recovery_diagnostics)
    {
        return Err(ErrorEnvelope::new(
            Some(envelope.request_id.clone()),
            "invalid_status_query",
            "Laya status is a read-only query without task authority flags",
        ));
    }
    if let Request::GetPlanningActivity { target_request_id } = &envelope.request {
        if target_request_id.is_empty()
            || target_request_id.len() > MAX_REQUEST_ID_BYTES
            || envelope.include_task_acknowledgement
            || envelope.include_recovery_context
            || envelope.include_recovery_counters
            || envelope.include_recovery_diagnostics
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_activity_query",
                "Activity query requires a bounded target and no task authority flags",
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
    if let Request::AgentCheckpoint {
        recovery: Some(selection),
        dispatch_action_id,
        ..
    } = &envelope.request
    {
        if selection.validate().is_err()
            || dispatch_action_id.is_some()
            || !envelope.include_task_acknowledgement
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_recovery_finalization",
                "recovery finalization requires selection, no dispatch and ACK",
            ));
        }
    }
    if let Request::AgentCheckpoint {
        recovery_delivery: Some(selection),
        recovery,
        dispatch_action_id,
        ..
    } = &envelope.request
    {
        if selection.validate().is_err()
            || recovery.is_some()
            || dispatch_action_id.is_some()
            || !envelope.include_task_acknowledgement
        {
            return Err(ErrorEnvelope::new(Some(envelope.request_id.clone()),"invalid_recovery_delivery","recovery delivery requires exact receipt, no dispatch or admission selection, and ACK"));
        }
    }
    if let Request::AgentObserve {
        recovery: Some(binding),
        native_tool,
        ..
    } = &envelope.request
    {
        if binding.validate().is_err()
            || native_tool.is_some()
            || !envelope.include_task_acknowledgement
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_recovery_observation",
                "invalid recovery observation binding",
            ));
        }
    }
    if let Request::AgentEffectAssessment {
        recovery: Some(binding),
        ..
    } = &envelope.request
    {
        if binding.validate().is_err() || !envelope.include_task_acknowledgement {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_recovery_effect_assessment",
                "recovery effect assessment requires binding and ACK",
            ));
        }
    }
    if let Request::AgentGetState {
        recovery: Some(binding),
        ..
    } = &envelope.request
    {
        if binding.validate().is_err() || !envelope.include_task_acknowledgement {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_recovery_assessment_context",
                "recovery context requires binding and ACK",
            ));
        }
    }
    if let Request::AgentCompletionAssessment {
        recovery: Some(binding),
        ..
    } = &envelope.request
    {
        if binding.validate().is_err() || !envelope.include_task_acknowledgement {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_recovery_goal_assessment",
                "recovery goal assessment requires binding and ACK",
            ));
        }
    }
    if let Request::AgentRecoveryAdmit { admission, .. } = &envelope.request {
        if admission.validate().is_err() || !envelope.include_task_acknowledgement {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_recovery_admission",
                "invalid operational recovery admission",
            ));
        }
    }
    if let Request::OperationalRecoveryDeliveryRelease { selection } = &envelope.request {
        if selection.validate().is_err() {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_recovery_delivery_release",
                "invalid completed recovery owner selection",
            ));
        }
    }
    if let Request::OperationalRecoveryAbandon { task_id, admission } = &envelope.request {
        if task_id.is_empty()
            || task_id.len() > 128
            || !task_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
            || admission.validate().is_err()
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_recovery_abandonment",
                "invalid recovery abandonment source",
            ));
        }
    }
    if let Request::OperationalRecoveryRelease { task_id, binding } = &envelope.request {
        if task_id.is_empty()
            || task_id.len() > 128
            || !task_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
            || binding.validate().is_err()
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_recovery_release",
                "invalid recovery owner release",
            ));
        }
    }
    if let Request::OperationalRecoveryInputs { selection } = &envelope.request {
        if selection.validate().is_err() {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_recovery_input_selection",
                "invalid recovery input source selection",
            ));
        }
    }
    if let Request::OperationalRecoveryList { profile_id } = &envelope.request {
        if (crate::operational_persistence::StorageScope::Normal {
            profile_id: profile_id.clone(),
        })
        .validate()
        .is_err()
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_recovery_profile",
                "invalid operational recovery profile",
            ));
        }
    }
    if let Request::OperationalRecoveryDiscard { selection } = &envelope.request {
        if selection.validate().is_err() {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_recovery_discard_selection",
                "invalid operational recovery discard selection",
            ));
        }
    }
    if let Request::OperationalStorageRelease { storage } = &envelope.request {
        if storage.validate().is_err() {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_storage_release",
                "invalid operational storage scope",
            ));
        }
    }
    if let Request::AgentCheckpoint {
        dispatch_action_id: Some(action_id),
        ..
    } = &envelope.request
    {
        if action_id.is_empty()
            || action_id.len() > 128
            || !action_id
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_checkpoint_dispatch",
                "invalid dispatch checkpoint action identity",
            ));
        }
    }
    if let Request::AgentCheckpoint { checkpoint, .. } = &envelope.request {
        if checkpoint.validate().is_err() {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_checkpoint_request",
                "checkpoint request is outside its bounded contract",
            ));
        }
    }
    if let Request::AgentReconcilePlanningRequest {
        planning_request_id,
        objective_revision,
        response_delivered,
        dispatched,
        ..
    } = &envelope.request
    {
        if planning_request_id.trim().is_empty()
            || planning_request_id.len() > MAX_REQUEST_ID_BYTES
            || planning_request_id.chars().any(char::is_control)
            || *objective_revision == 0
            || *response_delivered
            || *dispatched
        {
            return Err(ErrorEnvelope::new(Some(envelope.request_id.clone()), "invalid_undelivered_planning_witness",
                "reconciliation requires an identified request, current revision and host witness of no delivery or dispatch"));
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
    if let Request::AgentStart {
        window_id: Some(window),
        ..
    } = &envelope.request
    {
        if window.trim().is_empty() || window.len() > 128 || window.chars().any(char::is_control) {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_task_window",
                "native tool window identity is invalid",
            ));
        }
    }
    if let Request::AgentReviewBrowserTool {
        task_id,
        proposal,
        available_tools,
        scoped_tabs,
    } = &envelope.request
    {
        if proposal.validate().is_err()
            || task_id != &proposal.scope.task_id
            || available_tools.len() > 13
            || available_tools
                .iter()
                .enumerate()
                .any(|(index, tool)| available_tools[..index].contains(tool))
            || scoped_tabs.len() > 128
            || scoped_tabs.iter().enumerate().any(|(index, tab)| {
                tab.trim().is_empty()
                    || tab.len() > 128
                    || tab.chars().any(char::is_control)
                    || scoped_tabs[..index].contains(tab)
            })
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_native_tool_contract",
                "native tool proposal or host capability scope is invalid",
            ));
        }
    }
    if let Request::AgentNextAction {
        expectation_contract,
        ..
    } = &envelope.request
    {
        let supported =
            expectation_contract.as_deref() == Some(oyvyo_core::observable_expectation::CAPABILITY);
        if (expectation_contract.is_some() && (!TYPED_EFFECT_WIRE_READY || !supported))
            || (TYPED_EFFECT_WIRE_READY && !supported)
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "typed_expectation_contract_unavailable",
                "Typed expectation contract is unavailable or not negotiated",
            ));
        }
    }
    if let Request::AgentNextAction {
        task_id,
        native_tools: Some(context),
        ..
    } = &envelope.request
    {
        if context.validate().is_err() || &context.scope.task_id != task_id {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_native_tool_context",
                "native tool planning context is invalid",
            ));
        }
    }
    if let Request::AgentBeginNativeTool { task_id, dispatch } = &envelope.request {
        if dispatch.validate().is_err() || &dispatch.context.scope.task_id != task_id {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_native_tool_dispatch",
                "native tool dispatch context is invalid",
            ));
        }
    }
    if let Request::AgentAssessWindowClose {
        task_id,
        assessment,
    } = &envelope.request
    {
        if assessment.validate().is_err() || &assessment.before.task_id != task_id {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_terminal_assessment",
                "terminal assessment contract is invalid",
            ));
        }
    }
    if let Request::AgentRecordWindowClose { task_id, evidence } = &envelope.request {
        if evidence.validate().is_err() || &evidence.before.task_id != task_id {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_terminal_window_evidence",
                "terminal native evidence is invalid",
            ));
        }
    }
    if let Request::AgentTransitionTab { task_id, readback } = &envelope.request {
        if readback.validate().is_err()
            || &readback.before.task_id != task_id
            || !matches!(
                readback.state,
                oyvyo_core::native_tool_observation::NativeToolState::Tabs { .. }
                    | oyvyo_core::native_tool_observation::NativeToolState::TabCreation { .. }
                    | oyvyo_core::native_tool_observation::NativeToolState::TabCloseHandover { .. }
            )
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_tab_transition",
                "tab transition requires a valid native inventory",
            ));
        }
    }
    if let Request::AgentObserve {
        task_id,
        profile_id,
        tab_id,
        generation,
        native_tool: Some(native),
        ..
    } = &envelope.request
    {
        if native.validate().is_err()
            || &native.before.task_id != task_id
            || &native.before.profile_id != profile_id
            || *generation <= native.before.generation
            || (&native.before.tab_id != tab_id
                && !matches!(
                    native.state,
                    oyvyo_core::native_tool_observation::NativeToolState::Unavailable { .. }
                )
                && !match &native.state {
                    oyvyo_core::native_tool_observation::NativeToolState::Tabs {
                        tab_ids,
                        active_tab_id,
                    } => {
                        active_tab_id.as_ref() == Some(tab_id)
                            && tab_ids.contains(&native.before.tab_id)
                    }
                    oyvyo_core::native_tool_observation::NativeToolState::TabCreation {
                        tab_ids,
                        active_tab_id,
                        ..
                    } => active_tab_id == tab_id && tab_ids.contains(&native.before.tab_id),
                    oyvyo_core::native_tool_observation::NativeToolState::TabSelfClose {
                        active_tab_id,
                        ..
                    } => active_tab_id == tab_id,
                    _ => false,
                })
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_native_tool_observation",
                "native tool observation is invalid or outside its task scope",
            ));
        }
    }
    let task_id = match &envelope.request {
        Request::AgentStart { task_id, .. }
        | Request::AgentGetState { task_id, .. }
        | Request::AgentCheckpoint { task_id, .. }
        | Request::AgentRecoveryAdmit { task_id, .. }
        | Request::AgentReviewBrowserTool { task_id, .. }
        | Request::AgentAssessWindowClose { task_id, .. }
        | Request::AgentRecordWindowClose { task_id, .. }
        | Request::AgentTransitionTab { task_id, .. }
        | Request::AgentBeginNativeTool { task_id, .. }
        | Request::AgentSetStrategy { task_id, .. }
        | Request::AgentUpdateObjective { task_id, .. }
        | Request::AgentPause { task_id, .. }
        | Request::AgentIntervention { task_id, .. }
        | Request::AgentRequestHelp { task_id, .. }
        | Request::AgentResume { task_id, .. }
        | Request::AgentObserve { task_id, .. }
        | Request::AgentNextAction { task_id, .. }
        | Request::AgentReconcilePlanningRequest { task_id, .. }
        | Request::AgentActionResult { task_id, .. }
        | Request::AgentEffectAssessment { task_id, .. }
        | Request::AgentCompletionAssessment { task_id, .. }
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
    if let Request::AgentStart {
        completion_delivery: true,
        storage_scope,
        window_id,
        route_override,
        ..
    } = &envelope.request
    {
        if !matches!(
            storage_scope,
            Some(crate::operational_persistence::StorageScope::Normal { .. })
        ) || window_id.is_none()
            || !matches!(
                route_override.as_deref(),
                Some("direct_local_action" | "complex_cloud_escalation")
            )
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_completion_delivery",
                "completion delivery requires normal storage and a window",
            ));
        }
    }
    if let Request::AgentStart {
        storage_scope: Some(scope),
        profile_id,
        ..
    } = &envelope.request
    {
        if scope.validate().is_err() || scope.profile_id() != profile_id {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_task_storage",
                "task storage must match its profile",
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
        }
        | Request::AgentReconcilePlanningRequest {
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
        if *max_steps == 0 || *max_steps > 1000 {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_max_steps",
                "max_steps must be in 1..=1000",
            ));
        }
    }
    if let Request::AgentObserve {
        page_text,
        content: Some(content),
        ..
    } = &envelope.request
    {
        if let Request::AgentObserve { nodes, .. } = &envelope.request {
            if let Some(window) = &content.window {
                if let Err(message) = window.validate(Some(nodes.len())) {
                    return Err(ErrorEnvelope::new(
                        Some(envelope.request_id.clone()),
                        "invalid_observation_window",
                        message,
                    ));
                }
            }
        }
        if let Err(message) = content.validate(page_text) {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_page_content",
                message,
            ));
        }
    }
    if let Request::AgentObserve { nodes, content, .. } = &envelope.request {
        if let Err(message) = crate::target_identity::validate_nodes(
            nodes,
            content.as_ref().and_then(|content| content.window.as_ref()),
        ) {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_target_identity",
                message,
            ));
        }
    }
    if let Request::AgentNextAction {
        action_planner,
        recovery_image: Some(image),
        ..
    } = &envelope.request
    {
        let hex = |value: &str| value.len() == 64 && value.bytes().all(|b| b.is_ascii_hexdigit());
        let id = |value: &str| {
            !value.trim().is_empty()
                && value.len() <= MAX_REQUEST_ID_BYTES
                && !value.chars().any(char::is_control)
        };
        if action_planner.is_none()
            || !id(&image.profile_id)
            || !id(&image.tab_id)
            || image.objective_revision == 0
            || image.generation == 0
            || !hex(&image.image_sha256)
            || !hex(&image.observation_fingerprint)
            || !hex(&image.capability_proof_id)
            || image.image_exposure.profile_id != image.profile_id
            || !id(&image.image_exposure.revision)
            || !image.image_exposure.allow_remote_screenshots
            || image.image_base64.len() < 44
            || image.image_base64.len() > MAX_PROVIDER_VISION_IMAGE_BYTES.div_ceil(3) * 4
            || !image
                .image_base64
                .bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
        {
            return Err(ErrorEnvelope::new(Some(envelope.request_id.clone()), "invalid_recovery_image", "recovery image requires bounded current scope, consent, capability and frame identities"));
        }
        if let Some(previous) = &image.previous {
            if !id(&previous.action_id)
                || previous.generation == 0
                || previous.generation >= image.generation
                || !hex(&previous.observation_fingerprint)
                || !hex(&previous.image_sha256)
                || previous.image_base64.len() < 44
                || previous.image_base64.len() > MAX_PROVIDER_VISION_IMAGE_BYTES.div_ceil(3) * 4
                || !previous
                    .image_base64
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'+' | b'/' | b'='))
                || image
                    .image_base64
                    .len()
                    .saturating_add(previous.image_base64.len())
                    .saturating_add(256 * 1024)
                    > MAX_PROVIDER_VISION_PAYLOAD_BYTES
            {
                return Err(ErrorEnvelope::new(Some(envelope.request_id.clone()),"invalid_recovery_image","previous recovery frame requires bounded identity, ordering and combined payload"));
            }
        }
    }
    if let Request::AgentStart {
        verification_limits,
        ..
    } = &envelope.request
    {
        if let Err(message) = verification_limits.validate() {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_verification_limits",
                message,
            ));
        }
    }
    if let Request::AgentNextAction {
        action_planner: Some(planner),
        ..
    } = &envelope.request
    {
        let provider_supported = matches!(
            planner.provider.as_str(),
            "ollama" | "anthropic" | "gemini" | "openai"
        );
        let endpoint_valid = planner.endpoint.as_ref().map_or(true, |value| {
            value.len() <= 2048
                && (value.starts_with("http://") || value.starts_with("https://"))
                && !value.chars().any(char::is_control)
        });
        if !provider_supported
            || !endpoint_valid
            || planner.model.trim().is_empty()
            || planner.model.len() > 256
            || planner.recovery_model.as_ref().is_some_and(|model| {
                model.trim().is_empty() || model.len() > 256 || model.chars().any(char::is_control)
            })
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
                            "native_tool",
                        ]
                        .contains(&kind.as_str())
                            && !kind.strip_prefix("native_tool:").is_some_and(|tool| {
                                serde_json::from_value::<oyvyo_core::browser_tools::BrowserToolId>(
                                    serde_json::json!(tool),
                                )
                                .is_ok()
                            })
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
    if let Request::AgentSetStrategy {
        strategy,
        conversation_references,
        attachment_fields,
        opening_source_url,
        initial_search_url,
        reading_source_urls,
        navigation_requested,
        ..
    } = &envelope.request
    {
        if attachment_fields.as_ref().is_some_and(|f| f.is_empty() || f.len()>32 || f.iter().any(|field| !field.valid())) {
            return Err(ErrorEnvelope::new(Some(envelope.request_id.clone()), "invalid_attachment_fields", "invalid attachment field references"));
        }
        if let Some(search) = initial_search_url {
            if opening_source_url.is_some()
                || *navigation_requested != Some(true)
                || search.len() > 8192
                || !reqwest::Url::parse(search).is_ok_and(|url| {
                    url.scheme() == "https"
                        && url.has_host()
                        && url.username().is_empty()
                        && url.password().is_none()
                })
            {
                return Err(ErrorEnvelope::new(
                    Some(envelope.request_id.clone()),
                    "invalid_initial_search",
                    "expected one HTTPS search destination for a requested navigation",
                ));
            }
        }
        if let Some(urls) = reading_source_urls {
            if urls.len() > 32
                || urls.iter().any(|value| {
                    value.len() > 8192
                        || !reqwest::Url::parse(value).is_ok_and(|url| {
                            matches!(url.scheme(), "http" | "https")
                                && url.has_host()
                                && url.username().is_empty()
                                && url.password().is_none()
                        })
                })
            {
                return Err(ErrorEnvelope::new(
                    Some(envelope.request_id.clone()),
                    "invalid_conversation_source",
                    "invalid source reading catalog",
                ));
            }
        }
        if let Some(source) = opening_source_url {
            let listed = conversation_references
                .as_ref()
                .and_then(|text| serde_json::from_str::<Vec<String>>(text).ok())
                .is_some_and(|items| items.contains(source))
                || reading_source_urls
                    .as_ref()
                    .is_some_and(|urls| urls.contains(source));
            let valid_url = reqwest::Url::parse(source).is_ok_and(|url| {
                matches!(url.scheme(), "http" | "https")
                    && url.has_host()
                    && url.username().is_empty()
                    && url.password().is_none()
            });
            if !listed || *navigation_requested != Some(true) || !valid_url {
                return Err(ErrorEnvelope::new(
                    Some(envelope.request_id.clone()),
                    "invalid_conversation_source",
                    "initial source must be a referenced web document selected for navigation",
                ));
            }
        }
        if let Some(references) = conversation_references {
            if references.len() > 1400
                || serde_json::from_str::<Vec<String>>(references).map_or(true, |items| {
                    items.is_empty()
                        || items.len() > 4
                        || items.iter().any(|item| item.trim().is_empty())
                })
            {
                return Err(ErrorEnvelope::new(
                    Some(envelope.request_id.clone()),
                    "invalid_conversation_references",
                    "conversation references must contain up to four bounded excerpts",
                ));
            }
        }
        if strategy.trim().is_empty() || strategy.len() > 24 * 1024 {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_strategy",
                "strategy must contain 1..=24576 UTF-8 bytes",
            ));
        }
    }
    if let Request::AgentSetStrategy {
        recovery_failure: Some(report),
        ..
    } = &envelope.request
    {
        if report.dispatched
            || match report.kind {
                oyvyo_core::types::ReportedRecoveryFailureKind::GoalAssessmentUnavailable => {
                    report.action_id.is_some()
                }
                _ => report
                    .action_id
                    .as_ref()
                    .is_none_or(|id| id.trim().is_empty() || id.len() > MAX_REQUEST_ID_BYTES),
            }
            || report.objective_revision == 0
            || report.generation == 0
            || report.observation_fingerprint.len() != 64
            || !report
                .observation_fingerprint
                .bytes()
                .all(|byte| byte.is_ascii_hexdigit())
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_recovery_failure",
                "recovery report must reference a bounded undispatched current proposal",
            ));
        }
    }
    if let Request::AgentUpdateObjective { objective, .. } = &envelope.request {
        if objective.trim().is_empty() || objective.len() > 16 * 1024 {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_objective",
                "objective must contain 1..=16384 UTF-8 bytes",
            ));
        }
    }
    if let Request::AgentResume {
        task_id,
        profile_id,
        tab_id,
        additional_steps,
        terminal,
        ..
    } = &envelope.request
    {
        let valid_scope_id = |value: &str| {
            !value.is_empty()
                && value.len() <= MAX_REQUEST_ID_BYTES
                && value
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
        };
        if !valid_scope_id(profile_id)
            || !valid_scope_id(tab_id)
            || if let Some(binding) = terminal {
                *additional_steps != 0
                    || binding.validate().is_err()
                    || binding.before.task_id != *task_id
                    || binding.target.profile_id != *profile_id
                    || binding.target.tab_id != *tab_id
            } else {
                *additional_steps == 0 || *additional_steps > 1_000
            }
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_resume_scope_or_budget",
                "resume requires valid scope and 1..=1000 additional steps, or an exact terminal binding with zero additional steps",
            ));
        }
    }
    match &envelope.request {
        Request::AgentPause { reason, .. }
        | Request::AgentRequestHelp {
            message: reason, ..
        } if reason.trim().is_empty() || reason.len() > 4 * 1024 => {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_task_guidance",
                "task pause or help message must contain 1..=4096 bytes",
            ));
        }
        Request::AgentIntervention { source, effect, .. }
            if !matches!(source.as_str(), "human" | "unknown")
                || !matches!(effect.as_str(), "changed" | "unchanged") =>
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_intervention_source",
                "intervention source or observed effect is invalid",
            ));
        }
        _ => {}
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
        let invalid_context = nodes
            .iter()
            .filter_map(|node| node.interaction_context.as_ref())
            .any(|context| {
                context.control_type.len() > 64
                    || context.form_fields.len() > 24
                    || context.form_fields.iter().any(|field| field.len() > 640)
                    || context
                        .form_name
                        .as_ref()
                        .is_some_and(|name| name.len() > 2048)
                    || context
                        .form_method
                        .as_ref()
                        .is_some_and(|method| method.len() > 16)
                    || context
                        .form_role
                        .as_ref()
                        .is_some_and(|role| role.len() > 64)
                    || [
                        &context.document_origin,
                        &context.form_action,
                        &context.destination,
                    ]
                    .iter()
                    .any(|destination| destination.as_ref().is_some_and(|url| url.len() > 8 * 1024))
            });
        if url.is_empty()
            || invalid_context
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
    if let Request::AgentEffectAssessment { assessment, .. } = &envelope.request {
        if serde_json::to_vec(assessment).map_or(usize::MAX, |bytes| bytes.len()) > 16 * 1024 {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_effect_assessment",
                "effect assessment exceeds its payload limit",
            ));
        }
    }
    if let Request::AgentCompletionAssessment { assessment, .. } = &envelope.request {
        if serde_json::to_vec(assessment).map_or(usize::MAX, |bytes| bytes.len()) > 16 * 1024 {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_completion_assessment",
                "completion assessment exceeds its payload limit",
            ));
        }
    }
    if let Request::AgentPermissionResolve { approved, outcome: Some(outcome), .. } = &envelope.request {
        if *approved != (*outcome == ConsentOutcome::Approved) {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_consent_outcome",
                "permission decision and consent outcome disagree",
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
        let provider_supported = matches!(
            provider.as_str(),
            "ollama" | "anthropic" | "gemini" | "openai"
        );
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
    if let Request::ProviderVisionAssessment {
        bind_before_frame,
        capability_proof_id,
        image_exposure,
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
        visual_capture_id,
        visual_request_stage,
        prompt,
        image_base64,
        before_image_base64,
        schema,
        timeout_ms,
    } = &envelope.request
    {
        if *bind_before_frame && before_image_base64.is_none() {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "before_frame_requires_pair",
                "before frame binding requires paired effect images",
            ));
        }
        if capability_proof_id.as_ref().is_some_and(|proof| {
            proof.len() != 64 || !proof.bytes().all(|byte| byte.is_ascii_hexdigit())
        }) {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_capability_proof",
                "invalid visual capability proof identity",
            ));
        }
        if let Some(policy) = image_exposure {
            if policy.revision.is_empty()
                || policy.revision.len() > 128
                || policy.profile_id.is_empty()
                || policy.profile_id.len() > MAX_REQUEST_ID_BYTES
                || profile_id.as_deref() != Some(policy.profile_id.as_str())
            {
                return Err(ErrorEnvelope::new(
                    Some(envelope.request_id.clone()),
                    "invalid_image_exposure",
                    "image consent must match the requesting profile",
                ));
            }
        }
        let endpoint_valid = endpoint.as_ref().map_or(true, |value| {
            value.len() <= 2048
                && (value.starts_with("http://") || value.starts_with("https://"))
                && !value.chars().any(char::is_control)
        });
        let image_chars_valid = image_base64
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'/' | b'='));
        let before_image_valid = before_image_base64.as_ref().map_or(true, |image| {
            image.len() >= 4
                && image.len() <= MAX_PROVIDER_VISION_IMAGE_BYTES.div_ceil(3) * 4
                && image
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'+' | b'/' | b'='))
        });
        let valid_scope_id = |value: &str| {
            !value.is_empty()
                && value.len() <= MAX_REQUEST_ID_BYTES
                && value
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
        };
        let valid_before_provenance =
            match (before_image_base64, before_generation, before_fingerprint) {
                (Some(_), Some(value), Some(fingerprint)) => {
                    *value > 0
                        && fingerprint.len() == 64
                        && fingerprint.bytes().all(|byte| byte.is_ascii_hexdigit())
                }
                (None, None, None) => true,
                _ => false,
            };
        let valid_visual_capture_id = visual_capture_id.as_ref().map_or(true, |value| {
            value.len() == 36
                && value.bytes().enumerate().all(|(index, byte)| {
                    if [8, 13, 18, 23].contains(&index) {
                        byte == b'-'
                    } else if index == 14 {
                        byte == b'4'
                    } else if index == 19 {
                        matches!(byte, b'8' | b'9' | b'a' | b'b')
                    } else {
                        byte.is_ascii_hexdigit()
                    }
                })
        });
        let valid_visual_request_stage = visual_request_stage.as_ref().map_or(true, |value| {
            matches!(
                value.as_str(),
                "primary_assessment"
                    | "independent_visual_reading"
                    | "independent_completion_review"
            )
        });
        let schema_bytes = schema.as_ref().map_or(0, |value| {
            serde_json::to_vec(value).map_or(usize::MAX, |bytes| bytes.len())
        });
        let request_bytes = serde_json::to_vec(&(
            provider,
            endpoint,
            model,
            task_id,
            profile_id,
            tab_id,
            objective_revision,
            action_id,
            generation,
            (
                before_generation,
                before_fingerprint,
                visual_capture_id,
                visual_request_stage,
            ),
            prompt,
            image_base64,
            before_image_base64,
            schema,
            timeout_ms,
        ))
        .map_or(usize::MAX, |bytes| bytes.len());
        if !matches!(
            provider.as_str(),
            "ollama" | "anthropic" | "gemini" | "openai"
        ) || !endpoint_valid
            || model.trim().is_empty()
            || model.len() > 256
            || task_id.is_empty()
            || task_id.len() > MAX_REQUEST_ID_BYTES
            || !task_id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
            || profile_id
                .as_ref()
                .is_some_and(|value| !valid_scope_id(value))
            || tab_id.as_ref().is_some_and(|value| !valid_scope_id(value))
            || profile_id.is_some() != tab_id.is_some()
            || *objective_revision == 0
            || action_id.is_empty()
            || action_id.len() > MAX_REQUEST_ID_BYTES
            || *generation == 0
            || prompt.trim().is_empty()
            || prompt.len() > 64 * 1024
            || image_base64.len() < 4
            || image_base64.len() > MAX_PROVIDER_VISION_IMAGE_BYTES.div_ceil(3) * 4
            || !image_chars_valid
            || !before_image_valid
            || !valid_before_provenance
            || !valid_visual_capture_id
            || !valid_visual_request_stage
            || schema_bytes > 16 * 1024
            || !(1_000..=90_000).contains(timeout_ms)
            || request_bytes > MAX_PROVIDER_VISION_PAYLOAD_BYTES
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_provider_vision_request",
                "vision assessment requires bounded task provenance, optional before and after base64 images, schema and timeout",
            ));
        }
    }
    if let Request::AttachmentRead { destination, proof_id, question, part, grant } = &envelope.request {
        if destination.validate().is_err() || proof_id.len() != 64 || !proof_id.bytes().all(|b| b.is_ascii_hexdigit()) ||
            part.mode().and_then(|mode| grant.check(destination, mode, question, part)).is_err() || question.trim().is_empty() || question.len() > 8192 {
            return Err(ErrorEnvelope::new(Some(envelope.request_id.clone()), "invalid_attachment_read", "Invalid attachment input"));
        }
    }
    if let Request::AttachmentProbe { destination, timeout_ms, .. } = &envelope.request {
        if destination.validate().is_err() || !(1000..=90_000).contains(timeout_ms) {
            return Err(ErrorEnvelope::new(Some(envelope.request_id.clone()), "invalid_attachment_probe", "Invalid attachment probe"));
        }
    }
    if let Request::ProviderModelCapabilities {
        provider,
        endpoint,
        model,
        profile_id,
        image_exposure,
        timeout_ms,
    } = &envelope.request
    {
        let valid_profile = !profile_id.trim().is_empty()
            && profile_id.len() <= MAX_REQUEST_ID_BYTES
            && !profile_id.chars().any(char::is_control);
        let valid_provider = if provider == "embedded" {
            endpoint.is_none() && ["qwen2.5-0.5b", "showui-2b", "laya"].contains(&model.as_str())
        } else {
            crate::provider_egress::classify_destination(provider, endpoint.as_deref()).is_ok()
        };
        if !valid_profile
            || !valid_provider
            || model.trim().is_empty()
            || model.len() > 256
            || model.chars().any(char::is_control)
            || !(1000..=90_000).contains(timeout_ms)
            || image_exposure.as_ref().is_some_and(|policy| {
                policy.profile_id != *profile_id
                    || policy.revision.is_empty()
                    || policy.revision.len() > 128
            })
        {
            return Err(ErrorEnvelope::new(
                Some(envelope.request_id.clone()),
                "invalid_model_capability_request",
                "capability request scope or bounds are invalid",
            ));
        }
    }
    if let Request::ProviderListModels { provider, endpoint } = &envelope.request {
        let endpoint_valid = endpoint.as_ref().map_or(true, |value| {
            value.len() <= 2048
                && (value.starts_with("http://") || value.starts_with("https://"))
                && !value.chars().any(char::is_control)
        });
        if !matches!(
            provider.as_str(),
            "ollama" | "anthropic" | "gemini" | "openai"
        ) || !endpoint_valid
        {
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
    fn consent_outcomes_only_authorize_explicit_approval() {
        for outcome in ["approved", "declined", "expired", "unavailable", "invalidated", "cancelled"] {
            for approved in [true, false] {
                let row = serde_json::json!({"protocol_version": 2, "request_id":"consent", "type":"agent_permission_resolve",
                    "payload":{"task_id":"task","generation":1,"action_id":"action","approved":approved,"outcome":outcome}});
                let request: RequestEnvelope = serde_json::from_value(row).unwrap();
                assert_eq!(validate_request(&request).is_ok(), approved == (outcome == "approved"));
            }
        }
    }

    #[test]
    fn malformed_request_id_requires_complete_unambiguous_bounded_json() {
        for (raw, expected) in [
            (
                r#"{"request_id":"ok","payload":{"secret":"hidden"}}"#,
                Some("ok"),
            ),
            (r#"{"request_id":"first","request_id":"second"}"#, None),
            (r#"{"request_id":null}"#, None),
            (r#"{"request_id":""}"#, None),
            (r#"{"request_id":"partial""#, None),
            (r#"["not-an-object"]"#, None),
        ] {
            assert_eq!(malformed_request_id(raw.as_bytes()).as_deref(), expected);
        }
        let oversized =
            serde_json::json!({"request_id":"a".repeat(MAX_REQUEST_ID_BYTES+1)}).to_string();
        assert!(malformed_request_id(oversized.as_bytes()).is_none());
    }

    #[test]
    fn typed_effect_wire_request_is_rejected_until_capability_is_ready() {
        let base = serde_json::json!({"protocol_version":2,"request_id":"typed-wire-test","type":"agent_next_action","payload":{"task_id":"task"}});
        let legacy: RequestEnvelope = serde_json::from_value(base.clone()).unwrap();
        assert!(validate_request(&legacy).is_ok());
        for marker in [
            oyvyo_core::observable_expectation::CAPABILITY,
            "invented-capability",
            "",
        ] {
            let mut row = base.clone();
            row["payload"]["expectation_contract"] = serde_json::json!(marker);
            let request: RequestEnvelope = serde_json::from_value(row).unwrap();
            assert_eq!(
                validate_request(&request).unwrap_err().error.code,
                "typed_expectation_contract_unavailable"
            );
        }
        let mut row = base;
        row["payload"]["expectation_contract"] = serde_json::json!({"forged":true});
        assert!(serde_json::from_value::<RequestEnvelope>(row).is_err());
    }

    #[test]
    fn page_file_observation_rejects_unbounded_or_private_metadata_and_wrong_context() {
        let vectors: serde_json::Value = serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/native_tool_observation.v1.json"
        ))
        .unwrap();
        let packet = vectors["valid"]
            .as_array()
            .unwrap()
            .iter()
            .find(|v| {
                v["packet"]["state"]["kind"] == "page_file"
                    && v["packet"]["state"]["format"] == "html_complete"
            })
            .unwrap()["packet"]
            .clone();
        let request = serde_json::json!({"protocol_version":2,"request_id":"page-file-observe","type":"agent_observe","payload":{"task_id":packet["before"]["task_id"],"profile_id":packet["before"]["profile_id"],"tab_id":packet["before"]["tab_id"],"generation":2,"url":"https://example.test/","title":"Public","page_text":"Public","fields":[],"nodes":[],"native_tool":packet}});
        assert!(validate_request(&serde_json::from_value(request.clone()).unwrap()).is_ok());
        for mutation in 0..8 {
            let mut bad = request.clone();
            match mutation {
                0 => {
                    bad["payload"]["native_tool"]["state"]["file_path"] =
                        serde_json::json!("/private/selected.html")
                }
                1 => {
                    bad["payload"]["native_tool"]["state"]["asset_files"] =
                        serde_json::json!(4_294_967_296u64)
                }
                2 => {
                    bad["payload"]["native_tool"]["state"]["document_bytes"] = serde_json::json!(0)
                }
                3 => bad["payload"]["native_tool"]["state"]["format"] = serde_json::json!("pdf"),
                4 => {
                    bad["payload"]["native_tool"]["state"]["bundle_sha256"] =
                        serde_json::json!("wrong")
                }
                5 => bad["payload"]["profile_id"] = serde_json::json!("foreign"),
                6 => bad["payload"]["tab_id"] = serde_json::json!("foreign"),
                _ => bad["payload"]["generation"] = serde_json::json!(1),
            }
            assert!(serde_json::from_value(bad)
                .map(|r| validate_request(&r).is_err())
                .unwrap_or(true));
        }
    }

    #[test]
    fn pdf_observation_rejects_private_metadata_and_wrong_scope_before_execution() {
        let vectors: serde_json::Value = serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/native_tool_observation.v1.json"
        ))
        .unwrap();
        let packet = vectors["valid"]
            .as_array()
            .unwrap()
            .iter()
            .find(|v| v["packet"]["state"]["kind"] == "pdf_file")
            .unwrap()["packet"]
            .clone();
        let request = serde_json::json!({"protocol_version":2,"request_id":"pdf-observe","type":"agent_observe","payload":{"task_id":packet["before"]["task_id"],"profile_id":packet["before"]["profile_id"],"tab_id":packet["before"]["tab_id"],"generation":2,"url":"https://example.test/","title":"Public","page_text":"Public","fields":[],"nodes":[],"native_tool":packet}});
        assert!(validate_request(&serde_json::from_value(request.clone()).unwrap()).is_ok());
        for mutation in 0..4 {
            let mut bad = request.clone();
            match mutation {
                0 => {
                    bad["payload"]["native_tool"]["state"]["file_path"] =
                        serde_json::json!("/private/selected.pdf")
                }
                1 => bad["payload"]["native_tool"]["state"]["bytes"] = serde_json::json!(0),
                2 => bad["payload"]["profile_id"] = serde_json::json!("foreign"),
                _ => bad["payload"]["generation"] = serde_json::json!(1),
            }
            assert!(serde_json::from_value(bad)
                .map(|r| validate_request(&r).is_err())
                .unwrap_or(true));
        }
    }

    #[test]
    fn creation_transition_and_destination_observation_preserve_closed_inventory_scope() {
        let vectors: serde_json::Value = serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/native_tool_observation.v1.json"
        ))
        .unwrap();
        let packet = vectors["valid"]
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["packet"]["state"]["kind"] == "tab_creation")
            .unwrap()["packet"]
            .clone();
        let task = packet["before"]["task_id"].clone();
        let profile = packet["before"]["profile_id"].clone();
        let target = packet["state"]["created_tab_id"].clone();
        let transition = serde_json::json!({"protocol_version":2,"request_id":"create-transition","type":"agent_transition_tab","payload":{"task_id":task,"readback":packet}});
        assert!(validate_request(&serde_json::from_value(transition.clone()).unwrap()).is_ok());
        let observed = serde_json::json!({"protocol_version":2,"request_id":"create-observe","type":"agent_observe","payload":{"task_id":task,"profile_id":profile,"tab_id":target,
            "generation":packet["before"]["generation"].as_u64().unwrap()+1,"url":"https://example.test/new","title":"Public","page_text":"Public","fields":[],"nodes":[],"native_tool":packet}});
        assert!(validate_request(&serde_json::from_value(observed.clone()).unwrap()).is_ok());
        for mutation in 0..4 {
            let mut bad = transition.clone();
            match mutation {
                0 => bad["payload"]["task_id"] = serde_json::json!("foreign"),
                1 => {
                    bad["payload"]["readback"]["state"]["created_tab_id"] =
                        packet["before"]["tab_id"].clone()
                }
                2 => {
                    bad["payload"]["readback"]["state"]["previous_tab_ids"] = serde_json::json!([])
                }
                _ => {
                    bad["payload"]["readback"]["state"]["active_tab_id"] =
                        packet["before"]["tab_id"].clone()
                }
            }
            assert!(validate_request(&serde_json::from_value(bad).unwrap()).is_err());
        }
        let mut bad = observed;
        bad["payload"]["tab_id"] = serde_json::json!("foreign");
        assert!(validate_request(&serde_json::from_value(bad).unwrap()).is_err());
    }

    #[test]
    fn self_close_wire_distinguishes_handover_from_post_close_observation() {
        let vectors: serde_json::Value = serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/native_tool_observation.v1.json"
        ))
        .unwrap();
        let packet = vectors["valid"]
            .as_array()
            .unwrap()
            .iter()
            .find(|row| row["packet"]["state"]["kind"] == "tab_close_handover")
            .unwrap()["packet"]
            .clone();
        let task = packet["before"]["task_id"].clone();
        let profile = packet["before"]["profile_id"].clone();
        let target = packet["state"]["active_tab_id"].clone();
        let transition = serde_json::json!({"protocol_version":2,"request_id":"close-handover","type":"agent_transition_tab","payload":{"task_id":task,"readback":packet}});
        assert!(validate_request(&serde_json::from_value(transition.clone()).unwrap()).is_ok());
        let mut after = packet.clone();
        after["state"]["kind"] = serde_json::json!("tab_self_close");
        after["state"]["tab_ids"] = serde_json::json!([target]);
        let mut wrong_transition = transition.clone();
        wrong_transition["payload"]["readback"] = after.clone();
        assert!(validate_request(&serde_json::from_value(wrong_transition).unwrap()).is_err());
        let observed = serde_json::json!({"protocol_version":2,"request_id":"close-observed","type":"agent_observe","payload":{"task_id":task,"profile_id":profile,"tab_id":target,
            "generation":packet["before"]["generation"].as_u64().unwrap()+1,"url":"https://example.test/survivor","title":"Current","page_text":"Current","fields":[],"nodes":[],"native_tool":after}});
        assert!(validate_request(&serde_json::from_value(observed.clone()).unwrap()).is_ok());
        let mut wrong_observation = observed.clone();
        wrong_observation["payload"]["native_tool"] = packet;
        assert!(validate_request(&serde_json::from_value(wrong_observation).unwrap()).is_err());
        for field in ["task_id", "profile_id", "tab_id"] {
            let mut bad = observed.clone();
            bad["payload"][field] = serde_json::json!("foreign");
            assert!(validate_request(&serde_json::from_value(bad).unwrap()).is_err());
        }
    }

    #[test]
    fn native_tool_request_closes_authority_fields_and_bounds_host_assertions() {
        let value = serde_json::json!({ "protocol_version": 2, "request_id": "native-review", "type": "agent_review_browser_tool",
            "payload": { "task_id": "native", "proposal": { "schema_version": 1,
                "scope": { "task_id": "native", "profile_id": "profile", "tab_id": "tab", "window_id": "window",
                    "objective_revision": 1, "generation": 1, "observation_fingerprint": "a".repeat(64) },
                "command": { "tool": "copy_url" } }, "available_tools": ["copy_url"], "scoped_tabs": ["tab"] } });
        let request: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
        assert!(validate_request(&request).is_ok());
        for extra in ["approved", "sender_id", "execution_authorized"] {
            let mut changed = value.clone();
            changed["payload"][extra] = serde_json::json!(true);
            assert!(serde_json::from_value::<RequestEnvelope>(changed).is_err());
        }
        for (field, replacement) in [
            (
                "available_tools",
                serde_json::json!(["copy_url", "copy_url"]),
            ),
            ("scoped_tabs", serde_json::json!(["tab", "tab"])),
            ("scoped_tabs", serde_json::json!(["\u{0085}"])),
            ("task_id", serde_json::json!("foreign")),
        ] {
            let mut changed = value.clone();
            changed["payload"][field] = replacement;
            let request: RequestEnvelope = serde_json::from_value(changed).unwrap();
            assert!(validate_request(&request).is_err());
        }
        let mut changed = value;
        changed["payload"]["proposal"]["command"]["filePath"] =
            serde_json::json!("/tmp/unauthorized");
        assert!(serde_json::from_value::<RequestEnvelope>(changed).is_err());
    }

    #[test]
    fn referenced_departure_requires_an_observed_address_and_navigation_intent() {
        let url = "https://example.org/doc?id=8";
        let valid = serde_json::json!({"protocol_version":2,"request_id":"reference","type":"agent_set_strategy",
            "payload":{"task_id":"task","strategy":"Visit the earlier document","opening_source_url":url,
                "navigation_requested":true,"conversation_references":serde_json::to_string(&[url]).unwrap()}});
        assert!(validate_request(&serde_json::from_value(valid.clone()).unwrap()).is_ok());
        for (key, value) in [
            ("navigation_requested", serde_json::json!(false)),
            (
                "opening_source_url",
                serde_json::json!("https://example.org/doc?id=9"),
            ),
            ("conversation_references", serde_json::json!(null)),
        ] {
            let mut input = valid.clone();
            input["payload"][key] = value;
            assert!(validate_request(&serde_json::from_value(input).unwrap()).is_err());
        }
    }

    #[test]
    fn initial_search_requires_web_navigation_and_one_secure_destination() {
        let url = "https://catalog.example/lookup?term=aurora";
        let valid = serde_json::json!({"protocol_version":2,"request_id":"initial-search","type":"agent_set_strategy",
            "payload":{"task_id":"task","strategy":"Research in the catalog","initial_search_url":url,"navigation_requested":true}});
        assert!(validate_request(&serde_json::from_value(valid.clone()).unwrap()).is_ok());
        for (key, value) in [
            ("navigation_requested", serde_json::json!(false)),
            ("initial_search_url", serde_json::json!("file:///tmp/test")),
            ("opening_source_url", serde_json::json!(url)),
        ] {
            let mut invalid = valid.clone();
            invalid["payload"][key] = value;
            assert!(validate_request(&serde_json::from_value(invalid).unwrap()).is_err());
        }
    }

    #[test]
    fn reading_destinations_are_independent_from_transcript_excerpts() {
        let first = "https://example.org/item?v=1";
        let second = "https://example.org/item?v=2";
        let valid = serde_json::json!({"protocol_version":2,"request_id":"readings","type":"agent_set_strategy",
            "payload":{"task_id":"task","strategy":"Inspect selected sources","opening_source_url":second,
                "navigation_requested":true,"reading_source_urls":[first,second]}});
        assert!(validate_request(&serde_json::from_value(valid.clone()).unwrap()).is_ok());
        for urls in [
            serde_json::json!([first]),
            serde_json::json!([second, "file:///doc"]),
            serde_json::json!([second, "https://user:pass@example.org/"]),
        ] {
            let mut invalid = valid.clone();
            invalid["payload"]["reading_source_urls"] = urls;
            assert!(validate_request(&serde_json::from_value(invalid).unwrap()).is_err());
        }
    }

    #[test]
    fn planning_reconciliation_requires_scope_and_host_nondelivery_witness() {
        let valid = serde_json::json!({"protocol_version":2,"request_id":"reconcile","type":"agent_reconcile_planning_request",
            "payload":{"task_id":"task","profile_id":"profile","tab_id":"tab","objective_revision":1,"planning_request_id":"plan-request","response_delivered":false,"dispatched":false}});
        assert!(validate_request(&serde_json::from_value(valid.clone()).unwrap()).is_ok());
        for (field, value) in [
            ("response_delivered", serde_json::json!(true)),
            ("dispatched", serde_json::json!(true)),
            ("objective_revision", serde_json::json!(0)),
            ("planning_request_id", serde_json::json!(" ")),
            ("planning_request_id", serde_json::json!("x".repeat(129))),
            ("profile_id", serde_json::json!("")),
            ("tab_id", serde_json::json!("bad\n")),
        ] {
            let mut invalid = valid.clone();
            invalid["payload"][field] = value;
            assert!(
                validate_request(&serde_json::from_value(invalid).unwrap()).is_err(),
                "{field}"
            );
        }
        let mut forged = valid;
        forged["payload"]["permission"] = serde_json::json!("allow");
        assert!(serde_json::from_value::<RequestEnvelope>(forged).is_err());
    }

    #[test]
    fn predispatch_recovery_reports_are_typed_bounded_and_correlated() {
        for kind in [
            "completion_unavailable",
            "grounding_unavailable",
            "incompatible_target",
            "goal_assessment_unavailable",
            "target_deferred",
        ] {
            let report = serde_json::json!({"kind":kind,"dispatched":false,"action_id":if kind == "goal_assessment_unavailable" { serde_json::Value::Null } else { serde_json::json!("proposal") },
                "objective_revision":1,"generation":7,"observation_fingerprint":"a".repeat(64)});
            let envelope = serde_json::json!({"protocol_version":2,"request_id":"preflight","type":"agent_set_strategy",
                "payload":{"task_id":"task","strategy":"Investigate current evidence","recovery_failure":report}});
            let parsed: RequestEnvelope = serde_json::from_value(envelope.clone()).unwrap();
            assert!(validate_request(&parsed).is_ok());
            let reference = task_acknowledgement_reference(&parsed.request).unwrap();
            assert_eq!(
                reference.action_id.as_deref(),
                (kind != "goal_assessment_unavailable").then_some("proposal")
            );
            assert_eq!(
                reference.action_generation,
                (kind != "goal_assessment_unavailable").then_some(7)
            );
            for (field, value) in [
                ("dispatched", serde_json::json!(true)),
                ("action_id", serde_json::json!(" ")),
                (
                    "action_id",
                    serde_json::json!("a".repeat(MAX_REQUEST_ID_BYTES + 1)),
                ),
                ("objective_revision", serde_json::json!(0)),
                ("generation", serde_json::json!(0)),
                ("observation_fingerprint", serde_json::json!("x".repeat(64))),
            ] {
                let mut invalid = envelope.clone();
                invalid["payload"]["recovery_failure"][field] = value;
                let invalid: RequestEnvelope = serde_json::from_value(invalid).unwrap();
                assert!(validate_request(&invalid).is_err(), "{kind} {field}");
            }
            for (field, value) in [
                ("kind", serde_json::json!("authorize")),
                ("permission", serde_json::json!("allow")),
                ("dispatched", serde_json::Value::Null),
            ] {
                let mut invalid = envelope.clone();
                invalid["payload"]["recovery_failure"][field] = value;
                assert!(
                    serde_json::from_value::<RequestEnvelope>(invalid).is_err(),
                    "{kind} {field}"
                );
            }
        }
        let legacy: RequestEnvelope = serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"legacy","type":"agent_set_strategy",
            "payload":{"task_id":"task","strategy":"Investigate current evidence"}})).unwrap();
        assert!(validate_request(&legacy).is_ok());
        assert!(task_acknowledgement_reference(&legacy.request)
            .unwrap()
            .action_id
            .is_none());
    }

    #[test]
    fn assessment_ack_scope_round_trips_and_rejects_unknown_authority_fields() {
        let scope = AssessmentCorrelation {
            task_id: "task".into(),
            objective_revision: 2,
            action_id: Some("action".into()),
            before_generation: Some(3),
            generation: 4,
            observation_fingerprint: "a".repeat(64),
        };
        let mut value = serde_json::to_value(&scope).unwrap();
        assert_eq!(
            serde_json::from_value::<AssessmentCorrelation>(value.clone()).unwrap(),
            scope
        );
        value["permission"] = serde_json::json!("allow");
        assert!(serde_json::from_value::<AssessmentCorrelation>(value).is_err());
    }

    #[test]
    fn observation_protected_data_is_an_optional_boolean_not_model_authority() {
        let mut value = serde_json::json!({"protocol_version":2,"request_id":"protected","type":"agent_observe","payload":{
            "task_id":"task","profile_id":"profile","tab_id":"tab","generation":1,"url":"https://example.test","title":"Page","page_text":"Public","fields":[],"nodes":[]}});
        assert!(serde_json::from_value::<RequestEnvelope>(value.clone()).is_ok());
        for protected in [true, false] {
            value["payload"]["protected_data"] = serde_json::json!(protected);
            let envelope: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
            assert!(validate_request(&envelope).is_ok());
            assert!(
                matches!(envelope.request, Request::AgentObserve { protected_data: Some(flag), .. } if flag == protected)
            );
        }
        for invalid in [
            serde_json::json!("false"),
            serde_json::json!(0),
            serde_json::json!({"permission":"allow"}),
        ] {
            value["payload"]["protected_data"] = invalid;
            assert!(serde_json::from_value::<RequestEnvelope>(value.clone()).is_err());
        }
    }

    #[test]
    fn observation_context_round_trips_with_bounds_and_rejects_unknown_authority_fields() {
        let context = serde_json::json!({ "document_origin": "https://example.test", "active": true, "control_type": "submit", "destination": null,
            "form_action": "https://example.test/checkout", "form_method": "post", "form_role": null,
            "form_name": "Checkout", "form_fields": ["cc-number"] });
        let mut envelope = serde_json::json!({"protocol_version": 2, "request_id": "context", "type": "agent_observe",
            "payload": { "task_id": "task", "profile_id": "profile", "tab_id": "tab", "generation": 1,
                "url": "https://example.test", "title": "Checkout", "page_text": "Continue", "fields": [],
                "nodes": [{ "target_id": 7, "node_id": "continue", "role": "button", "name": "Continue",
                    "description": null, "value": null, "is_actionable": true, "bounding_box": null,
                    "interaction_context": context }] }});
        let request: RequestEnvelope = serde_json::from_value(envelope.clone()).unwrap();
        assert!(validate_request(&request).is_ok());
        if let Request::AgentObserve { nodes, .. } = request.request {
            assert_eq!(
                serde_json::to_value(nodes[0].interaction_context.as_ref().unwrap()).unwrap(),
                context
            );
        } else {
            panic!("Expected observation");
        }
        envelope["payload"]["nodes"][0]["interaction_context"]["authorized"] =
            serde_json::json!(true);
        assert!(serde_json::from_value::<RequestEnvelope>(envelope.clone()).is_err());
        envelope["payload"]["nodes"][0]["interaction_context"]
            .as_object_mut()
            .unwrap()
            .remove("authorized");
        envelope["payload"]["nodes"][0]["interaction_context"]["form_fields"] =
            serde_json::json!(["x".repeat(641)]);
        let request = serde_json::from_value(envelope).unwrap();
        assert!(validate_request(&request).is_err());
    }

    #[test]
    fn diagnostic_trace_requires_opt_in_for_next_action_and_counters() {
        let valid = serde_json::json!({"protocol_version":2,"request_id":"trace","include_recovery_diagnostics":true,"include_recovery_counters":true,"include_recovery_context":true,"include_task_acknowledgement":true,"type":"agent_next_action","payload":{"task_id":"task"}});
        assert!(validate_request(&serde_json::from_value(valid.clone()).unwrap()).is_ok());
        for name in [
            "include_recovery_counters",
            "include_recovery_context",
            "include_task_acknowledgement",
        ] {
            let mut invalid = valid.clone();
            invalid[name] = serde_json::json!(false);
            assert!(validate_request(&serde_json::from_value(invalid).unwrap()).is_err());
        }
        let mut invalid = valid;
        invalid["type"] = serde_json::json!("agent_get_state");
        assert!(validate_request(&serde_json::from_value(invalid).unwrap()).is_err());
        assert!(!serde_json::to_value(RecoveryFailureBreakdown::default())
            .unwrap()
            .as_object()
            .unwrap()
            .contains_key("diagnostic_trace"));
    }

    #[test]
    fn failure_counters_require_explicit_context_and_ack_opt_in() {
        let mut request:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"counters","type":"ping","include_recovery_counters":true})).unwrap();
        assert_eq!(
            validate_request(&request).unwrap_err().error.code,
            "recovery_counters_requires_context"
        );
        request.include_recovery_context = true;
        assert_eq!(
            validate_request(&request).unwrap_err().error.code,
            "recovery_context_requires_acknowledgement"
        );
        request.include_task_acknowledgement = true;
        assert!(validate_request(&request).is_ok());
        let split = RecoveryFailureBreakdown::default();
        let mut wire = serde_json::to_value(split).unwrap();
        wire["permission"] = serde_json::json!("allow");
        assert!(serde_json::from_value::<RecoveryFailureBreakdown>(wire).is_err());
    }

    #[test]
    fn parses_valid_hello_and_rejects_incompatible_client() {
        let raw = r#"{"protocol_version":2,"request_id":"boot-1","type":"hello","payload":{"supported_versions":[2]}}"#;
        let req: RequestEnvelope = serde_json::from_str(raw).unwrap();
        assert!(validate_request(&req).is_ok());
        let incompatible = RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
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
    fn recovery_metadata_requires_explicit_correlated_acknowledgement() {
        let mut request: RequestEnvelope = serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"recovery","type":"ping","include_recovery_context":true})).unwrap();
        assert_eq!(
            validate_request(&request).unwrap_err().error.code,
            "recovery_context_requires_acknowledgement"
        );
        request.include_task_acknowledgement = true;
        assert!(validate_request(&request).is_ok());
    }

    #[test]
    fn rejects_invalid_id_and_version() {
        let empty_id = RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
            protocol_version: 2,
            request_id: String::new(),
            request: Request::Ping,
        };
        assert_eq!(
            validate_request(&empty_id).unwrap_err().error.code,
            "invalid_request_id"
        );
        let wrong_version = RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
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
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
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
    fn effect_assessment_contract_is_additive_and_bounded() {
        let raw = serde_json::json!({
            "protocol_version": 2,
            "request_id": "assessment-1",
            "type": "agent_effect_assessment",
            "payload": {
                "task_id": "task-1",
                "assessment": {
                    "task_id": "task-1",
                    "objective_revision": 1,
                    "action_id": "action-1",
                    "before_generation": 3,
                    "after_generation": 4,
                    "effect": "not_confirmed",
                    "impact": "nonblocking",
                    "evidence": [
                        {"generation": 3, "source": "page_observation", "fingerprint": "a".repeat(64)},
                        {"generation": 4, "source": "page_observation", "fingerprint": "b".repeat(64)}
                    ],
                    "assessor": "local_reasoning",
                    "uncertainty": null
                }
            }
        });
        let request: RequestEnvelope = serde_json::from_value(raw).unwrap();
        assert!(validate_request(&request).is_ok());

        let legacy_result: RequestEnvelope = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"legacy-result","type":"agent_action_result","payload":{"task_id":"task-1","generation":3,"action":{"action_id":"action-1","action_type":"click","target_id":null,"x":null,"y":null,"value":null,"thought":null},"summary":"clicked","url":"https://example.test","success":true}}"#,
        )
        .unwrap();
        assert!(validate_request(&legacy_result).is_ok());
    }

    #[test]
    fn objective_revision_request_is_bounded_and_typed() {
        let valid: RequestEnvelope = serde_json::from_value(serde_json::json!({
            "protocol_version": 2,
            "request_id": "objective-1",
            "type": "agent_update_objective",
            "payload": { "task_id": "task-1", "objective": "Open the result and summarize it" }
        }))
        .unwrap();
        assert!(validate_request(&valid).is_ok());

        let blank = RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
            protocol_version: PROTOCOL_VERSION,
            request_id: "objective-blank".into(),
            request: Request::AgentUpdateObjective {
                task_id: "task-1".into(),
                objective: "  ".into(),
            },
        };
        assert_eq!(
            validate_request(&blank).unwrap_err().error.code,
            "invalid_objective"
        );

        let oversized = RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
            protocol_version: PROTOCOL_VERSION,
            request_id: "objective-large".into(),
            request: Request::AgentUpdateObjective {
                task_id: "task-1".into(),
                objective: "x".repeat(16 * 1024 + 1),
            },
        };
        assert_eq!(
            validate_request(&oversized).unwrap_err().error.code,
            "invalid_objective"
        );
    }

    #[test]
    fn task_resume_requires_original_scope_and_a_bounded_positive_extension() {
        let valid: RequestEnvelope = serde_json::from_value(serde_json::json!({
            "protocol_version": 2,
            "request_id": "resume-1",
            "type": "agent_resume",
            "payload": {
                "task_id": "task-1",
                "profile_id": "profile-1",
                "tab_id": "tab-1",
                "additional_steps": 25
            }
        }))
        .unwrap();
        assert!(validate_request(&valid).is_ok());

        let invalid: RequestEnvelope = serde_json::from_value(serde_json::json!({
            "protocol_version": 2,
            "request_id": "resume-2",
            "type": "agent_resume",
            "payload": {
                "task_id": "task-1",
                "profile_id": "profile-1",
                "tab_id": "tab-1",
                "additional_steps": 0
            }
        }))
        .unwrap();
        assert_eq!(
            validate_request(&invalid).unwrap_err().error.code,
            "invalid_resume_scope_or_budget"
        );
    }

    #[test]
    fn terminal_resume_requires_closed_correlated_binding_without_budget_grant() {
        let value = serde_json::json!({
            "protocol_version": 2, "request_id": "terminal-resume", "type": "agent_resume",
            "payload": {"task_id": "task-1", "profile_id": "profile-1", "tab_id": "new-tab", "additional_steps": 0,
                "terminal": {"schema_version": 1,
                    "before": {"task_id": "task-1", "profile_id": "profile-1", "window_id": "old-window", "tab_id": "old-tab", "objective_revision": 1, "generation": 4, "observation_fingerprint": "a".repeat(64)},
                    "action_id": "action", "command_sha256": "b".repeat(64), "evidence_sha256": "c".repeat(64),
                    "target": {"profile_id": "profile-1", "window_id": "new-window", "tab_id": "new-tab"}}}
        });
        let parsed: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
        assert!(validate_request(&parsed).is_ok());
        let reference = task_acknowledgement_reference(&parsed.request).unwrap();
        assert_eq!(reference.action_id.as_deref(), Some("action"));
        for mutation in 0..5 {
            let mut bad = value.clone();
            match mutation {
                0 => bad["payload"]["additional_steps"] = serde_json::json!(1),
                1 => {
                    bad["payload"]["terminal"]["before"]["task_id"] =
                        serde_json::json!("other-task")
                }
                2 => bad["payload"]["profile_id"] = serde_json::json!("other-profile"),
                3 => bad["payload"]["tab_id"] = serde_json::json!("other-tab"),
                _ => {
                    bad["payload"]["terminal"]["target"]["tab_id"] =
                        serde_json::json!("tab.with.dots")
                }
            }
            let parsed: RequestEnvelope = serde_json::from_value(bad).unwrap();
            assert_eq!(
                validate_request(&parsed).unwrap_err().error.code,
                "invalid_resume_scope_or_budget"
            );
        }
        for field in ["authorized", "objective", "additional_steps"] {
            let mut bad = value.clone();
            bad["payload"]["terminal"][field] = serde_json::json!(true);
            assert!(serde_json::from_value::<RequestEnvelope>(bad).is_err());
        }
    }

    #[test]
    fn effect_assessment_rejects_unknown_fields_and_oversized_payloads() {
        let unknown: Result<RequestEnvelope, _> = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"assessment-unknown","type":"agent_effect_assessment","payload":{"task_id":"task-1","assessment":{"unexpected":true}}}"#,
        );
        assert!(unknown.is_err());

        let assessment = oyvyo_core::types::EffectAssessment {
            task_id: "task-1".into(),
            objective_revision: 1,
            action_id: "action-1".into(),
            before_generation: 3,
            after_generation: 4,
            effect: oyvyo_core::types::EffectStatus::Uncertain,
            impact: oyvyo_core::types::TaskImpact::Uncertain,
            evidence: vec![oyvyo_core::types::EffectEvidence {
                generation: 4,
                source: "x".repeat(16 * 1024),
                fingerprint: "b".repeat(64),
            }],
            assessor: "local_reasoning".into(),
            uncertainty: Some("not enough evidence".into()),
        };
        let request = RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
            protocol_version: PROTOCOL_VERSION,
            request_id: "assessment-large".into(),
            request: Request::AgentEffectAssessment {
                recovery: None,
                task_id: "task-1".into(),
                assessment,
            },
        };
        assert_eq!(
            validate_request(&request).unwrap_err().error.code,
            "invalid_effect_assessment"
        );
    }

    #[test]
    fn validates_bounded_classification_instruction() {
        let valid: RequestEnvelope = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"route-1","type":"classify_instruction","payload":{"instruction":"Oi","cloud_enabled":false}}"#,
        ).unwrap();
        assert!(validate_request(&valid).is_ok());

        let blank = RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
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
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
            protocol_version: 2,
            request_id: "request-1".into(),
            request: Request::AgentGetState {
                recovery: None,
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
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
            protocol_version: PROTOCOL_VERSION,
            request_id: "task-scope".into(),
            request: Request::AgentStart {
                completion_delivery: false,
                storage_scope: None,
                window_id: None,
                task_id: "task-1".into(),
                instruction: "Open the page".into(),
                cloud_enabled: false,
                profile_id: " ".into(),
                tab_id: "tab-1".into(),
                route_override: None,
                max_steps: None,
                permission_rules: vec![],
                verification_limits: EffectVerificationLimits::default(),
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
    fn agent_start_verification_limits_are_bounded_before_task_creation() {
        let request = RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
            protocol_version: PROTOCOL_VERSION,
            request_id: "limits-test".into(),
            request: Request::AgentStart {
                completion_delivery: false,
                storage_scope: None,
                window_id: None,
                task_id: "task-limits".into(),
                instruction: "Inspect the current page".into(),
                cloud_enabled: false,
                profile_id: "profile-1".into(),
                tab_id: "tab-1".into(),
                route_override: None,
                max_steps: Some(20),
                permission_rules: vec![],
                verification_limits: EffectVerificationLimits {
                    max_capture_bytes: 4 * 1024 * 1024,
                    max_payload_bytes: 128 * 1024,
                    ..EffectVerificationLimits::default()
                },
            },
        };
        assert_eq!(
            validate_request(&request).unwrap_err().error.code,
            "invalid_verification_limits"
        );

        let legacy: RequestEnvelope = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"legacy-start","type":"agent_start","payload":{"task_id":"task-legacy","instruction":"Inspect the page","cloud_enabled":false,"profile_id":"profile-1","tab_id":"tab-1"}}"#,
        )
        .unwrap();
        assert!(validate_request(&legacy).is_ok());
    }

    #[test]
    fn permission_rules_are_bounded_and_cannot_use_ask_as_a_rule() {
        let request = |decision| RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
            protocol_version: PROTOCOL_VERSION,
            request_id: "task-policy".into(),
            request: Request::AgentStart {
                completion_delivery: false,
                storage_scope: None,
                window_id: None,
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
                verification_limits: EffectVerificationLimits::default(),
            },
        };
        for kind in [
            "native_tool",
            "native_tool:copy_url",
            "native_tool:zoom_set",
        ] {
            let mut native = request(oyvyo_core::action::PermissionDecision::Deny);
            if let Request::AgentStart {
                permission_rules, ..
            } = &mut native.request
            {
                permission_rules[0].action_type = Some(kind.into());
            }
            assert!(validate_request(&native).is_ok());
        }
        let mut arbitrary = request(oyvyo_core::action::PermissionDecision::Deny);
        if let Request::AgentStart {
            permission_rules, ..
        } = &mut arbitrary.request
        {
            permission_rules[0].action_type = Some("native_tool:run_javascript".into());
        }
        assert!(validate_request(&arbitrary).is_err());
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
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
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
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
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
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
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
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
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
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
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
    fn provider_vision_contract_accepts_an_optional_bounded_before_frame() {
        let legacy: RequestEnvelope = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"vision-legacy","type":"provider_vision_assessment","payload":{"provider":"ollama","model":"vision-model","task_id":"task-1","objective_revision":1,"action_id":"action-1","generation":2,"prompt":"Assess the expected effect.","image_base64":"YWZ0ZXI=","schema":{"type":"object"},"timeout_ms":5000}}"#,
        ).unwrap();
        assert!(validate_request(&legacy).is_ok());

        let invalid_stage: RequestEnvelope = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"vision-invalid-stage","type":"provider_vision_assessment","payload":{"provider":"ollama","model":"vision-model","task_id":"task-1","objective_revision":1,"action_id":"action-1","generation":2,"prompt":"Assess the expected effect.","image_base64":"YWZ0ZXI=","visual_request_stage":"private_stage","schema":{"type":"object"},"timeout_ms":5000}}"#,
        ).unwrap();
        assert_eq!(
            validate_request(&invalid_stage).unwrap_err().error.code,
            "invalid_provider_vision_request"
        );

        let paired = RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
            protocol_version: PROTOCOL_VERSION,
            request_id: "vision-pair".into(),
            request: Request::ProviderVisionAssessment {
                bind_before_frame: false,
                capability_proof_id: None,
                image_exposure: None,
                provider: "gemini".into(),
                endpoint: None,
                model: "vision-model".into(),
                task_id: "task-1".into(),
                profile_id: Some("profile-1".into()),
                tab_id: Some("tab-1".into()),
                objective_revision: 1,
                action_id: "action-1".into(),
                generation: 2,
                before_generation: Some(1),
                before_fingerprint: Some("a".repeat(64)),
                visual_capture_id: Some("550e8400-e29b-41d4-a716-446655440000".into()),
                visual_request_stage: Some("independent_visual_reading".into()),
                prompt: "Compare before and after against the expected effect.".into(),
                image_base64: "YWZ0ZXI=".into(),
                before_image_base64: Some("YmVmb3Jl".into()),
                schema: Some(serde_json::json!({"type":"object"})),
                timeout_ms: 5_000,
            },
        };
        assert!(validate_request(&paired).is_ok());

        let invalid = RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
            protocol_version: PROTOCOL_VERSION,
            request_id: "vision-bad-frame".into(),
            request: Request::ProviderVisionAssessment {
                bind_before_frame: false,
                capability_proof_id: None,
                image_exposure: None,
                provider: "gemini".into(),
                endpoint: None,
                model: "vision-model".into(),
                task_id: "task-1".into(),
                profile_id: Some("profile-1".into()),
                tab_id: Some("tab-1".into()),
                objective_revision: 1,
                action_id: "action-1".into(),
                generation: 2,
                before_generation: Some(1),
                before_fingerprint: Some("a".repeat(64)),
                visual_capture_id: Some("550e8400-e29b-11d4-a716-446655440000".into()),
                visual_request_stage: None,
                prompt: "Compare frames.".into(),
                image_base64: "YWZ0ZXI=".into(),
                before_image_base64: Some("not@base64".into()),
                schema: None,
                timeout_ms: 5_000,
            },
        };
        assert_eq!(
            validate_request(&invalid).unwrap_err().error.code,
            "invalid_provider_vision_request"
        );

        let oversized_pair = RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
            protocol_version: PROTOCOL_VERSION,
            request_id: "vision-too-large".into(),
            request: Request::ProviderVisionAssessment {
                bind_before_frame: false,
                capability_proof_id: None,
                image_exposure: None,
                provider: "gemini".into(),
                endpoint: None,
                model: "vision-model".into(),
                task_id: "task-1".into(),
                profile_id: Some("profile-1".into()),
                tab_id: Some("tab-1".into()),
                objective_revision: 1,
                action_id: "action-1".into(),
                generation: 2,
                before_generation: Some(1),
                before_fingerprint: Some("a".repeat(64)),
                visual_capture_id: None,
                visual_request_stage: None,
                prompt: "Compare frames.".into(),
                image_base64: "a".repeat(3 * 1024 * 1024),
                before_image_base64: Some("b".repeat(3 * 1024 * 1024)),
                schema: None,
                timeout_ms: 5_000,
            },
        };
        assert_eq!(
            validate_request(&oversized_pair).unwrap_err().error.code,
            "invalid_provider_vision_request"
        );
    }

    #[test]
    fn action_planner_selection_is_bounded_and_rejects_credentials() {
        let valid: RequestEnvelope = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"next-1","type":"agent_next_action","payload":{"task_id":"task-1","action_planner":{"provider":"ollama","endpoint":"http://localhost:11434","model":"qwen3:8b","recovery_model":"qwen3:32b"}}}"#,
        )
        .unwrap();
        assert!(validate_request(&valid).is_ok());

        let with_credential: Result<RequestEnvelope, _> = serde_json::from_str(
            r#"{"protocol_version":2,"request_id":"next-2","type":"agent_next_action","payload":{"task_id":"task-1","action_planner":{"provider":"anthropic","model":"claude-sonnet","api_key":"must-not-cross-jsonl"}}}"#,
        );
        assert!(with_credential.is_err());

        let unsupported = RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
            protocol_version: PROTOCOL_VERSION,
            request_id: "next-3".into(),
            request: Request::AgentNextAction {
                grounding_available: None,
                visual_hint_contract: None,
                expectation_contract: None,
                native_tools: None,
                recovery_image: None,
                task_id: "task-1".into(),
                action_planner: Some(ActionPlannerConfig {
                    provider: "unknown".into(),
                    endpoint: None,
                    model: "model".into(),
                    recovery_model: None,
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
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
            protocol_version: PROTOCOL_VERSION,
            request_id: "laya-1".into(),
            request: Request::LayaDecide {
                state: serde_json::json!({ "stage": "pre-execution" }),
                questions: serde_json::json!({ "status": { "type": "choice", "instructions": "ready?", "options": { "ready": "yes", "blocked": "no" } } }),
            },
        };
        assert!(validate_request(&valid).is_ok());

        let oversized = RequestEnvelope {
            include_recovery_context: false,
            include_recovery_diagnostics: false,
            include_recovery_counters: false,
            include_task_acknowledgement: false,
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
    fn terminal_window_requests_are_closed_correlated_and_never_pages() {
        let parse_request = |line: &str| -> Result<RequestEnvelope, ()> {
            let envelope: RequestEnvelope = serde_json::from_str(line).map_err(|_| ())?;
            validate_request(&envelope).map_err(|_| ())?;
            Ok(envelope)
        };
        let fixtures: serde_json::Value = serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/terminal_window_close.v1.json"
        ))
        .unwrap();
        for vector in fixtures["valid"].as_array().unwrap() {
            let packet = vector["packet"].clone();
            let request = serde_json::json!({"protocol_version":2,"request_id":"terminal-record","type":"agent_record_window_close","payload":{"task_id":"terminal-task","evidence":packet}});
            let envelope = parse_request(&serde_json::to_string(&request).unwrap()).unwrap();
            let ack = task_acknowledgement_reference(&envelope.request).unwrap();
            assert_eq!(ack.operation, AgentOperation::AgentRecordWindowClose);
            assert_eq!(ack.action_generation, Some(1));
            for field in ["url", "page_text", "approved"] {
                let mut bad = request.clone();
                bad["payload"]["evidence"][field] = serde_json::json!("private");
                assert!(parse_request(&serde_json::to_string(&bad).unwrap()).is_err());
            }
            let mut bad = request;
            bad["payload"]["task_id"] = "foreign".into();
            assert!(parse_request(&serde_json::to_string(&bad).unwrap()).is_err());
        }
    }

    #[test]
    fn terminal_assessment_protocol_has_its_own_ack_and_rejects_page_fields() {
        let fixtures: serde_json::Value = serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/terminal_window_assessment.v1.json"
        ))
        .unwrap();
        for vector in fixtures["valid"].as_array().unwrap() {
            let request = serde_json::json!({"protocol_version":2,"request_id":"terminal-assessment","type":"agent_assess_window_close","payload":{"task_id":"terminal-task","assessment":vector["packet"]}});
            let envelope: RequestEnvelope = serde_json::from_value(request.clone()).unwrap();
            assert!(validate_request(&envelope).is_ok());
            let ack = task_acknowledgement_reference(&envelope.request).unwrap();
            assert_eq!(ack.operation, AgentOperation::AgentAssessWindowClose);
            assert_eq!(ack.action_generation, Some(1));
            let mut bad = request.clone();
            bad["payload"]["assessment"]["page_text"] = "private".into();
            assert!(serde_json::from_value::<RequestEnvelope>(bad).is_err());
            let mut bad: RequestEnvelope = serde_json::from_value(request).unwrap();
            if let Request::AgentAssessWindowClose { task_id, .. } = &mut bad.request {
                *task_id = "foreign".into();
            }
            assert!(validate_request(&bad).is_err());
        }
    }

    #[test]
    fn operation_acknowledgements_round_trip_and_reject_unknown_authority() {
        let ack = TaskAcknowledgement {
            operation: AgentOperation::AgentPermissionResolve,
            task_id: "task".into(),
            profile_id: "profile".into(),
            tab_id: "tab".into(),
            objective_revision: 2,
            observation_generation: 8,
            observation_fingerprint: Some("a".repeat(64)),
            action_id: Some("action".into()),
            action_generation: Some(8),
        };
        let value = serde_json::to_value(&ack).unwrap();
        assert_eq!(
            serde_json::from_value::<TaskAcknowledgement>(value.clone()).unwrap(),
            ack
        );
        let mut unknown = value.clone();
        unknown["permission"] = serde_json::json!("allow");
        assert!(serde_json::from_value::<TaskAcknowledgement>(unknown).is_err());
        let mut unknown = value;
        unknown["operation"] = serde_json::json!("authorize_everything");
        assert!(serde_json::from_value::<TaskAcknowledgement>(unknown).is_err());
        for operation in [
            AgentOperation::AgentStart,
            AgentOperation::AgentGetState,
            AgentOperation::AgentCheckpoint,
            AgentOperation::AgentRecoveryAdmit,
            AgentOperation::AgentReviewBrowserTool,
            AgentOperation::AgentBeginNativeTool,
            AgentOperation::AgentRecordWindowClose,
            AgentOperation::AgentAssessWindowClose,
            AgentOperation::AgentSetStrategy,
            AgentOperation::AgentUpdateObjective,
            AgentOperation::AgentPause,
            AgentOperation::AgentIntervention,
            AgentOperation::AgentRequestHelp,
            AgentOperation::AgentResume,
            AgentOperation::AgentObserve,
            AgentOperation::AgentNextAction,
            AgentOperation::AgentReconcilePlanningRequest,
            AgentOperation::AgentActionResult,
            AgentOperation::AgentEffectAssessment,
            AgentOperation::AgentCompletionAssessment,
            AgentOperation::AgentPermissionResolve,
            AgentOperation::AgentDiscardAction,
            AgentOperation::AgentCancel,
        ] {
            assert_eq!(
                serde_json::from_value::<AgentOperation>(serde_json::to_value(operation).unwrap())
                    .unwrap(),
                operation
            );
        }
    }

    #[test]
    fn round_trips_typed_response_and_sequence_event() {
        let envelope = ResponseEnvelope {
            recovery_context: None,
            task_acknowledgement: None,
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
    #[test]
    fn recovery_image_contract_rejects_unbounded_scope_missing_authority_and_unknown_fields() {
        let valid = serde_json::json!({"protocol_version":2,"request_id":"recover","type":"agent_next_action","payload":{
        "task_id":"task","action_planner":{"provider":"ollama","model":"configured"},"recovery_image":{
            "image_base64":"iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
            "image_sha256":"a".repeat(64),"profile_id":"profile","tab_id":"tab","objective_revision":1,"generation":2,
            "observation_fingerprint":"b".repeat(64),"capability_proof_id":"c".repeat(64),
            "image_exposure":{"profile_id":"profile","revision":"current","allow_remote_screenshots":true}
        }}});
        assert!(validate_request(
            &serde_json::from_value::<RequestEnvelope>(valid.clone()).unwrap()
        )
        .is_ok());
        for field in [
            "image_sha256",
            "observation_fingerprint",
            "capability_proof_id",
            "profile_id",
            "tab_id",
        ] {
            let mut bad = valid.clone();
            bad["payload"]["recovery_image"][field] = serde_json::json!("");
            assert!(
                validate_request(&serde_json::from_value::<RequestEnvelope>(bad).unwrap()).is_err()
            );
        }
        for field in ["objective_revision", "generation"] {
            let mut bad = valid.clone();
            bad["payload"]["recovery_image"][field] = serde_json::json!(0);
            assert!(
                validate_request(&serde_json::from_value::<RequestEnvelope>(bad).unwrap()).is_err()
            );
        }
        let mut bad = valid.clone();
        bad["payload"]["action_planner"] = serde_json::Value::Null;
        assert!(
            validate_request(&serde_json::from_value::<RequestEnvelope>(bad).unwrap()).is_err()
        );
        let mut bad = valid.clone();
        bad["payload"]["recovery_image"]["image_exposure"]["allow_remote_screenshots"] =
            serde_json::json!(false);
        assert!(
            validate_request(&serde_json::from_value::<RequestEnvelope>(bad).unwrap()).is_err()
        );
        for reason in [
            "effect_inconclusive",
            "goal_inconclusive",
            "assessment_unavailable",
        ] {
            let mut current = valid.clone();
            current["payload"]["recovery_image"]["reason"] = serde_json::json!(reason);
            assert!(
                validate_request(&serde_json::from_value::<RequestEnvelope>(current).unwrap())
                    .is_ok()
            );
        }
        let mut unknown = valid.clone();
        unknown["payload"]["recovery_image"]["reason"] = serde_json::json!("page_says_allow");
        assert!(serde_json::from_value::<RequestEnvelope>(unknown).is_err());
        let mut pair = valid.clone();
        pair["payload"]["recovery_image"]["previous"] = serde_json::json!({"action_id":"prior", "generation":1,
            "observation_fingerprint":"d".repeat(64),"image_sha256":"e".repeat(64),
            "image_base64":valid["payload"]["recovery_image"]["image_base64"]});
        assert!(validate_request(
            &serde_json::from_value::<RequestEnvelope>(pair.clone()).unwrap()
        )
        .is_ok());
        for (field, value) in [
            ("generation", serde_json::json!(2)),
            ("generation", serde_json::json!(0)),
            ("action_id", serde_json::json!("bad\u{0}id")),
            ("observation_fingerprint", serde_json::json!("bad")),
            ("image_sha256", serde_json::json!("bad")),
            ("image_base64", serde_json::json!("bad")),
        ] {
            let mut bad = pair.clone();
            bad["payload"]["recovery_image"]["previous"][field] = value;
            assert!(
                validate_request(&serde_json::from_value::<RequestEnvelope>(bad).unwrap()).is_err(),
                "{field}"
            );
        }
        pair["payload"]["recovery_image"]["previous"]["permission"] = serde_json::json!("allow");
        assert!(serde_json::from_value::<RequestEnvelope>(pair).is_err());
        let mut bad = valid;
        bad["payload"]["recovery_image"]["permission"] = serde_json::json!("allow");
        assert!(serde_json::from_value::<RequestEnvelope>(bad).is_err());
    }
    #[test]
    fn recovery_image_frame_data_can_be_wiped_in_place() {
        let mut image: RecoveryImage = serde_json::from_value(serde_json::json!({
            "image_base64":"CURRENT_FRAME",
            "image_sha256":"current-hash",
            "profile_id":"profile",
            "tab_id":"tab",
            "objective_revision":1,
            "generation":2,
            "observation_fingerprint":"b".repeat(64),
            "capability_proof_id":"c".repeat(64),
            "image_exposure":{"profile_id":"profile","revision":"policy","allow_remote_screenshots":true},
            "previous":{"action_id":"prior","generation":1,"observation_fingerprint":"d".repeat(64),
                "image_base64":"PREVIOUS_FRAME","image_sha256":"previous-hash"}
        })).unwrap();

        image.zeroize_frame_data();

        assert!(image.image_base64.is_empty());
        assert!(image.image_sha256.is_empty());
        let previous = image.previous.as_ref().unwrap();
        assert!(previous.image_base64.is_empty());
        assert!(previous.image_sha256.is_empty());
    }
    #[test]
    fn ordinary_completion_delivery_requires_explicit_normal_window_route_and_preserves_legacy_default(
    ) {
        let valid = serde_json::json!({"protocol_version":2,"request_id":"ordinary","type":"agent_start","payload":{"completion_delivery":true,"task_id":"task","instruction":"Inspect public receipt","cloud_enabled":false,"profile_id":"profile","tab_id":"tab","window_id":"window","route_override":"direct_local_action","storage_scope":{"kind":"normal","profile_id":"profile"}}});
        assert!(validate_request(
            &serde_json::from_value::<RequestEnvelope>(valid.clone()).unwrap()
        )
        .is_ok());
        for mode in ["private", "window", "route", "scope"] {
            let mut value = valid.clone();
            match mode {
                "private" => {
                    value["payload"]["storage_scope"] = serde_json::json!({"kind":"private","profile_id":"profile","partition":"private:session"})
                }
                "window" => {
                    value["payload"]
                        .as_object_mut()
                        .unwrap()
                        .remove("window_id");
                }
                "route" => value["payload"]["route_override"] = "direct_chat".into(),
                _ => {
                    value["payload"]
                        .as_object_mut()
                        .unwrap()
                        .remove("storage_scope");
                }
            }
            assert!(
                validate_request(&serde_json::from_value::<RequestEnvelope>(value).unwrap())
                    .is_err()
            );
        }
        let mut legacy = valid;
        legacy["payload"]
            .as_object_mut()
            .unwrap()
            .remove("completion_delivery");
        let parsed: RequestEnvelope = serde_json::from_value(legacy).unwrap();
        assert!(matches!(
            parsed.request,
            Request::AgentStart {
                completion_delivery: false,
                ..
            }
        ));
    }
}
