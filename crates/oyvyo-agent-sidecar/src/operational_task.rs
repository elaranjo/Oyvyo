//! Native task projection and reconstitution. The service's durable lifecycle
//! and explicit recovery protocol must install these APIs before enabling restore.
use super::*;
use oyvyo_core::operational_checkpoint::{
    CheckpointDisposition, CheckpointJournal, CheckpointRecord, DispatchStage, LoadedCheckpoint,
    LoadedRecord, OperationalCheckpoint, RecoveryBudget, RecoveryCounters, RecoveryText,
};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(super) struct NativeCheckpoint {
    schema_version: u8,
    // Derived before minimization loses reference identity. None is a legacy
    // record whose equal redacted strings do not establish shared input.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    objective_input_coverage: Option<bool>,
    /// Exact per-field dependency flags in input_fields() order. No raw values.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    input_requirements: Option<Vec<bool>>,
    state: OperationalCheckpoint,
    history: NativeHistory,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
struct NativeHistory {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    navigation_requested: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    storage_scope: Option<operational_persistence::StorageScope>,
    // Historical scope is not the destination of recovery.
    tab_id: String,
    window_id: Option<String>,
    observation_generation: u64,
    observation_fingerprint: Option<String>,
    verification_limits: EffectVerificationLimits,
    failures: u8,
    repeated_without_progress: u8,
    last_effect_changed: bool,
    last_effect_oscillated: bool,
    last_inference_failure: Option<InferenceFailureKind>,
    requires_independent_recovery: bool,
    user_assisted: bool,
    recent_observations: Vec<String>,
    attempts: Vec<TaskAttemptRecord>,
    repetition: Vec<repetition_gate::RecoveryEntry>,
    signals: Vec<recovery_diagnosis::Signal>,
    goal: Option<GoalReconciliation>,
    pending_expectation: Option<ActionExpectation>,
    experience_outcomes: Vec<ExperienceOutcome>,
}

pub(super) type NativeJournal = CheckpointJournal<NativeCheckpoint>;
pub(super) type NativeLoaded = LoadedRecord<NativeCheckpoint>;

impl NativeCheckpoint {
    pub(super) fn recovery_summary(
        &self,
        revision: u64,
        active_owner: bool,
    ) -> Result<super::operational_persistence::RecoveryEntry, &'static str> {
        self.validate_record()?;
        if revision == 0
            || revision > 9_007_199_254_740_991
            || self.state.objective_revision > 9_007_199_254_740_991
        {
            return Err("recovery summary revision is outside wire bounds");
        }
        if !matches!(
            self.history.storage_scope,
            Some(super::operational_persistence::StorageScope::Normal { .. })
        ) {
            return Err("recovery record storage mode is not explicitly normal");
        }
        Ok(super::operational_persistence::RecoveryEntry {
            task_id: self.state.task_id.clone(),
            objective_revision: self.state.objective_revision,
            revision,
            record_sha256: format!(
                "{:x}",
                Sha256::digest(
                    serde_json::to_vec(self).map_err(|_| "recovery record digest unavailable")?
                )
            ),
            objective: self.state.objective.text.clone(),
            needs_user_input: self.state.objective.needs_user_input
                || self.state.strategy.needs_user_input
                || self
                    .state
                    .pending_expectation
                    .as_ref()
                    .is_some_and(|t| t.needs_user_input),
            stage: self.state.stage,
            disposition: self.state.disposition,
            budget: self.state.budget.clone(),
            active_owner,
        })
    }

    /// The v1 input contract restores objective slots only. Native historical
    /// fields have their own templates and must not be excused by that input.
    pub(super) fn validate_objective_reentry(&self) -> Result<(), &'static str> {
        if self.objective_input_coverage == Some(false)
            || self.objective_input_coverage.is_none()
                && (self.state.strategy.needs_user_input
                    || self
                        .state
                        .pending_expectation
                        .as_ref()
                        .is_some_and(|e| e.needs_user_input)
                    || !self.history.attempts.is_empty()
                    || self.history.goal.is_some())
        {
            return Err("recovery objective input coverage unavailable");
        }
        let removed = |value: &str| value.contains("[redacted]");
        if self.history.attempts.iter().any(|attempt| {
            removed(&attempt.hypothesis)
                || removed(&attempt.strategy)
                || removed(&attempt.expected_effect)
        }) || self
            .history
            .pending_expectation
            .as_ref()
            .is_some_and(|e| removed(&e.expected_effect))
            || self
                .history
                .goal
                .as_ref()
                .and_then(|g| g.next_requirement.as_ref())
                .is_some_and(|next| removed(&next.missing_delivery) || removed(&next.next_step))
        {
            return Err("recovery requires input outside objective slots");
        }
        Ok(())
    }

    pub(super) fn input_fields(&self) -> Vec<operational_recovery_inputs::InputField> {
        use operational_recovery_inputs::InputField;
        let mut fields = vec![
            InputField {
                id: "objective".into(),
                text: self.state.objective.text.clone(),
                needs_user_input: false,
            },
            InputField {
                id: "strategy".into(),
                text: self.state.strategy.text.clone(),
                needs_user_input: false,
            },
        ];
        if let Some(expectation) = &self.state.pending_expectation {
            fields.push(InputField {
                id: "pending_expectation".into(),
                text: expectation.text.clone(),
                needs_user_input: false,
            });
        }
        for attempt in &self.history.attempts {
            for (part, text) in [
                ("hypothesis", &attempt.hypothesis),
                ("expected_effect", &attempt.expected_effect),
                ("strategy", &attempt.strategy),
            ] {
                fields.push(InputField {
                    id: format!("attempt:{}:{part}", attempt.action_id),
                    text: text.clone(),
                    needs_user_input: false,
                });
            }
        }
        if let Some(next) = self
            .history
            .goal
            .as_ref()
            .and_then(|g| g.next_requirement.as_ref())
        {
            fields.push(InputField {
                id: "next_requirement:missing_delivery".into(),
                text: next.missing_delivery.clone(),
                needs_user_input: false,
            });
            fields.push(InputField {
                id: "next_requirement:next_step".into(),
                text: next.next_step.clone(),
                needs_user_input: false,
            });
        }
        if let Some(flags) = &self.input_requirements {
            for (field, flag) in fields.iter_mut().zip(flags) {
                field.needs_user_input = *flag;
            }
        }
        fields
    }
    pub(super) fn input_catalog(
        &self,
        selection: operational_recovery_inputs::InputSelection,
    ) -> Result<operational_recovery_inputs::InputCatalog, &'static str> {
        self.validate_record()?;
        let available = self.input_requirements.is_some();
        Ok(operational_recovery_inputs::InputCatalog {
            schema_version: 1,
            selection,
            availability: if available {
                operational_recovery_inputs::InputAvailability::Available
            } else {
                operational_recovery_inputs::InputAvailability::LegacyCoverageUnavailable
            },
            fields: if available {
                self.input_fields()
            } else {
                Vec::new()
            },
        })
    }

    pub(super) fn recovery_claim(&self) -> Result<Self, &'static str> {
        self.validate_record()?;
        if !matches!(
            self.state.disposition,
            CheckpointDisposition::Active | CheckpointDisposition::Suspended
        ) {
            return Err("recovery record is terminal");
        }
        let mut record = self.clone();
        record.state.disposition = CheckpointDisposition::Suspended;
        record.history.requires_independent_recovery = true;
        record.validate_record()?;
        Ok(record)
    }

    pub(super) fn reserve_dispatch(&mut self, action_id: &str) -> Result<(), &'static str> {
        if self.state.pending_action_id.as_deref() != Some(action_id)
            || !matches!(
                self.state.stage,
                DispatchStage::Authorized | DispatchStage::DispatchReserved
            )
        {
            return Err("dispatch checkpoint source is not the authorized action");
        }
        self.state.stage = DispatchStage::DispatchReserved;
        self.validate_record()
    }

    // Keep previously minimized text. Before inference, persist typed metadata and the
    // cumulative ceiling and usage; no new model/page/private text crosses the
    // host minimization boundary. Crash recovery remains explicit and suspended.
    pub(super) fn with_reserved_planning_budget(
        &self,
        task: &AgentTask,
    ) -> Result<Self, &'static str> {
        self.validate_planning_scope(task, true)?;
        let mut record = self.clone();
        record.state.budget.planning_used = task.planning_calls_used;
        record.state.budget.planning_limit = task.planning_calls_limit;
        record.update_planning_metadata(task);
        record.state.disposition = CheckpointDisposition::Suspended;
        record.history.requires_independent_recovery = true;
        record.validate_record()?;
        Ok(record)
    }

    fn validate_planning_scope(
        &self,
        task: &AgentTask,
        require_new_call: bool,
    ) -> Result<(), &'static str> {
        let state = task.core.state();
        if self.state.task_id != state.task_id
            || self.state.profile_id != task.profile_id
            || self.state.objective_revision != task.objective_revision
            || self.history.tab_id != task.tab_id
            || self.history.storage_scope != task.storage_scope
            || !matches!(
                self.state.disposition,
                CheckpointDisposition::Active | CheckpointDisposition::Suspended
            )
            || (if require_new_call {
                task.planning_calls_used <= self.state.budget.planning_used
            } else {
                task.planning_calls_used < self.state.budget.planning_used
            })
            || task.planning_calls_limit < self.state.budget.planning_limit
            || task.observation.as_ref().map_or(0, |o| o.generation)
                < self.history.observation_generation
            || task.pending_action.is_some()
            || task.pending_completion_proposal.is_some()
        {
            return Err("planning checkpoint scope or budget mismatch");
        }
        Ok(())
    }

    fn update_planning_metadata(&mut self, task: &AgentTask) {
        self.state.counters = recovery_counters(task);
        self.history.failures = task.failures;
        self.history.repeated_without_progress = task.repeated_without_progress;
        self.history.last_inference_failure = task.last_inference_failure;
        self.history.signals = task.recovery_signals.iter().cloned().collect();
        self.history.observation_generation = task.observation.as_ref().map_or(0, |o| o.generation);
        self.history.observation_fingerprint =
            task.observation.as_ref().map(|o| o.fingerprint.clone());
        self.history.recent_observations = task.recent_observations.iter().cloned().collect();
    }

    pub(super) fn with_planning_failure(&self, task: &AgentTask) -> Result<Self, &'static str> {
        // A failure never reserves another call or imports newly generated text.
        // Reuse the same scope checks as reservation without refunding consumption.
        self.validate_planning_scope(task, false)?;
        let mut record = self.clone();
        record.state.budget.planning_used = task.planning_calls_used;
        record.state.budget.planning_limit = task.planning_calls_limit;
        record.update_planning_metadata(task);
        record.state.disposition = CheckpointDisposition::Suspended;
        record.history.requires_independent_recovery = true;
        record.validate_record()?;
        Ok(record)
    }

    pub(super) fn emergency_suspended(
        task: &AgentTask,
        previous: &Self,
    ) -> Result<Self, &'static str> {
        let mut record = project(task, |_| {
            Ok(RecoveryText {
                text: "[redacted]".into(),
                needs_user_input: true,
            })
        })?;
        if record.state.objective_revision == previous.state.objective_revision {
            record.state.objective = previous.state.objective.clone();
        }
        record.state.disposition = CheckpointDisposition::Suspended;
        record.history.requires_independent_recovery = true;
        record.validate_record()?;
        Ok(record)
    }
    pub(super) fn cancelled_copy(&self) -> Option<Self> {
        if !matches!(
            self.state.disposition,
            CheckpointDisposition::Active | CheckpointDisposition::Suspended
        ) {
            return None;
        }
        let mut record = self.clone();
        record.state.disposition = CheckpointDisposition::Cancelled;
        Some(record)
    }
}

fn id(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"_-".contains(&b))
}
fn hash(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}
fn bounded_text(value: &str, allow_empty: bool) -> bool {
    (allow_empty || !value.trim().is_empty())
        && value.len() <= 16384
        && !value.contains('\0')
        && !value.to_ascii_lowercase().contains("[private-input:")
}
fn code(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 128
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_')
}

impl CheckpointRecord for NativeCheckpoint {
    fn has_future_schema(value: &serde_json::Value) -> bool {
        [Some(value), value.get("state")]
            .into_iter()
            .flatten()
            .any(|v| {
                v.get("schema_version")
                    .and_then(|v| v.as_u64())
                    .is_some_and(|version| version > 1)
            })
    }
    fn record_kind() -> &'static str {
        "native-agent-task-v1"
    }
    fn state(&self) -> &OperationalCheckpoint {
        &self.state
    }
    fn max_record_bytes() -> usize {
        4 * 1024 * 1024
    }
    fn validate_record(&self) -> Result<(), &'static str> {
        self.state.validate()?;
        if let Some(flags) = &self.input_requirements {
            if flags.len() > 106
                || flags.len() != self.input_fields().len()
                || flags.len() < 2
                || flags.iter().any(|flag| *flag) != self.state.objective.needs_user_input
                || flags[1] != self.state.strategy.needs_user_input
                || self
                    .state
                    .pending_expectation
                    .as_ref()
                    .is_some_and(|e| e.needs_user_input != flags[2])
            {
                return Err("invalid recovery input requirements");
            }
        }
        if self.objective_input_coverage == Some(true)
            && (self.state.strategy.needs_user_input
                && self.state.strategy.text != self.state.objective.text
                || self
                    .state
                    .pending_expectation
                    .as_ref()
                    .is_some_and(|e| e.needs_user_input)
                || self.state.attempts.iter().any(|a| {
                    a.hypothesis.needs_user_input
                        || a.strategy.needs_user_input
                        || a.expected_effect.needs_user_input
                }))
        {
            return Err("invalid objective input coverage");
        }
        let h = &self.history;
        if h.storage_scope.as_ref().is_some_and(|scope| {
            scope.validate().is_err() || scope.profile_id() != self.state.profile_id
        }) {
            return Err("invalid historical task storage scope");
        }
        if self.schema_version != 1
            || !id(&h.tab_id)
            || h.window_id.as_deref().is_some_and(|s| !id(s))
            || h.observation_fingerprint
                .as_deref()
                .is_some_and(|s| !hash(s))
            || (h.observation_generation == 0) != h.observation_fingerprint.is_none()
            || h.recent_observations.len() > MAX_RECENT_OBSERVATIONS
            || h.recent_observations.iter().any(|s| !hash(s))
            || h.attempts.len() > MAX_TASK_ATTEMPTS
            || h.attempts.len() as u64 > self.state.action_sequence
            || h.signals.len() > 32
            || h.experience_outcomes.len() > 4096
        {
            return Err("invalid native checkpoint history");
        }
        h.verification_limits.validate()?;
        repetition_gate::RecoveryEntry::validate_all(
            &h.repetition,
            self.state.objective_revision,
            self.state.action_sequence,
        )?;
        let mut attempts = std::collections::HashSet::new();
        for attempt in &h.attempts {
            if !id(&attempt.action_id)
                || !attempts.insert(&attempt.action_id)
                || attempt.profile_id != self.state.profile_id
                || !id(&attempt.tab_id)
                || attempt.objective_revision == 0
                || attempt.objective_revision > self.state.objective_revision
                || attempt.observation_generation == 0
                || attempt.observation_generation > h.observation_generation
                || !hash(&attempt.observation_fingerprint)
                || ![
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
                    "request_help",
                    "native_tool",
                ]
                .contains(&attempt.action_type.as_str())
                || attempt
                    .typed_expectation
                    .as_ref()
                    .is_some_and(|history| !history.validate(attempt))
                || attempt.target_id.is_some()
                || attempt.retry_justification.is_some()
                || !bounded_text(&attempt.hypothesis, true)
                || !bounded_text(&attempt.expected_effect, false)
                || !bounded_text(&attempt.strategy, false)
                || attempt
                    .prior_failure_code
                    .as_deref()
                    .is_some_and(|s| !code(s))
                || attempt.close_reason.as_deref().is_some_and(|s| !code(s))
                || attempt
                    .result_observation_fingerprint
                    .as_deref()
                    .is_some_and(|s| !hash(s))
                || attempt.result_generation.is_some_and(|g| {
                    g < attempt.observation_generation || g > h.observation_generation
                })
            {
                return Err("invalid historical attempt");
            }
            if let Some(evidence) = &attempt.evidence {
                if evidence.basis.is_some()
                    || !hash(&evidence.operation_sha256)
                    || !hash(&evidence.material_state_sha256)
                    || evidence.prior_action_id.as_deref().is_some_and(|s| !id(s))
                {
                    return Err("invalid historical attempt evidence");
                }
            }
        }
        let mut sequence = 0;
        for signal in &h.signals {
            if signal.sequence <= sequence
                || signal.sequence > self.state.counters.signal_sequence
                || signal.objective_revision == 0
                || signal.objective_revision > self.state.objective_revision
                || !code(&signal.kind)
                || !["local", "external"].contains(&signal.route.as_str())
                || signal
                    .generation
                    .is_some_and(|g| g > h.observation_generation)
                || signal
                    .observation_fingerprint
                    .as_deref()
                    .is_some_and(|s| !hash(s))
                || signal.operation_sha256.as_deref().is_some_and(|s| !hash(s))
                || signal
                    .expectation_sha256
                    .as_deref()
                    .is_some_and(|s| !hash(s))
            {
                return Err("invalid historical recovery signal");
            }
            sequence = signal.sequence;
        }
        if let Some(goal) = &h.goal {
            if goal.objective_revision == 0
                || goal.objective_revision > self.state.objective_revision
                || goal.generation == 0
                || goal.generation > h.observation_generation
                || !hash(&goal.observation_fingerprint)
            {
                return Err("invalid historical goal");
            }
            if let Some(requirement) = &goal.next_requirement {
                requirement.validate()?;
                if !bounded_text(&requirement.missing_delivery, false)
                    || !bounded_text(&requirement.next_step, false)
                {
                    return Err("invalid minimized goal requirement");
                }
            }
        }
        if let Some(expectation) = &h.pending_expectation {
            if expectation.task_id != self.state.task_id
                || expectation.objective_revision != self.state.objective_revision
                || expectation.observation_generation == 0
                || expectation.observation_generation > h.observation_generation
                || !hash(&expectation.observation_fingerprint)
                || !bounded_text(&expectation.expected_effect, false)
                || self.state.pending_action_id.as_deref() != Some(expectation.action_id.as_str())
                || expectation.required_evidence.len() > 16
                || expectation.required_evidence.iter().any(|s| !code(s))
            {
                return Err("invalid historical pending expectation");
            }
        }
        for outcome in &h.experience_outcomes {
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
                "native_tool",
                "human_intervention",
                "unknown",
            ]
            .contains(&outcome.action_type.as_str())
                || ![
                    "changed",
                    "unchanged",
                    "failed",
                    "oscillated",
                    "confirmed",
                    "not_confirmed",
                    "uncertain",
                    "invalidated_by_objective_change",
                ]
                .contains(&outcome.effect.as_str())
                || !["agent", "human", "user_assisted", "unknown"]
                    .contains(&outcome.source.as_str())
            {
                return Err("invalid historical experience outcome");
            }
        }
        if serde_json::to_vec(self)
            .map_err(|_| "native checkpoint serialization failed")?
            .len()
            > Self::max_record_bytes()
        {
            return Err("native checkpoint exceeds storage limit");
        }
        Ok(())
    }
}

fn recovery_counters(task: &AgentTask) -> RecoveryCounters {
    let breakdown = &task.failure_breakdown;
    RecoveryCounters {
        inference: task.inference_failures.clone(),
        recovery_round: task.recovery_round,
        round_local_failures: task.round_local_failures,
        round_external_attempts: task.round_external_attempts,
        round_external_failures: task.round_external_failures,
        total_provider_failures: breakdown.total_provider_failures,
        round_provider_failures: breakdown.round_provider_failures,
        total_proposal_rejections: breakdown.total_proposal_rejections,
        round_proposal_rejections: breakdown.round_proposal_rejections,
        signal_sequence: task.recovery_signal_sequence,
        external_status: task.external_recovery_status,
    }
}

/// `minimize` must use the host's protected-value registry. This function never
/// writes raw task fields, targets, permissions, frames or retry contexts.
pub(super) fn project(
    task: &AgentTask,
    minimize: impl FnMut(&str) -> Result<RecoveryText, &'static str>,
) -> Result<NativeCheckpoint, &'static str> {
    project_mode(task, minimize, false)
}
pub(super) fn project_delivery(
    task: &AgentTask,
    minimize: impl FnMut(&str) -> Result<RecoveryText, &'static str>,
) -> Result<NativeCheckpoint, &'static str> {
    project_mode(task, minimize, true)
}
fn project_mode(
    task: &AgentTask,
    mut minimize: impl FnMut(&str) -> Result<RecoveryText, &'static str>,
    confirmed_delivery: bool,
) -> Result<NativeCheckpoint, &'static str> {
    let awaiting_delivery = (task.recovery_finalization.is_some()
        || task.completion_delivery_required)
        && task.core.state().status == "Completed"
        && !confirmed_delivery;
    let mut needs_input = false;
    let mut input_flags = Vec::new();
    let mut safe = |value: &str| -> Result<String, &'static str> {
        let minimized = minimize(value)?;
        if !bounded_text(&minimized.text, true) {
            return Err("invalid minimized task text");
        }
        needs_input |= minimized.needs_user_input;
        input_flags.push(minimized.needs_user_input);
        Ok(minimized.text)
    };
    let objective = safe(&task.objective)?;
    let strategy = safe(&task.instruction)?;
    let pending_text = task
        .pending_effect_expectation
        .as_ref()
        .map(|e| {
            safe(if task.pending_typed_expectation.is_some() {
                super::TYPED_HISTORY_HYPOTHESIS
            } else {
                &e.expected_effect
            })
        })
        .transpose()?;
    let mut attempts = Vec::new();
    for original in &task.attempt_ledger {
        let mut attempt = original.clone();
        if original.typed_expectation.is_some() {
            // A historical free-form model hypothesis may contain private text.
            // Its typed predicate summary is retained separately.
            attempt.hypothesis = safe(super::TYPED_HISTORY_HYPOTHESIS)?;
            attempt.expected_effect = safe(super::TYPED_HISTORY_HYPOTHESIS)?;
        } else {
            attempt.hypothesis = safe(&original.hypothesis)?;
            attempt.expected_effect = safe(&original.expected_effect)?;
        }
        attempt.strategy = safe(&original.strategy)?;
        attempt.target_id = None;
        attempt.retry_justification = None;
        if let Some(history) = &mut attempt.typed_expectation {
            history.minimize_for_checkpoint();
        }
        if let Some(evidence) = &mut attempt.evidence {
            evidence.basis = None;
        }
        attempts.push(attempt);
    }
    let mut goal = task.goal_reconciliation.clone();
    if let Some(requirement) = goal.as_mut().and_then(|g| g.next_requirement.as_mut()) {
        requirement.missing_delivery = safe(&requirement.missing_delivery)?;
        requirement.next_step = safe(&requirement.next_step)?;
    }
    let mut pending_expectation = task.pending_effect_expectation.clone();
    if let Some(expectation) = &mut pending_expectation {
        expectation.expected_effect = pending_text.clone().ok_or("missing expectation text")?;
    }
    let pending_action_id = task
        .pending_action
        .as_ref()
        .map(|(a, _)| a.action_id.clone())
        .or_else(|| pending_expectation.as_ref().map(|e| e.action_id.clone()));
    let latest = attempts.last();
    if pending_action_id
        .as_deref()
        .is_some_and(|action_id| latest.is_none_or(|attempt| attempt.action_id != action_id))
    {
        return Err("pending checkpoint action has no correlated ledger entry");
    }
    let stage = if latest.is_some_and(|a| a.completion_status.is_some()) {
        DispatchStage::GoalAssessed
    } else if latest.is_some_and(|a| a.assessed_at_ms.is_some()) {
        DispatchStage::EffectAssessed
    } else if latest.is_some_and(|a| a.operational_status.is_some()) {
        DispatchStage::OperationReported
    } else if task.pending_native_dispatch_started || task.pending_dispatch_reserved {
        DispatchStage::DispatchReserved
    } else if task.pending_authorized && pending_action_id.is_some() {
        DispatchStage::Authorized
    } else if pending_action_id.is_some() {
        DispatchStage::Proposed
    } else {
        DispatchStage::Planning
    };
    // A completed historical attempt remains correlatable even after the live
    // pending action is retired; it never reconstructs a command.
    let pending_action_id = if stage == DispatchStage::Planning {
        None
    } else {
        pending_action_id.or_else(|| latest.map(|a| a.action_id.clone()))
    };
    let status = task.core.state();
    let mut disposition = match status.status.as_str() {
        "Completed" if awaiting_delivery => CheckpointDisposition::Suspended,
        "Completed" => CheckpointDisposition::Completed,
        "Failed" => CheckpointDisposition::Failed,
        "Cancelled" => CheckpointDisposition::Cancelled,
        "Suspended" | "Paused" | "WaitingForHelp" => CheckpointDisposition::Suspended,
        "Planning" | "Executing" | "WaitingApproval" => CheckpointDisposition::Active,
        _ => return Err("task has no recoverable execution state"),
    };
    if task.cancelled.load(Ordering::Relaxed)
        && matches!(
            disposition,
            CheckpointDisposition::Active | CheckpointDisposition::Suspended
        )
    {
        disposition = CheckpointDisposition::Cancelled;
    }
    let state = OperationalCheckpoint {
        schema_version: 1,
        profile_id: task.profile_id.clone(),
        task_id: status.task_id,
        objective_revision: task.objective_revision,
        disposition,
        objective: RecoveryText {
            text: objective,
            needs_user_input: needs_input,
        },
        strategy: RecoveryText {
            text: strategy,
            needs_user_input: input_flags[1],
        },
        budget: RecoveryBudget {
            action_used: status.step_count,
            action_limit: task.max_steps,
            planning_used: task.planning_calls_used,
            planning_limit: task.planning_calls_limit,
        },
        action_sequence: task.action_sequence,
        stage,
        pending_action_id,
        pending_expectation: pending_text.map(|text| RecoveryText {
            text,
            needs_user_input: input_flags[2],
        }),
        counters: recovery_counters(task),
        attempts: Vec::new(),
        last_delivery: goal.as_ref().map(|g| g.status),
    };
    // Equal sanitized strings do not prove equal private values. Compare the
    // live reference-bearing source while its exact identity is still known.
    let objective_input_coverage = Some(!input_flags.iter().enumerate().any(|(index, missing)| {
        *missing && index != 0 && !(index == 1 && task.instruction == task.objective)
    }));
    let checkpoint = NativeCheckpoint {
        schema_version: 1,
        objective_input_coverage,
        input_requirements: Some(input_flags),
        state,
        history: NativeHistory {
            navigation_requested: task.navigation_requested,
            storage_scope: task.storage_scope.clone(),
            tab_id: task.tab_id.clone(),
            window_id: task.window_id.clone(),
            observation_generation: task.observation.as_ref().map_or(0, |o| o.generation),
            observation_fingerprint: task.observation.as_ref().map(|o| o.fingerprint.clone()),
            verification_limits: task.verification_limits,
            failures: task.failures,
            repeated_without_progress: task.repeated_without_progress,
            last_effect_changed: task.last_effect_changed,
            last_effect_oscillated: task.last_effect_oscillated,
            last_inference_failure: task.last_inference_failure,
            requires_independent_recovery: task.requires_independent_recovery || awaiting_delivery,
            user_assisted: task.user_assisted,
            recent_observations: task.recent_observations.iter().cloned().collect(),
            attempts,
            repetition: task.repetition_gate.recovery_entries(),
            signals: task.recovery_signals.iter().cloned().collect(),
            goal,
            pending_expectation,
            experience_outcomes: task.experience_outcomes.clone(),
        },
    };
    checkpoint.validate_record()?;
    Ok(checkpoint)
}

/// Prospective snapshot only. Actual live history/core are installed after CAS/readback.
pub(super) fn project_recovery_finalization(
    task: &AgentTask,
    mut minimize: impl FnMut(&str) -> Result<RecoveryText, &'static str>,
) -> Result<NativeCheckpoint, &'static str> {
    let mut record = project(task, &mut minimize)?;
    let context = task
        .recovery_admission
        .as_ref()
        .ok_or("recovery admission missing")?;
    let assessment = context
        .goal_assessment
        .as_ref()
        .ok_or("current recovery goal required")?;
    let had_pending = record.state.pending_expectation.is_some();
    let had_next = record
        .history
        .goal
        .as_ref()
        .is_some_and(|g| g.next_requirement.is_some());
    if let Some(flags) = record.input_requirements.as_mut() {
        if had_next {
            flags.truncate(flags.len() - 2);
        }
        if had_pending {
            flags.remove(2);
        }
    }
    let mut goal = GoalReconciliation {
        objective_revision: assessment.objective_revision,
        generation: assessment.generation,
        observation_fingerprint: assessment.observation_fingerprint.clone(),
        status: assessment.status.ok_or("recovery goal status required")?,
        next_requirement: assessment.next_requirement.clone(),
    };
    if let Some(next) = &mut goal.next_requirement {
        for field in [&mut next.missing_delivery, &mut next.next_step] {
            let text = minimize(field)?;
            if text.needs_user_input {
                record.objective_input_coverage = Some(false);
            }
            if let Some(flags) = record.input_requirements.as_mut() {
                flags.push(text.needs_user_input);
            }
            record.state.objective.needs_user_input |= text.needs_user_input;
            *field = text.text;
        }
    }
    if let Some(effect) = &context.effect_assessment {
        let attempt = record
            .history
            .attempts
            .iter_mut()
            .find(|a| {
                a.action_id == effect.action_id && a.objective_revision == effect.objective_revision
            })
            .ok_or("historical effect attempt missing")?;
        attempt.effect = Some(EffectStatus::Uncertain);
        attempt.impact = Some(effect.impact);
        attempt.completion_status = Some(goal.status);
        attempt.close_reason = Some("operational_recovery_effect_uncertain".into());
        if let Some(attempt) = record.state.attempts.iter_mut().find(|a| {
            a.action_id == effect.action_id && a.objective_revision == effect.objective_revision
        }) {
            attempt.effect = Some(EffectStatus::Uncertain);
            attempt.delivery = Some(goal.status);
        }
    }
    // A crash at any point still offers an explicit recovery decision. The live
    // status is installed separately; the durable row never grants execution.
    record.state.disposition = CheckpointDisposition::Suspended;
    record.state.pending_action_id = record.history.attempts.last().map(|a| a.action_id.clone());
    record.state.stage = if record.state.pending_action_id.is_some() {
        DispatchStage::GoalAssessed
    } else {
        DispatchStage::Planning
    };
    record.state.pending_expectation = None;
    record.state.last_delivery = Some(goal.status);
    record.history.pending_expectation = None;
    record.history.goal = Some(goal);
    record.history.requires_independent_recovery = true;
    record.history.last_effect_changed = false;
    record.history.last_effect_oscillated = false;
    if let Some(flags) = &record.input_requirements {
        record.state.objective.needs_user_input = flags.iter().any(|flag| *flag);
    }
    record.validate_record()?;
    Ok(record)
}
impl NativeCheckpoint {
    pub(super) fn install_reconciled_history(&self, task: &mut AgentTask) {
        // A minimized durable row must not replace references restored only in
        // this live owner. After a crash the row still requests the input again.
        if task
            .recovery_admission
            .as_ref()
            .is_none_or(|context| context.receipt.source.reentry.is_none())
        {
            task.objective = self.state.objective.text.clone();
            task.instruction = self.state.strategy.text.clone();
        }
        let field_reentry = task.recovery_admission.as_ref().is_some_and(|context| {
            context
                .receipt
                .source
                .reentry
                .as_ref()
                .is_some_and(|input| input.fields.is_some())
        });
        let live_attempts = if field_reentry {
            Some(task.attempt_ledger.clone())
        } else {
            None
        };
        let live_next = if field_reentry {
            task.recovery_admission
                .as_ref()
                .and_then(|context| context.goal_assessment.as_ref())
                .and_then(|goal| goal.next_requirement.clone())
        } else {
            None
        };
        task.attempt_ledger = self.history.attempts.clone().into();
        task.goal_reconciliation = self.history.goal.clone();
        if let Some(live) = live_attempts {
            let preserve = |target: &mut String, source: &String| {
                if operational_persistence::retire_references(source).text == *target {
                    *target = source.clone();
                }
            };
            for attempt in &mut task.attempt_ledger {
                if let Some(original) = live.iter().find(|old| {
                    old.action_id == attempt.action_id
                        && old.objective_revision == attempt.objective_revision
                }) {
                    preserve(&mut attempt.hypothesis, &original.hypothesis);
                    preserve(&mut attempt.expected_effect, &original.expected_effect);
                    preserve(&mut attempt.strategy, &original.strategy);
                }
            }
            if let Some((next, source)) = task
                .goal_reconciliation
                .as_mut()
                .and_then(|goal| goal.next_requirement.as_mut())
                .zip(live_next.as_ref())
            {
                preserve(&mut next.missing_delivery, &source.missing_delivery);
                preserve(&mut next.next_step, &source.next_step);
            }
        }
        task.awaiting_effect_observation = false;
        task.requires_independent_recovery = false;
        task.last_confirmed_effect = None;
        task.last_effect_changed = false;
        task.last_effect_oscillated = false;
    }
}

/// Still not registered as a live task: the service must atomically check task
/// identity/tab ownership and install its cancellation handle and recovery gate.
pub(super) struct ReconstructedTask {
    pub task: AgentTask,
    pub observation_floor: u64,
    pub prior_stage: DispatchStage,
    pub historical_expectation: Option<ActionExpectation>,
}

impl ReconstructedTask {
    pub(super) fn restore_input_fields(
        &mut self,
        source: &NativeCheckpoint,
        input: &operational_recovery_admission::ReentryReferences,
    ) -> Result<(), &'static str> {
        if source.input_requirements.is_none() {
            return Err("complete recovery input provenance unavailable");
        }
        let fields = input
            .fields
            .as_ref()
            .ok_or("recovery input field set absent")?;
        self.task
            .core
            .bind_recovery_input_fields(source.input_fields())
            .map_err(|_| "recovery input source cannot be bound")?;
        self.task
            .core
            .validate_recovery_decision_with_fields(&input.objective, fields)
            .map_err(|_| "recovery input does not restore exact fields")?;
        let value = |id: &str| {
            fields
                .iter()
                .find(|f| f.id == id)
                .map(|f| f.text.clone())
                .ok_or("recovery input field missing")
        };
        self.task.objective = input.objective.clone();
        self.task.instruction = value("strategy")?;
        if let Some(expectation) = &mut self.historical_expectation {
            expectation.expected_effect = value("pending_expectation")?;
        }
        for attempt in &mut self.task.attempt_ledger {
            attempt.hypothesis = value(&format!("attempt:{}:hypothesis", attempt.action_id))?;
            attempt.expected_effect =
                value(&format!("attempt:{}:expected_effect", attempt.action_id))?;
            attempt.strategy = value(&format!("attempt:{}:strategy", attempt.action_id))?;
        }
        if let Some(next) = self
            .task
            .goal_reconciliation
            .as_mut()
            .and_then(|g| g.next_requirement.as_mut())
        {
            next.missing_delivery = value("next_requirement:missing_delivery")?;
            next.next_step = value("next_requirement:next_step")?;
        }
        Ok(())
    }
}

pub(super) fn reconstruct(
    loaded: &NativeLoaded,
    target: &oyvyo_core::terminal_task_continuation::TerminalContinuationTarget,
    cloud_enabled: bool,
) -> Result<ReconstructedTask, &'static str> {
    loaded.checkpoint.validate_record()?;
    let NativeCheckpoint {
        state, history: h, ..
    } = &loaded.checkpoint;
    if target.profile_id != state.profile_id || !id(&target.tab_id) || !id(&target.window_id) {
        return Err("invalid recovery destination");
    }
    let mut core_state = state.clone();
    // A current projection proved that the strategy uses the exact same live
    // references as the objective. Do not infer this from legacy redacted text.
    if loaded.checkpoint.objective_input_coverage == Some(true) {
        core_state.strategy.needs_user_input = false;
    }
    let core = AgentRuntimeCore::recover_checkpoint(
        &LoadedCheckpoint {
            checkpoint: core_state,
            revision: loaded.revision,
            recovered_previous: loaded.recovered_previous,
        },
        cloud_enabled,
    )
    .map_err(|_| "task checkpoint cannot be reconstituted")?;
    let counters = &state.counters;
    let mut repetition_gate = repetition_gate::RepetitionGate::from_recovery_entries(
        &h.repetition,
        state.objective_revision,
        state.action_sequence,
    )?;
    for attempt in &h.attempts {
        if attempt.typed_expectation.is_some() {
            repetition_gate.mark_old_typed_history(&attempt.action_id);
        }
    }
    let uncertain = matches!(
        state.stage,
        DispatchStage::Authorized
            | DispatchStage::DispatchReserved
            | DispatchStage::OperationReported
    );
    let task = AgentTask {
        recovery_admission: None,
        recovery_finalization: None,
        completion_delivery_required: false,
        ordinary_completion_delivery: None,
        storage_scope: h.storage_scope.clone(),
        core,
        max_steps: state.budget.action_limit,
        planning_calls_used: state.budget.planning_used,
        planning_calls_limit: state.budget.planning_limit,
        objective: state.objective.text.clone(),
        objective_revision: state.objective_revision,
        instruction: state.strategy.text.clone(),
        conversation_references: None,
        attachment_fields: Vec::new(),
        initial_search_url: None,
        opening_source_url: None,
        reading_source_urls: Vec::new(),
        navigation_requested: h.navigation_requested,
        permission_rules: Vec::new(),
        profile_id: state.profile_id.clone(),
        tab_id: target.tab_id.clone(),
        window_id: Some(target.window_id.clone()),
        observation: None,
        pending_action: None,
        action_sequence: state.action_sequence,
        planning_receipt: None,
        pending_risk: None,
        pending_permission: None,
        pending_authorized: false,
        pending_native_dispatch_started: false,
        pending_dispatch_reserved: false,
        native_readback_authority: None,
        native_assessed_action: None,
        terminal_window_close: None,
        terminal_continuation: None,
        failures: h.failures,
        previous_action_signature: None,
        previous_observation_signature: None,
        repetition_gate,
        repeated_without_progress: h.repeated_without_progress,
        recent_observations: h.recent_observations.iter().cloned().collect(),
        awaiting_effect_observation: uncertain,
        last_effect_changed: h.last_effect_changed,
        last_effect_oscillated: h.last_effect_oscillated,
        external_recovery_status: counters.external_status,
        external_recovery_available: false,
        inference_failures: counters.inference.clone(),
        diagnostic_trace: crate::recovery_diagnostics::Trace::default(),
        failure_breakdown: protocol::RecoveryFailureBreakdown {
            diagnostic_trace: None,
            schema_version: 1,
            total_provider_failures: counters.total_provider_failures,
            round_provider_failures: counters.round_provider_failures,
            total_proposal_rejections: counters.total_proposal_rejections,
            round_proposal_rejections: counters.round_proposal_rejections,
        },
        recovery_round: counters.recovery_round,
        round_local_failures: counters.round_local_failures,
        round_external_attempts: counters.round_external_attempts,
        round_external_failures: counters.round_external_failures,
        last_inference_failure: h.last_inference_failure,
        assistance_reason: None,
        human_assistance_witness: None,
        verification_limits: h.verification_limits,
        pending_expectation: None,
        pending_effect_expectation: None,
        pending_typed_expectation: None,
        pending_completion_proposal: None,
        last_goal_assessment_failure: None,
        goal_reconciliation: h.goal.clone(),
        requires_independent_recovery: h.requires_independent_recovery || uncertain,
        last_confirmed_effect: None,
        last_experience_outcome_index: None,
        objective_tokens: objective_tokens(&state.objective.text),
        relevant_experiences: Vec::new(),
        experience_outcomes: h.experience_outcomes.clone(),
        attempt_ledger: h.attempts.iter().cloned().collect(),
        recovery_signals: h.signals.iter().cloned().collect(),
        recovery_signal_sequence: counters.signal_sequence,
        user_assisted: h.user_assisted,
        explicit_completion_quote: None,
        cancelled: Arc::new(AtomicBool::new(false)),
    };
    Ok(ReconstructedTask {
        task,
        observation_floor: h.observation_generation,
        prior_stage: state.stage,
        historical_expectation: h.pending_expectation.clone(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use oyvyo_core::terminal_task_continuation::TerminalContinuationTarget;
    use std::sync::atomic::AtomicU64;
    static NEXT: AtomicU64 = AtomicU64::new(0);

    fn destination() -> TerminalContinuationTarget {
        TerminalContinuationTarget {
            profile_id: "profile".into(),
            tab_id: "fresh-tab".into(),
            window_id: "fresh-window".into(),
        }
    }
    fn minimize(value: &str) -> Result<RecoveryText, &'static str> {
        Ok(RecoveryText {
            text: value.replace("raw-secret-sentinel", "[redacted]"),
            needs_user_input: false,
        })
    }
    #[test]
    fn chat_excerpts_inform_live_planning_and_are_excluded_from_recovery() {
        let mut original = task();
        original.conversation_references = Some(r#"["session-only-excerpt"]"#.into());
        assert!(super::super::reconciliation_context(&original).contains("session-only-excerpt"));
        let record = project(&original, minimize).unwrap();
        assert!(!serde_json::to_string(&record)
            .unwrap()
            .contains("session-only-excerpt"));
    }

    fn task() -> AgentTask {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task_with_window(
                "recover".into(),
                "Compare the public results".into(),
                false,
                "profile".into(),
                "old-tab".into(),
                Some("direct_local_action".into()),
                Some(40),
                vec![],
                Default::default(),
                Some("old-window".into())
            ),
            Response::AgentStarted { .. }
        ));
        let node = DOMNodePayload {
            target_id: 7,
            node_id: "ephemeral".into(),
            role: "button".into(),
            name: Some("Inspect".into()),
            description: None,
            value: Some("raw-secret-sentinel".into()),
            bounding_box: None,
            is_actionable: true,
            interaction_context: None,
        };
        assert!(matches!(
            service.observe(
                "recover".into(),
                "profile".into(),
                "old-tab".into(),
                5,
                "https://example.test/?raw-secret-sentinel".into(),
                "raw-secret-sentinel".into(),
                "raw-secret-sentinel".into(),
                vec![],
                vec![node]
            ),
            Response::AgentObserved { .. }
        ));
        let mut task = service.tasks.remove("recover").unwrap();
        let action = AgentActionCommand {
            action_id: task.allocate_action_id(5).unwrap(),
            action_type: "click".into(),
            target_id: Some(7),
            x: None,
            y: None,
            value: Some("raw-secret-sentinel".into()),
            thought: Some("Inspect the raw-secret-sentinel result".into()),
            effect_dependency: Some(ActionEffectDependency::Independent),
        };
        record_task_attempt(&mut task, &action, 5, "external_recovery", None);
        task.core.transition(AgentState::Executing).unwrap();
        task.pending_action = Some((action.clone(), 5));
        task.pending_authorized = true;
        task.pending_risk = Some(ActionRisk::Sensitive);
        task.pending_permission = Some(PermissionDecision::Allow);
        task.pending_effect_expectation = Some(ActionExpectation {
            task_id: "recover".into(),
            objective_revision: 1,
            action_id: action.action_id,
            observation_generation: 5,
            observation_fingerprint: task.observation.as_ref().unwrap().fingerprint.clone(),
            expected_effect: "Inspect raw-secret-sentinel".into(),
            required_evidence: vec!["page_observation".into()],
        });
        task.pending_expectation = Some("Inspect raw-secret-sentinel".into());
        task.instruction = "Inspect raw-secret-sentinel before continuing".into();
        task.permission_rules = vec![PermissionRule {
            action_type: None,
            host: None,
            decision: PermissionDecision::Allow,
            reason: "raw-secret-sentinel".into(),
        }];
        task.planning_calls_used = 17;
        task.record_local_failure();
        task.recovery_round = 2;
        task.repeated_without_progress = 3;
        task.requires_independent_recovery = true;
        task.user_assisted = true;
        task.external_recovery_status = ExternalRecoveryStatus::ProposalReceived;
        task.goal_reconciliation = Some(GoalReconciliation {
            objective_revision: 1,
            generation: 5,
            observation_fingerprint: task.observation.as_ref().unwrap().fingerprint.clone(),
            status: TaskCompletionStatus::Pending,
            next_requirement: Some(TaskNextRequirement {
                source_id: None,
                read: None,
                kind: oyvyo_core::types::NextRequirementKind::Observation,
                missing_delivery: "Inspect raw-secret-sentinel".into(),
                next_step: "Read raw-secret-sentinel".into(),
            }),
        });
        task.recovery_signal_sequence = 1;
        task.recovery_signals.push_back(recovery_diagnosis::Signal {
            sequence: 1,
            objective_revision: 1,
            generation: Some(5),
            observation_fingerprint: Some(task.observation.as_ref().unwrap().fingerprint.clone()),
            kind: "RepeatedAction".into(),
            route: "local".into(),
            operation_sha256: None,
            expectation_sha256: None,
        });
        task.experience_outcomes.push(ExperienceOutcome {
            action_type: "human_intervention".into(),
            effect: "changed".into(),
            source: "human".into(),
        });
        task
    }
    fn load_memory(record: &NativeCheckpoint) -> NativeLoaded {
        let mut journal = NativeJournal::private("profile").unwrap();
        journal.save(record, 0).unwrap();
        journal.load("recover").unwrap().unwrap()
    }

    #[test]
    fn objective_coverage_uses_live_reference_identity_before_redaction() {
        let first = format!("[private-input:v1:{}]", "a".repeat(32));
        let second = format!("[private-input:v1:{}]", "b".repeat(32));
        for scenario in ["shared", "distinct", "public"] {
            let mut service = AgentService::default();
            assert!(matches!(
                service.start_task(
                    "coverage".into(),
                    format!("Use {first}"),
                    false,
                    "profile".into(),
                    "tab".into(),
                    Some("direct_local_action".into()),
                    Some(40),
                    vec![]
                ),
                Response::AgentStarted { .. }
            ));
            let mut task = service.tasks.remove("coverage").unwrap();
            task.instruction = match scenario {
                "distinct" => format!("Use {second}"),
                "public" => "Never submit".into(),
                _ => task.objective.clone(),
            };
            let record = project(&task, |text| {
                Ok(RecoveryText {
                    text: text
                        .replace(&first, "[redacted]")
                        .replace(&second, "[redacted]"),
                    needs_user_input: text.contains("[private-input:"),
                })
            })
            .unwrap();
            assert_eq!(
                record.objective_input_coverage,
                Some(scenario != "distinct")
            );
            assert_eq!(record.state.strategy.needs_user_input, scenario != "public");
            if scenario == "distinct" {
                assert_eq!(record.state.objective.text, record.state.strategy.text);
                assert!(record.validate_objective_reentry().is_err());
            } else {
                record.validate_objective_reentry().unwrap();
            }
            let mut legacy = serde_json::to_value(&record).unwrap();
            legacy
                .as_object_mut()
                .unwrap()
                .remove("objective_input_coverage");
            let legacy: NativeCheckpoint = serde_json::from_value(legacy).unwrap();
            legacy.validate_record().unwrap();
            if scenario != "public" {
                assert!(legacy.validate_objective_reentry().is_err());
            }
        }
    }

    #[test]
    fn additional_missing_flags_without_a_marker_cannot_be_excused_by_objective_input() {
        let original = task();
        let record = project(&original, |text| {
            Ok(RecoveryText {
                text: text.replace("raw-secret-sentinel", "removed"),
                needs_user_input: text.contains("raw-secret-sentinel"),
            })
        })
        .unwrap();
        assert_eq!(record.objective_input_coverage, Some(false));
        assert!(record.validate_objective_reentry().is_err());
        let mut forged = serde_json::to_value(&record).unwrap();
        forged["objective_input_coverage"] = true.into();
        let forged: NativeCheckpoint = serde_json::from_value(forged).unwrap();
        assert!(forged.validate_record().is_err());
    }

    #[test]
    fn recovery_input_fields_keep_all_templates_and_exact_dependency_flags() {
        let original = task();
        let record = project(&original, |text| {
            Ok(RecoveryText {
                text: text.replace("raw-secret-sentinel", "[redacted]"),
                needs_user_input: text.contains("raw-secret-sentinel"),
            })
        })
        .unwrap();
        let fields = record.input_fields();
        assert_eq!(fields.len(), 8);
        assert_eq!(fields[0].id, "objective");
        assert!(!fields[0].needs_user_input);
        assert_eq!(fields[1].id, "strategy");
        assert!(fields[1].needs_user_input);
        assert_eq!(fields[2].id, "pending_expectation");
        assert!(fields[2].needs_user_input);
        let action = &original.attempt_ledger[0].action_id;
        assert_eq!(fields[3].id, format!("attempt:{action}:hypothesis"));
        assert_eq!(fields[4].id, format!("attempt:{action}:expected_effect"));
        assert_eq!(fields[5].id, format!("attempt:{action}:strategy"));
        assert_eq!(fields[6].id, "next_requirement:missing_delivery");
        assert_eq!(fields[7].id, "next_requirement:next_step");
        assert!(fields[6].needs_user_input && fields[7].needs_user_input);
        assert!(!serde_json::to_string(&fields)
            .unwrap()
            .contains("raw-secret-sentinel"));
        let mut bad = record.clone();
        bad.input_requirements.as_mut().unwrap().pop();
        assert!(bad.validate_record().is_err());
        let mut bad = record.clone();
        bad.input_requirements.as_mut().unwrap().fill(false);
        assert!(bad.validate_record().is_err());
        let mut bad = record;
        bad.input_requirements.as_mut().unwrap()[1] = false;
        assert!(bad.validate_record().is_err());
    }

    #[test]
    fn legacy_input_catalog_does_not_invent_field_provenance() {
        let record = project(&task(), minimize).unwrap();
        let mut value = serde_json::to_value(&record).unwrap();
        value.as_object_mut().unwrap().remove("input_requirements");
        let legacy: NativeCheckpoint = serde_json::from_value(value).unwrap();
        legacy.validate_record().unwrap();
        let selection = operational_recovery_inputs::InputSelection {
            profile_id: "profile".into(),
            task_id: "recover".into(),
            objective_revision: 1,
            revision: 1,
            record_sha256: "a".repeat(64),
        };
        let reply = legacy.input_catalog(selection.clone()).unwrap();
        assert_eq!(reply.selection, selection);
        assert_eq!(
            reply.availability,
            operational_recovery_inputs::InputAvailability::LegacyCoverageUnavailable
        );
        assert!(reply.fields.is_empty());
    }

    #[test]
    fn native_task_disk_roundtrip_preserves_state_without_executable_authority() {
        let original = task();
        let record = project(&original, minimize).unwrap();
        let root = std::env::temp_dir().join(format!(
            "oyvyo-native-checkpoint-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("journal.sqlite3");
        {
            let mut journal = NativeJournal::open_normal(&path, "profile").unwrap();
            journal.save(&record, 0).unwrap();
        }
        let journal = NativeJournal::open_normal(&path, "profile").unwrap();
        let loaded = journal.load("recover").unwrap().unwrap();
        assert_eq!(loaded.checkpoint, record);
        let mut recovered = reconstruct(&loaded, &destination(), false).unwrap();
        let restored = &mut recovered.task;
        assert_eq!(restored.core.state().task_id, original.core.state().task_id);
        assert_eq!(restored.core.state().status, "Suspended");
        assert_eq!(
            restored.core.state().step_count,
            original.core.state().step_count
        );
        assert_eq!(
            (
                restored.max_steps,
                restored.planning_calls_used,
                restored.planning_calls_limit
            ),
            (original.max_steps, 17, original.planning_calls_limit)
        );
        assert_eq!(restored.inference_failures, original.inference_failures);
        assert_eq!(restored.recovery_round, 2);
        assert_eq!(restored.repeated_without_progress, 3);
        assert_eq!(restored.attempt_ledger.len(), original.attempt_ledger.len());
        assert_eq!(restored.recovery_signals, original.recovery_signals);
        assert_eq!(restored.recovery_signal_sequence, 1);
        assert_eq!(restored.recent_observations, original.recent_observations);
        assert_eq!(restored.experience_outcomes, original.experience_outcomes);
        assert!(restored.user_assisted);
        assert_eq!(restored.action_sequence, original.action_sequence);
        assert_eq!(restored.tab_id, "fresh-tab");
        assert_eq!(restored.window_id.as_deref(), Some("fresh-window"));
        assert_eq!(recovered.observation_floor, 5);
        assert_eq!(recovered.prior_stage, DispatchStage::Authorized);
        assert!(recovered.historical_expectation.is_some());
        assert!(restored.pending_action.is_none());
        assert!(!restored.pending_authorized);
        assert!(!restored.pending_native_dispatch_started);
        assert!(restored.pending_risk.is_none());
        assert!(restored.pending_permission.is_none());
        assert!(restored.permission_rules.is_empty());
        assert!(restored.observation.is_none());
        assert!(restored.core.state().active_url.is_empty());
        assert!(restored.core.state().last_action.is_none());
        assert!(restored.core.current_nodes().is_empty());
        assert!(restored.core.pop_action().is_none());
        assert!(restored.native_readback_authority.is_none());
        assert!(restored.human_assistance_witness.is_none());
        assert!(restored.pending_effect_expectation.is_none());
        assert!(restored.pending_completion_proposal.is_none());
        assert!(!restored.external_recovery_available);
        assert!(restored.requires_independent_recovery);
        assert!(restored.awaiting_effect_observation);
        assert!(restored.core.transition(AgentState::Planning).is_err());
        assert_eq!(restored.attempt_ledger[0].tab_id, "old-tab");
        assert!(restored.attempt_ledger[0].target_id.is_none());
        assert!(restored.attempt_ledger[0].retry_justification.is_none());
        let bytes = serde_json::to_string(&record).unwrap();
        assert!(!bytes.contains("raw-secret-sentinel"));
        for key in [
            "permission_rules",
            "pending_authorized",
            "page_text",
            "image_base64",
            "active_url",
            "native_readback_authority",
        ] {
            assert!(!bytes.contains(key), "{key}");
        }
        drop(journal);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn restored_navigation_intent_belongs_to_the_saved_objective() {
        for intent in [Some(true), Some(false), None] {
            let mut original = task();
            original.navigation_requested = intent;
            let record = project(&original, minimize).unwrap();
            let restored = reconstruct(&load_memory(&record), &destination(), false).unwrap();
            assert_eq!(restored.task.navigation_requested, intent);
            assert_eq!(restored.task.requests_navigation(), intent == Some(true));
        }
    }

    #[test]
    fn full_repetition_history_survives_beyond_the_compact_attempt_ledger() {
        let mut original = task();
        let state = repetition_gate::material_state(
            original.observation.as_ref().unwrap(),
            original.core.current_nodes(),
        );
        let action = original.pending_action.as_ref().unwrap().0.clone();
        let key = repetition_gate::action_key(&action, original.core.current_nodes());
        for n in 2..=4096 {
            original.repetition_gate.remember(
                &format!("history-{n}"),
                1,
                &state,
                &key,
                Some("same expectation"),
                None,
            );
        }
        original.action_sequence = 4096;
        let record = project(&original, minimize).unwrap();
        assert_eq!(record.history.repetition.len(), 4096);
        assert_eq!(record.history.attempts.len(), 1);
        let bytes = serde_json::to_vec(&record).unwrap();
        assert!(bytes.len() > 128 * 1024);
        assert!(bytes.len() < NativeCheckpoint::max_record_bytes());
        let recovered = reconstruct(&load_memory(&record), &destination(), false).unwrap();
        assert!(recovered.task.repetition_gate.full());
        assert!(recovered
            .task
            .repetition_gate
            .repeated(1, &state, &key, Some("same expectation"), None)
            .is_some());
        assert!(recovered
            .task
            .repetition_gate
            .context_for_attempt(&action.action_id, 1)
            .is_none());
        assert!(recovered
            .task
            .repetition_gate
            .visual_witness(&action.action_id, 1)
            .is_none());
    }

    #[test]
    fn frames_retry_proofs_and_visual_authority_are_retired_but_comparison_hashes_remain() {
        let mut original = task();
        let action = original.pending_action.as_ref().unwrap().0.clone();
        original.repetition_gate.attach_visual_witness(
            &action.action_id,
            repetition_gate::VisualWitness {
                generation: 5,
                fingerprint: original.observation.as_ref().unwrap().fingerprint.clone(),
                policy_revision: "retired-policy-sentinel".into(),
                capability_proof_id: "retired-capability-sentinel".into(),
                file_sha256: "a".repeat(64),
                pixels_sha256: "b".repeat(64),
            },
        );
        assert!(original
            .repetition_gate
            .context_for_attempt(&action.action_id, 1)
            .is_some());
        let record = project(&original, minimize).unwrap();
        let json = serde_json::to_string(&record).unwrap();
        assert!(!json.contains("retired-policy-sentinel"));
        assert!(!json.contains("retired-capability-sentinel"));
        assert!(!json.contains("raw-secret-sentinel"));
        let recovered = reconstruct(&load_memory(&record), &destination(), false).unwrap();
        assert!(recovered
            .task
            .repetition_gate
            .visual_witness(&action.action_id, 1)
            .is_none());
        assert!(recovered
            .task
            .repetition_gate
            .context_for_attempt(&action.action_id, 1)
            .is_none());
        assert_eq!(
            recovered.task.repetition_gate.recovery_entries(),
            record.history.repetition
        );
    }

    #[test]
    fn typed_history_roundtrips_without_recreating_authority_or_exposing_literals() {
        use oyvyo_core::observable_expectation::{Predicate, Proposal, Subject, TextValue};
        let mut original = task();
        let proposal = Proposal {
            schema_version: 1,
            subject: Subject::Document {},
            predicate: Predicate::TextAppears {
                value: TextValue::Public {
                    text: "private-history-sentinel".into(),
                },
            },
        };
        original
            .attempt_ledger
            .back_mut()
            .unwrap()
            .typed_expectation = Some(crate::typed_attempt_history::History::capture(
            &proposal, None,
        ));
        let record = project(&original, minimize).unwrap();
        let wire = serde_json::to_string(&record).unwrap();
        assert!(!wire.contains("private-history-sentinel"));
        let decoded: NativeCheckpoint = serde_json::from_str(&wire).unwrap();
        decoded.validate_record().unwrap();
        let recovered = reconstruct(&load_memory(&decoded), &destination(), false).unwrap();
        assert!(recovered.task.pending_typed_expectation.is_none());
        assert!(recovered.task.last_confirmed_effect.is_none());
        assert!(recovered.task.pending_action.is_none());
        assert!(recovered.task.requires_independent_recovery);
        assert!(recovered
            .task
            .attempt_ledger
            .back()
            .unwrap()
            .typed_expectation
            .is_some());
        let advisory = compact_attempt_ledger(&recovered.task.attempt_ledger, 850);
        assert!(advisory.contains("typed predicate (historical only)=document text appears"));
        assert!(advisory.contains("observed result=not recorded"));
        assert!(!advisory.contains("private-history-sentinel"));
        let mut forged = serde_json::to_value(&decoded).unwrap();
        forged["history"]["attempts"][0]["typed_expectation"]["authority"] = "current".into();
        assert!(serde_json::from_value::<NativeCheckpoint>(forged).is_err());
    }

    #[test]
    fn typed_native_history_recovers_as_advice_without_resource_or_predicate_authority() {
        use oyvyo_core::observable_expectation::{NativePredicate, Predicate, Proposal, Subject};
        for (resource, state, withheld) in [
            (
                "zoom",
                NativePredicate::ZoomEquals { factor: 1.375 },
                "1.375",
            ),
            (
                "tabs",
                NativePredicate::TabAbsent {
                    tab_id: "private-tab-sentinel".into(),
                },
                "private-tab-sentinel",
            ),
        ] {
            let mut original = task();
            let proposal = Proposal {
                schema_version: 1,
                subject: Subject::NativeResource {
                    resource_id: resource.into(),
                },
                predicate: Predicate::NativeState { state },
            };
            original
                .attempt_ledger
                .back_mut()
                .unwrap()
                .typed_expectation = Some(crate::typed_attempt_history::History::capture(
                &proposal, None,
            ));
            let record = project(&original, minimize).unwrap();
            let wire = serde_json::to_string(&record).unwrap();
            assert!(!wire.contains(withheld));
            let decoded: NativeCheckpoint = serde_json::from_str(&wire).unwrap();
            decoded.validate_record().unwrap();
            let recovered = reconstruct(&load_memory(&decoded), &destination(), false).unwrap();
            assert!(recovered.task.pending_typed_expectation.is_none());
            assert!(recovered.task.pending_action.is_none());
            assert!(recovered.task.requires_independent_recovery);
            let advisory = compact_attempt_ledger(&recovered.task.attempt_ledger, 850);
            assert!(advisory.contains("typed predicate (historical only)=native resource state"));
            assert!(!advisory.contains(withheld));
        }
    }

    #[test]
    fn old_typed_history_blocks_uncomparable_legacy_retry_after_recovery() {
        use oyvyo_core::observable_expectation::{Predicate, Proposal, Subject, TextValue};
        let mut original = task();
        let proposal = Proposal {
            schema_version: 1,
            subject: Subject::Document {},
            predicate: Predicate::TextAppears {
                value: TextValue::Public {
                    text: "result".into(),
                },
            },
        };
        original
            .attempt_ledger
            .back_mut()
            .unwrap()
            .typed_expectation = Some(crate::typed_attempt_history::History::capture(
            &proposal, None,
        ));
        let action = original.pending_action.as_ref().unwrap().0.clone();
        let key = repetition_gate::action_key(&action, original.core.current_nodes());
        let checkpoint = project(&original, minimize).unwrap();
        let recovered = reconstruct(&load_memory(&checkpoint), &destination(), false).unwrap();
        assert!(recovered
            .task
            .repetition_gate
            .repeated_with_states(1, &"f".repeat(64), None, &key, None, None, None, None)
            .is_some());
    }

    #[test]
    fn typed_history_accepts_older_boolean_value_without_exposing_it_to_planner() {
        use oyvyo_core::observable_expectation::{
            ControlProperty, ControlValue, Predicate, Proposal, Subject,
        };
        let mut original = task();
        let proposal = Proposal {
            schema_version: 1,
            subject: Subject::Control { target_id: 7 },
            predicate: Predicate::ControlPropertyEquals {
                property: ControlProperty::Checked,
                value: ControlValue::Boolean { value: true },
            },
        };
        original
            .attempt_ledger
            .back_mut()
            .unwrap()
            .typed_expectation = Some(crate::typed_attempt_history::History::capture(
            &proposal,
            Some("synthetic-node-identity"),
        ));
        let record = project(&original, minimize).unwrap();
        let mut wire = serde_json::to_value(&record).unwrap();
        wire["history"]["attempts"][0]["typed_expectation"]["predicate"]["boolean"] = true.into();
        wire["history"]["attempts"][0]["typed_expectation"]["proposal_sha256"] =
            "a".repeat(64).into();
        let decoded: NativeCheckpoint = serde_json::from_value(wire.clone()).unwrap();
        decoded.validate_record().unwrap();
        let recovered = reconstruct(&load_memory(&decoded), &destination(), false).unwrap();
        let advisory = compact_attempt_ledger(&recovered.task.attempt_ledger, 850);
        assert!(advisory.contains("control checked equals a withheld boolean"));
        assert!(!advisory.contains("boolean=true"));
        original
            .attempt_ledger
            .back_mut()
            .unwrap()
            .typed_expectation = decoded.history.attempts[0].typed_expectation.clone();
        original.attempt_ledger.back_mut().unwrap().hypothesis =
            "sensitive-hypothesis-sentinel".into();
        original.attempt_ledger.back_mut().unwrap().expected_effect =
            "sensitive-effect-sentinel".into();
        assert!(!compact_attempt_ledger(&original.attempt_ledger, 850)
            .contains("sensitive-hypothesis-sentinel"));
        let projected = serde_json::to_value(project(&original, minimize).unwrap()).unwrap();
        let history = &projected["history"]["attempts"][0]["typed_expectation"];
        assert!(history.get("proposal_sha256").is_none());
        assert!(history["predicate"]["boolean"].is_null());
        assert!(!projected
            .to_string()
            .contains("sensitive-hypothesis-sentinel"));
        assert!(!projected.to_string().contains("sensitive-effect-sentinel"));
        assert_eq!(
            decoded.history.attempts[0]
                .typed_expectation
                .as_ref()
                .unwrap(),
            original
                .attempt_ledger
                .back()
                .unwrap()
                .typed_expectation
                .as_ref()
                .unwrap()
        );
        wire["history"]["attempts"][0]["typed_expectation"]["predicate"]["property"] =
            "value".into();
        let invalid: NativeCheckpoint = serde_json::from_value(wire).unwrap();
        assert!(invalid.validate_record().is_err());
    }

    #[test]
    fn typed_history_rejects_forged_after_status_and_unknown_fields() {
        use oyvyo_core::observable_expectation::{Predicate, Proposal, Subject, TextValue};
        let mut original = task();
        let proposal = Proposal {
            schema_version: 1,
            subject: Subject::Document {},
            predicate: Predicate::TextAppears {
                value: TextValue::Public {
                    text: "result".into(),
                },
            },
        };
        original
            .attempt_ledger
            .back_mut()
            .unwrap()
            .typed_expectation = Some(crate::typed_attempt_history::History::capture(
            &proposal, None,
        ));
        let record = project(&original, minimize).unwrap();
        let mut forged = serde_json::to_value(&record).unwrap();
        forged["history"]["attempts"][0]["typed_expectation"]["after"] =
            serde_json::json!({"generation":6,"fingerprint":"a".repeat(64),"status":"satisfied"});
        let decoded: NativeCheckpoint = serde_json::from_value(forged).unwrap();
        assert!(decoded.validate_record().is_err());
        let mut forged = serde_json::to_value(&record).unwrap();
        let attempt = &mut forged["history"]["attempts"][0];
        attempt["effect"] = "confirmed".into();
        attempt["impact"] = "nonblocking".into();
        attempt["completion_status"] = "pending".into();
        attempt["close_reason"] = "operational_recovery_effect_uncertain".into();
        let decoded: NativeCheckpoint = serde_json::from_value(forged).unwrap();
        assert!(decoded.validate_record().is_err());
        let mut forged = serde_json::to_value(&record).unwrap();
        forged["history"]["attempts"][0]["typed_expectation"]["pending_authority"] = true.into();
        assert!(serde_json::from_value::<NativeCheckpoint>(forged).is_err());
    }

    #[test]
    fn stage_projection_distinguishes_proposal_authorization_dispatch_and_assessment() {
        let mut original = task();
        original.pending_authorized = false;
        assert_eq!(
            project(&original, minimize).unwrap().state.stage,
            DispatchStage::Proposed
        );
        original.pending_authorized = true;
        assert_eq!(
            project(&original, minimize).unwrap().state.stage,
            DispatchStage::Authorized
        );
        original.pending_native_dispatch_started = true;
        assert_eq!(
            project(&original, minimize).unwrap().state.stage,
            DispatchStage::DispatchReserved
        );
        original
            .attempt_ledger
            .back_mut()
            .unwrap()
            .operational_status = Some(ActionExecutionStatus::Unknown);
        let record = project(&original, minimize).unwrap();
        assert_eq!(record.state.stage, DispatchStage::OperationReported);
        assert!(
            reconstruct(&load_memory(&record), &destination(), false)
                .unwrap()
                .task
                .requires_independent_recovery
        );
        original.attempt_ledger.back_mut().unwrap().assessed_at_ms = Some(1);
        assert_eq!(
            project(&original, minimize).unwrap().state.stage,
            DispatchStage::EffectAssessed
        );
        original
            .attempt_ledger
            .back_mut()
            .unwrap()
            .completion_status = Some(TaskCompletionStatus::Pending);
        assert_eq!(
            project(&original, minimize).unwrap().state.stage,
            DispatchStage::GoalAssessed
        );
    }

    #[test]
    fn redaction_loss_requires_new_information_and_failure_never_writes_a_partial_record() {
        let original = task();
        assert!(project(&original, |_| Err("redactor unavailable")).is_err());
        assert!(project(&original, |value| Ok(RecoveryText {
            text: value.into(),
            needs_user_input: false
        }))
        .is_ok());
        let record = project(&original, |value| {
            Ok(RecoveryText {
                text: value.replace("raw-secret-sentinel", "[redacted]"),
                needs_user_input: value.contains("raw-secret-sentinel"),
            })
        })
        .unwrap();
        let mut recovered = reconstruct(&load_memory(&record), &destination(), false).unwrap();
        assert!(recovered.task.core.accept_recovery_decision().is_err());
        assert!(recovered
            .task
            .core
            .reconcile_recovery_observation(Vec::new())
            .is_err());
        assert!(project(&original, |_| Ok(RecoveryText {
            text: "[private-input:retired]".into(),
            needs_user_input: false
        }))
        .is_err());
    }

    #[test]
    fn native_checkpoint_validates_full_envelope_and_scopes() {
        let mut untracked = task();
        untracked.pending_action.as_mut().unwrap().0.action_id = "untracked".into();
        assert!(project(&untracked, minimize).is_err());
        let record = project(&task(), minimize).unwrap();
        for key in ["permissions", "command", "targets", "screenshot"] {
            let mut value = serde_json::to_value(&record).unwrap();
            value["history"][key] = true.into();
            assert!(serde_json::from_value::<NativeCheckpoint>(value).is_err());
        }
        let mut invalid = record.clone();
        invalid.history.attempts[0].target_id = Some(7);
        assert!(invalid.validate_record().is_err());
        invalid = record.clone();
        invalid.history.attempts[0].observation_fingerprint = "bad".into();
        assert!(invalid.validate_record().is_err());
        invalid = record.clone();
        invalid.history.signals[0].sequence = 2;
        assert!(invalid.validate_record().is_err());
        invalid = record.clone();
        invalid.history.goal.as_mut().unwrap().generation = 6;
        assert!(invalid.validate_record().is_err());
        let mut foreign = destination();
        foreign.profile_id = "foreign".into();
        assert!(reconstruct(&load_memory(&record), &foreign, false).is_err());
        let mut loaded = load_memory(&record);
        loaded.recovered_previous = true;
        assert!(reconstruct(&loaded, &destination(), false).is_err());
        let mut terminal = record;
        terminal.state.disposition = CheckpointDisposition::Cancelled;
        assert!(reconstruct(&load_memory(&terminal), &destination(), false).is_err());
    }

    #[test]
    fn private_native_journal_is_volatile_and_cas_keeps_native_counters() {
        let mut original = task();
        let mut journal = NativeJournal::private("profile").unwrap();
        let first = project(&original, minimize).unwrap();
        journal.save(&first, 0).unwrap();
        original.planning_calls_used += 1;
        let next = project(&original, minimize).unwrap();
        journal.save(&next, 1).unwrap();
        assert!(journal.save(&first, 2).is_err());
        assert!(journal.save(&next, 1).is_err());
        assert_eq!(
            journal
                .load("recover")
                .unwrap()
                .unwrap()
                .checkpoint
                .state
                .budget
                .planning_used,
            18
        );
        drop(journal);
        assert!(NativeJournal::private("profile")
            .unwrap()
            .task_ids()
            .unwrap()
            .is_empty());
    }

    #[test]
    fn core_and_native_envelopes_cannot_be_mixed_in_the_same_journal() {
        let record = project(&task(), minimize).unwrap();
        let root = std::env::temp_dir().join(format!(
            "oyvyo-native-kind-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("journal.sqlite3");
        {
            let mut journal = oyvyo_core::operational_checkpoint::OperationalJournal::open_normal(
                &path, "profile",
            )
            .unwrap();
            journal.save(&record.state, 0).unwrap();
        }
        assert!(NativeJournal::open_normal(&path, "profile").is_err());
        {
            let journal = oyvyo_core::operational_checkpoint::OperationalJournal::open_normal(
                &path, "profile",
            )
            .unwrap();
            assert_eq!(
                journal.load("recover").unwrap().unwrap().checkpoint,
                record.state
            );
        }
        let native_path = root.join("native.sqlite3");
        {
            let mut journal = NativeJournal::open_normal(&native_path, "profile").unwrap();
            journal.save(&record, 0).unwrap();
        }
        assert!(
            oyvyo_core::operational_checkpoint::OperationalJournal::open_normal(
                &native_path,
                "profile"
            )
            .is_err()
        );
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn existing_service_operations_cannot_reauthorize_an_old_action_or_extend_recovery_budget() {
        let original = task();
        let action = original.pending_action.as_ref().unwrap().0.clone();
        let record = project(&original, minimize).unwrap();
        let recovered = reconstruct(&load_memory(&record), &destination(), false).unwrap();
        let mut service = AgentService::default();
        service.tasks.insert("recover".into(), recovered.task);
        let before = (
            service.tasks["recover"].max_steps,
            service.tasks["recover"].planning_calls_limit,
            service.tasks["recover"].planning_calls_used,
            service.tasks["recover"].core.state().step_count,
        );
        assert!(matches!(
            service.resolve_permission("recover".into(), 5, action.action_id.clone(), true, None),
            Response::AgentRejected { .. }
        ));
        assert!(matches!(
            service.action_result(
                "recover".into(),
                5,
                action,
                "old result".into(),
                "https://example.test".into(),
                true
            ),
            Response::AgentRejected { .. }
        ));
        assert!(matches!(
            service.resume_task("recover".into(), "profile".into(), "fresh-tab".into(), 40),
            Response::AgentRejected { .. }
        ));
        assert!(matches!(
            service.set_strategy("recover".into(), "Continue from the old action".into()),
            Response::AgentRejected { .. }
        ));
        assert!(matches!(
            service.next_action("recover".into()),
            Response::AgentRejected { .. }
        ));
        let task = &service.tasks["recover"];
        assert_eq!(
            (
                task.max_steps,
                task.planning_calls_limit,
                task.planning_calls_used,
                task.core.state().step_count
            ),
            before
        );
        assert_eq!(task.core.state().status, "Suspended");
        assert!(task.pending_action.is_none());
        assert!(!task.pending_authorized);
    }

    #[test]
    fn future_embedded_core_schema_is_not_downgraded_to_a_native_backup() {
        let record = project(&task(), minimize).unwrap();
        let root = std::env::temp_dir().join(format!(
            "oyvyo-native-future-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("journal.sqlite3");
        {
            let mut journal = NativeJournal::open_normal(&path, "profile").unwrap();
            journal.save(&record, 0).unwrap();
            journal.save(&record, 1).unwrap();
        }
        let mut value = serde_json::to_value(record).unwrap();
        value["state"]["schema_version"] = 2.into();
        let payload = serde_json::to_string(&value).unwrap();
        let checksum = format!("{:x}", Sha256::digest(payload.as_bytes()));
        {
            let connection = rusqlite::Connection::open(&path).unwrap();
            connection
                .execute(
                    "UPDATE checkpoints SET payload=?1,checksum=?2",
                    rusqlite::params![payload, checksum],
                )
                .unwrap();
        }
        let journal = NativeJournal::open_normal(&path, "profile").unwrap();
        assert!(journal.load("recover").is_err());
        drop(journal);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn storage_mode_roundtrip_preserves_scope_and_legacy_payload_is_memory_only() {
        for mode in [
            operational_persistence::StorageScope::Normal {
                profile_id: "profile".into(),
            },
            operational_persistence::StorageScope::Private {
                profile_id: "profile".into(),
                partition: "private:session".into(),
            },
        ] {
            let mut original = task();
            original.storage_scope = Some(mode.clone());
            let projected = project(&original, minimize).unwrap();
            let restored = reconstruct(&load_memory(&projected), &destination(), false).unwrap();
            assert_eq!(restored.task.storage_scope, Some(mode));
            let mut legacy = serde_json::to_value(&projected).unwrap();
            legacy["history"]
                .as_object_mut()
                .unwrap()
                .remove("storage_scope");
            let legacy: NativeCheckpoint = serde_json::from_value(legacy).unwrap();
            assert!(reconstruct(&load_memory(&legacy), &destination(), false)
                .unwrap()
                .task
                .storage_scope
                .is_none());
        }
    }

    #[test]
    fn page_dispatch_reservation_reconstructs_uncertain_without_live_authority() {
        let mut original = task();
        original.pending_dispatch_reserved = true;
        original.requires_independent_recovery = false;
        let record = project(&original, minimize).unwrap();
        assert_eq!(record.state.stage, DispatchStage::DispatchReserved);
        let restored = reconstruct(&load_memory(&record), &destination(), false).unwrap();
        assert!(restored.task.requires_independent_recovery);
        assert!(!restored.task.pending_dispatch_reserved);
        assert!(restored.task.pending_action.is_none());
        assert!(restored.task.observation.is_none());
        assert!(!restored.task.pending_authorized);
        assert_eq!(
            restored.task.core.state().step_count,
            original.core.state().step_count
        );
        assert_eq!(restored.task.core.state().status, "Suspended");
    }
}
