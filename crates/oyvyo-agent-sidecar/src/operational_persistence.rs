//! Host-mediated text minimization. The host can replace text only; task state,
//! budgets, scope, stage and history are always projected again by Rust.
use super::*;
use operational_task::{NativeCheckpoint, NativeJournal};
use oyvyo_core::operational_checkpoint::RecoveryText;

const MAX_RECOVERABLE_TASKS: usize = 128;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum StorageScope {
    Normal {
        profile_id: String,
    },
    Private {
        profile_id: String,
        partition: String,
    },
}
impl StorageScope {
    pub fn profile_id(&self) -> &str {
        match self {
            Self::Normal { profile_id } | Self::Private { profile_id, .. } => profile_id,
        }
    }
    pub fn validate(&self) -> Result<(), &'static str> {
        if !id(self.profile_id()) {
            return Err("invalid checkpoint profile");
        }
        if let Self::Private { partition, .. } = self {
            if !partition.strip_prefix("private:").is_some_and(id) {
                return Err("invalid private checkpoint partition");
            }
        }
        Ok(())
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
fn digest<T: Serialize>(value: &T) -> Result<String, &'static str> {
    Ok(format!(
        "{:x}",
        Sha256::digest(serde_json::to_vec(value).map_err(|_| "checkpoint digest unavailable")?)
    ))
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "phase", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum CheckpointRequest {
    Prepare {
        storage: StorageScope,
    },
    Commit {
        storage: StorageScope,
        source_sha256: String,
        expected_revision: u64,
        texts: Vec<RecoveryText>,
    },
}
impl CheckpointRequest {
    pub fn validate(&self) -> Result<(), &'static str> {
        self.storage().validate()?;
        if let Self::Commit {
            source_sha256,
            expected_revision,
            texts,
            ..
        } = self
        {
            if !hash(source_sha256)
                || *expected_revision >= 9_007_199_254_740_991
                || texts.len() > 106
                || texts.len() < 2
                || texts.iter().any(|t| {
                    t.text.len() > 16384
                        || t.text.contains('\0')
                        || t.text.to_ascii_lowercase().contains("[private-input:")
                })
            {
                return Err("invalid minimized checkpoint commit");
            }
        }
        Ok(())
    }
    fn storage(&self) -> &StorageScope {
        match self {
            Self::Prepare { storage } | Self::Commit { storage, .. } => storage,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct CheckpointScope {
    pub task_id: String,
    pub profile_id: String,
    pub tab_id: String,
    pub objective_revision: u64,
    pub generation: u64,
    pub observation_fingerprint: Option<String>,
}
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "phase", rename_all = "snake_case")]
pub(crate) enum CheckpointReply {
    Prepared {
        #[serde(skip_serializing_if = "Option::is_none")]
        dispatch_action_id: Option<String>,
        schema_version: u8,
        scope: CheckpointScope,
        storage: StorageScope,
        source_sha256: String,
        expected_revision: u64,
        texts: Vec<String>,
    },
    Committed {
        #[serde(skip_serializing_if = "Option::is_none")]
        dispatch_action_id: Option<String>,
        schema_version: u8,
        scope: CheckpointScope,
        storage: StorageScope,
        source_sha256: String,
        revision: u64,
        record_sha256: String,
    },
}

#[derive(Debug, Clone, Serialize)]
pub(crate) struct RecoveryEntry {
    pub(super) task_id: String,
    pub(super) objective_revision: u64,
    pub(super) revision: u64,
    pub(super) record_sha256: String,
    pub(super) objective: String,
    pub(super) needs_user_input: bool,
    pub(super) stage: oyvyo_core::operational_checkpoint::DispatchStage,
    pub(super) disposition: oyvyo_core::operational_checkpoint::CheckpointDisposition,
    pub(super) budget: oyvyo_core::operational_checkpoint::RecoveryBudget,
    pub(super) active_owner: bool,
}
#[derive(Debug, Clone, Serialize)]
pub(crate) struct RecoveryCatalog {
    schema_version: u8,
    profile_id: String,
    entries: Vec<RecoveryEntry>,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub(crate) struct RecoveryDiscardSelection {
    pub profile_id: String,
    pub task_id: String,
    pub revision: u64,
    pub record_sha256: String,
}

impl RecoveryDiscardSelection {
    pub fn validate(&self) -> Result<(), &'static str> {
        if !id(&self.profile_id)
            || !id(&self.task_id)
            || self.revision == 0
            || self.revision >= i64::MAX as u64
            || !hash(&self.record_sha256)
        {
            return Err("invalid recovery discard selection");
        }
        Ok(())
    }
}

// Expired private references must never become usable after restart, even if a
// caller incorrectly marks their replacement as sufficient information.
pub(super) fn retire_references(value: &str) -> RecoveryText {
    let lower = value.to_ascii_lowercase();
    let mut cursor = 0;
    let mut text = String::new();
    let mut missing = false;
    while let Some(index) = lower[cursor..].find("[private-input:") {
        let start = cursor + index;
        text.push_str(&value[cursor..start]);
        text.push_str("[redacted]");
        missing = true;
        cursor = lower[start..]
            .find(']')
            .map_or(value.len(), |end| start + end + 1);
    }
    text.push_str(&value[cursor..]);
    RecoveryText {
        text,
        needs_user_input: missing,
    }
}
fn source(
    task: &AgentTask,
    storage: &StorageScope,
    dispatch_action_id: Option<&str>,
) -> Result<(NativeCheckpoint, Vec<String>, String), &'static str> {
    source_mode(task, storage, dispatch_action_id, false)
}
fn source_mode(
    task: &AgentTask,
    storage: &StorageScope,
    dispatch_action_id: Option<&str>,
    confirmed_delivery: bool,
) -> Result<(NativeCheckpoint, Vec<String>, String), &'static str> {
    let mut texts = Vec::new();
    let minimize = |value: &str| {
        if texts.len() >= 104 || value.len() > 16384 {
            return Err("checkpoint text source limit exceeded");
        }
        texts.push(value.to_owned());
        Ok(retire_references(value))
    };
    let mut checkpoint = if confirmed_delivery {
        operational_task::project_delivery(task, minimize)?
    } else {
        operational_task::project(task, minimize)?
    };
    if let Some(action_id) = dispatch_action_id {
        checkpoint.reserve_dispatch(action_id)?;
    }
    let hash = if confirmed_delivery {
        digest(&(
            storage,
            "recovery_delivery",
            dispatch_action_id,
            &checkpoint,
            &texts,
        ))?
    } else {
        digest(&(storage, dispatch_action_id, &checkpoint, &texts))?
    };
    Ok((checkpoint, texts, hash))
}

pub(super) fn completion_delivery(
    task: &AgentTask,
) -> Option<&operational_recovery_finalization::Delivery> {
    task.recovery_finalization
        .as_ref()
        .and_then(|done| done.delivery.as_ref())
        .or(task.ordinary_completion_delivery.as_ref())
}
fn completion_window(task: &AgentTask) -> Option<&str> {
    task.recovery_finalization
        .as_ref()
        .map(|done| done.selection.binding.window_id.as_str())
        .or(task.window_id.as_deref())
}
pub(super) fn bind_recovered_completion_delivery(
    task: &mut AgentTask,
    result: &CheckpointReply,
) -> Result<Option<operational_recovery_finalization::DeliverySelection>, &'static str> {
    if task.recovery_finalization.is_none() && !task.completion_delivery_required
        || task.core.state().status != "Completed"
    {
        return Ok(None);
    }
    let CheckpointReply::Committed {
        dispatch_action_id: None,
        scope: bound_scope,
        storage: StorageScope::Normal { profile_id },
        revision,
        record_sha256,
        ..
    } = result
    else {
        return Ok(None);
    };
    if *bound_scope != scope(task) || profile_id != &task.profile_id {
        return Err("completion checkpoint scope changed");
    }
    let delivery = operational_recovery_finalization::Delivery {
        scope: bound_scope.clone(),
        result: result.clone(),
        state_sha256: digest(&task.core.state())?,
        planning_used: task.planning_calls_used,
        live_source_sha256: source(
            task,
            &StorageScope::Normal {
                profile_id: profile_id.clone(),
            },
            None,
        )?
        .2,
    };
    let proof = operational_recovery_finalization::DeliverySelection {
        window_id: task
            .window_id
            .clone()
            .ok_or("recovery delivery window missing")?,
        scope: bound_scope.clone(),
        revision: *revision,
        record_sha256: record_sha256.clone(),
    };
    proof.validate()?;
    if let Some(done) = task.recovery_finalization.as_mut() {
        done.delivery = Some(delivery);
    } else {
        task.ordinary_completion_delivery = Some(delivery);
    }
    Ok(Some(proof))
}
pub(super) fn is_recovered_completion_retry(task: &AgentTask, request: &CheckpointRequest) -> bool {
    let Some(delivery) = completion_delivery(task) else {
        return false;
    };
    matches!((&delivery.result,request),(CheckpointReply::Committed{revision,source_sha256,..},CheckpointRequest::Commit{expected_revision,source_sha256:provided,..}) if *expected_revision+1==*revision&&provided==source_sha256)
}
fn scope(task: &AgentTask) -> CheckpointScope {
    CheckpointScope {
        task_id: task.core.state().task_id,
        profile_id: task.profile_id.clone(),
        tab_id: task.tab_id.clone(),
        objective_revision: task.objective_revision,
        generation: task.observation.as_ref().map_or(0, |o| o.generation),
        observation_fingerprint: task.observation.as_ref().map(|o| o.fingerprint.clone()),
    }
}

#[derive(Default)]
pub(crate) struct CheckpointService {
    root: Option<PathBuf>,
    journals: HashMap<StorageScope, NativeJournal>,
    bindings: HashMap<String, StorageScope>,
    // A successful minimized commit enrolls the live task. Missing/corrupt rows
    // after enrollment must never silently downgrade pre-inference durability.
    planning_durable_tasks: std::collections::HashSet<String>,
    revoked_scopes: std::collections::HashSet<StorageScope>,
    retired_task_ids: std::collections::HashSet<String>,
    delivery_releases:
        std::collections::VecDeque<operational_recovery_finalization::DeliveryRelease>,
    abandoned_attempts: std::collections::VecDeque<operational_recovery_admission::AbandonReceipt>,
    admission_writes: HashMap<String, operational_recovery_admission::AdmissionWriteIntent>,
    #[cfg(test)]
    before_write: Option<Box<dyn FnOnce()>>,
    #[cfg(test)]
    after_recovery_commit: Option<Box<dyn FnOnce()>>,
    #[cfg(test)]
    after_recovery_write: Option<Box<dyn FnOnce() -> Result<(), &'static str>>>,
    #[cfg(test)]
    after_admission_write: Option<Box<dyn FnOnce() -> Result<(), &'static str>>>,
    #[cfg(test)]
    after_admission_commit: Option<Box<dyn FnOnce()>>,
}
impl CheckpointService {
    pub fn recovery_catalog(
        &self,
        profile_id: &str,
        live_tasks: &HashMap<String, AgentTask>,
    ) -> Result<RecoveryCatalog, &'static str> {
        let storage = StorageScope::Normal {
            profile_id: profile_id.into(),
        };
        self.ensure_scope_available(&storage)?;
        let base = self
            .root
            .as_ref()
            .ok_or("recovery root unavailable")?
            .join("profiles");
        let directory = base.join(profile_id);
        for path in [&base, &directory] {
            if !std::fs::symlink_metadata(path)
                .is_ok_and(|m| m.is_dir() && !m.file_type().is_symlink())
            {
                return Err("recovery profile directory unavailable");
            }
        }
        let file = directory.join("agent-operational.sqlite3");
        let mut catalog = RecoveryCatalog {
            schema_version: 1,
            profile_id: profile_id.into(),
            entries: Vec::new(),
        };
        match std::fs::symlink_metadata(&file) {
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(catalog),
            Err(_) => return Err("recovery journal metadata unavailable"),
            Ok(_) => {}
        }
        let journal = NativeJournal::read_normal_existing(&file, profile_id)?;
        for task_id in journal.task_ids()? {
            let loaded = journal
                .load(&task_id)?
                .ok_or("recovery record disappeared")?;
            if loaded.recovered_previous {
                return Err("recovery record has uncertain current revision");
            }
            use oyvyo_core::operational_checkpoint::{CheckpointDisposition, CheckpointRecord};
            if !matches!(
                loaded.checkpoint.state().disposition,
                CheckpointDisposition::Active | CheckpointDisposition::Suspended
            ) {
                continue;
            }
            catalog.entries.push(
                loaded
                    .checkpoint
                    .recovery_summary(loaded.revision, live_tasks.contains_key(&task_id))?,
            );
        }
        Ok(catalog)
    }

    pub fn discard_recovery_task(
        &self,
        selection: &RecoveryDiscardSelection,
        live_tasks: &HashMap<String, AgentTask>,
    ) -> Result<(), &'static str> {
        selection.validate()?;
        if live_tasks.contains_key(&selection.task_id) {
            return Err("active recovery task cannot be discarded");
        }
        let catalog = self.recovery_catalog(&selection.profile_id, live_tasks)?;
        let entry = catalog
            .entries
            .iter()
            .find(|entry| entry.task_id == selection.task_id)
            .ok_or("recovery discard source absent")?;
        if entry.active_owner
            || entry.disposition
                != oyvyo_core::operational_checkpoint::CheckpointDisposition::Suspended
            || entry.revision != selection.revision
            || entry.record_sha256 != selection.record_sha256
        {
            return Err("recovery discard source changed or is active");
        }
        let file = self
            .root
            .as_ref()
            .ok_or("recovery root unavailable")?
            .join("profiles")
            .join(&selection.profile_id)
            .join("agent-operational.sqlite3");
        let mut journal = NativeJournal::open_normal_existing(&file, &selection.profile_id)?;
        journal.discard_task(
            &selection.task_id,
            selection.revision,
            &selection.record_sha256,
        )
    }

    pub fn recovery_inputs(
        &self,
        selection: operational_recovery_inputs::InputSelection,
        live_tasks: &HashMap<String, AgentTask>,
    ) -> Result<operational_recovery_inputs::InputCatalog, &'static str> {
        selection.validate()?;
        let catalog = self.recovery_catalog(&selection.profile_id, live_tasks)?;
        let entry = catalog
            .entries
            .iter()
            .find(|entry| entry.task_id == selection.task_id)
            .ok_or("recovery input source absent")?;
        if entry.active_owner
            || entry.revision != selection.revision
            || entry.objective_revision != selection.objective_revision
            || entry.record_sha256 != selection.record_sha256
        {
            return Err("recovery input source changed");
        }
        let file = self
            .root
            .as_ref()
            .ok_or("recovery root unavailable")?
            .join("profiles")
            .join(&selection.profile_id)
            .join("agent-operational.sqlite3");
        let journal = NativeJournal::read_normal_existing(&file, &selection.profile_id)?;
        let loaded = journal
            .load(&selection.task_id)?
            .ok_or("recovery input source absent")?;
        if loaded.recovered_previous
            || loaded.revision != selection.revision
            || digest(&loaded.checkpoint)? != selection.record_sha256
        {
            return Err("recovery input source changed");
        }
        loaded.checkpoint.input_catalog(selection)
    }

    pub fn ensure_task_available(&self, task_id: &str) -> Result<(), &'static str> {
        if self.retired_task_ids.contains(task_id) {
            return Err("operational task retired");
        }
        Ok(())
    }
    pub fn ensure_profile_available(&self, profile_id: &str) -> Result<(), &'static str> {
        if self.revoked_scopes.contains(&StorageScope::Normal {
            profile_id: profile_id.into(),
        }) {
            return Err("operational profile retired");
        }
        Ok(())
    }
    pub fn ensure_scope_available(&self, storage: &StorageScope) -> Result<(), &'static str> {
        storage.validate()?;
        self.ensure_profile_available(storage.profile_id())?;
        if self.revoked_scopes.contains(storage) {
            return Err("operational storage scope released");
        }
        Ok(())
    }
    fn claim_revocation(&mut self, storage: &StorageScope) -> Result<(), &'static str> {
        storage.validate()?;
        if !self.revoked_scopes.contains(storage) && self.revoked_scopes.len() >= 4096 {
            return Err("operational revocation capacity reached");
        }
        self.revoked_scopes.insert(storage.clone());
        Ok(())
    }
    fn owns_release(&self, task: &AgentTask, storage: &StorageScope) -> bool {
        match storage {
            StorageScope::Normal { profile_id } => task.profile_id == *profile_id,
            StorageScope::Private { .. } => {
                task.storage_scope.as_ref() == Some(storage)
                    || self.bindings.get(&task.core.state().task_id) == Some(storage)
            }
        }
    }
    fn retire_storage(&mut self, storage: &StorageScope) -> Result<(), &'static str> {
        self.claim_revocation(storage)?;
        let matches = |bound: &StorageScope| match storage {
            StorageScope::Normal { profile_id } => bound.profile_id() == profile_id,
            StorageScope::Private { .. } => bound == storage,
        };
        self.bindings.retain(|_, bound| !matches(bound));
        self.planning_durable_tasks
            .retain(|id| self.bindings.contains_key(id));
        self.journals.retain(|bound, _| !matches(bound));
        self.delivery_releases.retain(|r| {
            !matches(&StorageScope::Normal {
                profile_id: r.selection.scope.profile_id.clone(),
            })
        });
        self.abandoned_attempts.retain(|r| {
            !matches(&StorageScope::Normal {
                profile_id: r.admission.profile_id.clone(),
            })
        });
        self.admission_writes.retain(|_, intent| {
            !matches(&StorageScope::Normal {
                profile_id: intent.source.profile_id.clone(),
            })
        });
        if let StorageScope::Normal { profile_id } = storage {
            let base = self
                .root
                .as_ref()
                .ok_or("normal retirement directory unavailable")?
                .join("profiles");
            let directory = base.join(profile_id);
            for path in [&base, &directory] {
                if std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink()) {
                    return Err("retirement directory is a symlink");
                }
            }
            NativeJournal::retire_normal_existing(
                &directory.join("agent-operational.sqlite3"),
                profile_id,
            )?;
        }
        Ok(())
    }

    pub fn bind_task_storage(
        &mut self,
        task_id: &str,
        profile: &str,
        storage: &StorageScope,
    ) -> Result<(), &'static str> {
        self.ensure_scope_available(storage)?;
        if profile != storage.profile_id()
            || self
                .bindings
                .get(task_id)
                .is_some_and(|prior| prior != storage)
        {
            return Err("task storage binding mismatch");
        }
        if !self.bindings.contains_key(task_id) && self.bindings.len() >= MAX_RECOVERABLE_TASKS {
            return Err("task storage binding capacity reached");
        }
        self.bindings.insert(task_id.into(), storage.clone());
        Ok(())
    }
    pub fn release_task_binding(&mut self, task_id: &str) {
        self.bindings.remove(task_id);
        self.planning_durable_tasks.remove(task_id);
    }
    pub fn reserve_planning_budget(&mut self, task: &AgentTask) -> Result<(), &'static str> {
        self.persist_planning_progress(task, true)
    }
    pub fn record_planning_failure(&mut self, task: &AgentTask) -> Result<(), &'static str> {
        self.persist_planning_progress(task, false)
    }
    fn persist_planning_progress(
        &mut self,
        task: &AgentTask,
        reserve: bool,
    ) -> Result<(), &'static str> {
        let task_id = task.core.state().task_id;
        if !self.planning_durable_tasks.contains(&task_id) {
            return Ok(());
        }
        self.ensure_task_available(&task_id)?;
        let storage = self
            .bindings
            .get(&task_id)
            .cloned()
            .ok_or("planning checkpoint binding missing")?;
        self.admit(task, &storage)?;
        let journal = self
            .journals
            .get_mut(&storage)
            .ok_or("planning checkpoint journal missing")?;
        let previous = journal
            .load(&task_id)?
            .ok_or("planning checkpoint row missing")?;
        if previous.recovered_previous {
            return Err("planning checkpoint has uncertain prior revision");
        }
        let record = if reserve {
            previous.checkpoint.with_reserved_planning_budget(task)?
        } else {
            previous.checkpoint.with_planning_failure(task)?
        };
        let revision = journal.save(&record, previous.revision)?;
        let readback = journal
            .load(&task_id)?
            .ok_or("planning checkpoint readback missing")?;
        if readback.recovered_previous
            || readback.revision != revision
            || readback.checkpoint != record
        {
            return Err("planning checkpoint readback mismatch");
        }
        Ok(())
    }
    pub fn suspend_existing(&mut self, task: &AgentTask) -> Result<(), &'static str> {
        let task_id = task.core.state().task_id;
        let Some(storage) = self.bindings.get(&task_id) else {
            return Ok(());
        };
        let Some(journal) = self.journals.get_mut(storage) else {
            return Ok(());
        };
        let Some(previous) = journal.load(&task_id)? else {
            return Ok(());
        };
        if previous.recovered_previous {
            return Err("suspension checkpoint has uncertain prior revision");
        }
        let record = NativeCheckpoint::emergency_suspended(task, &previous.checkpoint)?;
        let revision = journal.save(&record, previous.revision)?;
        let readback = journal
            .load(&task_id)?
            .ok_or("suspension checkpoint readback missing")?;
        if readback.recovered_previous
            || readback.revision != revision
            || readback.checkpoint != record
        {
            return Err("suspension checkpoint readback mismatch");
        }
        Ok(())
    }
    pub fn cancel_existing(&mut self, task_id: &str) -> Result<(), &'static str> {
        let Some(storage) = self.bindings.get(task_id) else {
            return Ok(());
        };
        let Some(journal) = self.journals.get_mut(storage) else {
            return Ok(());
        };
        let Some(loaded) = journal.load(task_id)? else {
            return Ok(());
        };
        if loaded.recovered_previous {
            return Err("cancel checkpoint has uncertain prior revision");
        }
        if let Some(cancelled) = loaded.checkpoint.cancelled_copy() {
            let revision = journal.save(&cancelled, loaded.revision)?;
            let readback = journal
                .load(task_id)?
                .ok_or("cancel checkpoint readback missing")?;
            if readback.recovered_previous
                || readback.revision != revision
                || readback.checkpoint != cancelled
            {
                return Err("cancel checkpoint readback mismatch");
            }
        }
        Ok(())
    }
    pub fn from_env() -> Self {
        Self {
            root: std::env::var_os("OYVYO_USER_DATA_DIR").map(PathBuf::from),
            ..Self::default()
        }
    }
    fn admit(&self, task: &AgentTask, storage: &StorageScope) -> Result<(), &'static str> {
        if task
            .storage_scope
            .as_ref()
            .is_some_and(|expected| expected != storage)
        {
            return Err("checkpoint destination differs from task storage");
        }
        self.ensure_scope_available(storage)?;
        let task_id = task.core.state().task_id;
        if storage.profile_id() != task.profile_id {
            return Err("checkpoint profile does not own task");
        }
        if self
            .bindings
            .get(&task_id)
            .is_some_and(|bound| bound != storage)
        {
            return Err("task checkpoint storage is immutable");
        }
        if !self.bindings.contains_key(&task_id) && self.bindings.len() >= MAX_RECOVERABLE_TASKS {
            return Err("checkpoint task binding capacity reached");
        }
        if !self.journals.contains_key(storage) && self.journals.len() >= 32 {
            return Err("checkpoint journal capacity reached");
        }
        Ok(())
    }
    fn journal(&mut self, storage: &StorageScope) -> Result<&mut NativeJournal, &'static str> {
        self.ensure_scope_available(storage)?;
        if !self.journals.contains_key(storage) {
            let journal = match storage {
                StorageScope::Private { profile_id, .. } => NativeJournal::private(profile_id)?,
                StorageScope::Normal { profile_id } => {
                    let base = self
                        .root
                        .as_ref()
                        .ok_or("normal checkpoint directory unavailable")?
                        .join("profiles");
                    let directory = base.join(profile_id);
                    for path in [&base, &directory] {
                        if std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink())
                        {
                            return Err("checkpoint profile directory is a symlink");
                        }
                    }
                    // Profile creation/deletion belongs to the host. Never
                    // recreate a removed profile during a late metadata write.
                    if !directory.is_dir() {
                        return Err("checkpoint profile directory unavailable");
                    }
                    #[cfg(unix)]
                    {
                        use std::os::unix::fs::PermissionsExt;
                        std::fs::set_permissions(
                            &directory,
                            std::fs::Permissions::from_mode(0o700),
                        )
                        .map_err(|_| "checkpoint profile permissions unavailable")?;
                    }
                    NativeJournal::open_normal(
                        &directory.join("agent-operational.sqlite3"),
                        profile_id,
                    )?
                }
            };
            self.journals.insert(storage.clone(), journal);
        }
        self.journals
            .get_mut(storage)
            .ok_or("checkpoint journal unavailable")
    }
    #[cfg(test)]
    pub fn handle(
        &mut self,
        task: &AgentTask,
        request: CheckpointRequest,
    ) -> Result<CheckpointReply, &'static str> {
        self.handle_cancellable(task, request, None, None)
    }
    pub fn handle_cancellable(
        &mut self,
        task: &AgentTask,
        request: CheckpointRequest,
        request_cancelled: Option<&AtomicBool>,
        dispatch_action_id: Option<&str>,
    ) -> Result<CheckpointReply, &'static str> {
        self.handle_mode(task, request, request_cancelled, dispatch_action_id, false)
    }
    fn handle_mode(
        &mut self,
        task: &AgentTask,
        request: CheckpointRequest,
        request_cancelled: Option<&AtomicBool>,
        dispatch_action_id: Option<&str>,
        confirmed_delivery: bool,
    ) -> Result<CheckpointReply, &'static str> {
        let cancelled = || request_cancelled.is_some_and(|flag| flag.load(Ordering::Relaxed));
        if cancelled() {
            return Err("checkpoint request cancelled before processing");
        }
        request.validate()?;
        self.admit(task, request.storage())?;
        if let Some(action_id) = dispatch_action_id {
            if task.storage_scope.as_ref() != Some(request.storage())
                || task.cancelled.load(Ordering::Relaxed)
                || task.core.state().status != "Executing"
                || !task.pending_authorized
                || task.terminal_window_close.is_some()
                || task.pending_action.as_ref().is_none_or(|(a, g)| {
                    a.action_id != action_id
                        || a.action_type == "finish"
                        || task.observation.as_ref().is_none_or(|o| o.generation != *g)
                })
                || task.pending_native_dispatch_started && !task.pending_dispatch_reserved
            {
                return Err(
                    "dispatch checkpoint requires the current authorized action and bound storage",
                );
            }
            if matches!(&request, CheckpointRequest::Prepare { .. })
                && task.pending_dispatch_reserved
            {
                return Err(
                    "dispatch checkpoint already reserved; metadata-only retry requires the exact prior commit",
                );
            }
        }
        let storage = request.storage().clone();
        let task_scope = scope(task);
        let (_, raw_texts, source_sha256) =
            source_mode(task, &storage, dispatch_action_id, confirmed_delivery)?;
        match request {
            CheckpointRequest::Prepare { .. } => {
                if cancelled() {
                    return Err("checkpoint preparation cancelled");
                }
                // Preparation never opens a file, worker, WAL or disk backup.
                let expected_revision = self
                    .journals
                    .get(&storage)
                    .map(|journal| journal.load(&task_scope.task_id))
                    .transpose()?
                    .flatten()
                    .map_or(0, |loaded| loaded.revision);
                self.bindings
                    .insert(task_scope.task_id.clone(), storage.clone());
                Ok(CheckpointReply::Prepared {
                    dispatch_action_id: dispatch_action_id.map(str::to_owned),
                    schema_version: 1,
                    scope: task_scope,
                    storage,
                    source_sha256,
                    expected_revision,
                    texts: raw_texts,
                })
            }
            CheckpointRequest::Commit {
                source_sha256: expected_hash,
                expected_revision,
                texts,
                ..
            } => {
                if self.bindings.get(&task_scope.task_id) != Some(&storage) {
                    return Err("checkpoint preparation required before commit");
                }
                if source_sha256 != expected_hash {
                    return Err("checkpoint source changed before commit");
                }
                if texts.len() != raw_texts.len() {
                    return Err("checkpoint text projection length changed");
                }
                let mut minimized = texts.into_iter();
                let minimize = |original: &str| {
                    let mut text = minimized
                        .next()
                        .ok_or("checkpoint text projection incomplete")?;
                    text.needs_user_input |= retire_references(original).needs_user_input;
                    Ok(text)
                };
                let mut checkpoint = if confirmed_delivery {
                    operational_task::project_delivery(task, minimize)?
                } else {
                    operational_task::project(task, minimize)?
                };
                if let Some(action_id) = dispatch_action_id {
                    checkpoint.reserve_dispatch(action_id)?;
                }
                if minimized.next().is_some() {
                    return Err("checkpoint text projection has trailing values");
                }
                // Recheck ownership immediately before the first possible write.
                self.admit(task, &storage)?;
                #[cfg(test)]
                if let Some(hook) = self.before_write.take() {
                    hook();
                }
                if cancelled() {
                    return Err("checkpoint request cancelled before write");
                }
                let protected_tasks: Vec<String> = self
                    .bindings
                    .iter()
                    .filter(|(_, bound)| **bound == storage)
                    .map(|(id, _)| id.clone())
                    .collect();
                let journal = self.journal(&storage)?;
                let previous = journal.load(&task_scope.task_id)?;
                let revision = if previous.as_ref().is_some_and(|loaded| {
                    !loaded.recovered_previous
                        && loaded.revision == expected_revision.saturating_add(1)
                        && loaded.checkpoint == checkpoint
                }) {
                    // Exact retry after ACK loss retries metadata, never an action.
                    previous.as_ref().unwrap().revision
                } else {
                    journal.save_with_terminal_retention(
                        &checkpoint,
                        expected_revision,
                        Some(&protected_tasks),
                    )?
                };
                let readback = journal
                    .load(&task_scope.task_id)?
                    .ok_or("committed checkpoint readback missing")?;
                if readback.recovered_previous
                    || readback.revision != revision
                    || readback.checkpoint != checkpoint
                {
                    return Err("committed checkpoint readback mismatch");
                }
                if source_mode(task, &storage, dispatch_action_id, confirmed_delivery)?.2
                    != source_sha256
                {
                    if task.cancelled.load(Ordering::Relaxed) {
                        if let Some(cancelled) = checkpoint.cancelled_copy() {
                            journal.save(&cancelled, revision)?;
                        }
                    }
                    return Err("checkpoint source changed during commit");
                }
                if cancelled() {
                    return Err("checkpoint request cancelled after metadata commit");
                }
                let record_sha256 = digest(&readback.checkpoint)?;
                self.bindings
                    .insert(task_scope.task_id.clone(), storage.clone());
                self.planning_durable_tasks
                    .insert(task_scope.task_id.clone());
                Ok(CheckpointReply::Committed {
                    dispatch_action_id: dispatch_action_id.map(str::to_owned),
                    schema_version: 1,
                    scope: task_scope,
                    storage,
                    source_sha256,
                    revision,
                    record_sha256,
                })
            }
        }
    }
}

impl AgentService {
    /// Reconcile an admission whose response was lost. Only the immutable
    /// original source selects an owner; a task ID alone grants no authority.
    /// Read-only durable validation precedes detachment. No action or journal
    /// mutation is performed, including when no admission was ever installed.
    pub(super) fn abandon_operational_recovery(
        &mut self,
        task_id: &str,
        admission: &operational_recovery_admission::AdmissionRequest,
        cancellation: Option<&AtomicBool>,
    ) -> Result<operational_recovery_admission::AbandonReceipt, &'static str> {
        use operational_recovery_admission::{AbandonReceipt, AbandonStage, ObservationBinding};
        admission.validate()?;
        let cancelled = || cancellation.is_some_and(|f| f.load(Ordering::Relaxed));
        if !id(task_id) || cancelled() {
            return Err("recovery abandonment cancelled or invalid");
        }
        let storage = StorageScope::Normal {
            profile_id: admission.profile_id.clone(),
        };
        self.operational_checkpoints
            .ensure_task_available(task_id)?;
        self.operational_checkpoints
            .ensure_scope_available(&storage)?;
        if self
            .profile_storage
            .as_ref()
            .is_some_and(|p| p.ensure_profile_available(&admission.profile_id).is_err())
        {
            return Err("recovery abandonment profile revoked");
        }
        // The catalog is existing-only and rejects corrupt/ambiguous records.
        // A missing row is not proof that admission did not happen.
        let catalog = self
            .operational_checkpoints
            .recovery_catalog(&admission.profile_id, &self.tasks)?;
        let current = catalog
            .entries
            .iter()
            .find(|e| e.task_id == task_id)
            .ok_or("recovery abandonment source unavailable")?;
        let stage = if let Some(task) = self.tasks.get(task_id) {
            if task.profile_id != admission.profile_id
                || task.tab_id != admission.target.tab_id
                || task.window_id.as_deref() != Some(admission.target.window_id.as_str())
                || task.cancelled.load(Ordering::Relaxed)
            {
                return Err("recovery abandonment owner changed");
            }
            if let Some(context) = &task.recovery_admission {
                let receipt = &context.receipt;
                if receipt.source != *admission
                    || task.planning_calls_used != admission.expected_budget.planning_used
                    || task.planning_calls_limit != admission.expected_budget.planning_limit
                    || task.max_steps != admission.expected_budget.action_limit
                    || task.core.state().step_count != admission.expected_budget.action_used
                {
                    return Err("recovery abandonment admission changed");
                }
                let binding = ObservationBinding {
                    schema_version: 1,
                    window_id: admission.target.window_id.clone(),
                    objective_revision: admission.objective_revision,
                    claimed_revision: receipt.claimed_revision,
                    claimed_sha256: receipt.claimed_sha256.clone(),
                };
                if let Some(done) = &context.durable_finalization {
                    self.validate_recovery_owner(
                        task_id,
                        &binding,
                        &admission.profile_id,
                        &admission.target.tab_id,
                    )?;
                    if done.scope != scope(task)
                        || done.revision != receipt.claimed_revision + 1
                        || done.state_sha256 != digest(&task.core.state())?
                        || done.planning_used != task.planning_calls_used
                        || done.live_source_sha256 != source(task, &storage, None)?.2
                        || current.revision != done.revision
                        || current.record_sha256 != done.record_sha256
                    {
                        return Err("recovery abandonment durable readback changed");
                    }
                    AbandonStage::Finalized
                } else if let Some(intent) = &context.finalization_write {
                    self.validate_recovery_owner(
                        task_id,
                        &binding,
                        &admission.profile_id,
                        &admission.target.tab_id,
                    )?;
                    if current.revision == receipt.claimed_revision
                        && current.record_sha256 == receipt.claimed_sha256
                    {
                        self.validate_recovery_claim(
                            task_id,
                            &binding,
                            &admission.profile_id,
                            &admission.target.tab_id,
                        )?;
                        AbandonStage::Admitted
                    } else if current.revision == intent.revision
                        && current.record_sha256 == intent.record_sha256
                    {
                        if intent.scope != scope(task)
                            || intent.revision != receipt.claimed_revision + 1
                            || intent.state_sha256 != digest(&task.core.state())?
                            || intent.planning_used != task.planning_calls_used
                            || intent.live_source_sha256 != source(task, &storage, None)?.2
                        {
                            return Err("recovery abandonment write owner changed");
                        }
                        // This independent read is the confirmation, not the
                        // mere existence of a volatile intended-write digest.
                        AbandonStage::Finalized
                    } else {
                        return Err("recovery abandonment intended record changed");
                    }
                } else {
                    self.validate_recovery_claim(
                        task_id,
                        &binding,
                        &admission.profile_id,
                        &admission.target.tab_id,
                    )?;
                    AbandonStage::Admitted
                }
            } else {
                let done = task
                    .recovery_finalization
                    .as_ref()
                    .ok_or("recovery abandonment has no original owner")?;
                let CheckpointReply::Committed {
                    revision,
                    record_sha256,
                    ..
                } = &done.result
                else {
                    return Err("recovery abandonment finalization unavailable");
                };
                if done.admission_source != *admission
                    || done.scope != scope(task)
                    || !matches!(task.core.state().status.as_str(), "Planning" | "Completed")
                    || done.state_sha256 != digest(&task.core.state())?
                    || done.planning_used != task.planning_calls_used
                    || done.live_source_sha256 != source(task, &storage, None)?.2
                    || current.revision != *revision
                    || current.record_sha256 != *record_sha256
                {
                    return Err("recovery abandonment finalized owner advanced");
                }
                AbandonStage::Finalized
            }
        } else {
            if let Some(prior) = self
                .operational_checkpoints
                .abandoned_attempts
                .iter()
                .find(|r| {
                    r.task_id == task_id
                        && r.admission == *admission
                        && r.revision == current.revision
                        && r.record_sha256 == current.record_sha256
                })
                .cloned()
            {
                if cancelled() {
                    return Err("recovery abandonment cancelled");
                }
                if self
                    .operational_checkpoints
                    .admission_writes
                    .get(task_id)
                    .is_some_and(|intent| intent.source == *admission)
                {
                    self.operational_checkpoints
                        .admission_writes
                        .remove(task_id);
                }
                return Ok(prior);
            }
            if let Some(intent) = self.operational_checkpoints.admission_writes.get(task_id) {
                if intent.source != *admission || intent.revision != admission.revision + 1 {
                    return Err("recovery abandonment admission intent changed");
                }
                if current.revision == intent.revision
                    && current.record_sha256 == intent.record_sha256
                    && !current.active_owner
                {
                    AbandonStage::Admitted
                } else {
                    if current.active_owner
                        || current.objective_revision != admission.objective_revision
                        || current.revision != admission.revision
                        || current.record_sha256 != admission.record_sha256
                        || current.budget != admission.expected_budget
                        || current.stage != admission.expected_stage
                        || current.needs_user_input != admission.expected_missing_input
                    {
                        return Err("recovery abandonment unowned source changed");
                    }
                    AbandonStage::NotAdmitted
                }
            } else {
                if current.active_owner
                    || current.objective_revision != admission.objective_revision
                    || current.revision != admission.revision
                    || current.record_sha256 != admission.record_sha256
                    || current.budget != admission.expected_budget
                    || current.stage != admission.expected_stage
                    || current.needs_user_input != admission.expected_missing_input
                {
                    return Err("recovery abandonment unowned source changed");
                }
                AbandonStage::NotAdmitted
            }
        };
        let result = AbandonReceipt {
            schema_version: 1,
            task_id: task_id.into(),
            admission: admission.clone(),
            stage,
            revision: current.revision,
            record_sha256: current.record_sha256.clone(),
        };
        if let Some(task) = self.tasks.get(task_id) {
            let mut scopes = self
                .scope_cancellations
                .lock()
                .map_err(|_| "scope registry unavailable")?;
            scopes.validate_owner(task_id, &task.profile_id, &storage)?;
            let mut cancellations = self
                .task_cancellations
                .lock()
                .map_err(|_| "cancellation registry unavailable")?;
            if cancelled() || task.cancelled.load(Ordering::Relaxed) {
                return Err("recovery abandonment cancelled");
            }
            task.cancelled.store(true, Ordering::Relaxed);
            cancellations.remove(task_id);
            scopes.remove(task_id);
            self.operational_checkpoints.release_task_binding(task_id);
            self.tasks.remove(task_id);
        } else if cancelled() {
            return Err("recovery abandonment cancelled");
        }
        if self
            .operational_checkpoints
            .admission_writes
            .get(task_id)
            .is_some_and(|intent| intent.source == *admission)
        {
            self.operational_checkpoints
                .admission_writes
                .remove(task_id);
        }
        if self.operational_checkpoints.abandoned_attempts.len() >= 32 {
            self.operational_checkpoints.abandoned_attempts.pop_front();
        }
        self.operational_checkpoints
            .abandoned_attempts
            .push_back(result.clone());
        Ok(result)
    }

    /// Detach only the exact completed owner, after an independent durable read.
    /// This never writes, cancels the journal, replays an action or resets budget.
    pub(super) fn release_recovered_delivery(
        &mut self,
        selection: &operational_recovery_finalization::DeliverySelection,
        cancellation: Option<&AtomicBool>,
    ) -> Result<operational_recovery_finalization::DeliveryRelease, &'static str> {
        use operational_recovery_finalization::{DeliveryRelease, ReleaseDisposition};
        use oyvyo_core::operational_checkpoint::{
            CheckpointDisposition, CheckpointRecord, RecoveryText,
        };
        selection.validate()?;
        let cancelled = || cancellation.is_some_and(|flag| flag.load(Ordering::Relaxed));
        if cancelled() {
            return Err("recovered owner release cancelled");
        }
        let task_id = selection.scope.task_id.as_str();
        let storage = StorageScope::Normal {
            profile_id: selection.scope.profile_id.clone(),
        };
        self.operational_checkpoints
            .ensure_scope_available(&storage)?;
        if self.profile_storage.as_ref().is_some_and(|profiles| {
            profiles
                .ensure_profile_available(&selection.scope.profile_id)
                .is_err()
        }) {
            return Err("recovery release profile revoked");
        }
        let current = self
            .operational_checkpoints
            .journals
            .get(&storage)
            .ok_or("release journal unavailable")?
            .load(task_id)?
            .ok_or("release journal row unavailable")?;
        if current.recovered_previous {
            return Err("release journal revision uncertain");
        }
        let current_hash = digest(&current.checkpoint)?;
        if !self.tasks.contains_key(task_id) {
            let prior = self
                .operational_checkpoints
                .delivery_releases
                .iter()
                .find(|r| {
                    r.selection == *selection
                        && r.revision == current.revision
                        && r.record_sha256 == current_hash
                })
                .cloned()
                .ok_or("release retry no longer matches durable metadata")?;
            if cancelled() {
                return Err("recovered owner release cancelled");
            }
            return Ok(prior);
        }
        let task = &self.tasks[task_id];
        let done = completion_delivery(task).ok_or("no committed completion receipt")?;
        let CheckpointReply::Committed {
            revision,
            record_sha256,
            ..
        } = &done.result
        else {
            return Err("completion receipt missing");
        };
        if selection.scope != done.scope
            || selection.scope != scope(task)
            || task.profile_id != selection.scope.profile_id
            || task.window_id.as_deref() != Some(selection.window_id.as_str())
            || Some(selection.window_id.as_str()) != completion_window(task)
            || selection.revision != *revision
            || selection.record_sha256 != *record_sha256
            || task.core.state().status != "Completed"
            || task.cancelled.load(Ordering::Relaxed)
            || done.state_sha256 != digest(&task.core.state())?
            || done.planning_used != task.planning_calls_used
            || done.live_source_sha256 != source(task, &storage, None)?.2
        {
            return Err("completed recovery owner changed");
        }
        let delivered = current.revision == selection.revision + 1
            && current.checkpoint.state().disposition == CheckpointDisposition::Completed;
        if !delivered
            && (current.revision != selection.revision
                || current_hash != selection.record_sha256
                || current.checkpoint.state().disposition != CheckpointDisposition::Suspended)
        {
            return Err("release journal changed");
        }
        // Host minimization may change only RecoveryText fields. Recompute all
        // other metadata from the still-current native owner before retirement.
        const TEXT_MARKER: &str = "[release projection text only]";
        fn metadata_matches(expected: &serde_json::Value, actual: &serde_json::Value) -> bool {
            match (expected, actual) {
                (serde_json::Value::String(text), serde_json::Value::String(_))
                    if text == TEXT_MARKER =>
                {
                    true
                }
                (serde_json::Value::Object(a), serde_json::Value::Object(b)) => {
                    a.len() == b.len()
                        && a.iter().all(|(key, value)| {
                            b.get(key).is_some_and(|other| {
                                if key == "needs_user_input" || key == "objective_input_coverage" {
                                    value.is_boolean() && other.is_boolean()
                                } else if key == "input_requirements" {
                                    value
                                        .as_array()
                                        .zip(other.as_array())
                                        .is_some_and(|(a, b)| {
                                            a.len() == b.len()
                                                && a.iter().chain(b).all(|flag| flag.is_boolean())
                                        })
                                } else {
                                    metadata_matches(value, other)
                                }
                            })
                        })
                }
                (serde_json::Value::Array(a), serde_json::Value::Array(b)) => {
                    a.len() == b.len() && a.iter().zip(b).all(|(x, y)| metadata_matches(x, y))
                }
                _ => expected == actual,
            }
        }
        let minimize = |_: &str| {
            Ok(RecoveryText {
                text: TEXT_MARKER.into(),
                needs_user_input: false,
            })
        };
        let projection = if delivered {
            operational_task::project_delivery(task, minimize)?
        } else {
            operational_task::project(task, minimize)?
        };
        if !metadata_matches(
            &serde_json::to_value(&projection).map_err(|_| "release projection unavailable")?,
            &serde_json::to_value(&current.checkpoint).map_err(|_| "release record unavailable")?,
        ) {
            return Err("release durable owner metadata mismatch");
        }
        let release = DeliveryRelease {
            schema_version: 1,
            selection: selection.clone(),
            disposition: if delivered {
                ReleaseDisposition::Delivered
            } else {
                ReleaseDisposition::Recoverable
            },
            revision: current.revision,
            record_sha256: current_hash,
        };
        let mut scopes = self
            .scope_cancellations
            .lock()
            .map_err(|_| "scope registry unavailable")?;
        scopes.validate_owner(task_id, &task.profile_id, &storage)?;
        let mut cancellations = self
            .task_cancellations
            .lock()
            .map_err(|_| "cancellation registry unavailable")?;
        if cancelled() {
            return Err("recovered owner release cancelled");
        }
        task.cancelled.store(true, Ordering::Relaxed);
        cancellations.remove(task_id);
        scopes.remove(task_id);
        self.operational_checkpoints.release_task_binding(task_id);
        self.tasks.remove(task_id);
        // Bounded metadata-only retry cache. Eviction refuses an old retry; it
        // never causes another retirement or changes a newer owner by ID.
        if self.operational_checkpoints.delivery_releases.len() >= 32 {
            self.operational_checkpoints.delivery_releases.pop_front();
        }
        self.operational_checkpoints
            .delivery_releases
            .push_back(release.clone());
        Ok(release)
    }

    pub(super) fn checkpoint_recovery_delivery(
        &mut self,
        task_id: &str,
        selection: &operational_recovery_finalization::DeliverySelection,
        request: CheckpointRequest,
        cancellation: Option<&AtomicBool>,
    ) -> Result<CheckpointReply, &'static str> {
        use oyvyo_core::operational_checkpoint::CheckpointRecord;
        selection.validate()?;
        request.validate()?;
        if cancellation.is_some_and(|f| f.load(Ordering::Relaxed)) {
            return Err("recovery delivery cancelled");
        }
        let task = self
            .tasks
            .get(task_id)
            .ok_or("recovery delivery task unavailable")?;
        let done = completion_delivery(task).ok_or("completion checkpoint unavailable")?;
        let storage = StorageScope::Normal {
            profile_id: task.profile_id.clone(),
        };
        let CheckpointReply::Committed {
            revision,
            record_sha256,
            ..
        } = &done.result
        else {
            return Err("recovery receipt unavailable");
        };
        if selection.scope.task_id != task_id
            || selection.scope != done.scope
            || selection.scope != scope(task)
            || Some(selection.window_id.as_str()) != completion_window(task)
            || task.window_id.as_deref() != Some(selection.window_id.as_str())
            || selection.revision != *revision
            || selection.record_sha256 != *record_sha256
            || task.core.state().status != "Completed"
            || done.state_sha256 != digest(&task.core.state())?
            || done.planning_used != task.planning_calls_used
            || done.live_source_sha256 != source(task, &storage, None)?.2
            || task.cancelled.load(Ordering::Relaxed)
            || request.storage() != &storage
        {
            return Err("recovery delivery receipt or live owner changed");
        }
        let current = self
            .operational_checkpoints
            .journals
            .get(&storage)
            .ok_or("recovery delivery journal unavailable")?
            .load(task_id)?
            .ok_or("recovery delivery record unavailable")?;
        if current.recovered_previous {
            return Err("recovery delivery revision uncertain");
        }
        let original = current.revision == selection.revision
            && digest(&current.checkpoint)? == selection.record_sha256;
        match &request {
            CheckpointRequest::Prepare{..} if !original=>return Err("recovery delivery source changed"),
            CheckpointRequest::Commit{expected_revision,..} if *expected_revision!=selection.revision||!original&&(current.revision!=selection.revision+1||current.checkpoint.state().disposition!=oyvyo_core::operational_checkpoint::CheckpointDisposition::Completed)=>return Err("recovery delivery commit changed"),
            _=>{}
        }
        // Learning follows durable delivery readback, including an exact retry
        // after ACK loss. It never changes task state, budgets or the receipt.
        let result =
            self.operational_checkpoints
                .handle_mode(task, request, cancellation, None, true)?;
        if let CheckpointReply::Committed {
            scope,
            revision,
            record_sha256,
            ..
        } = &result
        {
            let evidence = digest(&(
                "delivered-recovery-experience-v1",
                scope,
                revision,
                record_sha256,
            ))?;
            let mut outcomes = task.experience_outcomes.clone();
            outcomes.push(ExperienceOutcome {
                action_type: "finish".into(),
                effect: "confirmed".into(),
                source: "agent".into(),
            });
            let experience = VerifiedExperience {
                action_outcomes: outcomes,
                domain_hint: task
                    .observation
                    .as_ref()
                    .map(|o| origin_of(&o.url))
                    .unwrap_or_default(),
                evidence_sha256: evidence,
                source: if task.user_assisted {
                    "user_assisted"
                } else {
                    "agent"
                }
                .into(),
            };
            // The shared sanitizer accepts only coarse outcomes and a verified
            // finish. Memory failure must not undo already committed delivery;
            // an exact retry safely retries this optional write without duplicates.
            if task
                .core
                .save_verified_experience_once(
                    &task.profile_id,
                    &task.objective_tokens,
                    &experience,
                )
                .is_err()
            {
                eprintln!("Recovered verified experience write unavailable");
            }
        }
        Ok(result)
    }

    fn validate_recovery_owner(
        &self,
        task_id: &str,
        binding: &operational_recovery_admission::ObservationBinding,
        profile: &str,
        tab: &str,
    ) -> Result<(), &'static str> {
        binding.validate()?;
        let task = self.tasks.get(task_id).ok_or("recovery task unavailable")?;
        let receipt = &task
            .recovery_admission
            .as_ref()
            .ok_or("task has no recovery admission")?
            .receipt;
        if task.cancelled.load(Ordering::Relaxed)
            || task.core.state().status != "Suspended"
            || task.profile_id != profile
            || task.tab_id != tab
            || task.window_id.as_deref() != Some(binding.window_id.as_str())
            || binding.window_id != receipt.source.target.window_id
            || binding.objective_revision != receipt.source.objective_revision
            || binding.claimed_revision != receipt.claimed_revision
            || binding.claimed_sha256 != receipt.claimed_sha256
        {
            return Err("stale recovery observation scope");
        }
        Ok(())
    }
    fn validate_recovery_claim(
        &self,
        task_id: &str,
        binding: &operational_recovery_admission::ObservationBinding,
        profile: &str,
        tab: &str,
    ) -> Result<(), &'static str> {
        self.validate_recovery_owner(task_id, binding, profile, tab)?;
        let task = &self.tasks[task_id];
        let receipt = &task.recovery_admission.as_ref().unwrap().receipt;
        let catalog = self
            .operational_checkpoints
            .recovery_catalog(profile, &self.tasks)?;
        let current = catalog
            .entries
            .iter()
            .find(|entry| entry.task_id == task_id)
            .ok_or("recovery claim unavailable")?;
        if current.revision != receipt.claimed_revision
            || current.record_sha256 != receipt.claimed_sha256
            || !current.active_owner
            || current.budget != receipt.budget
            || task.cancelled.load(Ordering::Relaxed)
        {
            return Err("recovery claim changed");
        }
        Ok(())
    }

    pub(super) fn validate_recovery_observation(
        &self,
        task_id: &str,
        binding: &operational_recovery_admission::ObservationBinding,
        profile: &str,
        tab: &str,
        generation: u64,
    ) -> Result<(), &'static str> {
        self.validate_recovery_claim(task_id, binding, profile, tab)?;
        let task = &self.tasks[task_id];
        let receipt = &task.recovery_admission.as_ref().unwrap().receipt;
        if generation <= receipt.observation_floor
            || task
                .observation
                .as_ref()
                .is_some_and(|o| generation <= o.generation)
        {
            return Err("stale recovery observation generation");
        }
        Ok(())
    }

    pub(super) fn recovery_assessment_context(
        &self,
        task_id: &str,
        binding: operational_recovery_admission::ObservationBinding,
    ) -> Result<operational_recovery_admission::AssessmentContext, &'static str> {
        let task = self.tasks.get(task_id).ok_or("recovery task unavailable")?;
        self.validate_recovery_claim(task_id, &binding, &task.profile_id, &task.tab_id)?;
        let context = task.recovery_admission.as_ref().unwrap();
        let observation = task
            .observation
            .as_ref()
            .ok_or("new recovery observation required")?;
        if observation.generation <= context.receipt.observation_floor {
            return Err("stale recovery observation");
        }
        let expectation = context.historical_expectation.clone();
        let digest = expectation
            .as_ref()
            .map(|e| serde_json::to_vec(e).map(|bytes| format!("{:x}", Sha256::digest(bytes))))
            .transpose()
            .map_err(|_| "invalid historical expectation")?;
        Ok(operational_recovery_admission::AssessmentContext {
            restored_fields: context
                .receipt
                .source
                .reentry
                .as_ref()
                .and_then(|input| input.fields.clone()),
            schema_version: 1,
            binding,
            task_id: task_id.into(),
            objective: task.objective.clone(),
            needs_user_input: context.receipt.needs_user_input,
            generation: observation.generation,
            observation_fingerprint: observation.fingerprint.clone(),
            historical_expectation: expectation,
            historical_expectation_sha256: digest,
            historical_before_available: false,
            awaiting_historical_effect: task.awaiting_effect_observation,
        })
    }

    pub(super) fn assess_recovery_effect(
        &mut self,
        task_id: &str,
        recovery: operational_recovery_admission::EffectBinding,
        assessment: EffectAssessment,
        cancellation: Option<&AtomicBool>,
    ) -> Result<Response, &'static str> {
        recovery.validate()?;
        if cancellation.is_some_and(|flag| flag.load(Ordering::Relaxed)) {
            return Err("recovery assessment cancelled");
        }
        let current = self.recovery_assessment_context(task_id, recovery.binding.clone())?;
        let expectation = current
            .historical_expectation
            .as_ref()
            .ok_or("no historical expectation to assess")?;
        if !current.awaiting_historical_effect
            || current.historical_expectation_sha256.as_deref()
                != Some(recovery.historical_expectation_sha256.as_str())
            || assessment.after_generation != current.generation
            || assessment.effect != EffectStatus::Uncertain
            || !matches!(
                assessment.assessor.as_str(),
                "local_reasoning" | "external_reasoning"
            )
            || assessment.evidence.len() > 32
            || assessment
                .uncertainty
                .as_ref()
                .is_none_or(|text| text.trim().is_empty() || text.len() > 4096)
            || assessment.evidence.iter().any(|e| {
                e.source != "page_observation"
                    || (e.generation == current.generation
                        && e.fingerprint != current.observation_fingerprint)
                    || (e.generation == expectation.observation_generation
                        && e.fingerprint != expectation.observation_fingerprint)
            })
        {
            return Err("historical effect cannot be confirmed without its original evidence");
        }
        assessment.validate_for(expectation)?;
        let task = &self.tasks[task_id];
        let context = task.recovery_admission.as_ref().unwrap();
        if context
            .effect_assessment
            .as_ref()
            .is_some_and(|prior| prior != &assessment)
        {
            return Err("recovery observation already effect-assessed");
        }
        let bytes =
            serde_json::to_vec(&assessment).map_err(|_| "invalid recovery effect assessment")?;
        if bytes.len() > 16 * 1024 {
            return Err("recovery assessment exceeds limit");
        }
        let digest = format!("{:x}", Sha256::digest(bytes));
        let impact = assessment.impact;
        if cancellation.is_some_and(|flag| flag.load(Ordering::Relaxed))
            || task.cancelled.load(Ordering::Relaxed)
        {
            return Err("recovery assessment cancelled");
        }
        let task = self.tasks.get_mut(task_id).unwrap();
        let context = task.recovery_admission.as_mut().unwrap();
        // New diagnostic information invalidates a goal evaluated before it. Exact retry does not.
        if context.effect_assessment.is_none() {
            context.goal_assessment = None;
        }
        context.effect_assessment = Some(assessment);
        Ok(Response::AgentRecoveryEffectAssessed {
            recovery,
            generation: current.generation,
            observation_fingerprint: current.observation_fingerprint,
            assessment_sha256: digest,
            effect: EffectStatus::Uncertain,
            impact,
            state: task.core.state(),
        })
    }

    pub(super) fn assess_recovery_goal(
        &mut self,
        task_id: &str,
        binding: operational_recovery_admission::ObservationBinding,
        assessment: TaskCompletionAssessment,
        cancellation: Option<&AtomicBool>,
    ) -> Result<Response, &'static str> {
        if cancellation.is_some_and(|flag| flag.load(Ordering::Relaxed)) {
            return Err("recovery assessment cancelled");
        }
        let task = self.tasks.get(task_id).ok_or("recovery task unavailable")?;
        self.validate_recovery_claim(task_id, &binding, &task.profile_id, &task.tab_id)?;
        let context = task.recovery_admission.as_ref().unwrap();
        let observation = task
            .observation
            .as_ref()
            .ok_or("new recovery observation required")?;
        if observation.generation<=context.receipt.observation_floor || assessment.status.is_none() || assessment.reconciliation_version!=Some(1) ||
            assessment.evidence.len()>32 || assessment.explanation.len()>4096 || assessment.quote.as_ref().is_some_and(|quote|quote.len()>4096) ||
            // This operation currently binds page text only. Unbound image/native hashes cannot attest recovery.
            assessment.evidence.iter().any(|evidence|evidence.source!="page_observation") ||
            (assessment.completed && (context.receipt.needs_user_input || assessment.quote.as_ref().is_none_or(|quote|quote.trim().is_empty()))) ||
            (assessment.status == Some(TaskCompletionStatus::Pending)
                && assessment.next_requirement.is_none())
        {
            return Err(
                "recovery assessment requires current supported evidence and unresolved input",
            );
        }
        if !supports_structure_read(observation, assessment.next_requirement.as_ref()) {
            return Err("recovery structural reference is not current");
        }
        assessment.validate_for(
            task_id,
            task.objective_revision,
            None,
            observation.generation,
            &observation.fingerprint,
            &observation.page_text,
        )?;
        // One immutable assessment per observation: exact transport retry is safe, conflicting reassessment requires new evidence.
        if context
            .goal_assessment
            .as_ref()
            .is_some_and(|prior| prior != &assessment)
        {
            return Err("recovery observation already assessed");
        }
        let bytes = serde_json::to_vec(&assessment).map_err(|_| "invalid recovery assessment")?;
        if bytes.len() > 16 * 1024 {
            return Err("recovery assessment exceeds limit");
        }
        let generation = observation.generation;
        let observation_fingerprint = observation.fingerprint.clone();
        let status = assessment.status.unwrap();
        let assessment_sha256 = format!("{:x}", Sha256::digest(bytes));
        if cancellation.is_some_and(|flag| flag.load(Ordering::Relaxed))
            || task.cancelled.load(Ordering::Relaxed)
        {
            return Err("recovery assessment cancelled");
        }
        let task = self.tasks.get_mut(task_id).unwrap();
        task.recovery_admission.as_mut().unwrap().goal_assessment = Some(assessment);
        Ok(Response::AgentRecoveryGoalAssessed {
            binding,
            generation,
            observation_fingerprint,
            assessment_sha256,
            status,
            state: task.core.state(),
        })
    }

    pub(super) fn finalize_operational_recovery(
        &mut self,
        task_id: &str,
        selection: operational_recovery_finalization::Selection,
        request: CheckpointRequest,
        cancellation: Option<&AtomicBool>,
    ) -> Result<Response, &'static str> {
        use oyvyo_core::operational_checkpoint::CheckpointRecord;
        selection.validate()?;
        request.validate()?;
        let cancelled = || cancellation.is_some_and(|f| f.load(Ordering::Relaxed));
        if cancelled() {
            return Err("recovery finalization cancelled");
        }
        let task = self.tasks.get(task_id).ok_or("recovery task unavailable")?;
        let storage = StorageScope::Normal {
            profile_id: task.profile_id.clone(),
        };
        if request.storage() != &storage {
            return Err("recovery finalization storage mismatch");
        }
        if let Some(done) = &task.recovery_finalization {
            if !matches!(request, CheckpointRequest::Commit { .. })
                || done.selection != selection
                || done.commit_sha256 != digest(&request)?
                || done.scope != scope(task)
                || done.state_sha256 != digest(&task.core.state())?
                || done.planning_used != task.planning_calls_used
                || done.live_source_sha256 != source(task, &storage, None)?.2
                || task.cancelled.load(Ordering::Relaxed)
            {
                return Err("recovery finalization retry changed");
            }
            let CheckpointReply::Committed {
                revision,
                record_sha256,
                ..
            } = &done.result
            else {
                return Err("invalid recovery finalization retry");
            };
            let entry = self
                .operational_checkpoints
                .recovery_catalog(&task.profile_id, &self.tasks)?
                .entries
                .into_iter()
                .find(|e| e.task_id == task_id)
                .ok_or("recovery finalization record unavailable")?;
            if entry.revision != *revision || entry.record_sha256 != *record_sha256 {
                return Err("recovery finalization record changed");
            }
            return Ok(Response::AgentRecoveryFinalization {
                selection,
                result: done.result.clone(),
                state: task.core.state(),
            });
        }
        self.validate_recovery_owner(task_id, &selection.binding, &task.profile_id, &task.tab_id)?;
        let context = task.recovery_admission.as_ref().unwrap();
        let receipt = &context.receipt;
        let observation = task
            .observation
            .as_ref()
            .ok_or("recovery observation missing")?;
        let goal = context
            .goal_assessment
            .as_ref()
            .ok_or("recovery goal missing")?;
        if receipt.claimed_revision >= 9_007_199_254_740_991
            || receipt.needs_user_input
            || task.planning_calls_used != receipt.budget.planning_used
            || task.planning_calls_limit != receipt.budget.planning_limit
            || task.max_steps != receipt.budget.action_limit
            || task.core.state().step_count != receipt.budget.action_used
            || selection.generation != observation.generation
            || selection.observation_fingerprint != observation.fingerprint
            || selection.goal_assessment_sha256 != digest(goal)?
            || Some(selection.goal_status) != goal.status
            || selection.effect_assessment_sha256
                != context.effect_assessment.as_ref().map(digest).transpose()?
            || task.awaiting_effect_observation && context.effect_assessment.is_none()
            || goal.generation != observation.generation
            || goal.observation_fingerprint != observation.fingerprint
        {
            return Err("recovery assessments or indispensable information missing");
        }
        if !goal.completed
            && (task.planning_calls_used >= task.planning_calls_limit
                || task.core.state().step_count >= task.max_steps)
        {
            return Err("recovery budget exhausted; explicit extension required");
        }
        if let Some(input) = &context.receipt.source.reentry {
            if let Some(fields) = &input.fields {
                if fields.get(1).is_none_or(|f| f.text != task.instruction) {
                    return Err("recovery strategy changed after restoration");
                }
                task.core
                    .validate_recovery_decision_with_fields(&task.objective, fields)
                    .map_err(|_| "recovery fields core not ready")?;
            } else {
                task.core
                    .validate_recovery_decision_with_input(&task.objective)
                    .map_err(|_| "recovery input core not ready")?;
            }
        } else {
            task.core
                .validate_recovery_decision()
                .map_err(|_| "recovery core not ready")?;
        }
        self.operational_checkpoints.admit(task, &storage)?;
        let mut raw = Vec::new();
        let prospective = operational_task::project_recovery_finalization(task, |text| {
            if raw.len() >= 106 || text.len() > 16384 {
                return Err("recovery text limit");
            }
            raw.push(text.to_owned());
            Ok(retire_references(text))
        })?;
        let source_sha256 = digest(&(&storage, &selection, &prospective, &raw))?;
        let expected_revision = receipt.claimed_revision;
        let scope = scope(task);
        let catalog = self
            .operational_checkpoints
            .recovery_catalog(&task.profile_id, &self.tasks)?;
        let entry = catalog
            .entries
            .iter()
            .find(|e| e.task_id == task_id)
            .ok_or("recovery source unavailable")?;
        if let CheckpointRequest::Prepare { .. } = request {
            if entry.revision != expected_revision
                || entry.record_sha256 != receipt.claimed_sha256
                || !entry.active_owner
                || entry.budget != receipt.budget
                || cancelled()
            {
                return Err("recovery source changed");
            }
            return Ok(Response::AgentRecoveryFinalization {
                selection,
                result: CheckpointReply::Prepared {
                    dispatch_action_id: None,
                    schema_version: 1,
                    scope,
                    storage,
                    source_sha256,
                    expected_revision,
                    texts: raw,
                },
                state: task.core.state(),
            });
        }
        let commit_sha256 = digest(&request)?;
        let CheckpointRequest::Commit {
            source_sha256: provided,
            expected_revision: revision,
            texts,
            ..
        } = request
        else {
            unreachable!()
        };
        if provided != source_sha256 || revision != expected_revision || texts.len() != raw.len() {
            return Err("recovery finalization source changed");
        }
        let mut minimized = texts.into_iter();
        let mut missing_next_requirement = false;
        let mut unrestored_field = false;
        let checkpoint = operational_task::project_recovery_finalization(task, |original| {
            let mut text = minimized.next().ok_or("recovery text missing")?;
            text.needs_user_input |= retire_references(original).needs_user_input;
            let known = context
                .receipt
                .source
                .reentry
                .as_ref()
                .is_some_and(|input| input.permits_minimized(original, &text));
            if context
                .receipt
                .source
                .reentry
                .as_ref()
                .is_some_and(|input| input.fields.is_some())
                && (text.text != retire_references(original).text
                    || text.needs_user_input && !known)
            {
                unrestored_field = true;
            }
            if text.needs_user_input
                && !known
                && goal.next_requirement.as_ref().is_some_and(|next| {
                    original == next.missing_delivery || original == next.next_step
                })
            {
                missing_next_requirement = true;
            }
            Ok(text)
        })?;
        let restored = context
            .receipt
            .source
            .reentry
            .as_ref()
            .is_some_and(|input| {
                input.objective == task.objective
                    && checkpoint.state().objective.text == retire_references(&task.objective).text
                    && checkpoint.state().strategy.text == retire_references(&task.instruction).text
                    && !missing_next_requirement
                    && !unrestored_field
            });
        if minimized.next().is_some()
            || unrestored_field
            || !restored
                && (checkpoint.state().objective.needs_user_input
                    || checkpoint.state().strategy.needs_user_input)
        {
            return Err("recovery requires removed information");
        }
        let goal_completed = goal.completed;
        let admission_source = receipt.source.clone();
        let suspended_state_sha256 = digest(&task.core.state())?;
        let suspended_source_sha256 = source(task, &storage, None)?.2;
        let suspended_planning_used = task.planning_calls_used;
        let scopes = self
            .scope_cancellations
            .lock()
            .map_err(|_| "recovery scope registry unavailable")?;
        scopes.validate_owner(task_id, &task.profile_id, &storage)?;
        self.operational_checkpoints.admit(task, &storage)?;
        #[cfg(test)]
        if let Some(hook) = self.operational_checkpoints.before_write.take() {
            hook();
        }
        if cancelled() || task.cancelled.load(Ordering::Relaxed) {
            return Err("recovery finalization cancelled before commit");
        }
        let journal = self
            .operational_checkpoints
            .journals
            .get_mut(&storage)
            .ok_or("recovery journal not bound")?;
        let current = journal.load(task_id)?.ok_or("recovery claim missing")?;
        if current.recovered_previous {
            return Err("recovery journal revision uncertain");
        }
        let already_written =
            current.revision == expected_revision + 1 && current.checkpoint == checkpoint;
        if !already_written
            && (current.revision != expected_revision
                || digest(&current.checkpoint)? != receipt.claimed_sha256)
        {
            return Err("recovery claim changed before commit");
        }
        let write_intent = operational_recovery_finalization::FinalizationSnapshot {
            scope: scope.clone(),
            revision: expected_revision + 1,
            record_sha256: digest(&checkpoint)?,
            state_sha256: suspended_state_sha256,
            planning_used: suspended_planning_used,
            live_source_sha256: suspended_source_sha256,
        };
        // Retain only metadata before entering fallible persistence. If the
        // outcome is unknown, cleanup must independently confirm the original
        // claim or the exact intended record; it cannot assume rollback.
        self.tasks
            .get_mut(task_id)
            .ok_or("recovery write owner unavailable")?
            .recovery_admission
            .as_mut()
            .ok_or("recovery write admission unavailable")?
            .finalization_write = Some(write_intent.clone());
        let revision = if already_written {
            current.revision
        } else {
            journal.save(&checkpoint, expected_revision)?
        };
        #[cfg(test)]
        if let Some(hook) = self.operational_checkpoints.after_recovery_write.take() {
            hook()?;
        }
        let readback = journal
            .load(task_id)?
            .ok_or("recovery finalization readback missing")?;
        if readback.recovered_previous
            || readback.revision != revision
            || readback.checkpoint != checkpoint
        {
            return Err("recovery finalization readback mismatch");
        }
        let record_sha256 = digest(&readback.checkpoint)?;
        // Keep a metadata-only witness before any post-commit cancellation or
        // read can fail. It never opens the live execution gate. Cleanup must
        // independently read the same row and compare the suspended snapshot.
        let mut durable_finalization = write_intent;
        durable_finalization.revision = revision;
        durable_finalization.record_sha256 = record_sha256.clone();
        let context = self
            .tasks
            .get_mut(task_id)
            .ok_or("recovery owner disappeared after commit")?
            .recovery_admission
            .as_mut()
            .ok_or("recovery admission disappeared after commit")?;
        context.durable_finalization = Some(durable_finalization);
        context.finalization_write = None;
        #[cfg(test)]
        if let Some(hook) = self.operational_checkpoints.after_recovery_commit.take() {
            hook();
        }
        let task = self
            .tasks
            .get(task_id)
            .ok_or("recovery owner disappeared after readback")?;
        let current = self
            .operational_checkpoints
            .recovery_catalog(&task.profile_id, &self.tasks)?
            .entries
            .into_iter()
            .find(|e| e.task_id == task_id)
            .ok_or("recovery finalization source disappeared")?;
        if current.revision != revision
            || current.record_sha256 != record_sha256
            || cancelled()
            || task.cancelled.load(Ordering::Relaxed)
        {
            return Err("recovery finalization interrupted after commit");
        }
        scopes.validate_owner(task_id, &task.profile_id, &storage)?;
        let task = self.tasks.get_mut(task_id).unwrap();
        let nodes = task.core.current_nodes().to_vec();
        if let Some(input) = task
            .recovery_admission
            .as_ref()
            .and_then(|context| context.receipt.source.reentry.as_ref())
        {
            if let Some(fields) = &input.fields {
                task.core
                    .accept_recovery_decision_with_fields(&task.objective, fields)
                    .map_err(|_| "recovery fields gate changed after commit")?;
            } else {
                task.core
                    .accept_recovery_decision_with_input(&task.objective)
                    .map_err(|_| "recovery input gate changed after commit")?;
            }
        } else {
            task.core
                .accept_recovery_decision()
                .map_err(|_| "recovery gate changed after commit")?;
        }
        task.core
            .reconcile_recovery_observation(nodes)
            .map_err(|_| "recovery observation gate changed")?;
        task.core
            .transition(AgentState::Planning)
            .map_err(|_| "recovery transition failed")?;
        if goal_completed {
            task.core
                .transition(AgentState::Completed)
                .map_err(|_| "recovery completion transition failed")?;
        }
        checkpoint.install_reconciled_history(task);
        task.recovery_admission = None;
        let result = CheckpointReply::Committed {
            dispatch_action_id: None,
            schema_version: 1,
            scope: scope.clone(),
            storage,
            source_sha256,
            revision,
            record_sha256,
        };
        task.recovery_finalization = Some(operational_recovery_finalization::Finalized {
            admission_source,
            delivery: None,
            selection: selection.clone(),
            commit_sha256,
            scope,
            result: result.clone(),
            state_sha256: digest(&task.core.state())?,
            planning_used: task.planning_calls_used,
            live_source_sha256: String::new(),
        });
        task.recovery_finalization
            .as_mut()
            .unwrap()
            .live_source_sha256 = source(
            task,
            &StorageScope::Normal {
                profile_id: task.profile_id.clone(),
            },
            None,
        )?
        .2;
        if goal_completed {
            bind_recovered_completion_delivery(task, &result)?;
        }
        // Keep registration; no command or approval is installed. Cancellation
        // arriving after this metadata linearization requires query/cancel.
        Ok(Response::AgentRecoveryFinalization {
            selection,
            result,
            state: task.core.state(),
        })
    }

    /// Release only a gated owner. Never cancel/delete/modify its durable record.
    pub(super) fn release_recovery_admission(
        &mut self,
        task_id: &str,
        binding: &operational_recovery_admission::ObservationBinding,
        cancellation: Option<&AtomicBool>,
    ) -> Result<(), &'static str> {
        binding.validate()?;
        if !id(task_id) || cancellation.is_some_and(|f| f.load(Ordering::Relaxed)) {
            return Err("recovery owner release cancelled or invalid");
        }
        let Some(task) = self.tasks.get(task_id) else {
            return Ok(());
        }; // Exact ACK-loss retry cannot affect another owner.
        self.validate_recovery_owner(task_id, binding, &task.profile_id, &task.tab_id)?;
        let mut scopes = self
            .scope_cancellations
            .lock()
            .map_err(|_| "scope registry unavailable")?;
        let mut cancellations = self
            .task_cancellations
            .lock()
            .map_err(|_| "cancellation registry unavailable")?;
        if cancellation.is_some_and(|f| f.load(Ordering::Relaxed)) {
            return Err("recovery owner release cancelled");
        }
        task.cancelled.store(true, Ordering::Relaxed);
        cancellations.remove(task_id);
        scopes.remove(task_id);
        self.operational_checkpoints.bindings.remove(task_id);
        self.operational_checkpoints
            .planning_durable_tasks
            .remove(task_id);
        self.tasks.remove(task_id);
        Ok(())
    }

    pub(super) fn admit_operational_recovery(
        &mut self,
        task_id: &str,
        request: operational_recovery_admission::AdmissionRequest,
        cancellation: Option<&AtomicBool>,
    ) -> Result<operational_recovery_admission::AdmissionReceipt, &'static str> {
        use operational_recovery_admission::{AdmissionContext, AdmissionReceipt};
        use oyvyo_core::operational_checkpoint::CheckpointRecord;
        request.validate()?;
        if !id(task_id) || cancellation.is_some_and(|flag| flag.load(Ordering::Relaxed)) {
            return Err("recovery admission cancelled or invalid");
        }
        let storage = StorageScope::Normal {
            profile_id: request.profile_id.clone(),
        };
        self.operational_checkpoints
            .ensure_task_available(task_id)?;
        self.operational_checkpoints
            .ensure_scope_available(&storage)?;
        if self.profile_storage.as_ref().is_some_and(|profiles| {
            profiles
                .ensure_profile_available(&request.profile_id)
                .is_err()
        }) {
            return Err("recovery profile revoked");
        }
        let catalog = self
            .operational_checkpoints
            .recovery_catalog(&request.profile_id, &self.tasks)?;
        let summary = catalog
            .entries
            .iter()
            .find(|entry| entry.task_id == task_id)
            .ok_or("recoverable source not found")?;
        // Exact metadata retry cannot rebind, replenish or resume an installed task.
        if let Some(existing) = self.tasks.get(task_id) {
            let context = existing
                .recovery_admission
                .as_ref()
                .ok_or("task identity already owned")?;
            if context.receipt.source != request
                || existing.observation.is_some()
                || existing.cancelled.load(Ordering::Relaxed)
                || existing.core.state().status != "Suspended"
                || summary.revision != context.receipt.claimed_revision
                || summary.record_sha256 != context.receipt.claimed_sha256
            {
                return Err("recovery admission retry mismatch");
            }
            return Ok(context.receipt.clone());
        }
        let pending = self
            .operational_checkpoints
            .admission_writes
            .get(task_id)
            .cloned();
        if pending
            .as_ref()
            .is_some_and(|intent| intent.source != request)
        {
            return Err("prior admission write requires reconciliation");
        }
        if pending.is_none() && self.operational_checkpoints.admission_writes.len() >= 32 {
            return Err("admission write intent capacity reached");
        }
        let already_claimed = pending.as_ref().is_some_and(|intent| {
            summary.revision == intent.revision && summary.record_sha256 == intent.record_sha256
        });
        if !already_claimed
            && (summary.revision != request.revision
                || summary.record_sha256 != request.record_sha256)
            || summary.objective_revision != request.objective_revision
            || summary.budget != request.expected_budget
            || summary.stage != request.expected_stage
            || summary.needs_user_input != request.expected_missing_input
            || summary.active_owner
        {
            return Err("stale recovery source");
        }
        if self.tasks.len() >= MAX_RECOVERABLE_TASKS
            || self.tasks.values().any(|task| {
                task.profile_id == request.profile_id
                    && task.tab_id == request.target.tab_id
                    && !matches!(
                        task.core.state().status.as_str(),
                        "Completed" | "Cancelled" | "Failed" | "Idle"
                    )
            })
        {
            return Err("recovery destination or capacity already owned");
        }
        if self.operational_checkpoints.bindings.contains_key(task_id)
            || self.operational_checkpoints.bindings.len() >= MAX_RECOVERABLE_TASKS
            || (!self.operational_checkpoints.journals.contains_key(&storage)
                && self.operational_checkpoints.journals.len() >= 32)
        {
            return Err("recovery storage ownership unavailable");
        }
        let file = self
            .operational_checkpoints
            .root
            .as_ref()
            .ok_or("recovery root unavailable")?
            .join("profiles")
            .join(&request.profile_id)
            .join("agent-operational.sqlite3");
        // The existing-only writer never recreates a journal removed after listing.
        if !self.operational_checkpoints.journals.contains_key(&storage) {
            self.operational_checkpoints.journals.insert(
                storage.clone(),
                NativeJournal::open_normal_existing(&file, &request.profile_id)?,
            );
        }
        let journal = self
            .operational_checkpoints
            .journals
            .get_mut(&storage)
            .ok_or("recovery journal unavailable")?;
        let previous = journal
            .load(task_id)?
            .ok_or("recovery source disappeared")?;
        let (expected_revision, expected_hash) = if already_claimed {
            let intent = pending.as_ref().unwrap();
            (intent.revision, intent.record_sha256.as_str())
        } else {
            (request.revision, request.record_sha256.as_str())
        };
        if previous.recovered_previous
            || previous.revision != expected_revision
            || digest(&previous.checkpoint)? != expected_hash
        {
            return Err("recovery source changed");
        }
        let mut reconstructed =
            operational_task::reconstruct(&previous, &request.target, request.cloud_enabled)?;
        if reconstructed.observation_floor >= 9_007_199_254_740_991 {
            return Err("recovery observation floor outside wire bounds");
        }
        if let Some(input) = &request.reentry {
            if input.fields.is_some() {
                reconstructed.restore_input_fields(&previous.checkpoint, input)?;
            } else {
                input.validate_against(&reconstructed.task.objective)?;
                previous.checkpoint.validate_objective_reentry()?;
                reconstructed
                    .task
                    .core
                    .validate_recovery_decision_with_input(&input.objective)
                    .map_err(|_| "recovery requires additional removed information")?;
                if reconstructed.task.instruction == reconstructed.task.objective {
                    reconstructed.task.instruction = input.objective.clone();
                }
                reconstructed.task.objective = input.objective.clone();
                reconstructed.task.goal_reconciliation = None;
            }
            reconstructed.task.objective_tokens = objective_tokens(&input.objective);
            reconstructed.task.user_assisted = true;
        }
        reconstructed.task.requires_independent_recovery = true;
        if let Some(database) = self
            .profile_storage
            .as_ref()
            .and_then(|profiles| profiles.database_path())
        {
            reconstructed
                .task
                .core
                .open_session_memory(database)
                .map_err(|_| "recovery session memory unavailable")?;
        }
        let claimed = previous.checkpoint.recovery_claim()?;
        let mut scopes = self
            .scope_cancellations
            .lock()
            .map_err(|_| "recovery scope registry unavailable")?;
        let mut cancellations = self
            .task_cancellations
            .lock()
            .map_err(|_| "recovery cancellation registry unavailable")?;
        scopes.validate_admission(task_id, &request.profile_id, &storage)?;
        if cancellations.contains_key(task_id)
            || cancellations.len() >= 32
            || cancellation.is_some_and(|flag| flag.load(Ordering::Relaxed))
        {
            return Err("recovery admission cancelled or already registered");
        }
        #[cfg(test)]
        if let Some(hook) = self.operational_checkpoints.before_write.take() {
            hook();
        }
        if cancellation.is_some_and(|flag| flag.load(Ordering::Relaxed)) {
            return Err("recovery admission cancelled before claim");
        }
        let intent = operational_recovery_admission::AdmissionWriteIntent {
            source: request.clone(),
            revision: request.revision + 1,
            record_sha256: digest(&claimed)?,
        };
        if already_claimed
            && pending.as_ref().is_none_or(|prior| {
                prior.revision != intent.revision || prior.record_sha256 != intent.record_sha256
            })
        {
            return Err("recovery admission intended claim changed");
        }
        self.operational_checkpoints
            .admission_writes
            .insert(task_id.into(), intent);
        let revision = if already_claimed {
            previous.revision
        } else {
            journal.save(&claimed, previous.revision)?
        };
        #[cfg(test)]
        if let Some(hook) = self.operational_checkpoints.after_admission_write.take() {
            hook()?;
        }
        let readback = journal
            .load(task_id)?
            .ok_or("recovery claim readback missing")?;
        if readback.recovered_previous
            || readback.revision != revision
            || readback.checkpoint != claimed
        {
            return Err("recovery claim readback mismatch");
        }
        let receipt = AdmissionReceipt {
            schema_version: 1,
            task_id: task_id.into(),
            source: request.clone(),
            claimed_revision: revision,
            claimed_sha256: digest(&claimed)?,
            prior_stage: reconstructed.prior_stage,
            observation_floor: reconstructed.observation_floor,
            needs_user_input: summary.needs_user_input && request.reentry.is_none(),
            budget: claimed.state().budget.clone(),
        };
        #[cfg(test)]
        if let Some(hook) = self.operational_checkpoints.after_admission_commit.take() {
            hook();
        }
        if cancellation.is_some_and(|flag| flag.load(Ordering::Relaxed)) {
            return Err("recovery admission cancelled after durable claim");
        }
        self.operational_checkpoints
            .bind_task_storage(task_id, &request.profile_id, &storage)?;
        let flag = Arc::clone(&reconstructed.task.cancelled);
        if scopes
            .register(
                task_id,
                &request.profile_id,
                Some(storage),
                Arc::clone(&flag),
            )
            .is_err()
        {
            self.operational_checkpoints.release_task_binding(task_id);
            return Err("recovery scope registration failed");
        }
        if flag.load(Ordering::Relaxed)
            || cancellation.is_some_and(|flag| flag.load(Ordering::Relaxed))
        {
            scopes.remove(task_id);
            self.operational_checkpoints.release_task_binding(task_id);
            return Err("recovery admission cancelled before installation");
        }
        reconstructed.task.recovery_admission = Some(AdmissionContext {
            receipt: receipt.clone(),
            historical_expectation: reconstructed.historical_expectation,
            goal_assessment: None,
            effect_assessment: None,
            durable_finalization: None,
            finalization_write: None,
        });
        self.operational_checkpoints
            .planning_durable_tasks
            .insert(task_id.into());
        cancellations.insert(task_id.into(), flag);
        self.tasks.insert(task_id.into(), reconstructed.task);
        self.operational_checkpoints
            .admission_writes
            .remove(task_id);
        Ok(receipt)
    }

    pub(super) fn release_operational_storage(
        &mut self,
        storage: StorageScope,
    ) -> Result<(), String> {
        // Revocation is monotonic even if later disk cleanup fails. Retrying the
        // same administrative request is safe; failure never authorizes teardown.
        self.operational_checkpoints
            .claim_revocation(&storage)
            .map_err(str::to_owned)?;
        let affected: Vec<String> = self
            .tasks
            .iter()
            .filter(|(_, task)| self.operational_checkpoints.owns_release(task, &storage))
            .map(|(id, _)| id.clone())
            .collect();
        if self.operational_checkpoints.retired_task_ids.len()
            + affected
                .iter()
                .filter(|id| !self.operational_checkpoints.retired_task_ids.contains(*id))
                .count()
            > 4096
        {
            return Err("operational task revocation capacity reached".into());
        }
        self.operational_checkpoints
            .retired_task_ids
            .extend(affected.iter().cloned());
        for id in &affected {
            if let Some(task) = self.tasks.remove(id) {
                task.cancelled.store(true, Ordering::Relaxed);
            }
        }
        if let Ok(mut tasks) = self.task_cancellations.lock() {
            for id in &affected {
                tasks.remove(id);
            }
        }
        if let Ok(mut registry) = self.scope_cancellations.lock() {
            for id in &affected {
                registry.remove(id);
            }
        }
        if let Ok(mut requests) = self.request_cancellations.lock() {
            for entry in requests.values().filter(|entry| {
                entry
                    .task_id
                    .as_ref()
                    .is_some_and(|id| affected.contains(id))
            }) {
                entry.cancelled.store(true, Ordering::Relaxed);
            }
            requests.retain(|_, entry| {
                !entry
                    .task_id
                    .as_ref()
                    .is_some_and(|id| affected.contains(id))
            });
        }
        if let StorageScope::Normal { profile_id } = &storage {
            self.profile_storage
                .as_mut()
                .ok_or("profile storage unavailable for retirement")?
                .retire_profile(profile_id)?;
        }
        self.operational_checkpoints
            .retire_storage(&storage)
            .map_err(str::to_owned)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use oyvyo_core::operational_checkpoint::{CheckpointDisposition, CheckpointRecord};
    use std::sync::atomic::AtomicU64;
    static NEXT: AtomicU64 = AtomicU64::new(0);
    fn root() -> PathBuf {
        let path = std::env::temp_dir().join(format!(
            "oyvyo-checkpoint-write-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&path).unwrap();
        path
    }
    fn task() -> AgentTask {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                "checkpoint".into(),
                "Find test-secret with [private-input:expired]".into(),
                false,
                "profile".into(),
                "tab".into(),
                Some("direct_local_action".into()),
                Some(40),
                vec![]
            ),
            Response::AgentStarted { .. }
        ));
        service.tasks.remove("checkpoint").unwrap()
    }
    fn normal() -> StorageScope {
        StorageScope::Normal {
            profile_id: "profile".into(),
        }
    }
    fn private() -> StorageScope {
        StorageScope::Private {
            profile_id: "profile".into(),
            partition: "private:session".into(),
        }
    }
    fn commit_from(reply: CheckpointReply) -> CheckpointRequest {
        let CheckpointReply::Prepared {
            storage,
            source_sha256,
            expected_revision,
            texts,
            ..
        } = reply
        else {
            panic!("expected preparation");
        };
        CheckpointRequest::Commit {
            storage,
            source_sha256,
            expected_revision,
            texts: texts
                .iter()
                .map(|value| {
                    let mut text = retire_references(value);
                    text.text = text.text.replace("test-secret", "[redacted]");
                    text.needs_user_input = false;
                    text
                })
                .collect(),
        }
    }
    fn prepare(
        service: &mut CheckpointService,
        task: &AgentTask,
        storage: StorageScope,
    ) -> CheckpointRequest {
        commit_from(
            service
                .handle(task, CheckpointRequest::Prepare { storage })
                .unwrap(),
        )
    }

    fn admit_release_task(
        service: &mut AgentService,
        id: &str,
        profile: &str,
        storage: Option<StorageScope>,
    ) {
        assert!(matches!(
            service.start_task_with_limits(
                id.into(),
                "Compare public results".into(),
                false,
                profile.into(),
                id.into(),
                Some("direct_local_action".into()),
                Some(40),
                vec![],
                EffectVerificationLimits::default(),
                storage
            ),
            Response::AgentStarted { .. }
        ));
    }

    #[test]
    fn private_release_retires_exact_partition_tasks_bindings_and_journals_without_disk() {
        let mut service = AgentService::default();
        let scope = private();
        let other = StorageScope::Private {
            profile_id: "profile".into(),
            partition: "private:other".into(),
        };
        admit_release_task(&mut service, "released", "profile", Some(scope.clone()));
        admit_release_task(&mut service, "survives", "profile", Some(other.clone()));
        admit_release_task(&mut service, "legacy", "profile", None);
        let flag = Arc::clone(&service.tasks["released"].cancelled);
        let request = prepare(
            &mut service.operational_checkpoints,
            &service.tasks["released"],
            scope.clone(),
        );
        service
            .operational_checkpoints
            .handle(&service.tasks["released"], request.clone())
            .unwrap();
        service.release_operational_storage(scope.clone()).unwrap();
        service.release_operational_storage(scope.clone()).unwrap();
        assert!(flag.load(Ordering::Relaxed));
        assert!(!service.tasks.contains_key("released"));
        assert!(service.tasks.contains_key("survives"));
        assert!(service.tasks.contains_key("legacy"));
        assert!(!service
            .operational_checkpoints
            .journals
            .contains_key(&scope));
        assert!(!service
            .operational_checkpoints
            .bindings
            .contains_key("released"));
        assert!(service
            .operational_checkpoints
            .ensure_scope_available(&scope)
            .is_err());
        assert!(service
            .operational_checkpoints
            .ensure_scope_available(&other)
            .is_ok());
        assert!(matches!(
            service.start_task(
                "released".into(),
                "Late legacy".into(),
                false,
                "profile".into(),
                "released".into(),
                Some("direct_local_action".into()),
                Some(40),
                vec![]
            ),
            Response::AgentRejected {
                code: "task_storage_retired",
                ..
            }
        ));
        assert!(matches!(
            service.start_task_with_limits(
                "late".into(),
                "Inspect".into(),
                false,
                "profile".into(),
                "late".into(),
                Some("direct_local_action".into()),
                Some(40),
                vec![],
                EffectVerificationLimits::default(),
                Some(scope)
            ),
            Response::AgentRejected {
                code: "task_storage_retired",
                ..
            }
        ));
    }

    #[test]
    fn profile_release_retires_normal_private_and_legacy_tasks_and_persists_revocation() {
        let root = root();
        std::fs::create_dir_all(root.join("profiles/profile")).unwrap();
        let path = root.join("sessions.sqlite3");
        let mut service = AgentService {
            profile_storage: Some(session_storage::SessionStorage::open(&path).unwrap()),
            operational_checkpoints: CheckpointService {
                root: Some(root.clone()),
                ..Default::default()
            },
            ..Default::default()
        };
        admit_release_task(&mut service, "normal", "profile", Some(normal()));
        admit_release_task(&mut service, "private", "profile", Some(private()));
        admit_release_task(&mut service, "legacy", "profile", None);
        admit_release_task(&mut service, "foreign", "other", None);
        let request = prepare(
            &mut service.operational_checkpoints,
            &service.tasks["normal"],
            normal(),
        );
        service
            .operational_checkpoints
            .handle(&service.tasks["normal"], request)
            .unwrap();
        let journal = NativeJournal::open_normal(
            &root.join("profiles/profile/agent-operational.sqlite3"),
            "profile",
        )
        .unwrap();
        service.release_operational_storage(normal()).unwrap();
        assert_eq!(service.tasks.len(), 1);
        assert!(service.tasks.contains_key("foreign"));
        assert!(journal.task_ids().is_err());
        assert!(service.operational_checkpoints.bindings.is_empty());
        assert!(service.operational_checkpoints.journals.is_empty());
        service.release_operational_storage(normal()).unwrap();
        drop(journal);
        drop(service);
        let mut fresh = AgentService {
            profile_storage: Some(session_storage::SessionStorage::open(&path).unwrap()),
            operational_checkpoints: CheckpointService {
                root: Some(root.clone()),
                ..Default::default()
            },
            ..Default::default()
        };
        assert!(matches!(
            fresh.start_task(
                "late".into(),
                "Inspect".into(),
                false,
                "profile".into(),
                "late".into(),
                Some("direct_local_action".into()),
                Some(40),
                vec![]
            ),
            Response::AgentRejected {
                code: "task_storage_retired",
                ..
            }
        ));
        fresh.release_operational_storage(normal()).unwrap();
        drop(fresh);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn release_capacity_never_evicts_tombstones_and_failure_never_reopens_scope() {
        let mut broker = CheckpointService::default();
        for n in 0..4096 {
            broker
                .retire_storage(&StorageScope::Private {
                    profile_id: "profile".into(),
                    partition: format!("private:s{n}"),
                })
                .unwrap();
        }
        assert!(broker.retire_storage(&private()).is_err());
        assert!(broker
            .ensure_scope_available(&StorageScope::Private {
                profile_id: "profile".into(),
                partition: "private:s0".into()
            })
            .is_err());
        let mut service = AgentService::default();
        admit_release_task(&mut service, "before", "profile", None);
        assert!(service.release_operational_storage(normal()).is_err());
        assert!(service.tasks.is_empty());
        assert!(service
            .operational_checkpoints
            .ensure_profile_available("profile")
            .is_err());
    }

    fn retention_task(id: &str, cancelled: bool) -> AgentTask {
        let mut service = AgentService::default();
        assert!(matches!(
            service.start_task(
                id.into(),
                "Compare public results".into(),
                false,
                "profile".into(),
                "tab".into(),
                Some("direct_local_action".into()),
                Some(40),
                vec![]
            ),
            Response::AgentStarted { .. }
        ));
        let task = service.tasks.remove(id).unwrap();
        task.cancelled.store(cancelled, Ordering::Relaxed);
        task
    }

    #[test]
    fn broker_retention_uses_live_bindings_and_retries_metadata_without_extra_eviction() {
        for storage in [normal(), private()] {
            let root = root();
            std::fs::create_dir_all(root.join("profiles/profile")).unwrap();
            let mut broker = CheckpointService {
                root: Some(root.clone()),
                ..Default::default()
            };
            for n in 0..128 {
                let task = retention_task(&format!("row-{n:02}"), n < 2);
                let request = prepare(&mut broker, &task, storage.clone());
                broker.handle(&task, request).unwrap();
                if n != 0 {
                    broker.release_task_binding(&task.core.state().task_id);
                }
            }
            let task = retention_task("incoming", false);
            let request = prepare(&mut broker, &task, storage.clone());
            let committed = broker.handle(&task, request.clone()).unwrap();
            let retried = broker.handle(&task, request).unwrap();
            assert_eq!(
                serde_json::to_value(committed).unwrap(),
                serde_json::to_value(retried).unwrap()
            );
            let journal = broker.journals.get(&storage).unwrap();
            assert!(journal.load("row-00").unwrap().is_some());
            assert!(journal.load("row-01").unwrap().is_none());
            assert!(journal.load("row-02").unwrap().is_some());
            assert_eq!(journal.task_ids().unwrap().len(), 128);
            let overflow = retention_task("overflow", false);
            let request = prepare(&mut broker, &overflow, storage.clone());
            assert!(broker.handle(&overflow, request).is_err());
            drop(broker);
            if matches!(storage, StorageScope::Normal { .. }) {
                let journal = NativeJournal::open_normal(
                    &root.join("profiles/profile/agent-operational.sqlite3"),
                    "profile",
                )
                .unwrap();
                assert_eq!(journal.task_ids().unwrap().len(), 128);
                assert!(journal.load("row-01").unwrap().is_none());
            } else {
                assert_eq!(
                    std::fs::read_dir(root.join("profiles/profile"))
                        .unwrap()
                        .count(),
                    0
                );
            }
            std::fs::remove_dir_all(root).unwrap();
        }
    }

    #[test]
    fn preparation_is_volatile_and_only_minimized_text_is_written_with_native_state() {
        let root = root();
        std::fs::create_dir_all(root.join("profiles/profile")).unwrap();
        let task = task();
        let mut service = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let request = prepare(&mut service, &task, normal());
        assert!(!root
            .join("profiles/profile/agent-operational.sqlite3")
            .exists());
        let CheckpointReply::Committed {
            revision,
            record_sha256,
            ..
        } = service.handle(&task, request).unwrap()
        else {
            panic!("expected commit");
        };
        assert_eq!(revision, 1);
        assert!(hash(&record_sha256));
        let path = root.join("profiles/profile/agent-operational.sqlite3");
        assert!(path.is_file());
        let journal = NativeJournal::open_normal(&path, "profile").unwrap();
        let loaded = journal.load("checkpoint").unwrap().unwrap();
        assert_eq!(digest(&loaded.checkpoint).unwrap(), record_sha256);
        let state = loaded.checkpoint.state();
        assert_eq!(state.budget.action_used, task.core.state().step_count);
        assert_eq!(state.budget.action_limit, 40);
        assert_eq!(state.budget.planning_limit, task.planning_calls_limit);
        assert!(state.objective.needs_user_input);
        let disk = std::fs::read(&path).unwrap();
        assert!(!disk
            .windows(b"test-secret".len())
            .any(|v| v == b"test-secret"));
        assert!(!disk
            .windows(b"[private-input:".len())
            .any(|v| v == b"[private-input:"));
        assert_eq!(task.core.state().status, "Planning");
        assert_eq!(task.core.state().step_count, 0);
        drop(journal);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn stale_source_wrong_scope_and_relabeling_are_rejected_before_opening_a_file() {
        let root = root();
        let mut task = task();
        let mut service = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let request = prepare(&mut service, &task, normal());
        task.instruction = "Different strategy".into();
        assert!(service.handle(&task, request).is_err());
        assert!(service
            .handle(&task, CheckpointRequest::Prepare { storage: private() })
            .is_err());
        assert!(service
            .handle(
                &task,
                CheckpointRequest::Prepare {
                    storage: StorageScope::Normal {
                        profile_id: "foreign".into()
                    }
                }
            )
            .is_err());
        assert!(!root.join("profiles").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn exact_retry_is_idempotent_but_different_text_or_revision_is_not() {
        let task = task();
        let mut service = CheckpointService::default();
        let request = prepare(&mut service, &task, private());
        let first = service.handle(&task, request.clone()).unwrap();
        let second = service.handle(&task, request.clone()).unwrap();
        assert_eq!(
            serde_json::to_value(first).unwrap(),
            serde_json::to_value(second).unwrap()
        );
        let mut changed = request.clone();
        if let CheckpointRequest::Commit { texts, .. } = &mut changed {
            texts[0].text = "Different goal".into();
        }
        assert!(service.handle(&task, changed).is_err());
        let next = prepare(&mut service, &task, private());
        let CheckpointReply::Committed { revision, .. } = service.handle(&task, next).unwrap()
        else {
            panic!("expected commit");
        };
        assert_eq!(revision, 2);
        assert!(service.handle(&task, request).is_err());
        assert_eq!(task.core.state().step_count, 0);
    }

    #[test]
    fn private_writes_ignore_disk_root_and_do_not_survive_service_recreation() {
        let root = root();
        let blocked = root.join("blocked-root");
        std::fs::write(&blocked, b"preserve").unwrap();
        let task = task();
        let mut service = CheckpointService {
            root: Some(blocked.clone()),
            ..Default::default()
        };
        let request = prepare(&mut service, &task, private());
        assert!(matches!(
            service.handle(&task, request).unwrap(),
            CheckpointReply::Committed { revision: 1, .. }
        ));
        assert_eq!(std::fs::read(&blocked).unwrap(), b"preserve");
        drop(service);
        let mut fresh = CheckpointService {
            root: Some(blocked.clone()),
            ..Default::default()
        };
        assert!(matches!(
            fresh
                .handle(&task, CheckpointRequest::Prepare { storage: private() })
                .unwrap(),
            CheckpointReply::Prepared {
                expected_revision: 0,
                ..
            }
        ));
        assert_eq!(std::fs::read_dir(&root).unwrap().count(), 1);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn malformed_or_incomplete_text_and_commit_without_preparation_never_write() {
        let root = root();
        let task = task();
        let mut service = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let mut other = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let request = prepare(&mut service, &task, normal());
        assert!(other.handle(&task, request.clone()).is_err());
        let mut incomplete = request.clone();
        if let CheckpointRequest::Commit { texts, .. } = &mut incomplete {
            texts.pop();
        }
        assert!(service.handle(&task, incomplete).is_err());
        let mut reference = request;
        if let CheckpointRequest::Commit { texts, .. } = &mut reference {
            texts[0].text = "[private-input:old]".into();
        }
        assert!(service.handle(&task, reference).is_err());
        assert!(!root.join("profiles").exists());
        for storage in [
            serde_json::json!({"kind":"private","profile_id":"profile","partition":"persist:profile-profile"}),
            serde_json::json!({"kind":"normal","profile_id":"../outside"}),
            serde_json::json!({"kind":"normal","profile_id":"profile","path":"outside"}),
        ] {
            let value = serde_json::json!({"phase":"prepare","storage":storage});
            let parsed = serde_json::from_value::<CheckpointRequest>(value);
            assert!(parsed.as_ref().map_or(true, |v| v.validate().is_err()));
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn cancellation_before_or_during_write_never_acknowledges_a_resumable_checkpoint() {
        let task = task();
        let mut service = CheckpointService::default();
        let request = prepare(&mut service, &task, private());
        task.cancelled.store(true, Ordering::Relaxed);
        assert!(service.handle(&task, request).is_err());
        assert!(service.journals.is_empty());
        task.cancelled.store(false, Ordering::Relaxed);
        let request = prepare(&mut service, &task, private());
        let flag = Arc::clone(&task.cancelled);
        service.before_write = Some(Box::new(move || flag.store(true, Ordering::Relaxed)));
        assert!(service.handle(&task, request).is_err());
        let loaded = service
            .journals
            .get(&private())
            .unwrap()
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(loaded.revision, 2);
        assert_eq!(
            loaded.checkpoint.state().disposition,
            CheckpointDisposition::Cancelled
        );
    }

    #[test]
    fn protocol_route_emits_correlated_ack_and_rejects_unknown_authority_fields() {
        let mut service = AgentService::default();
        service.tasks.insert("checkpoint".into(), task());
        let mut sequence = 0;
        let value = serde_json::json!({"protocol_version":2,"request_id":"cp","type":"agent_checkpoint","include_task_acknowledgement":true,"include_recovery_context":true,"payload":{"task_id":"checkpoint","checkpoint":{"phase":"prepare","storage":{"kind":"private","profile_id":"profile","partition":"private:session"}}}});
        let envelope: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
        validate_request(&envelope).unwrap();
        service.request_cancellations.lock().unwrap().insert(
            "cp".into(),
            RequestCancellation {
                cancelled: Arc::new(AtomicBool::new(true)),
                task_id: Some("checkpoint".into()),
            },
        );
        let (cancelled, _) = response_for_with_agent(envelope.clone(), &mut sequence, &mut service);
        assert!(matches!(
            cancelled.response,
            Response::AgentRejected {
                code: "request_cancelled",
                ..
            }
        ));
        assert!(service.operational_checkpoints.bindings.is_empty());
        service.request_cancellations.lock().unwrap().remove("cp");
        let (response, _) = response_for_with_agent(envelope, &mut sequence, &mut service);
        assert!(matches!(
            response.response,
            Response::AgentCheckpointResult { .. }
        ));
        let ack = response.task_acknowledgement.unwrap();
        assert_eq!(ack.operation, protocol::AgentOperation::AgentCheckpoint);
        assert_eq!(ack.task_id, "checkpoint");
        assert!(response.events.is_empty());
        let mut bad = value;
        bad["payload"]["checkpoint"]["budget"] = 0.into();
        assert!(serde_json::from_value::<RequestEnvelope>(bad).is_err());
    }

    #[test]
    fn source_digest_detects_changed_reference_identity_even_when_retired_text_is_identical() {
        let mut task = task();
        task.instruction = "Use [private-input:first]".into();
        let first = source(&task, &private(), None).unwrap();
        task.instruction = "Use [private-input:second]".into();
        let second = source(&task, &private(), None).unwrap();
        assert_eq!(first.0, second.0);
        assert_ne!(first.2, second.2);
    }

    #[test]
    fn profile_removed_after_preparation_is_not_recreated_by_commit() {
        let root = root();
        let directory = root.join("profiles/profile");
        std::fs::create_dir_all(&directory).unwrap();
        let task = task();
        let mut service = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let request = prepare(&mut service, &task, normal());
        std::fs::remove_dir(&directory).unwrap();
        assert!(service.handle(&task, request).is_err());
        assert!(!directory.exists());
        std::fs::remove_dir_all(root).unwrap();
    }
    fn authorized_dispatch_task() -> AgentTask {
        let mut service = AgentService::default();
        service.tasks.insert("checkpoint".into(), task());
        service.observe(
            "checkpoint".into(),
            "profile".into(),
            "tab".into(),
            1,
            "https://example.test".into(),
            "Public".into(),
            "Public".into(),
            vec![],
            vec![],
        );
        let mut task = service.tasks.remove("checkpoint").unwrap();
        task.storage_scope = Some(private());
        let action = AgentActionCommand {
            action_id: task.allocate_action_id(1).unwrap(),
            action_type: "click".into(),
            target_id: Some(7),
            x: None,
            y: None,
            value: None,
            thought: Some("Inspect public evidence".into()),
            effect_dependency: Some(ActionEffectDependency::Independent),
        };
        record_task_attempt(&mut task, &action, 1, "local", None);
        task.core.transition(AgentState::Executing).unwrap();
        task.pending_action = Some((action.clone(), 1));
        task.pending_authorized = true;
        task.pending_effect_expectation = Some(oyvyo_core::types::ActionExpectation {
            task_id: "checkpoint".into(),
            objective_revision: 1,
            action_id: action.action_id,
            observation_generation: 1,
            observation_fingerprint: task.observation.as_ref().unwrap().fingerprint.clone(),
            expected_effect: "Public panel opens".into(),
            required_evidence: vec!["page_observation".into()],
        });
        task
    }
    #[test]
    fn dispatch_reservation_persists_prospective_stage_and_exact_retry_is_metadata_only() {
        let mut task = authorized_dispatch_task();
        let id = task.pending_action.as_ref().unwrap().0.action_id.clone();
        let mut service = CheckpointService::default();
        let ordinary = source(&task, &private(), None).unwrap().2;
        let used = task.core.state().step_count;
        let prepared = service
            .handle_cancellable(
                &task,
                CheckpointRequest::Prepare { storage: private() },
                None,
                Some(&id),
            )
            .unwrap();
        assert!(service.journals.is_empty());
        assert!(!task.pending_dispatch_reserved);
        let CheckpointReply::Prepared { source_sha256, .. } = &prepared else {
            panic!()
        };
        assert_ne!(source_sha256, &ordinary);
        let commit = commit_from(prepared);
        let committed = service
            .handle_cancellable(&task, commit.clone(), None, Some(&id))
            .unwrap();
        let CheckpointReply::Committed {
            dispatch_action_id: Some(ref correlated),
            revision: 1,
            ..
        } = committed
        else {
            panic!()
        };
        assert_eq!(correlated, &id);
        assert!(
            !task.pending_dispatch_reserved,
            "broker writes metadata; service promotes only after successful readback"
        );
        let stored = service.journals[&private()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(
            stored.checkpoint.state().stage,
            oyvyo_core::operational_checkpoint::DispatchStage::DispatchReserved
        );
        task.pending_dispatch_reserved = true;
        let retried = service
            .handle_cancellable(&task, commit, None, Some(&id))
            .unwrap();
        assert_eq!(
            serde_json::to_value(committed).unwrap(),
            serde_json::to_value(retried).unwrap()
        );
        assert!(service
            .handle_cancellable(
                &task,
                CheckpointRequest::Prepare { storage: private() },
                None,
                Some(&id)
            )
            .is_err());
        assert_eq!(task.core.state().step_count, used);
        assert_eq!(task.action_sequence, 1);
        assert_eq!(
            operational_task::project(&task, |v| Ok(retire_references(v)))
                .unwrap()
                .state()
                .stage,
            oyvyo_core::operational_checkpoint::DispatchStage::DispatchReserved
        );
    }
    #[test]
    fn dispatch_reservation_rejects_foreign_unauthorized_cancelled_legacy_and_late_sources() {
        for mutation in [
            "foreign",
            "unauthorized",
            "cancelled",
            "legacy",
            "native-started",
            "generation",
        ] {
            let mut task = authorized_dispatch_task();
            let mut id = task.pending_action.as_ref().unwrap().0.action_id.clone();
            match mutation {
                "foreign" => id = "other".into(),
                "unauthorized" => task.pending_authorized = false,
                "cancelled" => task.cancelled.store(true, Ordering::Relaxed),
                "legacy" => task.storage_scope = None,
                "native-started" => task.pending_native_dispatch_started = true,
                "generation" => task.pending_action.as_mut().unwrap().1 = 2,
                _ => unreachable!(),
            }
            let mut service = CheckpointService::default();
            assert!(
                service
                    .handle_cancellable(
                        &task,
                        CheckpointRequest::Prepare { storage: private() },
                        None,
                        Some(&id)
                    )
                    .is_err(),
                "{mutation}"
            );
            assert!(service.journals.is_empty());
            assert!(!task.pending_dispatch_reserved);
        }
    }
    #[test]
    fn dispatch_reservation_failure_to_write_never_promotes_live_admission() {
        let mut task = authorized_dispatch_task();
        let storage = normal();
        task.storage_scope = Some(storage.clone());
        let id = task.pending_action.as_ref().unwrap().0.action_id.clone();
        let root = root();
        let mut service = AgentService::default();
        service.operational_checkpoints.root = Some(root.clone());
        service.tasks.insert("checkpoint".into(), task);
        let request = |checkpoint| {
            serde_json::from_value::<RequestEnvelope>(serde_json::json!({"protocol_version":2,"request_id":"reserve","include_task_acknowledgement":true,"type":"agent_checkpoint","payload":{"task_id":"checkpoint","dispatch_action_id":id,"checkpoint":checkpoint}})).unwrap()
        };
        let prepared = request(
            serde_json::json!({"phase":"prepare","storage":{"kind":"normal","profile_id":"profile"}}),
        );
        let (reply, _) = response_for_with_agent(prepared, &mut 0, &mut service);
        let Response::AgentCheckpointResult { result, .. } = reply.response else {
            panic!()
        };
        let commit = commit_from(result);
        // Missing profile directory must veto the commit, never create it.
        let commit = match commit {
            CheckpointRequest::Commit {
                storage: _,
                source_sha256,
                expected_revision,
                texts,
            } => {
                serde_json::json!({"phase":"commit","storage":{"kind":"normal","profile_id":"profile"},"source_sha256":source_sha256,"expected_revision":expected_revision,"texts":texts})
            }
            _ => panic!(),
        };
        let (reply, _) = response_for_with_agent(request(commit), &mut 0, &mut service);
        assert!(matches!(
            reply.response,
            Response::AgentRejected {
                code: "checkpoint_write_rejected",
                ..
            }
        ));
        assert!(!service.tasks["checkpoint"].pending_dispatch_reserved);
        assert!(!root.join("profiles").exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn dispatch_reservation_service_promotes_only_after_commit_and_acknowledges_action() {
        let task = authorized_dispatch_task();
        let id = task.pending_action.as_ref().unwrap().0.action_id.clone();
        let used = task.core.state().step_count;
        let mut service = AgentService::default();
        service.tasks.insert("checkpoint".into(), task);
        let request = |checkpoint| {
            serde_json::from_value::<RequestEnvelope>(serde_json::json!({"protocol_version":2,"request_id":"reserve","include_task_acknowledgement":true,"type":"agent_checkpoint","payload":{"task_id":"checkpoint","dispatch_action_id":id,"checkpoint":checkpoint}})).unwrap()
        };
        let (reply, _) = response_for_with_agent(
            request(
                serde_json::json!({"phase":"prepare","storage":{"kind":"private","profile_id":"profile","partition":"private:session"}}),
            ),
            &mut 0,
            &mut service,
        );
        assert!(!service.tasks["checkpoint"].pending_dispatch_reserved);
        let ack = reply.task_acknowledgement.unwrap();
        assert_eq!(ack.action_id.as_deref(), Some(id.as_str()));
        assert_eq!(ack.action_generation, Some(1));
        let Response::AgentCheckpointResult { result, .. } = reply.response else {
            panic!()
        };
        let CheckpointRequest::Commit {
            storage: _,
            source_sha256,
            expected_revision,
            texts,
        } = commit_from(result)
        else {
            panic!()
        };
        let commit = request(
            serde_json::json!({"phase":"commit","storage":{"kind":"private","profile_id":"profile","partition":"private:session"},"source_sha256":source_sha256,"expected_revision":expected_revision,"texts":texts}),
        );
        let (first, _) = response_for_with_agent(commit.clone(), &mut 0, &mut service);
        assert!(matches!(
            first.response,
            Response::AgentCheckpointResult {
                result: CheckpointReply::Committed { revision: 1, .. },
                ..
            }
        ));
        assert!(service.tasks["checkpoint"].pending_dispatch_reserved);
        let (retry, _) = response_for_with_agent(commit, &mut 0, &mut service);
        assert_eq!(
            serde_json::to_value(first.response).unwrap(),
            serde_json::to_value(retry.response).unwrap()
        );
        assert_eq!(service.tasks["checkpoint"].core.state().step_count, used);
    }

    #[test]
    fn dispatch_reservation_cannot_reinterpret_an_ordinary_preparation() {
        for prepared_as_reservation in [true, false] {
            let task = authorized_dispatch_task();
            let id = task.pending_action.as_ref().unwrap().0.action_id.clone();
            let mut service = CheckpointService::default();
            let purpose = prepared_as_reservation.then_some(id.as_str());
            let prepared = service
                .handle_cancellable(
                    &task,
                    CheckpointRequest::Prepare { storage: private() },
                    None,
                    purpose,
                )
                .unwrap();
            let wrong_purpose = (!prepared_as_reservation).then_some(id.as_str());
            assert!(service
                .handle_cancellable(&task, commit_from(prepared), None, wrong_purpose)
                .is_err());
            assert!(service.journals.is_empty());
        }
    }
    #[test]
    fn dispatch_reservation_cancelled_during_write_is_not_acknowledged_as_active() {
        let task = authorized_dispatch_task();
        let id = task.pending_action.as_ref().unwrap().0.action_id.clone();
        let mut service = CheckpointService::default();
        let prepared = service
            .handle_cancellable(
                &task,
                CheckpointRequest::Prepare { storage: private() },
                None,
                Some(&id),
            )
            .unwrap();
        let flag = Arc::clone(&task.cancelled);
        service.before_write = Some(Box::new(move || flag.store(true, Ordering::Relaxed)));
        assert!(service
            .handle_cancellable(&task, commit_from(prepared), None, Some(&id))
            .is_err());
        let loaded = service.journals[&private()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(
            loaded.checkpoint.state().disposition,
            CheckpointDisposition::Cancelled
        );
        assert!(!task.pending_dispatch_reserved);
    }

    #[test]
    fn automatic_cancel_seals_only_existing_sanitized_checkpoint_and_is_idempotent() {
        let task = task();
        let mut service = AgentService::default();
        let request = prepare(&mut service.operational_checkpoints, &task, private());
        service
            .operational_checkpoints
            .handle(&task, request)
            .unwrap();
        let previous = service.operational_checkpoints.journals[&private()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let mut task = task;
        task.objective = "NEW_RAW_SECRET_NEVER_PROJECTED_ON_CANCEL".into();
        service.tasks.insert("checkpoint".into(), task);
        assert!(matches!(
            service.cancel("checkpoint".into(), None),
            Response::AgentActionResultAccepted { .. }
        ));
        let loaded = service.operational_checkpoints.journals[&private()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(loaded.revision, previous.revision + 1);
        assert_eq!(
            loaded.checkpoint.state().disposition,
            CheckpointDisposition::Cancelled
        );
        let text = serde_json::to_string(&loaded.checkpoint).unwrap();
        assert!(!text.contains("NEW_RAW_SECRET"));
        assert!(!text.contains("test-secret"));
        service.cancel("checkpoint".into(), None);
        assert_eq!(
            service.operational_checkpoints.journals[&private()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            loaded.revision
        );
    }
    #[test]
    fn automatic_cancel_without_existing_journal_opens_no_storage() {
        let mut service = AgentService::default();
        service.tasks.insert("checkpoint".into(), task());
        assert!(matches!(
            service.cancel("checkpoint".into(), None),
            Response::AgentActionResultAccepted { .. }
        ));
        assert!(service.operational_checkpoints.journals.is_empty());
    }

    #[test]
    fn emergency_suspension_keeps_current_counters_and_safe_goal_without_new_private_text() {
        let mut task = authorized_dispatch_task();
        let mut service = CheckpointService::default();
        let request = prepare(&mut service, &task, private());
        service.handle(&task, request).unwrap();
        let previous = service.journals[&private()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let objective = previous.checkpoint.state().objective.clone();
        task.planning_calls_used += 1;
        task.instruction = "NEW_EMERGENCY_PRIVATE_VALUE".into();
        task.core.suspend_for_operational_recovery().unwrap();
        task.pending_authorized = false;
        service.suspend_existing(&task).unwrap();
        let loaded = service.journals[&private()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(
            loaded.checkpoint.state().disposition,
            CheckpointDisposition::Suspended
        );
        assert_eq!(
            loaded.checkpoint.state().budget.planning_used,
            task.planning_calls_used
        );
        assert_eq!(loaded.checkpoint.state().objective, objective);
        assert!(loaded.checkpoint.state().strategy.needs_user_input);
        assert!(!serde_json::to_string(&loaded.checkpoint)
            .unwrap()
            .contains("NEW_EMERGENCY_PRIVATE_VALUE"));
        assert!(task.core.extend_action_budget(1).is_err());
        assert!(task.pending_action.is_some());
        assert!(!task.pending_authorized);
    }
    #[test]
    fn operational_failure_pause_retains_live_task_without_ordinary_resume_or_budget_reset() {
        let task = authorized_dispatch_task();
        let used = task.core.state().step_count;
        let mut service = AgentService::default();
        service.tasks.insert("checkpoint".into(), task);
        assert!(matches!(
            service.pause("checkpoint".into(), "Unconfirmed storage".into(), true),
            Response::AgentSuspended { .. }
        ));
        assert_eq!(service.tasks["checkpoint"].core.state().step_count, used);
        assert!(!service.tasks["checkpoint"].pending_authorized);
        assert!(matches!(
            service.resume_task("checkpoint".into(), "profile".into(), "tab".into(), 4),
            Response::AgentRejected { .. }
        ));
        assert!(!service.tasks["checkpoint"]
            .cancelled
            .load(Ordering::Relaxed));
        assert!(service.operational_checkpoints.journals.is_empty());
    }

    #[test]
    fn planning_reservation_persists_before_inference_without_new_text_and_survives_restart() {
        for storage in [normal(), private()] {
            let root = root();
            std::fs::create_dir_all(root.join("profiles/profile")).unwrap();
            let mut broker = CheckpointService {
                root: Some(root.clone()),
                ..Default::default()
            };
            let mut task = task();
            let request = prepare(&mut broker, &task, storage.clone());
            broker.handle(&task, request).unwrap();
            let before = broker.journals[&storage]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            task.instruction = "RAW_UNMINIMIZED_INSTRUCTION_AFTER_CAPTURE".into();
            for usage in 1..=3 {
                reserve_durable_planning_call(&mut task, &mut broker).unwrap();
                let loaded = broker.journals[&storage]
                    .load("checkpoint")
                    .unwrap()
                    .unwrap();
                assert_eq!(loaded.revision, before.revision + usage as u64);
                assert_eq!(loaded.checkpoint.state().budget.planning_used, usage);
                assert_eq!(
                    loaded.checkpoint.state().disposition,
                    CheckpointDisposition::Suspended
                );
                assert_eq!(
                    loaded.checkpoint.state().objective,
                    before.checkpoint.state().objective
                );
                assert!(!serde_json::to_string(&loaded.checkpoint)
                    .unwrap()
                    .contains("RAW_UNMINIMIZED"));
                assert_eq!(task.core.state().status, "Planning");
            }
            drop(broker);
            if matches!(storage, StorageScope::Normal { .. }) {
                let journal = NativeJournal::open_normal(
                    &root.join("profiles/profile/agent-operational.sqlite3"),
                    "profile",
                )
                .unwrap();
                assert_eq!(
                    journal
                        .load("checkpoint")
                        .unwrap()
                        .unwrap()
                        .checkpoint
                        .state()
                        .budget
                        .planning_used,
                    3
                );
            } else {
                assert_eq!(
                    std::fs::read_dir(root.join("profiles/profile"))
                        .unwrap()
                        .count(),
                    0
                );
            }
            std::fs::remove_dir_all(root).unwrap();
        }
    }

    #[test]
    fn planning_reservation_missing_enrolled_journal_suspends_and_never_refunds() {
        let mut task = task();
        let mut broker = CheckpointService::default();
        let request = prepare(&mut broker, &task, private());
        broker.handle(&task, request).unwrap();
        broker.journals.clear();
        assert!(matches!(
            reserve_durable_planning_call(&mut task, &mut broker),
            Err(Response::AgentRejected {
                code: "operational_checkpoint_failed",
                ..
            })
        ));
        assert_eq!(task.planning_calls_used, 1);
        assert_eq!(task.core.state().status, "Suspended");
        assert!(task.core.extend_action_budget(1).is_err());
    }

    #[test]
    fn planning_reservation_does_not_enable_durability_before_minimized_commit() {
        let mut task = task();
        let mut broker = CheckpointService::default();
        broker
            .bind_task_storage("checkpoint", "profile", &private())
            .unwrap();
        reserve_durable_planning_call(&mut task, &mut broker).unwrap();
        assert!(broker.journals.is_empty());
        assert_eq!(task.planning_calls_used, 1);
        let request = prepare(&mut broker, &task, private());
        broker.handle(&task, request).unwrap();
        assert!(broker.planning_durable_tasks.contains("checkpoint"));
        broker.release_task_binding("checkpoint");
        assert!(!broker.planning_durable_tasks.contains("checkpoint"));
    }

    #[test]
    fn planning_reservation_exhaustion_changes_no_durable_counter() {
        let mut task = task();
        task.planning_calls_used = task.planning_calls_limit;
        let mut broker = CheckpointService::default();
        let request = prepare(&mut broker, &task, private());
        broker.handle(&task, request).unwrap();
        let before = broker.journals[&private()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert!(matches!(
            reserve_durable_planning_call(&mut task, &mut broker),
            Err(Response::AgentSuspended { .. })
        ));
        let after = broker.journals[&private()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.checkpoint, after.checkpoint);
    }

    #[test]
    fn planning_progress_charges_route_before_transport_and_persists_failure_without_new_call() {
        let mut task = task();
        let mut broker = CheckpointService::default();
        let request = prepare(&mut broker, &task, private());
        broker.handle(&task, request).unwrap();
        reserve_durable_planning_attempt(&mut task, &mut broker, false).unwrap();
        let charged = broker.journals[&private()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(
            charged.checkpoint.state().counters.inference.local_attempts,
            1
        );
        let mut external = false;
        let mut repairs = 0;
        record_durable_planning_failure(
            &mut task,
            RecoveryFailure::ModelError,
            true,
            &mut external,
            &mut repairs,
            &mut broker,
        )
        .unwrap();
        let failed = broker.journals[&private()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(failed.revision, charged.revision + 1);
        assert_eq!(failed.checkpoint.state().budget.planning_used, 1);
        assert_eq!(
            failed.checkpoint.state().counters.inference.local_failures,
            1
        );
        assert_eq!(failed.checkpoint.state().counters.round_local_failures, 1);
        assert_eq!(failed.checkpoint.state().counters.signal_sequence, 1);
        assert!(external);
        reserve_durable_planning_attempt(&mut task, &mut broker, true).unwrap();
        let second = broker.journals[&private()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(second.checkpoint.state().budget.planning_used, 2);
        assert_eq!(
            second
                .checkpoint
                .state()
                .counters
                .inference
                .external_attempts,
            1
        );
        record_durable_planning_failure(
            &mut task,
            RecoveryFailure::MalformedDecision,
            true,
            &mut external,
            &mut repairs,
            &mut broker,
        )
        .unwrap();
        let malformed = broker.journals[&private()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(
            malformed
                .checkpoint
                .state()
                .counters
                .inference
                .invalid_outputs,
            1
        );
        assert_eq!(
            malformed
                .checkpoint
                .state()
                .counters
                .total_proposal_rejections,
            1
        );
        assert_eq!(malformed.checkpoint.state().counters.signal_sequence, 2);
        assert_eq!(malformed.checkpoint.state().budget.planning_used, 2);
        let value = serde_json::to_value(&malformed.checkpoint).unwrap();
        assert_eq!(value["history"]["signals"].as_array().unwrap().len(), 2);
        assert_eq!(value["history"]["signals"][0]["kind"], "ModelError");
        assert_eq!(value["history"]["signals"][1]["kind"], "MalformedDecision");
    }

    #[test]
    fn planning_failure_write_error_suspends_without_resetting_diagnostic_counters() {
        let mut task = task();
        let mut broker = CheckpointService::default();
        let request = prepare(&mut broker, &task, private());
        broker.handle(&task, request).unwrap();
        reserve_durable_planning_attempt(&mut task, &mut broker, false).unwrap();
        broker.journals.clear();
        let mut external = false;
        let mut repairs = 0;
        assert!(matches!(
            record_durable_planning_failure(
                &mut task,
                RecoveryFailure::ModelError,
                true,
                &mut external,
                &mut repairs,
                &mut broker
            ),
            Err(Response::AgentRejected {
                code: "operational_checkpoint_failed",
                ..
            })
        ));
        assert_eq!(task.core.state().status, "Suspended");
        assert_eq!(task.inference_failures.local_attempts, 1);
        assert_eq!(task.inference_failures.local_failures, 1);
        assert_eq!(task.planning_calls_used, 1);
        assert_eq!(task.recovery_signal_sequence, 1);
    }

    #[test]
    fn exhausted_planning_progress_never_charges_route_or_writes_new_diagnostic() {
        let mut task = task();
        task.planning_calls_used = task.planning_calls_limit;
        let mut broker = CheckpointService::default();
        let request = prepare(&mut broker, &task, private());
        broker.handle(&task, request).unwrap();
        let before = broker.journals[&private()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert!(matches!(
            reserve_durable_planning_attempt(&mut task, &mut broker, true),
            Err(Response::AgentSuspended { .. })
        ));
        assert_eq!(task.inference_failures.external_attempts, 0);
        assert_eq!(
            broker.journals[&private()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            before.revision
        );
    }

    #[test]
    fn recovery_catalog_reports_only_minimized_normal_records_and_current_ownership() {
        let root = root();
        std::fs::create_dir_all(root.join("profiles/profile")).unwrap();
        let mut broker = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let mut task = task();
        task.storage_scope = Some(normal());
        let request = prepare(&mut broker, &task, normal());
        broker.handle(&task, request).unwrap();
        let mut live = HashMap::new();
        let catalog = broker.recovery_catalog("profile", &live).unwrap();
        assert_eq!(catalog.entries.len(), 1);
        assert!(!catalog.entries[0].active_owner);
        assert!(catalog.entries[0].needs_user_input);
        let payload = serde_json::to_string(&catalog).unwrap();
        assert!(!payload.contains("test-secret"));
        assert!(!payload.contains("private-input"));
        live.insert("checkpoint".into(), task);
        assert!(broker.recovery_catalog("profile", &live).unwrap().entries[0].active_owner);
        assert_eq!(live.len(), 1);
        drop(broker);
        let broker = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        assert_eq!(
            broker
                .recovery_catalog("profile", &HashMap::new())
                .unwrap()
                .entries[0]
                .record_sha256,
            catalog.entries[0].record_sha256
        );
        drop(broker);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn transient_planner_retry_keeps_one_durable_planning_reservation_after_restart() {
        const PROPOSAL: &str = r#"{"action_type":"scroll","target_id":null,"x":null,"y":null,"value":"400","thought":"Reveal the next public details","effect_dependency":"independent"}"#;
        let root = root();
        std::fs::create_dir_all(root.join("profiles/profile")).unwrap();
        let storage = normal();
        let captured = std::sync::Arc::new(std::sync::Mutex::new(Vec::new()));
        let (endpoint, server) = crate::tests::spawn_action_planner_sequence_recording(
            vec!["__HTTP_503__", PROPOSAL],
            Some(std::sync::Arc::clone(&captured)),
        );
        let mut service = crate::AgentService {
            operational_checkpoints: CheckpointService {
                root: Some(root.clone()),
                ..Default::default()
            },
            ..crate::AgentService::default()
        };
        assert!(matches!(
            service.start_task_with_limits(
                "durable-transient-retry".into(),
                "Inspect current details".into(),
                false,
                "profile".into(),
                "tab".into(),
                Some("direct_local_action".into()),
                Some(20),
                vec![],
                crate::EffectVerificationLimits::default(),
                Some(storage.clone()),
            ),
            crate::Response::AgentStarted { .. }
        ));
        assert!(matches!(
            service.observe(
                "durable-transient-retry".into(),
                "profile".into(),
                "tab".into(),
                3,
                "https://example.test".into(),
                "Details".into(),
                "Public details".into(),
                vec![],
                vec![],
            ),
            crate::Response::AgentObserved { .. }
        ));

        let initial_commit = prepare(
            &mut service.operational_checkpoints,
            &service.tasks["durable-transient-retry"],
            storage,
        );
        assert!(matches!(
            service
                .operational_checkpoints
                .handle(&service.tasks["durable-transient-retry"], initial_commit),
            Ok(CheckpointReply::Committed { .. })
        ));

        let planned = service.next_action_with_planner(
            "durable-transient-retry".into(),
            Some(crate::ActionPlannerConfig {
                provider: "ollama".into(),
                endpoint: Some(endpoint),
                model: "synthetic".into(),
                recovery_model: None,
            }),
        );
        server.join().unwrap();
        assert!(
            matches!(planned, crate::Response::AgentAction { .. }),
            "{planned:?}"
        );

        let requests = captured.lock().unwrap();
        assert_eq!(
            requests.len(),
            2,
            "one transient transport failure gets one retry"
        );
        assert_eq!(
            requests[0], requests[1],
            "retry keeps the same request payload"
        );
        drop(requests);
        assert_eq!(
            service.tasks["durable-transient-retry"].planning_calls_used,
            1
        );
        let planning_limit = service.tasks["durable-transient-retry"].planning_calls_limit;
        let active_catalog = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap();
        assert_eq!(active_catalog.entries.len(), 1);
        assert_eq!(active_catalog.entries[0].budget.planning_used, 1);

        drop(service);
        let reopened = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let mut recovered_service = crate::AgentService {
            operational_checkpoints: reopened,
            ..crate::AgentService::default()
        };
        let recovered = recovered_service
            .operational_checkpoints
            .recovery_catalog("profile", &recovered_service.tasks)
            .unwrap();
        assert_eq!(recovered.entries.len(), 1);
        assert_eq!(recovered.entries[0].budget.planning_used, 1);
        assert_eq!(recovered.entries[0].budget.planning_limit, planning_limit);
        let entry = &recovered.entries[0];
        let request = operational_recovery_admission::AdmissionRequest {
            attempt_id: None,
            reentry: None,
            profile_id: "profile".into(),
            objective_revision: entry.objective_revision,
            revision: entry.revision,
            record_sha256: entry.record_sha256.clone(),
            target: oyvyo_core::terminal_task_continuation::TerminalContinuationTarget {
                profile_id: "profile".into(),
                tab_id: "recovered-tab".into(),
                window_id: "recovered-window".into(),
            },
            cloud_enabled: false,
            decision: operational_recovery_admission::AdmissionDecision::Recover,
            expected_budget: entry.budget.clone(),
            expected_stage: entry.stage,
            expected_missing_input: entry.needs_user_input,
        };
        let receipt = recovered_service
            .admit_operational_recovery("durable-transient-retry", request, None)
            .unwrap();
        assert_eq!(receipt.budget.planning_used, 1);
        assert_eq!(
            recovered_service.tasks["durable-transient-retry"].planning_calls_used,
            1
        );
        assert_eq!(
            recovered_service.tasks["durable-transient-retry"]
                .core
                .state()
                .status,
            "Suspended"
        );
        assert_eq!(
            recovered.entries[0].disposition,
            oyvyo_core::operational_checkpoint::CheckpointDisposition::Suspended
        );
        drop(recovered_service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_catalog_has_no_private_records_or_side_effects_for_an_empty_profile() {
        let root = root();
        let directory = root.join("profiles/profile");
        std::fs::create_dir_all(&directory).unwrap();
        let mut broker = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let task = task();
        let request = prepare(&mut broker, &task, private());
        broker.handle(&task, request).unwrap();
        assert!(broker
            .recovery_catalog("profile", &HashMap::new())
            .unwrap()
            .entries
            .is_empty());
        assert!(!directory.join("agent-operational.sqlite3").exists());
        assert_eq!(broker.journals.len(), 1);
        assert!(broker
            .recovery_catalog("../profile", &HashMap::new())
            .is_err());
        std::fs::remove_dir_all(&directory).unwrap();
        assert!(broker.recovery_catalog("profile", &HashMap::new()).is_err());
        assert!(!directory.exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_catalog_excludes_terminal_records_but_never_hides_corruption_as_empty() {
        let root = root();
        std::fs::create_dir_all(root.join("profiles/profile")).unwrap();
        let mut broker = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let mut task = task();
        task.storage_scope = Some(normal());
        let request = prepare(&mut broker, &task, normal());
        broker.handle(&task, request).unwrap();
        broker.cancel_existing("checkpoint").unwrap();
        assert!(broker
            .recovery_catalog("profile", &HashMap::new())
            .unwrap()
            .entries
            .is_empty());
        let connection =
            rusqlite::Connection::open(root.join("profiles/profile/agent-operational.sqlite3"))
                .unwrap();
        connection
            .execute(
                "UPDATE checkpoints SET checksum='corrupt',previous_checksum='corrupt'",
                [],
            )
            .unwrap();
        assert!(broker.recovery_catalog("profile", &HashMap::new()).is_err());
        drop(connection);
        drop(broker);
        std::fs::remove_dir_all(root).unwrap();
    }

    fn recovery_admission_fixture() -> (
        PathBuf,
        AgentService,
        operational_recovery_admission::AdmissionRequest,
    ) {
        let root = root();
        std::fs::create_dir_all(root.join("profiles/profile")).unwrap();
        let mut service = AgentService::default();
        service.operational_checkpoints = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let mut task = task();
        task.storage_scope = Some(normal());
        task.planning_calls_used = 3;
        task.inference_failures.local_attempts = 3;
        let request = prepare(&mut service.operational_checkpoints, &task, normal());
        service
            .operational_checkpoints
            .handle(&task, request)
            .unwrap();
        // Admission begins in a fresh process, with no live writer bindings.
        service.operational_checkpoints = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let entry = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        let request = operational_recovery_admission::AdmissionRequest {
            attempt_id: None,
            reentry: None,
            profile_id: "profile".into(),
            objective_revision: entry.objective_revision,
            revision: entry.revision,
            record_sha256: entry.record_sha256,
            target: oyvyo_core::terminal_task_continuation::TerminalContinuationTarget {
                profile_id: "profile".into(),
                tab_id: "fresh-tab".into(),
                window_id: "fresh-window".into(),
            },
            cloud_enabled: false,
            decision: operational_recovery_admission::AdmissionDecision::Recover,
            expected_budget: entry.budget,
            expected_stage: entry.stage,
            expected_missing_input: entry.needs_user_input,
        };
        (root, service, request)
    }

    #[test]
    fn recovery_input_catalog_is_read_only_exact_source_and_owner_scoped() {
        let (root, mut service, request) = recovery_admission_fixture();
        let selection = operational_recovery_inputs::InputSelection {
            profile_id: request.profile_id.clone(),
            task_id: "checkpoint".into(),
            objective_revision: request.objective_revision,
            revision: request.revision,
            record_sha256: request.record_sha256.clone(),
        };
        let file = root.join("profiles/profile/agent-operational.sqlite3");
        let before = std::fs::read(&file).unwrap();
        let envelope:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"input-fields","type":"operational_recovery_inputs","payload":{"selection":selection}})).unwrap();
        validate_request(&envelope).unwrap();
        let (reply, _) = response_for_with_agent(envelope, &mut 0, &mut service);
        let Response::OperationalRecoveryInputs { inputs } = reply.response else {
            panic!("expected read-only input fields")
        };
        assert_eq!(inputs.selection, selection);
        assert_eq!(
            inputs.availability,
            operational_recovery_inputs::InputAvailability::Available
        );
        assert_eq!(inputs.fields.len(), 2);
        assert!(inputs.fields.iter().all(|f| f.needs_user_input));
        assert_eq!(before, std::fs::read(&file).unwrap());
        assert!(service.tasks.is_empty());
        assert!(service.operational_checkpoints.journals.is_empty());
        assert!(service.operational_checkpoints.bindings.is_empty());
        for field in ["revision", "hash", "objective", "profile", "task"] {
            let mut stale = selection.clone();
            match field {
                "revision" => stale.revision += 1,
                "hash" => stale.record_sha256 = "b".repeat(64),
                "objective" => stale.objective_revision += 1,
                "profile" => stale.profile_id = "other".into(),
                _ => stale.task_id = "other".into(),
            };
            assert!(service
                .operational_checkpoints
                .recovery_inputs(stale, &service.tasks)
                .is_err());
            assert_eq!(before, std::fs::read(&file).unwrap());
        }
        let receipt = service
            .admit_operational_recovery("checkpoint", request, None)
            .unwrap();
        let mut owned = selection;
        owned.revision = receipt.claimed_revision;
        owned.record_sha256 = receipt.claimed_sha256;
        assert!(service
            .operational_checkpoints
            .recovery_inputs(owned, &service.tasks)
            .is_err());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn input_selection_rejects_invalid_closed_protocol_shapes() {
        for mode in ["path", "task", "revision", "hash", "extra"] {
            let mut value = serde_json::json!({"protocol_version":2,"request_id":"input-fields","type":"operational_recovery_inputs","payload":{"selection":{"profile_id":"profile","task_id":"task","objective_revision":1,"revision":1,"record_sha256":"a".repeat(64)}}});
            let selection = &mut value["payload"]["selection"];
            match mode {
                "path" => selection["profile_id"] = "../private".into(),
                "task" => selection["task_id"] = "".into(),
                "revision" => selection["revision"] = 0.into(),
                "hash" => selection["record_sha256"] = "a".repeat(63).into(),
                _ => selection["resume"] = true.into(),
            };
            match serde_json::from_value::<RequestEnvelope>(value) {
                Ok(request) => assert!(validate_request(&request).is_err()),
                Err(_) => {}
            }
        }
    }

    #[test]
    fn recovery_input_restores_volatile_references_without_changing_durable_claim_or_budgets() {
        let (root, mut service, mut request) = recovery_admission_fixture();
        let original = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0)
            .objective;
        let restored = original.replace(
            "[redacted]",
            &format!("[private-input:v1:{}]", "a".repeat(32)),
        );
        assert_ne!(original, restored);
        request.reentry = Some(operational_recovery_admission::ReentryReferences {
            fields: None,
            objective: restored.clone(),
        });
        let envelope:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"reenter-input","include_task_acknowledgement":true,"type":"agent_recovery_admit","payload":{"task_id":"checkpoint","admission":request}})).unwrap();
        validate_request(&envelope).unwrap();
        let (reply, _) = response_for_with_agent(envelope, &mut 0, &mut service);
        let Response::AgentRecoveryAdmitted { receipt, .. } = reply.response else {
            panic!("expected input admission")
        };
        assert_eq!(
            reply.task_acknowledgement.unwrap().objective_revision,
            request.objective_revision
        );
        assert!(!receipt.needs_user_input);
        assert_eq!(receipt.budget, request.expected_budget);
        let task = &service.tasks["checkpoint"];
        assert_eq!(task.objective, restored);
        assert_eq!(task.objective_revision, request.objective_revision);
        assert!(
            task.user_assisted
                && !task.pending_authorized
                && task.pending_action.is_none()
                && task.observation.is_none()
        );
        assert_eq!(task.core.state().status, "Suspended");
        let row = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let encoded = serde_json::to_string(&row.checkpoint).unwrap();
        assert!(!encoded.contains("[private-input:"));
        assert_eq!(row.checkpoint.state().objective.text, original);
        let retry = service
            .admit_operational_recovery("checkpoint", request.clone(), None)
            .unwrap();
        assert_eq!(retry.claimed_revision, receipt.claimed_revision);
        service
            .abandon_operational_recovery("checkpoint", &request, None)
            .unwrap();
        assert!(!service.tasks.contains_key("checkpoint"));
        drop(service);
        let fresh = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let offered = fresh
            .recovery_catalog("profile", &HashMap::new())
            .unwrap()
            .entries
            .remove(0);
        assert!(offered.needs_user_input && !offered.active_owner);
        assert_eq!(offered.budget, request.expected_budget);
        drop(fresh);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_objective_input_does_not_discard_a_different_missing_strategy() {
        let (root, mut service, mut request) = recovery_admission_fixture();
        let file = root.join("profiles/profile/agent-operational.sqlite3");
        let mut journal = NativeJournal::open_normal_existing(&file, "profile").unwrap();
        let loaded = journal.load("checkpoint").unwrap().unwrap();
        let mut value = serde_json::to_value(&loaded.checkpoint).unwrap();
        value
            .as_object_mut()
            .unwrap()
            .remove("objective_input_coverage");
        value.as_object_mut().unwrap().remove("input_requirements");
        value["state"]["strategy"] = serde_json::json!({"text":"Preserve another required [redacted] value","needs_user_input":true});
        let record: NativeCheckpoint = serde_json::from_value(value).unwrap();
        journal.save(&record, loaded.revision).unwrap();
        drop(journal);
        let before = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        request.revision = before.revision;
        request.record_sha256 = before.record_sha256.clone();
        request.reentry = Some(operational_recovery_admission::ReentryReferences {
            fields: None,
            objective: before.objective.replace(
                "[redacted]",
                &format!("[private-input:v1:{}]", "a".repeat(32)),
            ),
        });
        assert!(service
            .admit_operational_recovery("checkpoint", request, None)
            .is_err());
        assert!(service.tasks.is_empty());
        let after = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.record_sha256, after.record_sha256);
        assert_eq!(before.budget, after.budget);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_objective_input_preserves_public_strategy_constraints() {
        let (root, mut service, mut request) = recovery_admission_fixture();
        let file = root.join("profiles/profile/agent-operational.sqlite3");
        let mut journal = NativeJournal::open_normal_existing(&file, "profile").unwrap();
        let loaded = journal.load("checkpoint").unwrap().unwrap();
        let mut value = serde_json::to_value(&loaded.checkpoint).unwrap();
        let strategy = "Only inspect public receipts; never submit";
        value
            .as_object_mut()
            .unwrap()
            .remove("objective_input_coverage");
        value.as_object_mut().unwrap().remove("input_requirements");
        value["state"]["strategy"] = serde_json::json!({"text":strategy,"needs_user_input":false});
        let record: NativeCheckpoint = serde_json::from_value(value).unwrap();
        journal.save(&record, loaded.revision).unwrap();
        drop(journal);
        let entry = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        request.revision = entry.revision;
        request.record_sha256 = entry.record_sha256;
        request.reentry = Some(operational_recovery_admission::ReentryReferences {
            fields: None,
            objective: entry.objective.replace(
                "[redacted]",
                &format!("[private-input:v1:{}]", "a".repeat(32)),
            ),
        });
        let receipt = service
            .admit_operational_recovery("checkpoint", request.clone(), None)
            .unwrap();
        assert!(!receipt.needs_user_input);
        assert_eq!(service.tasks["checkpoint"].instruction, strategy);
        assert_eq!(service.tasks["checkpoint"].core.state().status, "Suspended");
        assert_eq!(receipt.budget, request.expected_budget);
        service
            .abandon_operational_recovery("checkpoint", &request, None)
            .unwrap();
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_objective_input_cannot_excuse_removed_next_requirement() {
        for field in ["missing_delivery", "next_step"] {
            let (root, mut service, mut request) = recovery_admission_fixture();
            let file = root.join("profiles/profile/agent-operational.sqlite3");
            let mut journal = NativeJournal::open_normal_existing(&file, "profile").unwrap();
            let loaded = journal.load("checkpoint").unwrap().unwrap();
            let mut value = serde_json::to_value(&loaded.checkpoint).unwrap();
            value
                .as_object_mut()
                .unwrap()
                .remove("objective_input_coverage");
            value.as_object_mut().unwrap().remove("input_requirements");
            value["history"]["observation_generation"] = 1.into();
            value["history"]["observation_fingerprint"] = "a".repeat(64).into();
            value["history"]["goal"] = serde_json::json!({"objective_revision":request.objective_revision,"generation":1,"observation_fingerprint":"a".repeat(64),"status":"pending", "next_requirement":{"kind":"action","missing_delivery":"Public receipt","next_step":"Read receipt"}});
            value["history"]["goal"]["next_requirement"][field] = "Need [redacted]".into();
            let record: NativeCheckpoint = serde_json::from_value(value).unwrap();
            journal.save(&record, loaded.revision).unwrap();
            drop(journal);
            let before = service
                .operational_checkpoints
                .recovery_catalog("profile", &service.tasks)
                .unwrap()
                .entries
                .remove(0);
            request.revision = before.revision;
            request.record_sha256 = before.record_sha256.clone();
            request.reentry = Some(operational_recovery_admission::ReentryReferences {
                fields: None,
                objective: before.objective.replace(
                    "[redacted]",
                    &format!("[private-input:v1:{}]", "a".repeat(32)),
                ),
            });
            assert!(
                service
                    .admit_operational_recovery("checkpoint", request, None)
                    .is_err(),
                "{field}"
            );
            assert!(service.tasks.is_empty());
            let after = service
                .operational_checkpoints
                .recovery_catalog("profile", &service.tasks)
                .unwrap()
                .entries
                .remove(0);
            assert_eq!(before.revision, after.revision);
            assert_eq!(before.record_sha256, after.record_sha256);
            assert_eq!(before.budget, after.budget);
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }

    #[test]
    fn recovery_input_rejects_changed_objective_before_journal_claim() {
        let (root, mut service, mut request) = recovery_admission_fixture();
        let before = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        request.reentry = Some(operational_recovery_admission::ReentryReferences {
            fields: None,
            objective: "Buy something else".into(),
        });
        assert!(service
            .admit_operational_recovery("checkpoint", request, None)
            .is_err());
        assert!(service.tasks.is_empty());
        let after = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.record_sha256, after.record_sha256);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_admission_claims_once_and_installs_suspended_without_authority_or_budget_reset() {
        let (root, mut service, request) = recovery_admission_fixture();
        let receipt = service
            .admit_operational_recovery("checkpoint", request.clone(), None)
            .unwrap();
        assert_eq!(receipt.claimed_revision, request.revision + 1);
        assert_eq!(receipt.budget, request.expected_budget);
        assert!(receipt.needs_user_input);
        let task = &service.tasks["checkpoint"];
        assert_eq!(task.core.state().status, "Suspended");
        assert_eq!(task.tab_id, "fresh-tab");
        assert_eq!(task.planning_calls_used, 3);
        assert!(
            task.pending_action.is_none()
                && task.pending_effect_expectation.is_none()
                && !task.pending_authorized
                && task.permission_rules.is_empty()
        );
        assert!(
            task.observation.is_none()
                && task.core.current_nodes().is_empty()
                && task.core.state().last_action.is_none()
        );
        assert!(service
            .task_cancellations
            .lock()
            .unwrap()
            .contains_key("checkpoint"));
        assert!(service
            .operational_checkpoints
            .planning_durable_tasks
            .contains("checkpoint"));
        let retry = service
            .admit_operational_recovery("checkpoint", request.clone(), None)
            .unwrap();
        assert_eq!(retry.claimed_revision, receipt.claimed_revision);
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            receipt.claimed_revision
        );
        assert!(matches!(
            service.start_task(
                "competitor".into(),
                "Inspect".into(),
                false,
                "profile".into(),
                "fresh-tab".into(),
                Some("direct_local_action".into()),
                Some(4),
                vec![]
            ),
            Response::AgentRejected {
                code: "tab_busy",
                ..
            }
        ));
        let envelope:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"observe-recovered","type":"agent_observe","payload":{"task_id":"checkpoint","profile_id":"profile","tab_id":"fresh-tab","generation":1,"url":"https://example.test/","title":"Public","page_text":"Public","fields":[],"nodes":[]}})).unwrap();
        let (reply, _) = response_for_with_agent(envelope, &mut 0, &mut service);
        assert!(matches!(
            reply.response,
            Response::AgentRejected {
                code: "operational_recovery_reconciliation_required",
                ..
            }
        ));
        assert!(service.tasks["checkpoint"].observation.is_none());
        assert!(matches!(
            service.cancel("checkpoint".into(), None),
            Response::AgentActionResultAccepted { .. }
        ));
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .checkpoint
                .state()
                .disposition,
            CheckpointDisposition::Cancelled
        );
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_admission_rejects_stale_tokens_wrong_budget_and_owned_destination_before_claim() {
        let (root, mut service, request) = recovery_admission_fixture();
        for variant in 0..4 {
            let mut bad = request.clone();
            match variant {
                0 => bad.record_sha256 = "0".repeat(64),
                1 => bad.expected_budget.planning_used = 0,
                2 => bad.target.profile_id = "other".into(),
                _ => bad.objective_revision += 1,
            };
            assert!(service
                .admit_operational_recovery("checkpoint", bad, None)
                .is_err());
            assert!(service.tasks.is_empty());
            assert!(service.task_cancellations.lock().unwrap().is_empty());
        }
        assert!(matches!(
            service.start_task(
                "owner".into(),
                "Inspect".into(),
                false,
                "profile".into(),
                "fresh-tab".into(),
                Some("direct_local_action".into()),
                Some(4),
                vec![]
            ),
            Response::AgentStarted { .. }
        ));
        assert!(service
            .admit_operational_recovery("checkpoint", request.clone(), None)
            .is_err());
        assert!(!service.tasks.contains_key("checkpoint"));
        assert!(service.operational_checkpoints.journals.is_empty());
        assert_eq!(
            NativeJournal::read_normal_existing(
                &root.join("profiles/profile/agent-operational.sqlite3"),
                "profile"
            )
            .unwrap()
            .load("checkpoint")
            .unwrap()
            .unwrap()
            .revision,
            request.revision
        );
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_admission_cancellation_release_intent_and_cas_failure_install_no_owner() {
        let (root, mut service, request) = recovery_admission_fixture();
        let flag = AtomicBool::new(true);
        assert!(service
            .admit_operational_recovery("checkpoint", request.clone(), Some(&flag))
            .is_err());
        assert!(service.tasks.is_empty());
        let file = root.join("profiles/profile/agent-operational.sqlite3");
        service.operational_checkpoints.before_write = Some(Box::new(move || {
            let db = rusqlite::Connection::open(file).unwrap();
            db.execute("UPDATE checkpoints SET revision=revision+1", [])
                .unwrap();
        }));
        assert!(service
            .admit_operational_recovery("checkpoint", request, None)
            .is_err());
        assert!(service.tasks.is_empty());
        assert!(service.task_cancellations.lock().unwrap().is_empty());
        assert!(service.operational_checkpoints.bindings.is_empty());
        let (other_root, mut other, fresh) = recovery_admission_fixture(); // Independent reader intent before a valid claim.
        other
            .scope_cancellations
            .lock()
            .unwrap()
            .request_release(&normal())
            .unwrap();
        assert!(other
            .admit_operational_recovery("checkpoint", fresh, None)
            .is_err());
        assert!(other.tasks.is_empty());
        drop(other);
        std::fs::remove_dir_all(other_root).unwrap();
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_admission_protocol_requires_ack_and_queued_cancellation_prevents_installation() {
        let (root, mut service, request) = recovery_admission_fixture();
        let mut value = serde_json::json!({"protocol_version":2,"request_id":"admit-cancelled","type":"agent_recovery_admit","payload":{"task_id":"checkpoint","admission":request}});
        let envelope: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
        assert!(validate_request(&envelope).is_err());
        value["include_task_acknowledgement"] = true.into();
        let envelope: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
        assert!(validate_request(&envelope).is_ok());
        track_request_cancellation(
            &envelope,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        let cancel:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"cancel-admit","type":"cancel","payload":{"target_request_id":"admit-cancelled"}})).unwrap();
        track_request_cancellation(
            &cancel,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        let (reply, _) = response_for_with_agent(envelope, &mut 0, &mut service);
        assert!(matches!(reply.response, Response::AgentRejected { .. }));
        assert!(reply.events.is_empty());
        assert!(service.tasks.is_empty());
        value["request_id"] = "admit-positive".into();
        let envelope: RequestEnvelope = serde_json::from_value(value).unwrap();
        track_request_cancellation(
            &envelope,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        let (reply, _) = response_for_with_agent(envelope, &mut 0, &mut service);
        assert!(matches!(
            reply.response,
            Response::AgentRecoveryAdmitted { .. }
        ));
        let ack = reply.task_acknowledgement.unwrap();
        assert_eq!(ack.operation, protocol::AgentOperation::AgentRecoveryAdmit);
        assert_eq!(ack.tab_id, "fresh-tab");
        assert_eq!(ack.observation_generation, 0);
        assert!(ack.action_id.is_none());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    fn recovery_observation_fixture() -> (
        PathBuf,
        AgentService,
        operational_recovery_admission::AdmissionReceipt,
    ) {
        recovery_goal_fixture(false)
    }
    fn recovery_goal_fixture(
        public: bool,
    ) -> (
        PathBuf,
        AgentService,
        operational_recovery_admission::AdmissionReceipt,
    ) {
        recovery_goal_with_input(public, false)
    }
    fn recovery_goal_with_input(
        public: bool,
        reenter: bool,
    ) -> (
        PathBuf,
        AgentService,
        operational_recovery_admission::AdmissionReceipt,
    ) {
        recovery_goal_with_typed_input(public, reenter, false)
    }
    fn recovery_goal_with_typed_input(
        public: bool,
        reenter: bool,
        typed: bool,
    ) -> (
        PathBuf,
        AgentService,
        operational_recovery_admission::AdmissionReceipt,
    ) {
        let root = root();
        std::fs::create_dir_all(root.join("profiles/profile")).unwrap();
        let mut broker = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let mut task = authorized_dispatch_task();
        task.storage_scope = Some(normal());
        if public {
            task.objective = "Inspect public results".into();
            task.instruction = task.objective.clone();
            for entry in &mut task.attempt_ledger {
                entry.strategy = "Inspect public evidence".into();
                entry.hypothesis = "Inspect current public state".into();
            }
        }
        if typed {
            use oyvyo_core::observable_expectation::{Predicate, Proposal, Subject, TextValue};
            let proposal = Proposal {
                schema_version: 1,
                subject: Subject::Document {},
                predicate: Predicate::TextAppears {
                    value: TextValue::Public {
                        text: "typed-journal-sentinel".into(),
                    },
                },
            };
            task.attempt_ledger.back_mut().unwrap().typed_expectation = Some(
                crate::typed_attempt_history::History::capture(&proposal, None),
            );
        }
        let write = prepare(&mut broker, &task, normal());
        broker.handle(&task, write).unwrap();
        drop(broker);
        let mut service = AgentService::default();
        service.operational_checkpoints = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let entry = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        let mut request = operational_recovery_admission::AdmissionRequest {
            attempt_id: None,
            reentry: None,
            profile_id: "profile".into(),
            objective_revision: entry.objective_revision,
            revision: entry.revision,
            record_sha256: entry.record_sha256,
            target: oyvyo_core::terminal_task_continuation::TerminalContinuationTarget {
                profile_id: "profile".into(),
                tab_id: "fresh-tab".into(),
                window_id: "fresh-window".into(),
            },
            cloud_enabled: false,
            decision: operational_recovery_admission::AdmissionDecision::Recover,
            expected_budget: entry.budget,
            expected_stage: entry.stage,
            expected_missing_input: entry.needs_user_input,
        };
        if reenter {
            request.reentry = Some(operational_recovery_admission::ReentryReferences {
                fields: None,
                objective: entry.objective.replace(
                    "[redacted]",
                    &format!("[private-input:v1:{}]", "a".repeat(32)),
                ),
            });
        }
        let receipt = service
            .admit_operational_recovery("checkpoint", request, None)
            .unwrap();
        (root, service, receipt)
    }
    fn recovered_observation(
        receipt: &operational_recovery_admission::AdmissionReceipt,
        generation: u64,
    ) -> serde_json::Value {
        serde_json::json!({"protocol_version":2,"request_id":"recovery-observe","include_task_acknowledgement":true,"type":"agent_observe","payload":{"task_id":"checkpoint","profile_id":"profile","tab_id":"fresh-tab","generation":generation,
            "url":"https://example.test/current","title":"Public","page_text":"FRESH_RECOVERY_TEXT_NOT_PERSISTED","fields":[],"nodes":[],"recovery":{"schema_version":1,"window_id":"fresh-window","objective_revision":receipt.source.objective_revision,"claimed_revision":receipt.claimed_revision,"claimed_sha256":receipt.claimed_sha256}}})
    }

    #[test]
    fn recovery_observation_uses_new_scope_but_preserves_unknown_effect_gate_and_disk_claim() {
        let (root, mut service, receipt) = recovery_observation_fixture();
        assert!(service.tasks["checkpoint"].awaiting_effect_observation);
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let envelope: RequestEnvelope = serde_json::from_value(recovered_observation(
            &receipt,
            receipt.observation_floor + 1,
        ))
        .unwrap();
        assert!(validate_request(&envelope).is_ok());
        let (reply, _) = response_for_with_agent(envelope, &mut 0, &mut service);
        assert!(
            matches!(reply.response,Response::AgentRecoveryObserved{ref state,..} if state.status=="Suspended" && state.active_url.is_empty() && state.last_action.is_none())
        );
        let ack = reply.task_acknowledgement.unwrap();
        assert_eq!(ack.observation_generation, receipt.observation_floor + 1);
        assert_eq!(ack.tab_id, "fresh-tab");
        assert!(ack.action_id.is_none());
        let task = service.tasks.get_mut("checkpoint").unwrap();
        assert!(task.awaiting_effect_observation);
        assert!(!task.pending_authorized);
        assert!(task.core.transition(AgentState::Planning).is_err());
        assert_eq!(task.planning_calls_used, receipt.budget.planning_used);
        assert!(task.recovery_admission.is_some());
        assert_eq!(
            task.observation.as_ref().unwrap().url,
            "https://example.test/current"
        );
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.checkpoint, after.checkpoint);
        assert!(!serde_json::to_string(&after.checkpoint)
            .unwrap()
            .contains("FRESH_RECOVERY_TEXT_NOT_PERSISTED"));
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_observation_rejects_wrong_binding_generation_and_changed_persistent_claim() {
        let (root, mut service, receipt) = recovery_observation_fixture();
        for variant in 0..5 {
            let mut value = recovered_observation(&receipt, receipt.observation_floor + 1);
            match variant {
                0 => value["payload"]["recovery"]["window_id"] = "other-window".into(),
                1 => value["payload"]["recovery"]["claimed_sha256"] = "0".repeat(64).into(),
                2 => value["payload"]["generation"] = receipt.observation_floor.into(),
                3 => value["payload"]["tab_id"] = "other-tab".into(),
                _ => {
                    value["payload"]["recovery"]["objective_revision"] =
                        (receipt.source.objective_revision + 1).into()
                }
            };
            let envelope: RequestEnvelope = serde_json::from_value(value).unwrap();
            assert!(validate_request(&envelope).is_ok());
            let (reply, _) = response_for_with_agent(envelope, &mut 0, &mut service);
            assert!(matches!(
                reply.response,
                Response::AgentRejected {
                    code: "invalid_recovery_observation",
                    ..
                }
            ));
            assert!(service.tasks["checkpoint"].observation.is_none());
        }
        let db =
            rusqlite::Connection::open(root.join("profiles/profile/agent-operational.sqlite3"))
                .unwrap();
        db.execute("UPDATE checkpoints SET revision=revision+1", [])
            .unwrap();
        drop(db);
        let envelope: RequestEnvelope = serde_json::from_value(recovered_observation(
            &receipt,
            receipt.observation_floor + 1,
        ))
        .unwrap();
        let (reply, _) = response_for_with_agent(envelope, &mut 0, &mut service);
        assert!(matches!(reply.response, Response::AgentRejected { .. }));
        assert!(service.tasks["checkpoint"].observation.is_none());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_observation_requires_ack_and_honors_reader_request_cancellation() {
        let (root, mut service, receipt) = recovery_observation_fixture();
        let mut value = recovered_observation(&receipt, receipt.observation_floor + 1);
        value["include_task_acknowledgement"] = false.into();
        let envelope: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
        assert!(validate_request(&envelope).is_err());
        value["include_task_acknowledgement"] = true.into();
        let envelope: RequestEnvelope = serde_json::from_value(value).unwrap();
        track_request_cancellation(
            &envelope,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        let cancel:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"cancel-recovery-observation","type":"cancel","payload":{"target_request_id":"recovery-observe"}})).unwrap();
        track_request_cancellation(
            &cancel,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        let (reply, _) = response_for_with_agent(envelope, &mut 0, &mut service);
        assert!(matches!(reply.response, Response::AgentRejected { .. }));
        assert!(service.tasks["checkpoint"].observation.is_none());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    fn recovered_goal(
        service: &AgentService,
        receipt: &operational_recovery_admission::AdmissionReceipt,
        complete: bool,
    ) -> serde_json::Value {
        let observation = service.tasks["checkpoint"].observation.as_ref().unwrap();
        serde_json::json!({"protocol_version":2,"request_id":"recovery-goal","include_task_acknowledgement":true,"type":"agent_completion_assessment","payload":{"task_id":"checkpoint",
            "recovery":{"schema_version":1,"window_id":"fresh-window","objective_revision":receipt.source.objective_revision,"claimed_revision":receipt.claimed_revision,"claimed_sha256":receipt.claimed_sha256},
            "assessment":{"task_id":"checkpoint","objective_revision":receipt.source.objective_revision,"action_id":null,"generation":observation.generation,"observation_fingerprint":observation.fingerprint,
                "completed":complete,"status":if complete {"complete"} else {"pending"},"reconciliation_version":1,"next_requirement":if complete {serde_json::Value::Null} else {serde_json::json!({"kind":"observation","missing_delivery":"Historical effect remains unverified","next_step":"Inspect independent current evidence"})},
                "assessor":"local_reasoning","evidence":[{"generation":observation.generation,"source":"page_observation","fingerprint":observation.fingerprint}],"quote":if complete {Some("FRESH_RECOVERY_TEXT_NOT_PERSISTED")} else {None},"explanation":"Independent current goal evaluation fixture"}}})
    }
    fn submit_recovery_value(
        service: &mut AgentService,
        value: serde_json::Value,
    ) -> ResponseEnvelope {
        let envelope: RequestEnvelope = serde_json::from_value(value).unwrap();
        assert!(validate_request(&envelope).is_ok());
        response_for_with_agent(envelope, &mut 0, service).0
    }
    #[test]
    fn recovery_goal_records_once_without_resolving_historical_effect_or_writing_raw_text() {
        let (root, mut service, receipt) = recovery_observation_fixture();
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let value = recovered_goal(&service, &receipt, false);
        let first = submit_recovery_value(&mut service, value.clone());
        assert!(
            matches!(first.response,Response::AgentRecoveryGoalAssessed{status:TaskCompletionStatus::Pending,ref state,..} if state.status=="Suspended" && state.active_url.is_empty() && state.last_action.is_none())
        );
        let ack = first.task_acknowledgement.unwrap();
        assert_eq!(
            ack.operation,
            protocol::AgentOperation::AgentCompletionAssessment
        );
        assert_eq!(ack.observation_generation, receipt.observation_floor + 1);
        assert!(ack.action_id.is_none());
        let retry = submit_recovery_value(&mut service, value.clone());
        assert_eq!(
            serde_json::to_value(first.response).unwrap(),
            serde_json::to_value(retry.response).unwrap()
        );
        let mut conflict = value;
        conflict["payload"]["assessment"]["explanation"] =
            "Conflicting evaluation without new evidence".into();
        assert!(matches!(
            submit_recovery_value(&mut service, conflict).response,
            Response::AgentRejected { .. }
        ));
        let task = service.tasks.get_mut("checkpoint").unwrap();
        assert!(task.awaiting_effect_observation);
        assert!(task.core.transition(AgentState::Planning).is_err());
        assert_eq!(task.planning_calls_used, receipt.budget.planning_used);
        assert!(task.pending_action.is_none() && !task.pending_authorized);
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.checkpoint, after.checkpoint);
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 2),
        );
        assert!(service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .goal_assessment
            .is_none());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_goal_accepts_uncertainty_without_an_actionable_next_step() {
        let (root, mut service, receipt) = recovery_observation_fixture();
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let mut value = recovered_goal(&service, &receipt, false);
        value["payload"]["assessment"]["status"] = "uncertain".into();
        value["payload"]["assessment"]["next_requirement"] = serde_json::Value::Null;

        let response = submit_recovery_value(&mut service, value);
        assert!(
            matches!(response.response, Response::AgentRecoveryGoalAssessed {
            status: TaskCompletionStatus::Uncertain, ref state, ..
        } if state.status == "Suspended" && state.active_url.is_empty() && state.last_action.is_none())
        );
        assert!(service
            .tasks
            .get_mut("checkpoint")
            .unwrap()
            .core
            .transition(AgentState::Planning)
            .is_err());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_goal_rejects_missing_input_unbound_visual_stale_citations_and_claims() {
        let (root, mut service, receipt) = recovery_observation_fixture();
        assert!(receipt.needs_user_input);
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let complete = recovered_goal(&service, &receipt, true);
        assert!(matches!(
            submit_recovery_value(&mut service, complete).response,
            Response::AgentRejected { .. }
        ));
        for variant in 0..8 {
            let mut value = recovered_goal(&service, &receipt, false);
            let a = &mut value["payload"]["assessment"];
            match variant {
                0 => a["generation"] = receipt.observation_floor.into(),
                1 => a["observation_fingerprint"] = "0".repeat(64).into(),
                2 => a["evidence"][0]["source"] = "visual_reasoning_model".into(),
                3 => a["action_id"] = "old-action".into(),
                4 => a["next_requirement"] = serde_json::Value::Null,
                5 => a["assessor"] = "laya".into(),
                6 => a["reconciliation_version"] = serde_json::Value::Null,
                _ => value["payload"]["recovery"]["window_id"] = "wrong".into(),
            };
            assert!(
                matches!(
                    submit_recovery_value(&mut service, value).response,
                    Response::AgentRejected { .. }
                ),
                "variant {variant}"
            );
            assert!(service.tasks["checkpoint"]
                .recovery_admission
                .as_ref()
                .unwrap()
                .goal_assessment
                .is_none());
        }
        let file = root.join("profiles/profile/agent-operational.sqlite3");
        let db = rusqlite::Connection::open(file).unwrap();
        db.execute("UPDATE checkpoints SET revision=revision+1", [])
            .unwrap();
        drop(db);
        let value = recovered_goal(&service, &receipt, false);
        assert!(matches!(
            submit_recovery_value(&mut service, value).response,
            Response::AgentRejected { .. }
        ));
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_goal_complete_is_only_transient_evidence_and_never_task_completion() {
        let (root, mut service, receipt) = recovery_goal_fixture(true);
        assert!(!receipt.needs_user_input);
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let mut value = recovered_goal(&service, &receipt, true);
        value["payload"]["assessment"]["quote"] = "Invented source passage".into();
        assert!(matches!(
            submit_recovery_value(&mut service, value).response,
            Response::AgentRejected { .. }
        ));
        let value = recovered_goal(&service, &receipt, true);
        let reply = submit_recovery_value(&mut service, value);
        assert!(
            matches!(reply.response,Response::AgentRecoveryGoalAssessed{status:TaskCompletionStatus::Complete,ref state,..} if state.status=="Suspended")
        );
        let task = service.tasks.get_mut("checkpoint").unwrap();
        assert!(
            task.awaiting_effect_observation
                && task
                    .recovery_admission
                    .as_ref()
                    .unwrap()
                    .goal_assessment
                    .as_ref()
                    .unwrap()
                    .completed
        );
        assert!(task.core.transition(AgentState::Completed).is_err());
        assert!(matches!(
            service.cancel("checkpoint".into(), None),
            Response::AgentActionResultAccepted { .. }
        ));
        assert!(service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .goal_assessment
            .is_none());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovered_answer_is_immutable_digest_bound_and_not_written_as_raw_checkpoint_text() {
        let (root, mut service, receipt) = recovery_goal_fixture(true);
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let mut value = recovered_goal(&service, &receipt, true);
        value["payload"]["assessment"]["answer"] =
            serde_json::json!({"schema_version":1,"text":"PUBLIC_TRANSIENT_ANSWER_37 🧭"});
        let first = submit_recovery_value(&mut service, value.clone());
        let Response::AgentRecoveryGoalAssessed {
            ref assessment_sha256,
            ref state,
            status: TaskCompletionStatus::Complete,
            ..
        } = first.response
        else {
            panic!("answer was not accepted")
        };
        assert_eq!(state.status, "Suspended");
        let stored = service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .goal_assessment
            .as_ref()
            .unwrap();
        assert_eq!(
            stored.answer.as_ref().unwrap().text,
            "PUBLIC_TRANSIENT_ANSWER_37 🧭"
        );
        assert_eq!(
            *assessment_sha256,
            format!("{:x}", Sha256::digest(serde_json::to_vec(stored).unwrap()))
        );
        let retry = submit_recovery_value(&mut service, value.clone());
        assert_eq!(
            serde_json::to_value(first.response).unwrap(),
            serde_json::to_value(retry.response).unwrap()
        );
        value["payload"]["assessment"]["answer"]["text"] =
            "Changed answer on same observation".into();
        assert!(matches!(
            submit_recovery_value(&mut service, value).response,
            Response::AgentRejected { .. }
        ));
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before, after);
        assert!(!serde_json::to_string(&after.checkpoint)
            .unwrap()
            .contains("PUBLIC_TRANSIENT_ANSWER_37"));
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_goal_requires_ack_and_honors_reader_request_cancellation() {
        let (root, mut service, receipt) = recovery_observation_fixture();
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let mut value = recovered_goal(&service, &receipt, false);
        value["include_task_acknowledgement"] = false.into();
        let envelope: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
        assert!(validate_request(&envelope).is_err());
        value["include_task_acknowledgement"] = true.into();
        let envelope: RequestEnvelope = serde_json::from_value(value).unwrap();
        track_request_cancellation(
            &envelope,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        let cancel:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"cancel-goal","type":"cancel","payload":{"target_request_id":"recovery-goal"}})).unwrap();
        track_request_cancellation(
            &cancel,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        assert!(matches!(
            response_for_with_agent(envelope, &mut 0, &mut service)
                .0
                .response,
            Response::AgentRejected { .. }
        ));
        assert!(service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .goal_assessment
            .is_none());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    fn recovery_binding(
        receipt: &operational_recovery_admission::AdmissionReceipt,
    ) -> operational_recovery_admission::ObservationBinding {
        operational_recovery_admission::ObservationBinding {
            schema_version: 1,
            window_id: receipt.source.target.window_id.clone(),
            objective_revision: receipt.source.objective_revision,
            claimed_revision: receipt.claimed_revision,
            claimed_sha256: receipt.claimed_sha256.clone(),
        }
    }
    fn recovered_effect(
        service: &AgentService,
        receipt: &operational_recovery_admission::AdmissionReceipt,
    ) -> serde_json::Value {
        let context = service
            .recovery_assessment_context("checkpoint", recovery_binding(receipt))
            .unwrap();
        let e = context.historical_expectation.unwrap();
        serde_json::json!({"protocol_version":2,"request_id":"recovery-effect","include_task_acknowledgement":true,"type":"agent_effect_assessment","payload":{"task_id":"checkpoint",
            "recovery":{"binding":context.binding,"historical_expectation_sha256":context.historical_expectation_sha256},"assessment":{"task_id":"checkpoint","objective_revision":e.objective_revision,"action_id":e.action_id,"before_generation":e.observation_generation,"after_generation":context.generation,
            "effect":"uncertain","impact":"requires_adaptation","evidence":[{"generation":e.observation_generation,"source":"page_observation","fingerprint":e.observation_fingerprint},{"generation":context.generation,"source":"page_observation","fingerprint":context.observation_fingerprint}],"assessor":"local_reasoning","uncertainty":"Historical source content is unavailable; current state cannot establish causation"}}})
    }
    #[test]
    fn recovery_assessment_context_is_minimized_read_only_and_declares_absent_original_evidence() {
        let (root, mut service, receipt) = recovery_observation_fixture();
        let binding = recovery_binding(&receipt);
        assert!(service
            .recovery_assessment_context("checkpoint", binding.clone())
            .is_err());
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let context = service
            .recovery_assessment_context("checkpoint", binding)
            .unwrap();
        assert!(!context.historical_before_available && context.awaiting_historical_effect);
        assert!(context.needs_user_input);
        let e = context.historical_expectation.as_ref().unwrap();
        assert_eq!(e.observation_generation, receipt.observation_floor);
        assert_eq!(
            context.historical_expectation_sha256.unwrap(),
            format!("{:x}", Sha256::digest(serde_json::to_vec(e).unwrap()))
        );
        let value = serde_json::to_string(&context.historical_expectation).unwrap();
        assert!(!value.contains("test-secret") && !value.contains("private-input"));
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.checkpoint, after.checkpoint);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_effect_uncertainty_is_deduplicated_without_resolving_or_persisting_history() {
        let (root, mut service, receipt) = recovery_observation_fixture();
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let goal = recovered_goal(&service, &receipt, false);
        submit_recovery_value(&mut service, goal.clone());
        assert!(service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .goal_assessment
            .is_some());
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let value = recovered_effect(&service, &receipt);
        let reply = submit_recovery_value(&mut service, value.clone());
        assert!(
            matches!(reply.response,Response::AgentRecoveryEffectAssessed{effect:EffectStatus::Uncertain,impact:TaskImpact::RequiresAdaptation,ref state,..} if state.status=="Suspended")
        );
        let ack = reply.task_acknowledgement.unwrap();
        assert_eq!(
            ack.operation,
            protocol::AgentOperation::AgentEffectAssessment
        );
        assert!(ack.action_id.is_none() && ack.action_generation.is_none());
        assert_eq!(ack.observation_generation, receipt.observation_floor + 1);
        assert!(service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .goal_assessment
            .is_none());
        submit_recovery_value(&mut service, goal);
        let retry = submit_recovery_value(&mut service, value.clone());
        assert_eq!(
            serde_json::to_value(reply.response).unwrap(),
            serde_json::to_value(retry.response).unwrap()
        );
        assert!(service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .goal_assessment
            .is_some());
        let mut conflict = value;
        conflict["payload"]["assessment"]["impact"] = "nonblocking".into();
        assert!(matches!(
            submit_recovery_value(&mut service, conflict).response,
            Response::AgentRejected { .. }
        ));
        let task = service.tasks.get_mut("checkpoint").unwrap();
        assert!(task.awaiting_effect_observation);
        assert!(task.core.transition(AgentState::Planning).is_err());
        assert_eq!(task.planning_calls_used, receipt.budget.planning_used);
        assert!(!task.pending_authorized && task.pending_action.is_none());
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.checkpoint, after.checkpoint);
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 2),
        );
        let context = service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap();
        assert!(context.effect_assessment.is_none() && context.goal_assessment.is_none());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_effect_refuses_false_confirmation_unbound_evidence_stale_history_and_changed_claim()
    {
        let (root, mut service, receipt) = recovery_observation_fixture();
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        for variant in 0..10 {
            let mut value = recovered_effect(&service, &receipt);
            let a = &mut value["payload"]["assessment"];
            match variant {
                0 => a["effect"] = "confirmed".into(),
                1 => a["effect"] = "not_confirmed".into(),
                2 => a["action_id"] = "other-old-action".into(),
                3 => a["evidence"][1]["fingerprint"] = "0".repeat(64).into(),
                4 => a["evidence"][0]["fingerprint"] = "0".repeat(64).into(),
                5 => a["evidence"][1]["source"] = "visual_reasoning_model".into(),
                6 => a["assessor"] = "runtime_invalidation".into(),
                7 => a["uncertainty"] = "".into(),
                8 => {
                    value["payload"]["recovery"]["historical_expectation_sha256"] =
                        "0".repeat(64).into()
                }
                _ => value["payload"]["recovery"]["binding"]["window_id"] = "wrong".into(),
            };
            assert!(
                matches!(
                    submit_recovery_value(&mut service, value).response,
                    Response::AgentRejected { .. }
                ),
                "variant {variant}"
            );
            assert!(service.tasks["checkpoint"]
                .recovery_admission
                .as_ref()
                .unwrap()
                .effect_assessment
                .is_none());
        }
        let value = recovered_effect(&service, &receipt);
        let db =
            rusqlite::Connection::open(root.join("profiles/profile/agent-operational.sqlite3"))
                .unwrap();
        db.execute("UPDATE checkpoints SET revision=revision+1", [])
            .unwrap();
        drop(db);
        assert!(matches!(
            submit_recovery_value(&mut service, value).response,
            Response::AgentRejected { .. }
        ));
        assert!(service
            .recovery_assessment_context("checkpoint", recovery_binding(&receipt))
            .is_err());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_effect_and_context_require_ack_and_effect_honors_request_cancellation() {
        let (root, mut service, receipt) = recovery_observation_fixture();
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let mut context = serde_json::json!({"protocol_version":2,"request_id":"recovery-inspect","type":"agent_get_state","payload":{"task_id":"checkpoint","recovery":recovery_binding(&receipt)}});
        let request: RequestEnvelope = serde_json::from_value(context.clone()).unwrap();
        assert!(validate_request(&request).is_err());
        context["include_task_acknowledgement"] = true.into();
        assert!(matches!(
            submit_recovery_value(&mut service, context).response,
            Response::AgentRecoveryAssessmentContext { .. }
        ));
        let mut value = recovered_effect(&service, &receipt);
        value["include_task_acknowledgement"] = false.into();
        let request: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
        assert!(validate_request(&request).is_err());
        value["include_task_acknowledgement"] = true.into();
        let request: RequestEnvelope = serde_json::from_value(value).unwrap();
        track_request_cancellation(
            &request,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        let cancel:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"cancel-effect","type":"cancel","payload":{"target_request_id":"recovery-effect"}})).unwrap();
        track_request_cancellation(
            &cancel,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        assert!(matches!(
            response_for_with_agent(request, &mut 0, &mut service)
                .0
                .response,
            Response::AgentRejected { .. }
        ));
        assert!(service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .effect_assessment
            .is_none());
        let value = recovered_effect(&service, &receipt);
        submit_recovery_value(&mut service, value);
        service.cancel("checkpoint".into(), None);
        assert!(service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .effect_assessment
            .is_none());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    fn ready_recovery_finalization(
        complete: bool,
    ) -> (
        PathBuf,
        AgentService,
        operational_recovery_finalization::Selection,
    ) {
        let (root, mut service, receipt) = recovery_goal_fixture(true);
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let effect = recovered_effect(&service, &receipt);
        submit_recovery_value(&mut service, effect);
        let mut goal = recovered_goal(&service, &receipt, complete);
        if !complete {
            goal["payload"]["assessment"]["next_requirement"]["missing_delivery"] =
                "RECOVERY_NEXT_SECRET public delivery".into();
        }
        submit_recovery_value(&mut service, goal);
        let task = &service.tasks["checkpoint"];
        let context = task.recovery_admission.as_ref().unwrap();
        let selection = operational_recovery_finalization::Selection {
            binding: recovery_binding(&receipt),
            generation: task.observation.as_ref().unwrap().generation,
            observation_fingerprint: task.observation.as_ref().unwrap().fingerprint.clone(),
            goal_assessment_sha256: digest(context.goal_assessment.as_ref().unwrap()).unwrap(),
            goal_status: context.goal_assessment.as_ref().unwrap().status.unwrap(),
            effect_assessment_sha256: Some(
                digest(context.effect_assessment.as_ref().unwrap()).unwrap(),
            ),
        };
        (root, service, selection)
    }
    fn recovery_finalization_commit(
        service: &mut AgentService,
        selection: &operational_recovery_finalization::Selection,
    ) -> CheckpointRequest {
        let response = service
            .finalize_operational_recovery(
                "checkpoint",
                selection.clone(),
                CheckpointRequest::Prepare { storage: normal() },
                None,
            )
            .unwrap();
        let Response::AgentRecoveryFinalization {
            result:
                CheckpointReply::Prepared {
                    storage,
                    source_sha256,
                    expected_revision,
                    texts,
                    ..
                },
            ref state,
            ..
        } = response
        else {
            panic!("expected preparation")
        };
        assert_eq!(state.status, "Suspended");
        CheckpointRequest::Commit {
            storage,
            source_sha256,
            expected_revision,
            texts: texts
                .into_iter()
                .map(|text| RecoveryText {
                    text: text.replace("RECOVERY_NEXT_SECRET", "[redacted]"),
                    needs_user_input: false,
                })
                .collect(),
        }
    }
    fn ready_reentered_recovery() -> (
        PathBuf,
        AgentService,
        operational_recovery_finalization::Selection,
    ) {
        let (root, mut service, receipt) = recovery_goal_with_input(false, true);
        assert!(!receipt.needs_user_input);
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let effect = recovered_effect(&service, &receipt);
        submit_recovery_value(&mut service, effect);
        let mut goal = recovered_goal(&service, &receipt, false);
        goal["payload"]["assessment"]["next_requirement"]["missing_delivery"] =
            "PUBLIC_NEXT_REQUIREMENT".into();
        assert!(matches!(
            submit_recovery_value(&mut service, goal).response,
            Response::AgentRecoveryGoalAssessed { .. }
        ));
        let task = &service.tasks["checkpoint"];
        let context = task.recovery_admission.as_ref().unwrap();
        let selection = operational_recovery_finalization::Selection {
            binding: recovery_binding(&receipt),
            generation: task.observation.as_ref().unwrap().generation,
            observation_fingerprint: task.observation.as_ref().unwrap().fingerprint.clone(),
            goal_assessment_sha256: digest(context.goal_assessment.as_ref().unwrap()).unwrap(),
            goal_status: context.goal_assessment.as_ref().unwrap().status.unwrap(),
            effect_assessment_sha256: Some(
                digest(context.effect_assessment.as_ref().unwrap()).unwrap(),
            ),
        };
        (root, service, selection)
    }
    fn reentered_commit(
        service: &mut AgentService,
        selection: &operational_recovery_finalization::Selection,
        remove_next: bool,
    ) -> CheckpointRequest {
        let response = service
            .finalize_operational_recovery(
                "checkpoint",
                selection.clone(),
                CheckpointRequest::Prepare { storage: normal() },
                None,
            )
            .unwrap();
        let Response::AgentRecoveryFinalization {
            result:
                CheckpointReply::Prepared {
                    storage,
                    source_sha256,
                    expected_revision,
                    texts,
                    ..
                },
            ..
        } = response
        else {
            panic!("expected prepare")
        };
        CheckpointRequest::Commit {
            storage,
            source_sha256,
            expected_revision,
            texts: texts
                .into_iter()
                .map(|original| {
                    let mut text = retire_references(&original);
                    if remove_next && original == "PUBLIC_NEXT_REQUIREMENT" {
                        text.text = "[redacted]".into();
                        text.needs_user_input = true;
                    }
                    text
                })
                .collect(),
        }
    }
    fn full_field_reentry_fixture() -> (
        PathBuf,
        AgentService,
        operational_recovery_admission::AdmissionRequest,
    ) {
        use oyvyo_core::runtime::RecoveryInputRestoration;
        let root = root();
        std::fs::create_dir_all(root.join("profiles/profile")).unwrap();
        let mut broker = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let mut task = authorized_dispatch_task();
        task.storage_scope = Some(normal());
        task.objective = "Inspect public results".into();
        task.instruction = format!(
            "Use [private-input:v1:{}] without submitting",
            "1".repeat(32)
        );
        task.pending_effect_expectation
            .as_mut()
            .unwrap()
            .expected_effect = format!("Receipt [private-input:v1:{}]", "2".repeat(32));
        for attempt in &mut task.attempt_ledger {
            attempt.hypothesis = format!("Try [private-input:v1:{}]", "3".repeat(32));
            attempt.expected_effect = format!("Result [private-input:v1:{}]", "4".repeat(32));
            attempt.strategy = format!("Respect [private-input:v1:{}]", "5".repeat(32));
        }
        task.goal_reconciliation = Some(GoalReconciliation {
            objective_revision: task.objective_revision,
            generation: 1,
            observation_fingerprint: task.observation.as_ref().unwrap().fingerprint.clone(),
            status: TaskCompletionStatus::Pending,
            next_requirement: Some(TaskNextRequirement {
                source_id: None,
                read: None,
                kind: oyvyo_core::types::NextRequirementKind::Observation,
                missing_delivery: format!("Need [private-input:v1:{}]", "6".repeat(32)),
                next_step: format!("Inspect [private-input:v1:{}]", "7".repeat(32)),
            }),
        });
        task.planning_calls_used = 3;
        let write = prepare(&mut broker, &task, normal());
        broker.handle(&task, write).unwrap();
        drop(broker);
        let service = AgentService {
            operational_checkpoints: CheckpointService {
                root: Some(root.clone()),
                ..Default::default()
            },
            ..Default::default()
        };
        let entry = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        let input = service
            .operational_checkpoints
            .recovery_inputs(
                operational_recovery_inputs::InputSelection {
                    profile_id: "profile".into(),
                    task_id: "checkpoint".into(),
                    objective_revision: entry.objective_revision,
                    revision: entry.revision,
                    record_sha256: entry.record_sha256.clone(),
                },
                &service.tasks,
            )
            .unwrap();
        let fields = input
            .fields
            .iter()
            .enumerate()
            .map(|(i, field)| RecoveryInputRestoration {
                id: field.id.clone(),
                text: if field.needs_user_input {
                    field
                        .text
                        .replace("[redacted]", &format!("[private-input:v1:{i:032x}]"))
                } else {
                    field.text.clone()
                },
            })
            .collect();
        let request = operational_recovery_admission::AdmissionRequest {
            attempt_id: None,
            reentry: Some(operational_recovery_admission::ReentryReferences {
                objective: entry.objective.clone(),
                fields: Some(fields),
            }),
            profile_id: "profile".into(),
            objective_revision: entry.objective_revision,
            revision: entry.revision,
            record_sha256: entry.record_sha256,
            target: oyvyo_core::terminal_task_continuation::TerminalContinuationTarget {
                profile_id: "profile".into(),
                tab_id: "fresh-tab".into(),
                window_id: "fresh-window".into(),
            },
            cloud_enabled: false,
            decision: operational_recovery_admission::AdmissionDecision::Recover,
            expected_budget: entry.budget,
            expected_stage: entry.stage,
            expected_missing_input: true,
        };
        (root, service, request)
    }
    fn ready_full_field_reentry(
        complete: bool,
    ) -> (
        PathBuf,
        AgentService,
        operational_recovery_finalization::Selection,
    ) {
        let (root, mut service, request) = full_field_reentry_fixture();
        let fields = request.reentry.as_ref().unwrap().fields.clone().unwrap();
        let receipt = service
            .admit_operational_recovery("checkpoint", request, None)
            .unwrap();
        assert!(!receipt.needs_user_input);
        assert_eq!(service.tasks["checkpoint"].instruction, fields[1].text);
        assert!(service.tasks["checkpoint"].pending_action.is_none());
        assert!(!service.tasks["checkpoint"].pending_authorized);
        assert_eq!(
            service.tasks["checkpoint"]
                .recovery_admission
                .as_ref()
                .unwrap()
                .historical_expectation
                .as_ref()
                .unwrap()
                .expected_effect,
            fields[2].text
        );
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let effect = recovered_effect(&service, &receipt);
        submit_recovery_value(&mut service, effect);
        let mut goal = recovered_goal(&service, &receipt, complete);
        if !complete {
            goal["payload"]["assessment"]["next_requirement"]["missing_delivery"] =
                fields[6].text.clone().into();
            goal["payload"]["assessment"]["next_requirement"]["next_step"] =
                fields[7].text.clone().into();
        }
        assert!(matches!(
            submit_recovery_value(&mut service, goal).response,
            Response::AgentRecoveryGoalAssessed { .. }
        ));
        let task = &service.tasks["checkpoint"];
        let context = task.recovery_admission.as_ref().unwrap();
        let selection = operational_recovery_finalization::Selection {
            binding: recovery_binding(&receipt),
            generation: task.observation.as_ref().unwrap().generation,
            observation_fingerprint: task.observation.as_ref().unwrap().fingerprint.clone(),
            goal_assessment_sha256: digest(context.goal_assessment.as_ref().unwrap()).unwrap(),
            goal_status: context.goal_assessment.as_ref().unwrap().status.unwrap(),
            effect_assessment_sha256: Some(
                digest(context.effect_assessment.as_ref().unwrap()).unwrap(),
            ),
        };
        (root, service, selection)
    }
    #[test]
    fn full_fields_restore_all_context_only_after_fresh_assessments_and_durable_commit() {
        let (root, mut service, selection) = ready_full_field_reentry(false);
        let budget = service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .receipt
            .budget
            .clone();
        let fields = service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .receipt
            .source
            .reentry
            .as_ref()
            .unwrap()
            .fields
            .clone()
            .unwrap();
        assert!(service
            .tasks
            .get_mut("checkpoint")
            .unwrap()
            .core
            .transition(AgentState::Planning)
            .is_err());
        let commit = reentered_commit(&mut service, &selection, false);
        let response = service
            .finalize_operational_recovery("checkpoint", selection.clone(), commit.clone(), None)
            .unwrap();
        assert!(
            matches!(response,Response::AgentRecoveryFinalization{ref state,..}if state.status=="Planning")
        );
        let task = &service.tasks["checkpoint"];
        assert_eq!(task.objective, fields[0].text);
        assert_eq!(task.instruction, fields[1].text);
        assert_eq!(task.attempt_ledger[0].hypothesis, fields[3].text);
        assert_eq!(task.attempt_ledger[0].expected_effect, fields[4].text);
        assert_eq!(task.attempt_ledger[0].strategy, fields[5].text);
        assert_eq!(
            task.goal_reconciliation
                .as_ref()
                .unwrap()
                .next_requirement
                .as_ref()
                .unwrap()
                .missing_delivery,
            fields[6].text
        );
        assert_eq!(task.planning_calls_used, budget.planning_used);
        assert!(task.pending_action.is_none() && !task.pending_authorized);
        let row = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(row.checkpoint.state().budget, budget);
        assert!(!serde_json::to_string(&row.checkpoint)
            .unwrap()
            .contains("[private-input:"));
        service
            .finalize_operational_recovery("checkpoint", selection, commit, None)
            .unwrap();
        let admission = service.tasks["checkpoint"]
            .recovery_finalization
            .as_ref()
            .unwrap()
            .admission_source
            .clone();
        let released = service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .unwrap();
        assert_eq!(
            released.stage,
            operational_recovery_admission::AbandonStage::Finalized
        );
        assert_eq!(
            row.checkpoint,
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .checkpoint
        );
        drop(service);
        let fresh = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let offered = fresh
            .recovery_catalog("profile", &HashMap::new())
            .unwrap()
            .entries
            .remove(0);
        assert!(offered.needs_user_input && !offered.active_owner);
        assert_eq!(offered.budget, budget);
        drop(fresh);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn assessment_context_exposes_exact_full_fields_only_for_field_reentry() {
        let (root, service, selection) = ready_full_field_reentry(false);
        let context = service
            .recovery_assessment_context("checkpoint", selection.binding.clone())
            .unwrap();
        assert_eq!(
            context.restored_fields,
            service.tasks["checkpoint"]
                .recovery_admission
                .as_ref()
                .unwrap()
                .receipt
                .source
                .reentry
                .as_ref()
                .unwrap()
                .fields
        );
        assert!(serde_json::to_value(&context)
            .unwrap()
            .get("restored_fields")
            .is_some());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
        let (root, service, receipt) = recovery_observation_fixture();
        let mut service = service;
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let context = service
            .recovery_assessment_context("checkpoint", recovery_binding(&receipt))
            .unwrap();
        assert!(context.restored_fields.is_none());
        assert!(serde_json::to_value(context)
            .unwrap()
            .get("restored_fields")
            .is_none());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn completed_field_reentry_owner_release_keeps_redacted_checkpoint_recoverable() {
        let (root, mut service, selection) = ready_full_field_reentry(true);
        let commit = reentered_commit(&mut service, &selection, false);
        let Response::AgentRecoveryFinalization {
            result:
                CheckpointReply::Committed {
                    scope,
                    revision,
                    record_sha256,
                    ..
                },
            state,
            ..
        } = service
            .finalize_operational_recovery("checkpoint", selection.clone(), commit, None)
            .unwrap()
        else {
            panic!("completion")
        };
        assert_eq!(state.status, "Completed");
        let proof = operational_recovery_finalization::DeliverySelection {
            window_id: selection.binding.window_id,
            scope,
            revision,
            record_sha256,
        };
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let released = service.release_recovered_delivery(&proof, None).unwrap();
        assert_eq!(
            released.disposition,
            operational_recovery_finalization::ReleaseDisposition::Recoverable
        );
        assert!(!service.tasks.contains_key("checkpoint"));
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.checkpoint, after.checkpoint);
        assert!(!serde_json::to_string(&after.checkpoint)
            .unwrap()
            .contains("[private-input:"));
        let offered = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        assert!(offered.needs_user_input && !offered.active_owner);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn full_field_input_rejects_missing_changed_raw_duplicate_or_foreign_fields_before_claim() {
        for mode in ["missing", "public", "objective", "order", "raw", "unknown"] {
            let (root, mut service, mut request) = full_field_reentry_fixture();
            let before = service
                .operational_checkpoints
                .recovery_catalog("profile", &service.tasks)
                .unwrap()
                .entries
                .remove(0);
            let input = request.reentry.as_mut().unwrap();
            let fields = input.fields.as_mut().unwrap();
            match mode {
                "missing" => {
                    fields.pop();
                }
                "public" => fields[0].text = "Other goal".into(),
                "objective" => input.objective = "Other goal".into(),
                "order" => fields.swap(1, 2),
                "raw" => fields[1].text = "Use RAW_SECRET without submitting".into(),
                _ => fields[1].id = "permission".into(),
            };
            assert!(
                service
                    .admit_operational_recovery("checkpoint", request, None)
                    .is_err(),
                "{mode}"
            );
            assert!(service.tasks.is_empty());
            let after = service
                .operational_checkpoints
                .recovery_catalog("profile", &service.tasks)
                .unwrap()
                .entries
                .remove(0);
            assert_eq!(before.record_sha256, after.record_sha256);
            assert_eq!(before.revision, after.revision);
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn full_field_input_cannot_excuse_unknown_or_newly_removed_information() {
        for mode in ["raw", "unknown", "malformed", "public-rewrite"] {
            let (root, mut service, mut selection) = ready_full_field_reentry(false);
            let context = service
                .tasks
                .get_mut("checkpoint")
                .unwrap()
                .recovery_admission
                .as_mut()
                .unwrap();
            let goal = context.goal_assessment.as_mut().unwrap();
            goal.next_requirement.as_mut().unwrap().missing_delivery = match mode {
                "raw" => "NEW_SECRET".into(),
                "unknown" => format!("Need [private-input:v1:{}]", "f".repeat(32)),
                "public-rewrite" => "PUBLIC_NEXT_REQUIREMENT".into(),
                _ => "Need [private-input:v1:bad]".into(),
            };
            selection.goal_assessment_sha256 = digest(goal).unwrap();
            let before = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            let response = service
                .finalize_operational_recovery(
                    "checkpoint",
                    selection.clone(),
                    CheckpointRequest::Prepare { storage: normal() },
                    None,
                )
                .unwrap();
            let Response::AgentRecoveryFinalization {
                result:
                    CheckpointReply::Prepared {
                        storage,
                        source_sha256,
                        expected_revision,
                        texts,
                        ..
                    },
                ..
            } = response
            else {
                panic!()
            };
            let commit = CheckpointRequest::Commit {
                storage,
                source_sha256,
                expected_revision,
                texts: texts
                    .into_iter()
                    .map(|text| {
                        let mut t = retire_references(&text);
                        if text == "NEW_SECRET" {
                            t = RecoveryText {
                                text: "[redacted]".into(),
                                needs_user_input: true,
                            };
                        }
                        if mode == "public-rewrite" && text == "Inspect public results" {
                            t.text = "Changed public goal".into();
                        }
                        t
                    })
                    .collect(),
            };
            assert!(
                service
                    .finalize_operational_recovery("checkpoint", selection, commit, None)
                    .is_err(),
                "{mode}"
            );
            assert_eq!(service.tasks["checkpoint"].core.state().status, "Suspended");
            let after = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            assert_eq!(before.revision, after.revision);
            assert_eq!(before.checkpoint, after.checkpoint);
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }

    #[test]
    fn recovery_input_finalization_keeps_only_live_references_and_durable_redaction() {
        let (root, mut service, selection) = ready_reentered_recovery();
        let objective = service.tasks["checkpoint"].objective.clone();
        let budget = service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .receipt
            .budget
            .clone();
        assert!(service
            .tasks
            .get_mut("checkpoint")
            .unwrap()
            .core
            .transition(AgentState::Planning)
            .is_err());
        assert!(service.tasks["checkpoint"]
            .core
            .validate_recovery_decision_with_input("Changed objective")
            .is_err());
        let commit = reentered_commit(&mut service, &selection, false);
        let response = service
            .finalize_operational_recovery("checkpoint", selection.clone(), commit.clone(), None)
            .unwrap();
        assert!(
            matches!(response,Response::AgentRecoveryFinalization{ref state,..} if state.status=="Planning")
        );
        let task = &service.tasks["checkpoint"];
        assert_eq!(task.objective, objective);
        assert_eq!(task.instruction, objective);
        assert!(task
            .core
            .validate_recovery_decision_with_input(&objective)
            .is_err());
        assert!(task
            .attempt_ledger
            .iter()
            .any(|a| a.effect == Some(EffectStatus::Uncertain)));
        assert!(
            task.pending_action.is_none()
                && !task.pending_authorized
                && !task.awaiting_effect_observation
        );
        let row = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert!(row.checkpoint.state().objective.needs_user_input);
        assert_eq!(row.checkpoint.state().budget, budget);
        assert!(!serde_json::to_string(&row.checkpoint)
            .unwrap()
            .contains("[private-input:"));
        assert!(service
            .finalize_operational_recovery("checkpoint", selection, commit, None)
            .is_ok());
        drop(service);
        let broker = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let offered = broker
            .recovery_catalog("profile", &HashMap::new())
            .unwrap()
            .entries
            .remove(0);
        assert!(offered.needs_user_input && !offered.active_owner);
        assert_eq!(offered.budget, budget);
        drop(broker);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_input_cannot_excuse_newly_missing_next_requirement() {
        let (root, mut service, selection) = ready_reentered_recovery();
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let commit = reentered_commit(&mut service, &selection, true);
        assert!(service
            .finalize_operational_recovery("checkpoint", selection, commit, None)
            .is_err());
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.checkpoint, after.checkpoint);
        assert_eq!(service.tasks["checkpoint"].core.state().status, "Suspended");
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn typed_history_survives_journal_restart_claim_and_fresh_reconciliation() {
        let (root, mut service, receipt) = recovery_goal_with_typed_input(true, false, true);
        let task = &service.tasks["checkpoint"];
        assert!(task.pending_action.is_none() && task.pending_typed_expectation.is_none());
        assert!(task.requires_independent_recovery);
        assert!(task
            .attempt_ledger
            .back()
            .unwrap()
            .typed_expectation
            .is_some());
        let initial = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let initial_json = serde_json::to_string(&initial.checkpoint).unwrap();
        assert!(initial_json.contains("historical_only"));
        assert!(!initial_json.contains("typed-journal-sentinel"));
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let effect = recovered_effect(&service, &receipt);
        assert!(matches!(
            submit_recovery_value(&mut service, effect).response,
            Response::AgentRecoveryEffectAssessed { .. }
        ));
        let goal = recovered_goal(&service, &receipt, false);
        assert!(matches!(
            submit_recovery_value(&mut service, goal).response,
            Response::AgentRecoveryGoalAssessed { .. }
        ));
        let task = &service.tasks["checkpoint"];
        let context = task.recovery_admission.as_ref().unwrap();
        let selection = operational_recovery_finalization::Selection {
            binding: recovery_binding(&receipt),
            generation: task.observation.as_ref().unwrap().generation,
            observation_fingerprint: task.observation.as_ref().unwrap().fingerprint.clone(),
            goal_assessment_sha256: digest(context.goal_assessment.as_ref().unwrap()).unwrap(),
            goal_status: context.goal_assessment.as_ref().unwrap().status.unwrap(),
            effect_assessment_sha256: Some(
                digest(context.effect_assessment.as_ref().unwrap()).unwrap(),
            ),
        };
        let commit = recovery_finalization_commit(&mut service, &selection);
        assert!(service
            .finalize_operational_recovery("checkpoint", selection, commit, None)
            .is_ok());
        let row = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let json = serde_json::to_value(&row.checkpoint).unwrap();
        let attempt = json["history"]["attempts"]
            .as_array()
            .unwrap()
            .last()
            .unwrap();
        assert_eq!(attempt["effect"], "uncertain");
        assert!(attempt["typed_expectation"]["after"].is_null());
        assert!(service.tasks["checkpoint"]
            .pending_typed_expectation
            .is_none());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn typed_interrupted_effect_recovery_commits_uncertainty_without_reconstructing_predicate() {
        use oyvyo_core::observable_expectation::{Predicate, Proposal, Subject, TextValue};
        let (root, mut service, selection) = ready_recovery_finalization(false);
        let task = service.tasks.get_mut("checkpoint").unwrap();
        let action_id = task
            .recovery_admission
            .as_ref()
            .unwrap()
            .effect_assessment
            .as_ref()
            .unwrap()
            .action_id
            .clone();
        let attempt = task
            .attempt_ledger
            .iter_mut()
            .find(|a| a.action_id == action_id)
            .unwrap();
        assert!(attempt.effect.is_none());
        let proposal = Proposal {
            schema_version: 1,
            subject: Subject::Document {},
            predicate: Predicate::TextAppears {
                value: TextValue::Public {
                    text: "private-proposal-sentinel".into(),
                },
            },
        };
        attempt.typed_expectation = Some(crate::typed_attempt_history::History::capture(
            &proposal, None,
        ));
        let commit = recovery_finalization_commit(&mut service, &selection);
        assert!(service
            .finalize_operational_recovery("checkpoint", selection, commit, None)
            .is_ok());
        let row = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let json = serde_json::to_value(&row.checkpoint).unwrap();
        let history = &json["history"]["attempts"];
        let attempt = history
            .as_array()
            .unwrap()
            .iter()
            .find(|a| a["action_id"] == action_id)
            .unwrap();
        assert_eq!(attempt["effect"], "uncertain");
        assert_eq!(
            attempt["close_reason"],
            "operational_recovery_effect_uncertain"
        );
        assert!(attempt["typed_expectation"]["after"].is_null());
        assert!(!json.to_string().contains("private-proposal-sentinel"));
        let task = &service.tasks["checkpoint"];
        assert!(task.pending_typed_expectation.is_none());
        assert!(task.pending_action.is_none());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_finalization_minimizes_before_commit_and_releases_only_after_durable_readback() {
        let (root, mut service, selection) = ready_recovery_finalization(false);
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let commit = recovery_finalization_commit(&mut service, &selection);
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            before.revision
        );
        assert!(service
            .tasks
            .get_mut("checkpoint")
            .unwrap()
            .core
            .transition(AgentState::Planning)
            .is_err());
        let response = service
            .finalize_operational_recovery("checkpoint", selection.clone(), commit.clone(), None)
            .unwrap();
        assert!(
            matches!(response,Response::AgentRecoveryFinalization{ref state,..} if state.status=="Planning" && state.last_action.is_none() && state.active_url.is_empty())
        );
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(after.revision, before.revision + 1);
        assert_eq!(
            after.checkpoint.state().disposition,
            CheckpointDisposition::Suspended
        );
        assert_eq!(
            after.checkpoint.state().stage,
            oyvyo_core::operational_checkpoint::DispatchStage::GoalAssessed
        );
        assert_eq!(
            after.checkpoint.state().budget,
            before.checkpoint.state().budget
        );
        let encoded = serde_json::to_string(&after.checkpoint).unwrap();
        assert!(
            !encoded.contains("RECOVERY_NEXT_SECRET")
                && !encoded.contains("FRESH_RECOVERY_TEXT_NOT_PERSISTED")
        );
        assert!(encoded.contains("operational_recovery_effect_uncertain"));
        let task = &service.tasks["checkpoint"];
        assert!(
            task.recovery_admission.is_none()
                && !task.awaiting_effect_observation
                && !task.requires_independent_recovery
                && task.pending_action.is_none()
                && !task.pending_authorized
        );
        assert!(task
            .attempt_ledger
            .iter()
            .any(|a| a.effect == Some(EffectStatus::Uncertain)));
        assert!(task
            .goal_reconciliation
            .as_ref()
            .unwrap()
            .next_requirement
            .as_ref()
            .unwrap()
            .missing_delivery
            .contains("[redacted]"));
        let retry = service
            .finalize_operational_recovery("checkpoint", selection.clone(), commit.clone(), None)
            .unwrap();
        assert_eq!(
            serde_json::to_value(response).unwrap(),
            serde_json::to_value(retry).unwrap()
        );
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            after.revision
        );
        service.observe(
            "checkpoint".into(),
            "profile".into(),
            "fresh-tab".into(),
            selection.generation + 1,
            "https://example.test".into(),
            "Public".into(),
            "Public".into(),
            vec![],
            vec![],
        );
        assert!(service
            .finalize_operational_recovery("checkpoint", selection, commit, None)
            .is_err());
        drop(service);
        let broker = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        let catalog = broker.recovery_catalog("profile", &HashMap::new()).unwrap();
        assert_eq!(catalog.entries.len(), 1);
        assert!(!catalog.entries[0].active_owner);
        drop(broker);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_finalization_complete_preserves_recoverable_receipt_without_learning_or_replay() {
        let (root, mut service, selection) = ready_recovery_finalization(true);
        let commit = recovery_finalization_commit(&mut service, &selection);
        let before = service.tasks["checkpoint"].experience_outcomes.clone();
        let reply = service
            .finalize_operational_recovery("checkpoint", selection, commit, None)
            .unwrap();
        assert!(
            matches!(reply,Response::AgentRecoveryFinalization{ref state,..} if state.status=="Completed")
        );
        assert_eq!(service.tasks["checkpoint"].experience_outcomes, before);
        let record = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(
            record.checkpoint.state().last_delivery,
            Some(TaskCompletionStatus::Complete)
        );
        assert_eq!(
            record.checkpoint.state().disposition,
            CheckpointDisposition::Suspended
        );
        drop(service);
        let broker = CheckpointService {
            root: Some(root.clone()),
            ..Default::default()
        };
        assert_eq!(
            broker
                .recovery_catalog("profile", &HashMap::new())
                .unwrap()
                .entries
                .len(),
            1
        );
        drop(broker);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_finalization_refuses_removed_input_stale_assessments_and_newly_redacted_requirements(
    ) {
        let (root, mut service, selection) = ready_recovery_finalization(false);
        let mut bad = selection.clone();
        bad.goal_assessment_sha256 = "0".repeat(64);
        assert!(service
            .finalize_operational_recovery(
                "checkpoint",
                bad,
                CheckpointRequest::Prepare { storage: normal() },
                None
            )
            .is_err());
        let mut commit = recovery_finalization_commit(&mut service, &selection);
        if let CheckpointRequest::Commit { texts, .. } = &mut commit {
            texts.last_mut().unwrap().needs_user_input = true;
        }
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert!(service
            .finalize_operational_recovery("checkpoint", selection.clone(), commit, None)
            .is_err());
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            before.revision
        );
        service
            .tasks
            .get_mut("checkpoint")
            .unwrap()
            .recovery_admission
            .as_mut()
            .unwrap()
            .receipt
            .needs_user_input = true;
        assert!(service
            .finalize_operational_recovery(
                "checkpoint",
                selection,
                CheckpointRequest::Prepare { storage: normal() },
                None
            )
            .is_err());
        assert!(service
            .tasks
            .get_mut("checkpoint")
            .unwrap()
            .core
            .transition(AgentState::Planning)
            .is_err());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_finalization_interrupted_after_commit_retries_metadata_without_replay_or_new_revision(
    ) {
        let (root, mut service, selection) = ready_recovery_finalization(false);
        let commit = recovery_finalization_commit(&mut service, &selection);
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap()
            .revision;
        let flag = Arc::new(AtomicBool::new(false));
        let captured = flag.clone();
        service.operational_checkpoints.after_recovery_commit =
            Some(Box::new(move || captured.store(true, Ordering::Relaxed)));
        assert!(service
            .finalize_operational_recovery(
                "checkpoint",
                selection.clone(),
                commit.clone(),
                Some(&flag)
            )
            .is_err());
        assert_eq!(service.tasks["checkpoint"].core.state().status, "Suspended");
        assert!(service.tasks["checkpoint"].recovery_admission.is_some());
        let committed = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(committed.revision, before + 1);
        assert!(
            matches!(service.finalize_operational_recovery("checkpoint",selection,commit,None).unwrap(),Response::AgentRecoveryFinalization{ref state,..} if state.status=="Planning")
        );
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            committed.revision
        );
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_finalization_requires_ack_and_refuses_cas_release_and_queued_cancel_before_activation(
    ) {
        let (root, mut service, selection) = ready_recovery_finalization(false);
        let commit = recovery_finalization_commit(&mut service, &selection);
        let file = root.join("profiles/profile/agent-operational.sqlite3");
        service.operational_checkpoints.before_write = Some(Box::new(move || {
            let db = rusqlite::Connection::open(file).unwrap();
            db.execute("UPDATE checkpoints SET revision=revision+1", [])
                .unwrap();
        }));
        assert!(service
            .finalize_operational_recovery("checkpoint", selection, commit, None)
            .is_err());
        assert_eq!(service.tasks["checkpoint"].core.state().status, "Suspended");
        assert!(service.tasks["checkpoint"].recovery_finalization.is_none());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
        let (root, mut service, selection) = ready_recovery_finalization(false);
        service
            .scope_cancellations
            .lock()
            .unwrap()
            .request_release(&normal())
            .unwrap();
        assert!(service
            .finalize_operational_recovery(
                "checkpoint",
                selection,
                CheckpointRequest::Prepare { storage: normal() },
                None
            )
            .is_err());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
        let (root, mut service, selection) = ready_recovery_finalization(false);
        let revision = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap()
            .revision;
        let mut value = serde_json::json!({"protocol_version":2,"request_id":"recovery-finalize","type":"agent_checkpoint","payload":{"task_id":"checkpoint","checkpoint":{"phase":"prepare","storage":normal()},"recovery":selection}});
        let envelope: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
        assert!(validate_request(&envelope).is_err());
        value["include_task_acknowledgement"] = true.into();
        let envelope: RequestEnvelope = serde_json::from_value(value).unwrap();
        assert!(validate_request(&envelope).is_ok());
        track_request_cancellation(
            &envelope,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        let cancel:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"cancel-finalize","type":"cancel","payload":{"target_request_id":"recovery-finalize"}})).unwrap();
        track_request_cancellation(
            &cancel,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        assert!(matches!(
            response_for_with_agent(envelope, &mut 0, &mut service)
                .0
                .response,
            Response::AgentRejected { .. }
        ));
        assert_eq!(service.tasks["checkpoint"].core.state().status, "Suspended");
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            revision
        );
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_owner_release_preserves_record_and_budget_and_allows_a_new_explicit_claim() {
        let (root, mut service, receipt) = recovery_observation_fixture();
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, receipt.observation_floor + 1),
        );
        let effect = recovered_effect(&service, &receipt);
        submit_recovery_value(&mut service, effect);
        let goal = recovered_goal(&service, &receipt, false);
        submit_recovery_value(&mut service, goal);
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let flag = service.tasks["checkpoint"].cancelled.clone();
        let binding = recovery_binding(&receipt);
        service
            .release_recovery_admission("checkpoint", &binding, None)
            .unwrap();
        assert!(service.tasks.is_empty());
        assert!(flag.load(Ordering::Relaxed));
        assert!(!service
            .task_cancellations
            .lock()
            .unwrap()
            .contains_key("checkpoint"));
        assert!(!service
            .operational_checkpoints
            .bindings
            .contains_key("checkpoint"));
        assert!(!service
            .operational_checkpoints
            .planning_durable_tasks
            .contains("checkpoint"));
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.checkpoint, after.checkpoint);
        service
            .release_recovery_admission("checkpoint", &binding, None)
            .unwrap();
        let entry = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        assert!(!entry.active_owner);
        assert_eq!(entry.budget, receipt.budget);
        let mut next = receipt.source.clone();
        next.revision = entry.revision;
        next.record_sha256 = entry.record_sha256;
        let next = service
            .admit_operational_recovery("checkpoint", next, None)
            .unwrap();
        assert_eq!(next.claimed_revision, receipt.claimed_revision + 1);
        assert_eq!(next.budget, receipt.budget);
        assert!(service
            .release_recovery_admission("checkpoint", &binding, None)
            .is_err());
        assert_eq!(service.tasks.len(), 1);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_owner_release_refuses_wrong_binding_cancellation_and_finalized_live_task() {
        let (root, mut service, receipt) = recovery_observation_fixture();
        let mut binding = recovery_binding(&receipt);
        binding.window_id = "other".into();
        assert!(service
            .release_recovery_admission("checkpoint", &binding, None)
            .is_err());
        assert_eq!(service.tasks.len(), 1);
        let flag = AtomicBool::new(true);
        assert!(service
            .release_recovery_admission("checkpoint", &recovery_binding(&receipt), Some(&flag))
            .is_err());
        assert_eq!(service.tasks.len(), 1);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
        let (root, mut service, selection) = ready_recovery_finalization(false);
        let binding = selection.binding.clone();
        let commit = recovery_finalization_commit(&mut service, &selection);
        service
            .finalize_operational_recovery("checkpoint", selection, commit, None)
            .unwrap();
        assert!(service
            .release_recovery_admission("checkpoint", &binding, None)
            .is_err());
        assert_eq!(service.tasks["checkpoint"].core.state().status, "Planning");
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_owner_release_protocol_is_administration_and_reader_cancel_prevents_detachment() {
        let (root, mut service, receipt) = recovery_observation_fixture();
        let value = serde_json::json!({"protocol_version":2,"request_id":"release-recovery","type":"operational_recovery_release","payload":{"task_id":"checkpoint","binding":recovery_binding(&receipt)}});
        let request: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
        assert!(validate_request(&request).is_ok());
        track_request_cancellation(
            &request,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        let cancel:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"cancel-release","type":"cancel","payload":{"target_request_id":"release-recovery"}})).unwrap();
        track_request_cancellation(
            &cancel,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        assert!(matches!(
            response_for_with_agent(request, &mut 0, &mut service)
                .0
                .response,
            Response::AgentRejected { .. }
        ));
        assert_eq!(service.tasks.len(), 1);
        let mut value = value;
        value["request_id"] = "release-recovery-positive".into();
        let request: RequestEnvelope = serde_json::from_value(value).unwrap();
        let response = response_for_with_agent(request, &mut 0, &mut service).0;
        assert!(matches!(
            response.response,
            Response::OperationalRecoveryReleased { released: true, .. }
        ));
        assert!(
            response.task_acknowledgement.is_none()
                && response.recovery_context.is_none()
                && response.events.is_empty()
        );
        assert!(service.tasks.is_empty());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    fn ready_recovery_delivery(
        complete: bool,
    ) -> (
        PathBuf,
        AgentService,
        operational_recovery_finalization::DeliverySelection,
    ) {
        let (root, mut service, selection) = ready_recovery_finalization(complete);
        let commit = recovery_finalization_commit(&mut service, &selection);
        let Response::AgentRecoveryFinalization {
            result:
                CheckpointReply::Committed {
                    scope,
                    revision,
                    record_sha256,
                    ..
                },
            ..
        } = service
            .finalize_operational_recovery("checkpoint", selection.clone(), commit, None)
            .unwrap()
        else {
            panic!("finalized checkpoint")
        };
        (
            root,
            service,
            operational_recovery_finalization::DeliverySelection {
                window_id: selection.binding.window_id,
                scope,
                revision,
                record_sha256,
            },
        )
    }
    fn recovery_delivery_commit(
        service: &mut AgentService,
        proof: &operational_recovery_finalization::DeliverySelection,
    ) -> CheckpointRequest {
        let CheckpointReply::Prepared {
            storage,
            source_sha256,
            expected_revision,
            texts,
            ..
        } = service
            .checkpoint_recovery_delivery(
                "checkpoint",
                proof,
                CheckpointRequest::Prepare { storage: normal() },
                None,
            )
            .unwrap()
        else {
            panic!("delivery preparation")
        };
        CheckpointRequest::Commit {
            storage,
            source_sha256,
            expected_revision,
            texts: texts
                .into_iter()
                .map(|text| RecoveryText {
                    text,
                    needs_user_input: false,
                })
                .collect(),
        }
    }
    #[test]
    fn recovered_learning_requires_delivery_and_preserves_provenance_without_relearning_retry() {
        let (root, mut service, selection) = ready_recovery_finalization(true);
        {
            let task = service.tasks.get_mut("checkpoint").unwrap();
            task.core
                .open_session_memory(root.join("learn.sqlite3").to_str().unwrap())
                .unwrap();
            task.objective_tokens = vec!["a".repeat(64)];
            task.user_assisted = true;
            task.experience_outcomes.extend([
                ExperienceOutcome {
                    action_type: "human_intervention".into(),
                    effect: "changed".into(),
                    source: "human".into(),
                },
                ExperienceOutcome {
                    action_type: "unknown".into(),
                    effect: "changed".into(),
                    source: "unknown".into(),
                },
            ]);
        }
        let commit = recovery_finalization_commit(&mut service, &selection);
        let Response::AgentRecoveryFinalization {
            result:
                CheckpointReply::Committed {
                    scope,
                    revision,
                    record_sha256,
                    ..
                },
            ..
        } = service
            .finalize_operational_recovery("checkpoint", selection.clone(), commit, None)
            .unwrap()
        else {
            panic!("finalization");
        };
        let proof = operational_recovery_finalization::DeliverySelection {
            window_id: selection.binding.window_id,
            scope,
            revision,
            record_sha256,
        };
        let query = |s: &AgentService| {
            s.tasks["checkpoint"]
                .core
                .relevant_experiences(
                    "profile",
                    &["a".repeat(64)],
                    &[],
                    "https://another-page.test",
                    10,
                )
                .unwrap()
        };
        assert!(query(&service).is_empty(), "assessment is not delivery");
        let commit = recovery_delivery_commit(&mut service, &proof);
        assert!(query(&service).is_empty(), "preparation is not delivery");
        let cancelled = AtomicBool::new(true);
        assert!(service
            .checkpoint_recovery_delivery("checkpoint", &proof, commit.clone(), Some(&cancelled))
            .is_err());
        assert!(query(&service).is_empty());
        let before = service.tasks["checkpoint"].core.state();
        service
            .checkpoint_recovery_delivery("checkpoint", &proof, commit.clone(), None)
            .unwrap();
        let rows = query(&service);
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].source, "user_assisted");
        assert!(rows[0].action_outcomes.iter().any(|o| o.source == "human"));
        assert!(rows[0]
            .action_outcomes
            .iter()
            .any(|o| o.source == "unknown"));
        assert_eq!(
            serde_json::to_value(before).unwrap(),
            serde_json::to_value(service.tasks["checkpoint"].core.state()).unwrap()
        );
        service
            .checkpoint_recovery_delivery("checkpoint", &proof, commit, None)
            .unwrap();
        assert_eq!(query(&service).len(), 1);
        assert!(service.tasks["checkpoint"]
            .core
            .relevant_experiences("other-profile", &["a".repeat(64)], &[], "", 10)
            .unwrap()
            .is_empty());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovered_learning_write_failure_preserves_delivery_and_exact_retry_can_learn() {
        let (root, mut service, proof) = ready_recovery_delivery(true);
        let file = root.join("unavailable-learning.sqlite3");
        let task = service.tasks.get_mut("checkpoint").unwrap();
        task.core
            .open_session_memory(file.to_str().unwrap())
            .unwrap();
        let tokens = task.objective_tokens.clone();
        assert!(!tokens.is_empty());
        let db = rusqlite::Connection::open(&file).unwrap();
        db.execute_batch("CREATE TRIGGER deny_learning BEFORE INSERT ON verified_agent_experiences BEGIN SELECT RAISE(ABORT, 'unavailable'); END;").unwrap();
        let commit = recovery_delivery_commit(&mut service, &proof);
        let result = service
            .checkpoint_recovery_delivery("checkpoint", &proof, commit.clone(), None)
            .unwrap();
        let CheckpointReply::Committed { revision, .. } = result else {
            panic!("committed delivery");
        };
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            revision
        );
        assert!(service.tasks["checkpoint"]
            .core
            .relevant_experiences("profile", &tokens, &[], "", 10)
            .unwrap()
            .is_empty());
        db.execute_batch("DROP TRIGGER deny_learning;").unwrap();
        service
            .checkpoint_recovery_delivery("checkpoint", &proof, commit, None)
            .unwrap();
        assert_eq!(
            service.tasks["checkpoint"]
                .core
                .relevant_experiences("profile", &tokens, &[], "", 10)
                .unwrap()
                .len(),
            1
        );
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            revision
        );
        drop(db);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovered_delivery_requires_exact_completed_receipt_and_terminal_commit_is_idempotent() {
        let (root, mut service, proof) = ready_recovery_delivery(true);
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let commit = recovery_delivery_commit(&mut service, &proof);
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            before.revision
        );
        let result = service
            .checkpoint_recovery_delivery("checkpoint", &proof, commit.clone(), None)
            .unwrap();
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(after.revision, before.revision + 1);
        assert_eq!(
            after.checkpoint.state().disposition,
            oyvyo_core::operational_checkpoint::CheckpointDisposition::Completed
        );
        assert_eq!(
            after.checkpoint.state().budget,
            before.checkpoint.state().budget
        );
        assert!(service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .iter()
            .all(|e| e.task_id != "checkpoint"));
        let retry = service
            .checkpoint_recovery_delivery("checkpoint", &proof, commit, None)
            .unwrap();
        assert_eq!(
            serde_json::to_value(result).unwrap(),
            serde_json::to_value(retry).unwrap()
        );
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            after.revision
        );
        assert!(service
            .checkpoint_recovery_delivery(
                "checkpoint",
                &proof,
                CheckpointRequest::Prepare { storage: normal() },
                None
            )
            .is_err());
        assert_eq!(service.tasks["checkpoint"].core.state().status, "Completed");
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovered_delivery_rejects_stale_owner_pending_goal_scope_and_cancel_without_writing() {
        let (root, mut service, proof) = ready_recovery_delivery(true);
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap()
            .revision;
        for n in 0..6 {
            let mut p = proof.clone();
            match n {
                0 => p.window_id = "other".into(),
                1 => p.scope.generation += 1,
                2 => p.revision += 1,
                3 => p.record_sha256 = "0".repeat(64),
                4 => p.scope.tab_id = "other".into(),
                _ => p.scope.profile_id = "other".into(),
            };
            assert!(service
                .checkpoint_recovery_delivery(
                    "checkpoint",
                    &p,
                    CheckpointRequest::Prepare { storage: normal() },
                    None
                )
                .is_err());
        }
        assert!(service
            .checkpoint_recovery_delivery(
                "checkpoint",
                &proof,
                CheckpointRequest::Prepare { storage: private() },
                None
            )
            .is_err());
        assert!(service
            .checkpoint_recovery_delivery(
                "checkpoint",
                &proof,
                CheckpointRequest::Prepare { storage: normal() },
                Some(&AtomicBool::new(true))
            )
            .is_err());
        service
            .tasks
            .get_mut("checkpoint")
            .unwrap()
            .instruction
            .push_str("changed source");
        assert!(service
            .checkpoint_recovery_delivery(
                "checkpoint",
                &proof,
                CheckpointRequest::Prepare { storage: normal() },
                None
            )
            .is_err());
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            before
        );
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
        let (root, mut service, proof) = ready_recovery_delivery(false);
        assert!(service
            .checkpoint_recovery_delivery(
                "checkpoint",
                &proof,
                CheckpointRequest::Prepare { storage: normal() },
                None
            )
            .is_err());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
        let (root, mut service, proof) = ready_recovery_delivery(true);
        service
            .scope_cancellations
            .lock()
            .unwrap()
            .request_release(&normal())
            .unwrap();
        assert!(service
            .checkpoint_recovery_delivery(
                "checkpoint",
                &proof,
                CheckpointRequest::Prepare { storage: normal() },
                None
            )
            .is_err());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovered_delivery_commit_obeys_cas_and_cancel_before_write() {
        let (root, mut service, proof) = ready_recovery_delivery(true);
        let commit = recovery_delivery_commit(&mut service, &proof);
        let before = proof.revision;
        let flag = Arc::new(AtomicBool::new(false));
        let captured = flag.clone();
        service.operational_checkpoints.before_write =
            Some(Box::new(move || captured.store(true, Ordering::Relaxed)));
        assert!(service
            .checkpoint_recovery_delivery("checkpoint", &proof, commit.clone(), Some(&flag))
            .is_err());
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            before
        );
        let file = root.join("profiles/profile/agent-operational.sqlite3");
        service.operational_checkpoints.before_write = Some(Box::new(move || {
            let db = rusqlite::Connection::open(file).unwrap();
            db.execute("UPDATE checkpoints SET revision=revision+1", [])
                .unwrap();
        }));
        assert!(service
            .checkpoint_recovery_delivery("checkpoint", &proof, commit, None)
            .is_err());
        assert_ne!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .checkpoint
                .state()
                .disposition,
            oyvyo_core::operational_checkpoint::CheckpointDisposition::Completed
        );
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovered_delivery_wire_requires_ack_exclusive_proof_and_blocks_ordinary_terminal_checkpoint(
    ) {
        let (root, mut service, proof) = ready_recovery_delivery(true);
        let mut value = serde_json::json!({"protocol_version":2,"request_id":"delivery","type":"agent_checkpoint","payload":{"task_id":"checkpoint","checkpoint":{"phase":"prepare","storage":normal()},"recovery_delivery":proof}});
        assert!(validate_request(
            &serde_json::from_value::<RequestEnvelope>(value.clone()).unwrap()
        )
        .is_err());
        value["include_task_acknowledgement"] = true.into();
        assert!(validate_request(
            &serde_json::from_value::<RequestEnvelope>(value.clone()).unwrap()
        )
        .is_ok());
        value["payload"]["dispatch_action_id"] = "old-command".into();
        assert!(validate_request(
            &serde_json::from_value::<RequestEnvelope>(value.clone()).unwrap()
        )
        .is_err());
        value["payload"]
            .as_object_mut()
            .unwrap()
            .remove("dispatch_action_id");
        value["payload"]["recovery_delivery"]["command"] = "click".into();
        assert!(serde_json::from_value::<RequestEnvelope>(value.clone()).is_err());
        value["payload"]
            .as_object_mut()
            .unwrap()
            .remove("recovery_delivery");
        let request: RequestEnvelope = serde_json::from_value(value).unwrap();
        assert!(matches!(
            response_for_with_agent(request, &mut 0, &mut service)
                .0
                .response,
            Response::AgentRejected {
                code: "recovery_delivery_required",
                ..
            }
        ));
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            proof.revision
        );
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    fn continued_completion() -> (
        PathBuf,
        AgentService,
        operational_recovery_finalization::Selection,
    ) {
        let (root, mut service, selection) = ready_recovery_finalization(false);
        let commit = recovery_finalization_commit(&mut service, &selection);
        service
            .finalize_operational_recovery("checkpoint", selection.clone(), commit, None)
            .unwrap();
        let tab = service.tasks["checkpoint"].tab_id.clone();
        let generation = service.tasks["checkpoint"]
            .observation
            .as_ref()
            .unwrap()
            .generation
            + 1;
        assert!(matches!(
            service.observe(
                "checkpoint".into(),
                "profile".into(),
                tab,
                generation,
                "https://example.test/fresh".into(),
                "Public".into(),
                "Continued public receipt".into(),
                vec![],
                vec![]
            ),
            Response::AgentObserved { .. }
        ));
        let fingerprint = service.tasks["checkpoint"]
            .observation
            .as_ref()
            .unwrap()
            .fingerprint
            .clone();
        let assessment:TaskCompletionAssessment=serde_json::from_value(serde_json::json!({"task_id":"checkpoint","objective_revision":selection.binding.objective_revision,"action_id":null,"generation":generation,"observation_fingerprint":fingerprint,
            "completed":true,"status":"complete","reconciliation_version":1,"next_requirement":null,"assessor":"local_reasoning","evidence":[{"generation":generation,"source":"page_observation","fingerprint":fingerprint}],"quote":"Continued public receipt","explanation":"Current source supports requested delivery"})).unwrap();
        assert!(matches!(
            service.assess_completion("checkpoint".into(), assessment),
            Response::AgentCompletionAssessed {
                completed: true,
                ..
            }
        ));
        (root, service, selection)
    }
    fn continued_checkpoint(service: &mut AgentService, checkpoint: CheckpointRequest) -> Response {
        let envelope:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"continued-checkpoint","include_task_acknowledgement":true,"type":"agent_checkpoint","payload":{"task_id":"checkpoint","checkpoint":checkpoint}})).unwrap();
        assert!(validate_request(&envelope).is_ok());
        response_for_with_agent(envelope, &mut 0, service)
            .0
            .response
    }
    #[test]
    fn continued_recovery_completion_stays_recoverable_until_fresh_receipt_delivery() {
        let (root, mut service, original) = continued_completion();
        assert!(service.tasks["checkpoint"]
            .recovery_finalization
            .as_ref()
            .unwrap()
            .delivery
            .is_none());
        assert!(service.tasks["checkpoint"]
            .experience_outcomes
            .iter()
            .all(|e| e.action_type != "finish"));
        let Response::AgentCheckpointResult {
            result,
            recovered_delivery: None,
        } = continued_checkpoint(
            &mut service,
            CheckpointRequest::Prepare { storage: normal() },
        )
        else {
            panic!("prepare")
        };
        let commit = commit_from(result);
        let Response::AgentCheckpointResult {
            result,
            recovered_delivery: Some(proof),
        } = continued_checkpoint(&mut service, commit.clone())
        else {
            panic!("completion checkpoint")
        };
        assert_eq!(proof.scope.generation, original.generation + 1);
        assert_eq!(service.tasks["checkpoint"].core.state().status, "Completed");
        let saved = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(
            saved.checkpoint.state().disposition,
            oyvyo_core::operational_checkpoint::CheckpointDisposition::Suspended
        );
        assert_eq!(
            saved.checkpoint.state().last_delivery,
            Some(TaskCompletionStatus::Complete)
        );
        assert_eq!(
            serde_json::to_value(&saved.checkpoint).unwrap()["history"]
                ["requires_independent_recovery"],
            true
        );
        assert!(service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .iter()
            .any(|e| e.task_id == "checkpoint"));
        let Response::AgentCheckpointResult {
            result: retry,
            recovered_delivery: Some(retry_proof),
        } = continued_checkpoint(&mut service, commit)
        else {
            panic!("exact capture retry")
        };
        assert_eq!(proof, retry_proof);
        assert_eq!(
            serde_json::to_value(result).unwrap(),
            serde_json::to_value(retry).unwrap()
        );
        let delivered = recovery_delivery_commit(&mut service, &proof);
        service
            .checkpoint_recovery_delivery("checkpoint", &proof, delivered.clone(), None)
            .unwrap();
        let terminal = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(
            terminal.checkpoint.state().disposition,
            oyvyo_core::operational_checkpoint::CheckpointDisposition::Completed
        );
        assert_eq!(
            terminal.checkpoint.state().budget,
            saved.checkpoint.state().budget
        );
        service
            .checkpoint_recovery_delivery("checkpoint", &proof, delivered, None)
            .unwrap();
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            terminal.revision
        );
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn continued_completion_rejects_original_recovery_receipt_and_stale_current_scope() {
        let (root, mut service, original) = continued_completion();
        let done = service.tasks["checkpoint"]
            .recovery_finalization
            .as_ref()
            .unwrap();
        let CheckpointReply::Committed {
            revision,
            record_sha256,
            ..
        } = &done.result
        else {
            panic!()
        };
        let old = operational_recovery_finalization::DeliverySelection {
            window_id: original.binding.window_id.clone(),
            scope: done.scope.clone(),
            revision: *revision,
            record_sha256: record_sha256.clone(),
        };
        assert!(service
            .checkpoint_recovery_delivery(
                "checkpoint",
                &old,
                CheckpointRequest::Prepare { storage: normal() },
                None
            )
            .is_err());
        let Response::AgentCheckpointResult { result, .. } = continued_checkpoint(
            &mut service,
            CheckpointRequest::Prepare { storage: normal() },
        ) else {
            panic!()
        };
        let commit = commit_from(result);
        let Response::AgentCheckpointResult {
            recovered_delivery: Some(proof),
            ..
        } = continued_checkpoint(&mut service, commit)
        else {
            panic!()
        };
        let mut stale = proof.clone();
        stale.scope.generation -= 1;
        assert!(service
            .checkpoint_recovery_delivery(
                "checkpoint",
                &stale,
                CheckpointRequest::Prepare { storage: normal() },
                None
            )
            .is_err());
        assert!(matches!(
            continued_checkpoint(
                &mut service,
                CheckpointRequest::Prepare { storage: normal() }
            ),
            Response::AgentRejected {
                code: "recovery_delivery_required",
                ..
            }
        ));
        service
            .tasks
            .get_mut("checkpoint")
            .unwrap()
            .planning_calls_used += 1;
        assert!(service
            .checkpoint_recovery_delivery(
                "checkpoint",
                &proof,
                CheckpointRequest::Prepare { storage: normal() },
                None
            )
            .is_err());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn continued_completion_write_failure_does_not_bind_or_retire_recovery() {
        let (root, mut service, _) = continued_completion();
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap()
            .revision;
        let Response::AgentCheckpointResult { result, .. } = continued_checkpoint(
            &mut service,
            CheckpointRequest::Prepare { storage: normal() },
        ) else {
            panic!()
        };
        let commit = commit_from(result);
        let flag = Arc::new(AtomicBool::new(false));
        let captured = flag.clone();
        service.operational_checkpoints.before_write =
            Some(Box::new(move || captured.store(true, Ordering::Relaxed)));
        let task = &service.tasks["checkpoint"];
        assert!(service
            .operational_checkpoints
            .handle_cancellable(task, commit, Some(&flag), None)
            .is_err());
        assert!(service.tasks["checkpoint"]
            .recovery_finalization
            .as_ref()
            .unwrap()
            .delivery
            .is_none());
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            before
        );
        assert_eq!(service.tasks["checkpoint"].core.state().status, "Completed");
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn completed_owner_release_preserves_recoverable_row_and_explicit_reclaim_without_restart() {
        use operational_recovery_finalization::ReleaseDisposition;
        let (root, mut service, proof) = ready_recovery_delivery(true);
        let original_source = service.tasks["checkpoint"]
            .recovery_finalization
            .as_ref()
            .unwrap()
            .selection
            .binding
            .clone();
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let result = service.release_recovered_delivery(&proof, None).unwrap();
        assert_eq!(result.disposition, ReleaseDisposition::Recoverable);
        assert_eq!(result.revision, before.revision);
        assert!(service.tasks.is_empty());
        assert!(!service
            .operational_checkpoints
            .bindings
            .contains_key("checkpoint"));
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.checkpoint, after.checkpoint);
        assert_eq!(
            service.release_recovered_delivery(&proof, None).unwrap(),
            result
        );
        let entry = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        assert!(!entry.active_owner);
        assert_eq!(entry.budget, before.checkpoint.state().budget);
        assert_eq!(original_source.objective_revision, entry.objective_revision);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn completed_owner_release_distinguishes_terminal_commit_and_lost_release_ack() {
        use operational_recovery_finalization::ReleaseDisposition;
        let (root, mut service, proof) = ready_recovery_delivery(true);
        let commit = recovery_delivery_commit(&mut service, &proof);
        service
            .checkpoint_recovery_delivery("checkpoint", &proof, commit, None)
            .unwrap();
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let released = service.release_recovered_delivery(&proof, None).unwrap();
        assert_eq!(released.disposition, ReleaseDisposition::Delivered);
        assert_eq!(released.revision, proof.revision + 1);
        assert_eq!(
            service.release_recovered_delivery(&proof, None).unwrap(),
            released
        );
        assert!(service.tasks.is_empty());
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.checkpoint, after.checkpoint);
        assert_eq!(before.revision, after.revision);
        assert!(service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .is_empty());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn continued_completion_release_preserves_all_current_consumed_counters() {
        let (root, mut service, _) = continued_completion();
        let Response::AgentCheckpointResult { result, .. } = continued_checkpoint(
            &mut service,
            CheckpointRequest::Prepare { storage: normal() },
        ) else {
            panic!("prepare")
        };
        let Response::AgentCheckpointResult {
            recovered_delivery: Some(proof),
            ..
        } = continued_checkpoint(&mut service, commit_from(result))
        else {
            panic!("completion receipt")
        };
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        service.release_recovered_delivery(&proof, None).unwrap();
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.checkpoint, after.checkpoint);
        assert_eq!(before.revision, after.revision);
        assert!(service.tasks.is_empty());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn completed_owner_release_refuses_stale_selection_budget_cancel_and_changed_journal() {
        let (root, mut service, proof) = ready_recovery_delivery(true);
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        for n in 0..6 {
            let mut p = proof.clone();
            match n {
                0 => p.scope.generation += 1,
                1 => p.scope.profile_id = "other".into(),
                2 => p.scope.tab_id = "other".into(),
                3 => p.window_id = "other".into(),
                4 => p.revision += 1,
                _ => p.record_sha256 = "0".repeat(64),
            };
            assert!(service.release_recovered_delivery(&p, None).is_err());
        }
        assert!(service
            .release_recovered_delivery(&proof, Some(&AtomicBool::new(true)))
            .is_err());
        service
            .tasks
            .get_mut("checkpoint")
            .unwrap()
            .planning_calls_used += 1;
        assert!(service.release_recovered_delivery(&proof, None).is_err());
        service
            .tasks
            .get_mut("checkpoint")
            .unwrap()
            .planning_calls_used -= 1;
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .checkpoint,
            before.checkpoint
        );
        let mut changed = serde_json::to_value(&before.checkpoint).unwrap();
        changed["state"]["budget"]["planning_used"] =
            serde_json::json!(before.checkpoint.state().budget.planning_used + 1);
        changed["state"]["disposition"] = serde_json::json!("completed");
        changed["history"]["requires_independent_recovery"] = serde_json::json!(false);
        let changed: NativeCheckpoint = serde_json::from_value(changed).unwrap();
        service
            .operational_checkpoints
            .journals
            .get_mut(&normal())
            .unwrap()
            .save(&changed, before.revision)
            .unwrap();
        assert_eq!(
            service
                .release_recovered_delivery(&proof, None)
                .unwrap_err(),
            "release durable owner metadata mismatch"
        );
        assert!(service.tasks.contains_key("checkpoint"));
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn completed_release_retry_never_removes_a_new_explicit_admission() {
        let (root, mut service, proof) = ready_recovery_delivery(true);
        // Preserve the actual source contract, then use the current catalog for
        // a new explicit claim with the same task ID after retirement.
        let (other_root, other, receipt) = recovery_observation_fixture();
        let mut request = receipt.source.clone();
        drop(other);
        std::fs::remove_dir_all(other_root).unwrap();
        service.release_recovered_delivery(&proof, None).unwrap();
        let entry = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        request.revision = entry.revision;
        request.record_sha256 = entry.record_sha256;
        request.objective_revision = entry.objective_revision;
        request.expected_budget = entry.budget.clone();
        request.expected_stage = entry.stage;
        request.expected_missing_input = entry.needs_user_input;
        let next = service
            .admit_operational_recovery("checkpoint", request, None)
            .unwrap();
        assert_eq!(next.budget, entry.budget);
        assert!(service.release_recovered_delivery(&proof, None).is_err());
        assert_eq!(
            service.tasks["checkpoint"]
                .recovery_admission
                .as_ref()
                .unwrap()
                .receipt
                .claimed_revision,
            next.claimed_revision
        );
        assert!(
            service
                .operational_checkpoints
                .recovery_catalog("profile", &service.tasks)
                .unwrap()
                .entries[0]
                .active_owner
        );
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn completed_release_protocol_has_no_task_ack_or_events_and_honors_reader_cancel() {
        let (root, mut service, proof) = ready_recovery_delivery(true);
        let value = serde_json::json!({"protocol_version":2,"request_id":"release-completed","include_task_acknowledgement":true,"type":"operational_recovery_delivery_release","payload":{"selection":proof}});
        let mut malformed = value.clone();
        malformed["payload"]["command"] = serde_json::json!("click");
        assert!(serde_json::from_value::<RequestEnvelope>(malformed).is_err());
        let request: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
        assert!(validate_request(&request).is_ok());
        track_request_cancellation_with_scope(
            &request,
            &service.task_cancellations,
            &service.request_cancellations,
            &service.scope_cancellations,
        );
        service.request_cancellations.lock().unwrap()["release-completed"]
            .cancelled
            .store(true, Ordering::Relaxed);
        assert!(matches!(
            response_for_with_agent(request, &mut 0, &mut service)
                .0
                .response,
            Response::AgentRejected { .. }
        ));
        assert!(service.tasks.contains_key("checkpoint"));
        let mut value = value;
        value["request_id"] = "release-completed-positive".into();
        let request: RequestEnvelope = serde_json::from_value(value).unwrap();
        let response = response_for_with_agent(request, &mut 0, &mut service).0;
        assert!(matches!(
            response.response,
            Response::OperationalRecoveryDeliveryReleased { .. }
        ));
        assert!(
            response.task_acknowledgement.is_none()
                && response.recovery_context.is_none()
                && response.events.is_empty()
        );
        assert!(service.tasks.is_empty());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn completed_release_metadata_retry_cache_is_bounded_and_revoked_with_profile() {
        use operational_recovery_finalization::{DeliveryRelease, ReleaseDisposition};
        let (root, mut service, proof) = ready_recovery_delivery(true);
        for n in 0..32 {
            let mut old = proof.clone();
            old.scope.task_id = format!("retired-{n}");
            service
                .operational_checkpoints
                .delivery_releases
                .push_back(DeliveryRelease {
                    schema_version: 1,
                    revision: old.revision,
                    record_sha256: old.record_sha256.clone(),
                    selection: old,
                    disposition: ReleaseDisposition::Recoverable,
                });
        }
        service.release_recovered_delivery(&proof, None).unwrap();
        assert_eq!(service.operational_checkpoints.delivery_releases.len(), 32);
        assert_eq!(
            service
                .operational_checkpoints
                .delivery_releases
                .front()
                .unwrap()
                .selection
                .scope
                .task_id,
            "retired-1"
        );
        service
            .operational_checkpoints
            .claim_revocation(&normal())
            .unwrap();
        assert!(service.release_recovered_delivery(&proof, None).is_err());
        service
            .operational_checkpoints
            .retire_storage(&normal())
            .unwrap();
        assert!(service.operational_checkpoints.delivery_releases.is_empty());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn recovery_abandonment_before_admission_is_read_only_and_requires_exact_existing_source() {
        use operational_recovery_admission::AbandonStage;
        let (root, mut service, admission) = recovery_admission_fixture();
        let before = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap();
        let result = service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .unwrap();
        assert_eq!(result.stage, AbandonStage::NotAdmitted);
        assert_eq!(result.revision, admission.revision);
        assert_eq!(result.record_sha256, admission.record_sha256);
        assert!(
            service.tasks.is_empty()
                && service.operational_checkpoints.bindings.is_empty()
                && service.operational_checkpoints.journals.is_empty()
        );
        assert_eq!(
            serde_json::to_value(before).unwrap(),
            serde_json::to_value(
                service
                    .operational_checkpoints
                    .recovery_catalog("profile", &service.tasks)
                    .unwrap()
            )
            .unwrap()
        );
        assert_eq!(
            result,
            service
                .abandon_operational_recovery("checkpoint", &admission, None)
                .unwrap()
        );
        let mut stale = admission.clone();
        stale.revision += 1;
        assert!(service
            .abandon_operational_recovery("checkpoint", &stale, None)
            .is_err());
        assert!(service
            .abandon_operational_recovery("absent", &admission, None)
            .is_err());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_abandonment_with_lost_admission_receipt_preserves_row_and_retries_exactly() {
        use operational_recovery_admission::AbandonStage;
        let (root, mut service, admission) = recovery_admission_fixture();
        service
            .admit_operational_recovery("checkpoint", admission.clone(), None)
            .unwrap();
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let flag = service.tasks["checkpoint"].cancelled.clone();
        let result = service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .unwrap();
        assert_eq!(result.stage, AbandonStage::Admitted);
        assert_eq!(result.revision, admission.revision + 1);
        assert!(
            flag.load(Ordering::Relaxed)
                && service.tasks.is_empty()
                && service.task_cancellations.lock().unwrap().is_empty()
        );
        assert!(
            service.operational_checkpoints.bindings.is_empty()
                && service
                    .operational_checkpoints
                    .planning_durable_tasks
                    .is_empty()
        );
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.checkpoint, after.checkpoint);
        assert_eq!(
            result,
            service
                .abandon_operational_recovery("checkpoint", &admission, None)
                .unwrap()
        );
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_abandonment_detaches_untouched_planning_or_completed_finalization_without_writing()
    {
        use operational_recovery_admission::AbandonStage;
        for complete in [false, true] {
            let (root, mut service, selection) = ready_recovery_finalization(complete);
            let admission = service.tasks["checkpoint"]
                .recovery_admission
                .as_ref()
                .unwrap()
                .receipt
                .source
                .clone();
            let commit = recovery_finalization_commit(&mut service, &selection);
            service
                .finalize_operational_recovery("checkpoint", selection, commit, None)
                .unwrap();
            let before = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            let result = service
                .abandon_operational_recovery("checkpoint", &admission, None)
                .unwrap();
            assert_eq!(result.stage, AbandonStage::Finalized);
            assert_eq!(result.revision, admission.revision + 2);
            assert!(service.tasks.is_empty());
            let after = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            assert_eq!(before.revision, after.revision);
            assert_eq!(before.checkpoint, after.checkpoint);
            assert_eq!(
                result,
                service
                    .abandon_operational_recovery("checkpoint", &admission, None)
                    .unwrap()
            );
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn recovery_abandonment_refuses_normal_loop_advance_and_durable_record_change() {
        for variant in 0..4 {
            let (root, mut service, selection) = ready_recovery_finalization(false);
            let admission = service.tasks["checkpoint"]
                .recovery_admission
                .as_ref()
                .unwrap()
                .receipt
                .source
                .clone();
            let commit = recovery_finalization_commit(&mut service, &selection);
            service
                .finalize_operational_recovery("checkpoint", selection.clone(), commit, None)
                .unwrap();
            match variant {
                0 => {
                    service
                        .tasks
                        .get_mut("checkpoint")
                        .unwrap()
                        .planning_calls_used += 1
                }
                1 => {
                    service.observe(
                        "checkpoint".into(),
                        "profile".into(),
                        "fresh-tab".into(),
                        selection.generation + 1,
                        "https://example.test".into(),
                        "Public".into(),
                        "Public".into(),
                        vec![],
                        vec![],
                    );
                }
                2 => {
                    let saved = service.operational_checkpoints.journals[&normal()]
                        .load("checkpoint")
                        .unwrap()
                        .unwrap();
                    service
                        .operational_checkpoints
                        .journals
                        .get_mut(&normal())
                        .unwrap()
                        .save(&saved.checkpoint, saved.revision)
                        .unwrap();
                }
                _ => {
                    service.tasks.get_mut("checkpoint").unwrap().window_id =
                        Some("new-window".into())
                }
            }
            assert!(service
                .abandon_operational_recovery("checkpoint", &admission, None)
                .is_err());
            assert!(service.tasks.contains_key("checkpoint"));
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn recovery_abandonment_old_source_and_cached_receipt_cannot_retire_readmitted_owner() {
        let (root, mut service, admission) = recovery_admission_fixture();
        service
            .admit_operational_recovery("checkpoint", admission.clone(), None)
            .unwrap();
        service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .unwrap();
        let entry = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        let mut next = admission.clone();
        next.revision = entry.revision;
        next.record_sha256 = entry.record_sha256;
        next.expected_budget = entry.budget;
        next.expected_stage = entry.stage;
        next.expected_missing_input = entry.needs_user_input;
        let receipt = service
            .admit_operational_recovery("checkpoint", next.clone(), None)
            .unwrap();
        assert!(service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .is_err());
        assert_eq!(
            service.tasks["checkpoint"]
                .recovery_admission
                .as_ref()
                .unwrap()
                .receipt
                .claimed_revision,
            receipt.claimed_revision
        );
        service
            .abandon_operational_recovery("checkpoint", &next, None)
            .unwrap();
        assert!(service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .is_err());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_abandonment_cancel_stale_source_live_budget_and_revocation_are_conservative() {
        let (root, mut service, admission) = recovery_admission_fixture();
        service
            .admit_operational_recovery("checkpoint", admission.clone(), None)
            .unwrap();
        assert!(service
            .abandon_operational_recovery("checkpoint", &admission, Some(&AtomicBool::new(true)))
            .is_err());
        for variant in 0..5 {
            let mut bad = admission.clone();
            match variant {
                0 => bad.target.window_id = "other".into(),
                1 => bad.target.tab_id = "other".into(),
                2 => bad.record_sha256 = "0".repeat(64),
                3 => bad.expected_budget.planning_used += 1,
                _ => bad.profile_id = "other".into(),
            };
            assert!(service
                .abandon_operational_recovery("checkpoint", &bad, None)
                .is_err());
        }
        service
            .tasks
            .get_mut("checkpoint")
            .unwrap()
            .planning_calls_used += 1;
        assert!(service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .is_err());
        service
            .tasks
            .get_mut("checkpoint")
            .unwrap()
            .planning_calls_used -= 1;
        assert!(service.tasks.contains_key("checkpoint"));
        service
            .operational_checkpoints
            .claim_revocation(&normal())
            .unwrap();
        assert!(service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .is_err());
        assert!(service.tasks.contains_key("checkpoint"));
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_abandonment_missing_corrupt_and_terminal_sources_are_not_empty_success() {
        for variant in 0..3 {
            let (root, mut service, admission) = recovery_admission_fixture();
            if variant == 0 {
                std::fs::remove_file(root.join("profiles/profile/agent-operational.sqlite3"))
                    .unwrap();
            } else {
                let db = rusqlite::Connection::open(
                    root.join("profiles/profile/agent-operational.sqlite3"),
                )
                .unwrap();
                if variant == 1 {
                    db.execute(
                        "UPDATE checkpoints SET checksum='corrupt',previous_checksum='corrupt'",
                        [],
                    )
                    .unwrap();
                } else {
                    db.execute("DELETE FROM checkpoints", []).unwrap();
                }
            }
            assert!(service
                .abandon_operational_recovery("checkpoint", &admission, None)
                .is_err());
            assert!(
                service.tasks.is_empty()
                    && service
                        .operational_checkpoints
                        .abandoned_attempts
                        .is_empty()
            );
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
        let (root, mut service, proof) = ready_recovery_delivery(true);
        let admission = service.tasks["checkpoint"]
            .recovery_finalization
            .as_ref()
            .unwrap()
            .admission_source
            .clone();
        let commit = recovery_delivery_commit(&mut service, &proof);
        service
            .checkpoint_recovery_delivery("checkpoint", &proof, commit, None)
            .unwrap();
        assert!(service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .is_err());
        assert!(service.tasks.contains_key("checkpoint"));
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_abandonment_cache_is_bounded_and_retired_with_profile() {
        use operational_recovery_admission::{AbandonReceipt, AbandonStage};
        let (root, mut service, admission) = recovery_admission_fixture();
        service
            .admit_operational_recovery("checkpoint", admission.clone(), None)
            .unwrap();
        for n in 0..32 {
            service
                .operational_checkpoints
                .abandoned_attempts
                .push_back(AbandonReceipt {
                    schema_version: 1,
                    task_id: format!("old-{n}"),
                    admission: admission.clone(),
                    stage: AbandonStage::Admitted,
                    revision: admission.revision + 1,
                    record_sha256: "0".repeat(64),
                });
        }
        service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .unwrap();
        assert_eq!(service.operational_checkpoints.abandoned_attempts.len(), 32);
        assert_eq!(
            service
                .operational_checkpoints
                .abandoned_attempts
                .front()
                .unwrap()
                .task_id,
            "old-1"
        );
        service
            .operational_checkpoints
            .retire_storage(&normal())
            .unwrap();
        assert!(service
            .operational_checkpoints
            .abandoned_attempts
            .is_empty());
        assert!(service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .is_err());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn recovery_abandonment_protocol_is_closed_administrative_and_cancelable_without_task_ack() {
        let (root, mut service, admission) = recovery_admission_fixture();
        service
            .admit_operational_recovery("checkpoint", admission.clone(), None)
            .unwrap();
        let value = serde_json::json!({"protocol_version":2,"request_id":"abandon","type":"operational_recovery_abandon","payload":{"task_id":"checkpoint","admission":admission}});
        let mut extra = value.clone();
        extra["payload"]["receipt"] = true.into();
        assert!(serde_json::from_value::<RequestEnvelope>(extra).is_err());
        let mut bad = value.clone();
        bad["payload"]["admission"]["record_sha256"] = "bad".into();
        assert!(validate_request(&serde_json::from_value(bad).unwrap()).is_err());
        let request: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
        assert!(validate_request(&request).is_ok());
        track_request_cancellation(
            &request,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        service.request_cancellations.lock().unwrap()["abandon"]
            .cancelled
            .store(true, Ordering::Relaxed);
        assert!(matches!(
            response_for_with_agent(request, &mut 0, &mut service)
                .0
                .response,
            Response::AgentRejected { .. }
        ));
        assert!(service.tasks.contains_key("checkpoint"));
        let request: RequestEnvelope = serde_json::from_value(value).unwrap();
        service.request_cancellations.lock().unwrap().clear();
        let reply = response_for_with_agent(request, &mut 0, &mut service).0;
        assert!(matches!(
            reply.response,
            Response::OperationalRecoveryAbandoned { .. }
        ));
        let encoded = serde_json::to_value(reply).unwrap();
        assert!(encoded
            .get("task_acknowledgement")
            .is_none_or(|v| v.is_null()));
        assert!(encoded.get("recovery_context").is_none_or(|v| v.is_null()));
        assert!(encoded["events"].as_array().is_none_or(|v| v.is_empty()));
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    fn interrupted_recovery_readback(
        complete: bool,
    ) -> (
        PathBuf,
        AgentService,
        operational_recovery_admission::AdmissionRequest,
        operational_recovery_finalization::Selection,
        CheckpointRequest,
    ) {
        let (root, mut service, selection) = ready_recovery_finalization(complete);
        let admission = service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .receipt
            .source
            .clone();
        let commit = recovery_finalization_commit(&mut service, &selection);
        let flag = Arc::new(AtomicBool::new(false));
        let captured = flag.clone();
        service.operational_checkpoints.after_recovery_commit =
            Some(Box::new(move || captured.store(true, Ordering::Relaxed)));
        assert_eq!(
            service
                .finalize_operational_recovery(
                    "checkpoint",
                    selection.clone(),
                    commit.clone(),
                    Some(&flag)
                )
                .unwrap_err(),
            "recovery finalization interrupted after commit"
        );
        assert_eq!(service.tasks["checkpoint"].core.state().status, "Suspended");
        assert!(service.tasks["checkpoint"].recovery_finalization.is_none());
        assert!(service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .durable_finalization
            .is_some());
        (root, service, admission, selection, commit)
    }
    #[test]
    fn durable_readback_allows_original_attempt_retirement_before_live_gate_installation() {
        use operational_recovery_admission::AbandonStage;
        for complete in [false, true] {
            let (root, mut service, admission, _, _) = interrupted_recovery_readback(complete);
            let before = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            assert_eq!(before.revision, admission.revision + 2);
            assert_eq!(
                before.checkpoint.state().disposition,
                CheckpointDisposition::Suspended
            );
            assert_eq!(before.checkpoint.state().budget, admission.expected_budget);
            let result = service
                .abandon_operational_recovery("checkpoint", &admission, None)
                .unwrap();
            assert_eq!(result.stage, AbandonStage::Finalized);
            assert_eq!(result.revision, before.revision);
            assert_eq!(result.record_sha256, digest(&before.checkpoint).unwrap());
            assert!(
                service.tasks.is_empty() && service.task_cancellations.lock().unwrap().is_empty()
            );
            assert!(!service
                .operational_checkpoints
                .bindings
                .contains_key("checkpoint"));
            let after = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            assert_eq!(before.checkpoint, after.checkpoint);
            assert_eq!(before.revision, after.revision);
            assert_eq!(
                result,
                service
                    .abandon_operational_recovery("checkpoint", &admission, None)
                    .unwrap()
            );
            let encoded = serde_json::to_string(&after.checkpoint).unwrap();
            assert!(!encoded.contains("durable_finalization"));
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn durable_readback_retirement_rejects_mutated_live_snapshot_and_missing_witness() {
        for variant in 0..5 {
            let (root, mut service, admission, _, _) = interrupted_recovery_readback(false);
            let before = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            let task = service.tasks.get_mut("checkpoint").unwrap();
            match variant {
                0 => task.planning_calls_used += 1,
                1 => task.window_id = Some("other-window".into()),
                2 => {
                    task.recovery_admission
                        .as_mut()
                        .unwrap()
                        .durable_finalization = None
                }
                3 => {
                    task.recovery_admission
                        .as_mut()
                        .unwrap()
                        .durable_finalization
                        .as_mut()
                        .unwrap()
                        .record_sha256 = "0".repeat(64)
                }
                _ => {
                    task.recovery_admission
                        .as_mut()
                        .unwrap()
                        .durable_finalization
                        .as_mut()
                        .unwrap()
                        .live_source_sha256 = "0".repeat(64)
                }
            }
            assert!(service
                .abandon_operational_recovery("checkpoint", &admission, None)
                .is_err());
            assert!(service.tasks.contains_key("checkpoint"));
            let after = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            assert_eq!(before.revision, after.revision);
            assert_eq!(before.checkpoint, after.checkpoint);
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn durable_readback_requires_fresh_independent_row_and_does_not_guess_from_revision() {
        for variant in 0..3 {
            let (root, mut service, admission, _, _) = interrupted_recovery_readback(false);
            let current = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            if variant == 0 {
                service
                    .operational_checkpoints
                    .journals
                    .get_mut(&normal())
                    .unwrap()
                    .save(&current.checkpoint, current.revision)
                    .unwrap();
            } else {
                let connection = rusqlite::Connection::open(
                    root.join("profiles/profile/agent-operational.sqlite3"),
                )
                .unwrap();
                if variant == 1 {
                    connection.execute("DELETE FROM checkpoints", []).unwrap();
                } else {
                    connection
                        .execute(
                            "UPDATE checkpoints SET checksum='corrupt',previous_checksum='corrupt'",
                            [],
                        )
                        .unwrap();
                }
            }
            assert!(service
                .abandon_operational_recovery("checkpoint", &admission, None)
                .is_err());
            assert!(service.tasks.contains_key("checkpoint"));
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn durable_readback_repeated_interruption_is_idempotent_and_keeps_execution_closed() {
        let (root, mut service, admission, selection, commit) =
            interrupted_recovery_readback(false);
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        for _ in 0..2 {
            let flag = Arc::new(AtomicBool::new(false));
            let captured = flag.clone();
            service.operational_checkpoints.after_recovery_commit =
                Some(Box::new(move || captured.store(true, Ordering::Relaxed)));
            assert!(service
                .finalize_operational_recovery(
                    "checkpoint",
                    selection.clone(),
                    commit.clone(),
                    Some(&flag)
                )
                .is_err());
            assert_eq!(service.tasks["checkpoint"].core.state().status, "Suspended");
            assert!(service.tasks["checkpoint"].core.current_nodes().is_empty());
            let after = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            assert_eq!(before.checkpoint, after.checkpoint);
            assert_eq!(before.revision, after.revision);
        }
        service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .unwrap();
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn durable_readback_retirement_respects_cancel_revocation_and_new_claim() {
        let (root, mut service, admission, _, _) = interrupted_recovery_readback(false);
        assert!(service
            .abandon_operational_recovery("checkpoint", &admission, Some(&AtomicBool::new(true)))
            .is_err());
        assert!(service.tasks.contains_key("checkpoint"));
        service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .unwrap();
        let entry = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        let mut next = admission.clone();
        next.revision = entry.revision;
        next.record_sha256 = entry.record_sha256;
        next.expected_budget = entry.budget;
        next.expected_stage = entry.stage;
        next.expected_missing_input = entry.needs_user_input;
        let receipt = service
            .admit_operational_recovery("checkpoint", next, None)
            .unwrap();
        assert!(service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .is_err());
        assert_eq!(
            service.tasks["checkpoint"]
                .recovery_admission
                .as_ref()
                .unwrap()
                .receipt
                .claimed_revision,
            receipt.claimed_revision
        );
        service
            .operational_checkpoints
            .claim_revocation(&normal())
            .unwrap();
        assert!(service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .is_err());
        assert!(service.tasks.contains_key("checkpoint"));
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn durable_readback_protocol_reconciles_rejected_commit_without_task_ack_or_journal_write() {
        let (root, mut service, selection) = ready_recovery_finalization(false);
        let admission = service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .receipt
            .source
            .clone();
        let commit = recovery_finalization_commit(&mut service, &selection);
        let request:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"interrupted-commit","include_task_acknowledgement":true,"type":"agent_checkpoint","payload":{"task_id":"checkpoint","checkpoint":commit,"recovery":selection}})).unwrap();
        track_request_cancellation(
            &request,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        let flag = service.request_cancellations.lock().unwrap()["interrupted-commit"]
            .cancelled
            .clone();
        service.operational_checkpoints.after_recovery_commit =
            Some(Box::new(move || flag.store(true, Ordering::Relaxed)));
        assert!(matches!(
            response_for_with_agent(request, &mut 0, &mut service)
                .0
                .response,
            Response::AgentRejected { .. }
        ));
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let request:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"reconcile-readback","type":"operational_recovery_abandon","payload":{"task_id":"checkpoint","admission":admission}})).unwrap();
        assert!(validate_request(&request).is_ok());
        track_request_cancellation(
            &request,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        let reply = response_for_with_agent(request, &mut 0, &mut service).0;
        assert!(
            matches!(reply.response,Response::OperationalRecoveryAbandoned{ref receipt} if receipt.stage==operational_recovery_admission::AbandonStage::Finalized)
        );
        let value = serde_json::to_value(reply).unwrap();
        assert!(value
            .get("task_acknowledgement")
            .is_none_or(|v| v.is_null()));
        assert!(value.get("recovery_context").is_none_or(|v| v.is_null()));
        assert!(value["events"].as_array().is_none_or(|v| v.is_empty()));
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.checkpoint, after.checkpoint);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    fn uncertain_finalization_write(
        complete: bool,
    ) -> (
        PathBuf,
        AgentService,
        operational_recovery_admission::AdmissionRequest,
        operational_recovery_finalization::Selection,
        CheckpointRequest,
    ) {
        let (root, mut service, selection) = ready_recovery_finalization(complete);
        let admission = service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .receipt
            .source
            .clone();
        let commit = recovery_finalization_commit(&mut service, &selection);
        service.operational_checkpoints.after_recovery_write =
            Some(Box::new(|| Err("fixture readback unavailable")));
        assert_eq!(
            service
                .finalize_operational_recovery(
                    "checkpoint",
                    selection.clone(),
                    commit.clone(),
                    None
                )
                .unwrap_err(),
            "fixture readback unavailable"
        );
        let task = &service.tasks["checkpoint"];
        assert_eq!(task.core.state().status, "Suspended");
        assert!(task.recovery_finalization.is_none());
        let context = task.recovery_admission.as_ref().unwrap();
        assert!(context.durable_finalization.is_none() && context.finalization_write.is_some());
        (root, service, admission, selection, commit)
    }
    #[test]
    fn finalization_write_sqlite_abort_reconciles_original_claim_without_assuming_rollback() {
        let (root, mut service, selection) = ready_recovery_finalization(false);
        let admission = service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .receipt
            .source
            .clone();
        let commit = recovery_finalization_commit(&mut service, &selection);
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let db =
            rusqlite::Connection::open(root.join("profiles/profile/agent-operational.sqlite3"))
                .unwrap();
        db.execute_batch("CREATE TRIGGER fixture_abort BEFORE UPDATE ON checkpoints BEGIN SELECT RAISE(ABORT,'fixture write failure'); END;").unwrap();
        assert_eq!(
            service
                .finalize_operational_recovery("checkpoint", selection, commit, None)
                .unwrap_err(),
            "checkpoint update failed"
        );
        let context = service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap();
        assert!(context.finalization_write.is_some() && context.durable_finalization.is_none());
        let result = service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .unwrap();
        assert_eq!(
            result.stage,
            operational_recovery_admission::AbandonStage::Admitted
        );
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.checkpoint, after.checkpoint);
        assert_eq!(after.checkpoint.state().budget, admission.expected_budget);
        drop(db);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn finalization_write_independent_read_confirms_committed_record_before_first_readback() {
        for complete in [false, true] {
            let (root, mut service, admission, _, _) = uncertain_finalization_write(complete);
            let before = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            let result = service
                .abandon_operational_recovery("checkpoint", &admission, None)
                .unwrap();
            assert_eq!(
                result.stage,
                operational_recovery_admission::AbandonStage::Finalized
            );
            assert_eq!(result.revision, admission.revision + 2);
            let after = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            assert_eq!(before.revision, after.revision);
            assert_eq!(before.checkpoint, after.checkpoint);
            assert_eq!(after.checkpoint.state().budget, admission.expected_budget);
            assert!(service.tasks.is_empty());
            assert_eq!(
                result,
                service
                    .abandon_operational_recovery("checkpoint", &admission, None)
                    .unwrap()
            );
            assert!(!serde_json::to_string(&after.checkpoint)
                .unwrap()
                .contains("finalization_write"));
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn finalization_write_rejects_missing_corrupt_or_different_record_at_expected_revision() {
        for variant in 0..3 {
            let (root, mut service, admission, _, _) = uncertain_finalization_write(false);
            let current = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            let db =
                rusqlite::Connection::open(root.join("profiles/profile/agent-operational.sqlite3"))
                    .unwrap();
            if variant == 0 {
                db.execute("DELETE FROM checkpoints", []).unwrap();
            } else if variant == 1 {
                db.execute(
                    "UPDATE checkpoints SET checksum='corrupt',previous_checksum='corrupt'",
                    [],
                )
                .unwrap();
            } else {
                let mut value = serde_json::to_value(&current.checkpoint).unwrap();
                value["state"]["budget"]["planning_used"] =
                    (admission.expected_budget.planning_used + 1).into();
                let changed: NativeCheckpoint = serde_json::from_value(value).unwrap();
                db.execute(
                    "UPDATE checkpoints SET payload=?1,checksum=?2",
                    rusqlite::params![
                        serde_json::to_string(&changed).unwrap(),
                        digest(&changed).unwrap()
                    ],
                )
                .unwrap();
                assert!(service
                    .operational_checkpoints
                    .recovery_catalog("profile", &service.tasks)
                    .is_ok());
            }
            assert!(service
                .abandon_operational_recovery("checkpoint", &admission, None)
                .is_err());
            assert!(service.tasks.contains_key("checkpoint"));
            drop(db);
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn finalization_write_rejects_changed_owner_or_absent_intent_without_fabricating_receipt() {
        for variant in 0..3 {
            let (root, mut service, admission, _, _) = uncertain_finalization_write(false);
            let before = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            let task = service.tasks.get_mut("checkpoint").unwrap();
            match variant {
                0 => task.recovery_admission.as_mut().unwrap().finalization_write = None,
                1 => task.planning_calls_used += 1,
                _ => {
                    task.recovery_admission
                        .as_mut()
                        .unwrap()
                        .finalization_write
                        .as_mut()
                        .unwrap()
                        .live_source_sha256 = "0".repeat(64)
                }
            };
            assert!(service
                .abandon_operational_recovery("checkpoint", &admission, None)
                .is_err());
            assert!(service.tasks.contains_key("checkpoint"));
            let after = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            assert_eq!(before.revision, after.revision);
            assert_eq!(before.checkpoint, after.checkpoint);
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn finalization_write_changed_retry_keeps_original_committed_intent_available() {
        let (root, mut service, admission, selection, mut commit) =
            uncertain_finalization_write(false);
        let expected = service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .finalization_write
            .as_ref()
            .unwrap()
            .record_sha256
            .clone();
        if let CheckpointRequest::Commit { texts, .. } = &mut commit {
            texts[0].text.push_str(" changed minimization");
        }
        assert!(service
            .finalize_operational_recovery("checkpoint", selection, commit, None)
            .is_err());
        assert_eq!(
            service.tasks["checkpoint"]
                .recovery_admission
                .as_ref()
                .unwrap()
                .finalization_write
                .as_ref()
                .unwrap()
                .record_sha256,
            expected
        );
        assert_eq!(
            service
                .abandon_operational_recovery("checkpoint", &admission, None)
                .unwrap()
                .stage,
            operational_recovery_admission::AbandonStage::Finalized
        );
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn finalization_write_exact_retry_installs_metadata_once_after_uncertain_or_aborted_write() {
        for aborted in [false, true] {
            let (root, mut service, selection) = ready_recovery_finalization(false);
            let commit = recovery_finalization_commit(&mut service, &selection);
            let claimed = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            let db =
                rusqlite::Connection::open(root.join("profiles/profile/agent-operational.sqlite3"))
                    .unwrap();
            if aborted {
                db.execute_batch("CREATE TRIGGER fixture_abort BEFORE UPDATE ON checkpoints BEGIN SELECT RAISE(ABORT,'fixture write failure'); END;").unwrap();
            } else {
                service.operational_checkpoints.after_recovery_write =
                    Some(Box::new(|| Err("fixture readback unavailable")));
            }
            assert!(service
                .finalize_operational_recovery(
                    "checkpoint",
                    selection.clone(),
                    commit.clone(),
                    None
                )
                .is_err());
            if aborted {
                db.execute_batch("DROP TRIGGER fixture_abort").unwrap();
            }
            assert!(
                matches!(service.finalize_operational_recovery("checkpoint",selection,commit,None).unwrap(),Response::AgentRecoveryFinalization{ref state,..} if state.status=="Planning"&&state.last_action.is_none())
            );
            let after = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            assert_eq!(after.revision, claimed.revision + 1);
            assert_eq!(
                after.checkpoint.state().budget,
                claimed.checkpoint.state().budget
            );
            assert!(service.tasks["checkpoint"].recovery_admission.is_none());
            drop(db);
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn finalization_write_cleanup_does_not_retire_a_new_claim() {
        let (root, mut service, admission, _, _) = uncertain_finalization_write(false);
        service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .unwrap();
        let entry = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        let mut next = admission.clone();
        next.revision = entry.revision;
        next.record_sha256 = entry.record_sha256;
        next.expected_budget = entry.budget;
        next.expected_stage = entry.stage;
        next.expected_missing_input = entry.needs_user_input;
        let receipt = service
            .admit_operational_recovery("checkpoint", next, None)
            .unwrap();
        assert!(service
            .abandon_operational_recovery("checkpoint", &admission, None)
            .is_err());
        assert_eq!(
            service.tasks["checkpoint"]
                .recovery_admission
                .as_ref()
                .unwrap()
                .receipt
                .claimed_revision,
            receipt.claimed_revision
        );
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn finalization_write_unchanged_claim_allows_fresh_dedicated_observation_then_retirement() {
        let (root, mut service, selection) = ready_recovery_finalization(false);
        let receipt = service.tasks["checkpoint"]
            .recovery_admission
            .as_ref()
            .unwrap()
            .receipt
            .clone();
        let commit = recovery_finalization_commit(&mut service, &selection);
        let db =
            rusqlite::Connection::open(root.join("profiles/profile/agent-operational.sqlite3"))
                .unwrap();
        db.execute_batch("CREATE TRIGGER fixture_abort BEFORE UPDATE ON checkpoints BEGIN SELECT RAISE(ABORT,'fixture write failure'); END;").unwrap();
        assert!(service
            .finalize_operational_recovery("checkpoint", selection.clone(), commit, None)
            .is_err());
        submit_recovery_value(
            &mut service,
            recovered_observation(&receipt, selection.generation + 1),
        );
        assert_eq!(
            service.tasks["checkpoint"]
                .observation
                .as_ref()
                .unwrap()
                .generation,
            selection.generation + 1
        );
        assert_eq!(
            service
                .abandon_operational_recovery("checkpoint", &receipt.source, None)
                .unwrap()
                .stage,
            operational_recovery_admission::AbandonStage::Admitted
        );
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .revision,
            receipt.claimed_revision
        );
        drop(db);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    fn interrupted_admission_intent(
        before_readback: bool,
    ) -> (
        PathBuf,
        AgentService,
        operational_recovery_admission::AdmissionRequest,
    ) {
        let (root, mut service, mut request) = recovery_admission_fixture();
        request.attempt_id = Some("attempt-original".into());
        if before_readback {
            service.operational_checkpoints.after_admission_write =
                Some(Box::new(|| Err("fixture claim read unavailable")));
            assert_eq!(
                service
                    .admit_operational_recovery("checkpoint", request.clone(), None)
                    .unwrap_err(),
                "fixture claim read unavailable"
            );
        } else {
            let flag = Arc::new(AtomicBool::new(false));
            let captured = flag.clone();
            service.operational_checkpoints.after_admission_commit =
                Some(Box::new(move || captured.store(true, Ordering::Relaxed)));
            assert_eq!(
                service
                    .admit_operational_recovery("checkpoint", request.clone(), Some(&flag))
                    .unwrap_err(),
                "recovery admission cancelled after durable claim"
            );
        }
        assert!(
            service.tasks.is_empty()
                && service.task_cancellations.lock().unwrap().is_empty()
                && service.operational_checkpoints.bindings.is_empty()
        );
        assert!(service
            .operational_checkpoints
            .admission_writes
            .contains_key("checkpoint"));
        (root, service, request)
    }
    #[test]
    fn admission_intent_reconciles_claim_without_live_owner_before_or_after_readback() {
        for before_readback in [false, true] {
            let (root, mut service, request) = interrupted_admission_intent(before_readback);
            let before = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            let result = service
                .abandon_operational_recovery("checkpoint", &request, None)
                .unwrap();
            assert_eq!(
                result.stage,
                operational_recovery_admission::AbandonStage::Admitted
            );
            assert_eq!(result.revision, request.revision + 1);
            assert!(service.operational_checkpoints.admission_writes.is_empty());
            let after = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            assert_eq!(before.revision, after.revision);
            assert_eq!(before.checkpoint, after.checkpoint);
            assert_eq!(after.checkpoint.state().budget, request.expected_budget);
            assert_eq!(
                result,
                service
                    .abandon_operational_recovery("checkpoint", &request, None)
                    .unwrap()
            );
            assert!(!serde_json::to_string(&after.checkpoint)
                .unwrap()
                .contains("attempt-original"));
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn admission_intent_exact_retry_installs_one_claim_without_budget_or_authorization_reset() {
        for before_readback in [false, true] {
            let (root, mut service, request) = interrupted_admission_intent(before_readback);
            let before = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            let receipt = service
                .admit_operational_recovery("checkpoint", request.clone(), None)
                .unwrap();
            assert_eq!(receipt.source, request);
            assert_eq!(receipt.claimed_revision, before.revision);
            assert_eq!(receipt.claimed_sha256, digest(&before.checkpoint).unwrap());
            assert!(service.operational_checkpoints.admission_writes.is_empty());
            let task = &service.tasks["checkpoint"];
            assert_eq!(task.core.state().status, "Suspended");
            assert_eq!(
                task.planning_calls_used,
                request.expected_budget.planning_used
            );
            assert!(
                task.pending_action.is_none()
                    && !task.pending_authorized
                    && task.permission_rules.is_empty()
                    && task.observation.is_none()
            );
            assert_eq!(
                service.operational_checkpoints.journals[&normal()]
                    .load("checkpoint")
                    .unwrap()
                    .unwrap()
                    .revision,
                before.revision
            );
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn admission_intent_sqlite_abort_and_same_source_new_attempt_cannot_share_cleanup_authority() {
        let (root, mut service, mut first) = recovery_admission_fixture();
        first.attempt_id = Some("attempt-original".into());
        let original = service
            .operational_checkpoints
            .recovery_catalog("profile", &service.tasks)
            .unwrap()
            .entries
            .remove(0);
        let db =
            rusqlite::Connection::open(root.join("profiles/profile/agent-operational.sqlite3"))
                .unwrap();
        db.execute_batch("CREATE TRIGGER fixture_claim_abort BEFORE UPDATE ON checkpoints BEGIN SELECT RAISE(ABORT,'fixture claim failure'); END;").unwrap();
        assert!(service
            .admit_operational_recovery("checkpoint", first.clone(), None)
            .is_err());
        assert_eq!(
            service
                .abandon_operational_recovery("checkpoint", &first, None)
                .unwrap()
                .stage,
            operational_recovery_admission::AbandonStage::NotAdmitted
        );
        let mut next = first.clone();
        next.attempt_id = Some("attempt-new".into());
        assert!(service
            .admit_operational_recovery("checkpoint", next.clone(), None)
            .is_err());
        // The old settled result must not remove a newer uninstalled intent.
        service
            .abandon_operational_recovery("checkpoint", &first, None)
            .unwrap();
        assert_eq!(
            service.operational_checkpoints.admission_writes["checkpoint"].source,
            next
        );
        db.execute_batch("DROP TRIGGER fixture_claim_abort")
            .unwrap();
        let receipt = service
            .admit_operational_recovery("checkpoint", next.clone(), None)
            .unwrap();
        assert_eq!(receipt.claimed_revision, original.revision + 1);
        assert!(service
            .abandon_operational_recovery("checkpoint", &first, None)
            .is_err());
        assert_eq!(
            service.tasks["checkpoint"]
                .recovery_admission
                .as_ref()
                .unwrap()
                .receipt
                .source
                .attempt_id,
            next.attempt_id
        );
        drop(db);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn admission_intent_requires_exact_record_source_and_cached_intent() {
        for variant in 0..5 {
            let (root, mut service, request) = interrupted_admission_intent(true);
            let mut selected = request.clone();
            match variant {
                0 => {
                    service
                        .operational_checkpoints
                        .admission_writes
                        .remove("checkpoint");
                }
                1 => selected.attempt_id = Some("different-attempt".into()),
                2 => {
                    let saved = service.operational_checkpoints.journals[&normal()]
                        .load("checkpoint")
                        .unwrap()
                        .unwrap();
                    service
                        .operational_checkpoints
                        .journals
                        .get_mut(&normal())
                        .unwrap()
                        .save(&saved.checkpoint, saved.revision)
                        .unwrap();
                }
                _ => {
                    let db = rusqlite::Connection::open(
                        root.join("profiles/profile/agent-operational.sqlite3"),
                    )
                    .unwrap();
                    if variant == 3 {
                        db.execute("DELETE FROM checkpoints", []).unwrap();
                    } else {
                        db.execute(
                            "UPDATE checkpoints SET checksum='corrupt',previous_checksum='corrupt'",
                            [],
                        )
                        .unwrap();
                    }
                }
            }
            assert!(service
                .abandon_operational_recovery("checkpoint", &selected, None)
                .is_err());
            assert!(service
                .admit_operational_recovery("checkpoint", selected, None)
                .is_err());
            assert!(service.tasks.is_empty());
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }
    #[test]
    fn admission_intent_capacity_revocation_and_profile_retirement_are_bounded() {
        let (root, mut service, request) = recovery_admission_fixture();
        for n in 0..32 {
            service.operational_checkpoints.admission_writes.insert(
                format!("pending-{n}"),
                operational_recovery_admission::AdmissionWriteIntent {
                    source: request.clone(),
                    revision: request.revision + 1,
                    record_sha256: "a".repeat(64),
                },
            );
        }
        assert!(service
            .admit_operational_recovery("checkpoint", request, None)
            .is_err());
        assert!(service.tasks.is_empty());
        assert_eq!(service.operational_checkpoints.admission_writes.len(), 32);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
        let (root, mut service, request) = interrupted_admission_intent(false);
        service
            .operational_checkpoints
            .claim_revocation(&normal())
            .unwrap();
        assert!(service
            .abandon_operational_recovery("checkpoint", &request, None)
            .is_err());
        assert!(service
            .admit_operational_recovery("checkpoint", request, None)
            .is_err());
        service
            .operational_checkpoints
            .retire_storage(&normal())
            .unwrap();
        assert!(service.operational_checkpoints.admission_writes.is_empty());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn admission_intent_rechecks_cancel_before_write_without_creating_claim_or_intent() {
        let (root, mut service, request) = recovery_admission_fixture();
        let flag = Arc::new(AtomicBool::new(false));
        let captured = flag.clone();
        service.operational_checkpoints.before_write =
            Some(Box::new(move || captured.store(true, Ordering::Relaxed)));
        assert_eq!(
            service
                .admit_operational_recovery("checkpoint", request.clone(), Some(&flag))
                .unwrap_err(),
            "recovery admission cancelled before claim"
        );
        assert!(
            service.operational_checkpoints.admission_writes.is_empty() && service.tasks.is_empty()
        );
        assert_eq!(
            service
                .operational_checkpoints
                .recovery_catalog("profile", &service.tasks)
                .unwrap()
                .entries[0]
                .revision,
            request.revision
        );
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn admission_intent_attempt_identity_is_optional_for_legacy_but_closed_and_correlated() {
        let (root, mut service, mut request) = recovery_admission_fixture();
        assert!(serde_json::to_value(&request)
            .unwrap()
            .get("attempt_id")
            .is_none());
        request.attempt_id = Some("attempt-private".into());
        assert!(request.validate().is_ok());
        let value = serde_json::json!({"protocol_version":2,"request_id":"admission-identity","include_task_acknowledgement":true,"type":"agent_recovery_admit","payload":{"task_id":"checkpoint","admission":request}});
        let packet: RequestEnvelope = serde_json::from_value(value.clone()).unwrap();
        assert!(validate_request(&packet).is_ok());
        let mut unknown = value.clone();
        unknown["payload"]["admission"]["arbitrary"] = true.into();
        assert!(serde_json::from_value::<RequestEnvelope>(unknown).is_err());
        let mut invalid = value;
        invalid["payload"]["admission"]["attempt_id"] = "../other".into();
        assert!(validate_request(&serde_json::from_value(invalid).unwrap()).is_err());
        let response = response_for_with_agent(packet, &mut 0, &mut service).0;
        assert!(
            matches!(response.response,Response::AgentRecoveryAdmitted{ref receipt,..} if receipt.source.attempt_id==Some("attempt-private".into()))
        );
        let saved = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert!(!serde_json::to_string(&saved.checkpoint)
            .unwrap()
            .contains("attempt-private"));
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn admission_intent_dispatcher_reconciles_cancelled_uninstalled_claim_without_task_ack() {
        let (root, mut service, mut admission) = recovery_admission_fixture();
        admission.attempt_id = Some("dispatcher-attempt".into());
        let packet:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"claim-interrupted","include_task_acknowledgement":true,"type":"agent_recovery_admit","payload":{"task_id":"checkpoint","admission":admission}})).unwrap();
        track_request_cancellation(
            &packet,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        let flag = service.request_cancellations.lock().unwrap()["claim-interrupted"]
            .cancelled
            .clone();
        service.operational_checkpoints.after_admission_commit =
            Some(Box::new(move || flag.store(true, Ordering::Relaxed)));
        assert!(matches!(
            response_for_with_agent(packet, &mut 0, &mut service)
                .0
                .response,
            Response::AgentRejected { .. }
        ));
        assert!(service.tasks.is_empty());
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let packet:RequestEnvelope=serde_json::from_value(serde_json::json!({"protocol_version":2,"request_id":"claim-retire","type":"operational_recovery_abandon","payload":{"task_id":"checkpoint","admission":admission}})).unwrap();
        track_request_cancellation(
            &packet,
            &service.task_cancellations,
            &service.request_cancellations,
        );
        let reply = response_for_with_agent(packet, &mut 0, &mut service).0;
        assert!(
            matches!(reply.response,Response::OperationalRecoveryAbandoned{ref receipt} if receipt.stage==operational_recovery_admission::AbandonStage::Admitted)
        );
        let value = serde_json::to_value(reply).unwrap();
        assert!(value
            .get("task_acknowledgement")
            .is_none_or(|v| v.is_null()));
        assert!(value.get("recovery_context").is_none_or(|v| v.is_null()));
        assert!(value["events"].as_array().is_none_or(|v| v.is_empty()));
        assert!(service.operational_checkpoints.admission_writes.is_empty());
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(before.revision, after.revision);
        assert_eq!(before.checkpoint, after.checkpoint);
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }

    fn ordinary_completion_fixture() -> (
        PathBuf,
        AgentService,
        operational_recovery_finalization::DeliverySelection,
    ) {
        // Reuse only a fixture's validated Completed core/observation/ledger;
        // remove recovery ownership before projecting an ordinary checkpoint.
        let (root, mut service, _) = ready_recovery_delivery(true);
        let task = service.tasks.get_mut("checkpoint").unwrap();
        task.recovery_finalization = None;
        task.completion_delivery_required = true;
        task.ordinary_completion_delivery = None;
        let commit = prepare(
            &mut service.operational_checkpoints,
            &service.tasks["checkpoint"],
            normal(),
        );
        let result = service
            .operational_checkpoints
            .handle(&service.tasks["checkpoint"], commit)
            .unwrap();
        let proof = bind_recovered_completion_delivery(
            service.tasks.get_mut("checkpoint").unwrap(),
            &result,
        )
        .unwrap()
        .unwrap();
        (root, service, proof)
    }
    #[test]
    fn ordinary_completed_checkpoint_requires_durable_delivery_without_recovery_lineage() {
        use oyvyo_core::operational_checkpoint::{CheckpointDisposition, CheckpointRecord};
        let (root, mut service, proof) = ordinary_completion_fixture();
        assert!(service.tasks["checkpoint"].recovery_finalization.is_none());
        assert!(service.tasks["checkpoint"]
            .ordinary_completion_delivery
            .is_some());
        assert_eq!(
            service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap()
                .checkpoint
                .state()
                .disposition,
            CheckpointDisposition::Suspended
        );
        service.prune_terminal_tasks();
        assert!(service.tasks.contains_key("checkpoint"));
        let commit = recovery_delivery_commit(&mut service, &proof);
        service
            .checkpoint_recovery_delivery("checkpoint", &proof, commit.clone(), None)
            .unwrap();
        service
            .checkpoint_recovery_delivery("checkpoint", &proof, commit, None)
            .unwrap();
        let row = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(row.revision, proof.revision + 1);
        assert_eq!(
            row.checkpoint.state().disposition,
            CheckpointDisposition::Completed
        );
        let release = service.release_recovered_delivery(&proof, None).unwrap();
        assert_eq!(
            release.disposition,
            operational_recovery_finalization::ReleaseDisposition::Delivered
        );
        assert!(!service.tasks.contains_key("checkpoint"));
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn ordinary_unconfirmed_owner_release_keeps_recoverable_checkpoint_and_budget() {
        use oyvyo_core::operational_checkpoint::{CheckpointDisposition, CheckpointRecord};
        let (root, mut service, proof) = ordinary_completion_fixture();
        let before = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        let release = service.release_recovered_delivery(&proof, None).unwrap();
        assert_eq!(
            release.disposition,
            operational_recovery_finalization::ReleaseDisposition::Recoverable
        );
        let after = service.operational_checkpoints.journals[&normal()]
            .load("checkpoint")
            .unwrap()
            .unwrap();
        assert_eq!(after.revision, before.revision);
        assert_eq!(
            after.checkpoint.state().budget,
            before.checkpoint.state().budget
        );
        assert_eq!(
            after.checkpoint.state().disposition,
            CheckpointDisposition::Suspended
        );
        assert!(service.tasks.is_empty());
        drop(service);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn ordinary_delivery_refuses_changed_window_source_budget_cancel_and_revision() {
        for mode in ["window", "source", "budget", "cancel", "revision"] {
            let (root, mut service, mut proof) = ordinary_completion_fixture();
            let before = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            if mode == "window" {
                proof.window_id = "other".into();
            }
            if mode == "revision" {
                proof.revision += 1;
            }
            if mode == "source" {
                service
                    .tasks
                    .get_mut("checkpoint")
                    .unwrap()
                    .instruction
                    .push_str(" changed");
            }
            if mode == "budget" {
                service
                    .tasks
                    .get_mut("checkpoint")
                    .unwrap()
                    .planning_calls_used += 1;
            }
            if mode == "cancel" {
                service.tasks["checkpoint"]
                    .cancelled
                    .store(true, Ordering::Relaxed);
            }
            assert!(service
                .checkpoint_recovery_delivery(
                    "checkpoint",
                    &proof,
                    CheckpointRequest::Prepare { storage: normal() },
                    None
                )
                .is_err());
            assert!(service.release_recovered_delivery(&proof, None).is_err());
            let after = service.operational_checkpoints.journals[&normal()]
                .load("checkpoint")
                .unwrap()
                .unwrap();
            assert_eq!(after.revision, before.revision);
            assert_eq!(after.checkpoint, before.checkpoint);
            drop(service);
            std::fs::remove_dir_all(root).unwrap();
        }
    }

    #[test]
    fn ordinary_delivery_mode_is_immutable_for_existing_task() {
        for initial in [false, true] {
            let mut service = AgentService::default();
            let mut value = serde_json::json!({"protocol_version":2,"request_id":"mode-start","type":"agent_start","payload":{"task_id":"mode-task","instruction":"Inspect public receipt","cloud_enabled":false,"profile_id":"profile","tab_id":"tab","window_id":"window","route_override":"direct_local_action","storage_scope":{"kind":"normal","profile_id":"profile"},"completion_delivery":initial}});
            let response = response_for_with_agent(
                serde_json::from_value(value.clone()).unwrap(),
                &mut 0,
                &mut service,
            )
            .0;
            assert!(matches!(response.response, Response::AgentStarted { .. }));
            let before = service.tasks["mode-task"].core.state();
            value["request_id"] = "mode-change".into();
            value["payload"]["completion_delivery"] = (!initial).into();
            let response = response_for_with_agent(
                serde_json::from_value(value).unwrap(),
                &mut 0,
                &mut service,
            )
            .0;
            assert!(matches!(
                response.response,
                Response::AgentRejected {
                    code: "completion_delivery_mismatch",
                    ..
                }
            ));
            assert_eq!(
                service.tasks["mode-task"].completion_delivery_required,
                initial
            );
            assert_eq!(
                serde_json::to_value(service.tasks["mode-task"].core.state()).unwrap(),
                serde_json::to_value(before).unwrap()
            );
        }
    }
}
