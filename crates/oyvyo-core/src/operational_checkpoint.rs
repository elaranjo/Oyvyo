//! Operational recovery data, separate from learned experiences and terminal receipts.
//!
//! The caller must minimize text using the live private-value registry BEFORE
//! constructing this record. Validation is a final structural guard, not a secret
//! detector. Nothing stored here is an executable command or consent grant.
use crate::types::{
    EffectStatus, ExternalRecoveryStatus, InferenceFailureCounters, TaskCompletionStatus,
};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;

const MAX_RECORD_BYTES: usize = 128 * 1024;
// Suspended checkpoints are user work and are never evicted automatically.
// Keep a finite but practical per-profile ceiling; only terminal records may
// be selected by the retention path below.
const MAX_TASKS: i64 = 128;
const MAX_TEXT_BYTES: usize = 16 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RecoveryText {
    pub text: String,
    /// Redaction removed information that must be supplied again before execution.
    pub needs_user_input: bool,
}

impl RecoveryText {
    fn validate(&self) -> Result<(), &'static str> {
        if self.text.trim().is_empty()
            || self.text.len() > MAX_TEXT_BYTES
            || self.text.contains('\0')
            || self.text.to_ascii_lowercase().contains("[private-input:")
        {
            return Err("invalid minimized recovery text");
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum DispatchStage {
    Planning,
    Proposed,
    Authorized,
    /// Write ahead of granting dispatch: a crash can leave the effect unknown.
    DispatchReserved,
    OperationReported,
    EffectAssessed,
    GoalAssessed,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum CheckpointDisposition {
    Active,
    Suspended,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RecoveryBudget {
    pub action_used: u32,
    pub action_limit: u32,
    pub planning_used: u32,
    pub planning_limit: u32,
}

impl RecoveryBudget {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.action_limit == 0
            || self.planning_limit == 0
            || self.action_used > self.action_limit
            || self.planning_used > self.planning_limit
        {
            return Err("invalid recovery budget");
        }
        Ok(())
    }
}

/// No target, action value, page content, image, authorization or live URL.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RecoveryAttempt {
    pub action_id: String,
    pub objective_revision: u64,
    pub sequence: u64,
    pub operation_sha256: String,
    pub material_state_sha256: String,
    pub hypothesis: RecoveryText,
    pub strategy: RecoveryText,
    pub expected_effect: RecoveryText,
    pub stage: DispatchStage,
    pub effect: Option<EffectStatus>,
    pub delivery: Option<TaskCompletionStatus>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct RecoveryCounters {
    pub inference: InferenceFailureCounters,
    pub recovery_round: u32,
    pub round_local_failures: u16,
    pub round_external_attempts: u16,
    pub round_external_failures: u16,
    pub total_provider_failures: u16,
    pub round_provider_failures: u16,
    pub total_proposal_rejections: u16,
    pub round_proposal_rejections: u16,
    pub signal_sequence: u64,
    pub external_status: ExternalRecoveryStatus,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct OperationalCheckpoint {
    pub schema_version: u8,
    pub profile_id: String,
    pub task_id: String,
    pub objective_revision: u64,
    pub disposition: CheckpointDisposition,
    pub objective: RecoveryText,
    pub strategy: RecoveryText,
    pub budget: RecoveryBudget,
    pub action_sequence: u64,
    pub stage: DispatchStage,
    pub pending_action_id: Option<String>,
    pub pending_expectation: Option<RecoveryText>,
    pub counters: RecoveryCounters,
    pub attempts: Vec<RecoveryAttempt>,
    pub last_delivery: Option<TaskCompletionStatus>,
}

fn identity(value: &str) -> bool {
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

impl OperationalCheckpoint {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.schema_version != 1
            || !identity(&self.profile_id)
            || !identity(&self.task_id)
            || self.objective_revision == 0
            || self.attempts.len() > 32
        {
            return Err("invalid operational checkpoint identity or version");
        }
        self.objective.validate()?;
        self.strategy.validate()?;
        self.budget.validate()?;
        if let Some(text) = &self.pending_expectation {
            text.validate()?;
        }
        if self
            .pending_action_id
            .as_deref()
            .is_some_and(|id| !identity(id))
            || (self.stage == DispatchStage::Planning && self.pending_action_id.is_some())
            || (self.stage != DispatchStage::Planning && self.pending_action_id.is_none())
        {
            return Err("invalid checkpoint dispatch correlation");
        }
        let c = &self.counters;
        if c.round_local_failures > c.inference.local_failures
            || c.round_external_attempts > c.inference.external_attempts
            || c.round_external_failures > c.inference.external_failures
            || c.round_provider_failures > c.total_provider_failures
            || c.round_proposal_rejections > c.total_proposal_rejections
        {
            return Err("invalid checkpoint recovery counters");
        }
        let mut sequence = 0;
        let mut actions = std::collections::HashSet::new();
        for attempt in &self.attempts {
            if !identity(&attempt.action_id)
                || !actions.insert(&attempt.action_id)
                || attempt.objective_revision == 0
                || attempt.objective_revision > self.objective_revision
                || attempt.sequence <= sequence
                || attempt.sequence > self.action_sequence
                || !hash(&attempt.operation_sha256)
                || !hash(&attempt.material_state_sha256)
            {
                return Err("invalid checkpoint attempt provenance");
            }
            attempt.hypothesis.validate()?;
            attempt.strategy.validate()?;
            attempt.expected_effect.validate()?;
            sequence = attempt.sequence;
        }
        if serde_json::to_vec(self)
            .map_err(|_| "checkpoint serialization failed")?
            .len()
            > MAX_RECORD_BYTES
        {
            return Err("checkpoint exceeds storage limit");
        }
        Ok(())
    }

    /// A loaded record is advisory; even an earlier pre-dispatch backup cannot
    /// prove that no effect occurred after the last successful write.
    pub fn requires_reconciliation(&self) -> bool {
        true
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LoadedRecord<T> {
    pub checkpoint: T,
    /// Compare-and-swap token for the next write, including after backup recovery.
    pub revision: u64,
    pub recovered_previous: bool,
}

/// One explicitly scoped journal per profile. Private construction never opens a
/// path, WAL or filesystem backup. Profile deletion permanently revokes this handle.
pub type LoadedCheckpoint = LoadedRecord<OperationalCheckpoint>;
pub type OperationalJournal = CheckpointJournal<OperationalCheckpoint>;

/// Closed typed envelopes can extend native task history without storing an
/// unvalidated JSON blob or executable authority in the journal.
pub trait CheckpointRecord: Clone + PartialEq + Serialize + serde::de::DeserializeOwned {
    fn record_kind() -> &'static str;
    fn has_future_schema(value: &serde_json::Value) -> bool {
        value
            .get("schema_version")
            .and_then(|v| v.as_u64())
            .is_some_and(|version| version > 1)
    }
    fn state(&self) -> &OperationalCheckpoint;
    fn validate_record(&self) -> Result<(), &'static str>;
    fn max_record_bytes() -> usize {
        MAX_RECORD_BYTES
    }
}
impl CheckpointRecord for OperationalCheckpoint {
    fn record_kind() -> &'static str {
        "operational-core-v1"
    }
    fn state(&self) -> &OperationalCheckpoint {
        self
    }
    fn validate_record(&self) -> Result<(), &'static str> {
        self.validate()
    }
}

pub struct CheckpointJournal<T: CheckpointRecord> {
    connection: Connection,
    profile_id: String,
    deleted: bool,
    record_type: std::marker::PhantomData<T>,
}

type StoredRow = (i64, String, String, Option<String>, Option<String>);

fn digest(bytes: &[u8]) -> String {
    format!("{:x}", Sha256::digest(bytes))
}
fn decode<T: CheckpointRecord>(
    payload: &str,
    checksum: &str,
    profile: &str,
    task: &str,
) -> Result<T, &'static str> {
    if payload.len() > T::max_record_bytes() || digest(payload.as_bytes()) != checksum {
        return Err("checkpoint integrity check failed");
    }
    let checkpoint: T = serde_json::from_str(payload).map_err(|_| "invalid checkpoint data")?;
    checkpoint.validate_record()?;
    if checkpoint.state().profile_id != profile || checkpoint.state().task_id != task {
        return Err("checkpoint scope mismatch");
    }
    Ok(checkpoint)
}

fn v1_snapshot(connection: &Connection, profile: &str) -> Result<String, &'static str> {
    let count: i64 = connection
        .query_row("SELECT count(*) FROM scope", [], |r| r.get(0))
        .map_err(|_| "legacy journal scope unavailable")?;
    let scope: (String, i64) = connection
        .query_row("SELECT profile_id,deleted FROM scope", [], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .map_err(|_| "legacy journal scope unavailable")?;
    if count != 1 || scope.0 != profile || scope.1 != 0 {
        return Err("legacy journal profile unavailable");
    }
    let mut statement=connection.prepare("SELECT task_id,revision,payload,checksum,previous_payload,previous_checksum FROM checkpoints ORDER BY task_id LIMIT 129").map_err(|_|"legacy checkpoints unavailable")?;
    type Row = (String, i64, String, String, Option<String>, Option<String>);
    let rows: Vec<Row> = statement
        .query_map([], |r| {
            Ok((
                r.get(0)?,
                r.get(1)?,
                r.get(2)?,
                r.get(3)?,
                r.get(4)?,
                r.get(5)?,
            ))
        })
        .map_err(|_| "legacy checkpoints unavailable")?
        .collect::<Result<_, _>>()
        .map_err(|_| "legacy checkpoint invalid")?;
    if rows.len() > MAX_TASKS as usize {
        return Err("legacy journal capacity invalid");
    }
    for (task, revision, payload, checksum, previous, previous_checksum) in &rows {
        if !identity(task) || *revision <= 0 {
            return Err("legacy checkpoint identity invalid");
        }
        decode::<OperationalCheckpoint>(payload, checksum, profile, task)?;
        match (previous, previous_checksum) {
            (Some(payload), Some(checksum)) => {
                decode::<OperationalCheckpoint>(payload, checksum, profile, task)?;
            }
            (None, None) => {}
            _ => return Err("legacy checkpoint backup invalid"),
        }
    }
    Ok(digest(
        &serde_json::to_vec(&(scope, rows)).map_err(|_| "legacy journal snapshot invalid")?,
    ))
}

fn migrate_untyped_v1(
    connection: &Connection,
    path: Option<&Path>,
    profile: &str,
    kind: &str,
) -> Result<(), &'static str> {
    // The only untyped v1 representation was OperationalCheckpoint. A native
    // envelope must never reinterpret that earlier payload or mix record types.
    if kind != OperationalCheckpoint::record_kind() {
        return Err("legacy journal requires its original record kind");
    }
    let data_version: i64 = connection
        .pragma_query_value(None, "data_version", |r| r.get(0))
        .map_err(|_| "legacy journal data version unavailable")?;
    let snapshot = v1_snapshot(connection, profile)?;
    if let Some(path) = path {
        let backup_path = path.with_extension("pre-operational-v2.sqlite3");
        let metadata = std::fs::symlink_metadata(&backup_path);
        if metadata
            .as_ref()
            .is_ok_and(|m| !m.is_file() || m.file_type().is_symlink())
        {
            return Err("unsafe journal migration backup");
        }
        if metadata.is_err() {
            let mut options = std::fs::OpenOptions::new();
            options.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            options
                .open(&backup_path)
                .map_err(|_| "journal migration backup could not be created")?;
            let mut backup = Connection::open(&backup_path)
                .map_err(|_| "journal migration backup unavailable")?;
            {
                let copier = rusqlite::backup::Backup::new(connection, &mut backup)
                    .map_err(|_| "journal migration backup could not begin")?;
                let deadline = std::time::Instant::now() + std::time::Duration::from_secs(3);
                loop {
                    if std::time::Instant::now() >= deadline {
                        return Err("journal migration backup timed out");
                    }
                    match copier
                        .step(32)
                        .map_err(|_| "journal migration backup failed")?
                    {
                        rusqlite::backup::StepResult::Done => break,
                        rusqlite::backup::StepResult::More => {}
                        rusqlite::backup::StepResult::Busy
                        | rusqlite::backup::StepResult::Locked => {
                            std::thread::sleep(std::time::Duration::from_millis(10))
                        }
                        _ => return Err("journal migration backup status unsupported"),
                    }
                }
            }
            drop(backup);
            std::fs::File::open(&backup_path)
                .and_then(|f| f.sync_all())
                .map_err(|_| "journal migration backup sync failed")?;
            #[cfg(unix)]
            {
                let parent = backup_path
                    .parent()
                    .filter(|p| !p.as_os_str().is_empty())
                    .unwrap_or(Path::new("."));
                std::fs::File::open(parent)
                    .and_then(|f| f.sync_all())
                    .map_err(|_| "journal migration backup directory sync failed")?;
            }
        }
        let backup =
            Connection::open_with_flags(&backup_path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                .map_err(|_| "journal migration backup unreadable")?;
        let version: i64 = backup
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .map_err(|_| "journal migration backup version invalid")?;
        let integrity: String = backup
            .pragma_query_value(None, "integrity_check", |r| r.get(0))
            .map_err(|_| "journal migration backup integrity unavailable")?;
        if version != 1 || integrity != "ok" || v1_snapshot(&backup, profile)? != snapshot {
            return Err("journal migration backup does not match source");
        }
    }
    let tx = connection
        .unchecked_transaction()
        .map_err(|_| "journal migration transaction unavailable")?;
    let current: i64 = tx
        .pragma_query_value(None, "data_version", |r| r.get(0))
        .map_err(|_| "journal migration version unavailable")?;
    if current != data_version || v1_snapshot(&tx, profile)? != snapshot {
        return Err("journal changed during migration; retry explicitly");
    }
    tx.execute_batch(
        "ALTER TABLE scope ADD COLUMN record_kind TEXT NOT NULL DEFAULT 'operational-core-v1';",
    )
    .map_err(|_| "journal record kind migration failed")?;
    tx.execute("UPDATE scope SET record_kind=?1", [kind])
        .map_err(|_| "journal record kind migration failed")?;
    tx.pragma_update(None, "user_version", 2)
        .map_err(|_| "journal version migration failed")?;
    tx.commit().map_err(|_| "journal migration commit failed")
}

impl<T: CheckpointRecord> CheckpointJournal<T> {
    pub fn private(profile_id: &str) -> Result<Self, &'static str> {
        Self::initialize(
            Connection::open_in_memory().map_err(|_| "private journal unavailable")?,
            profile_id,
            None,
        )
    }

    /// `path` must be within the host's normal-profile directory. Private callers
    /// must use `private`, never derive persistence from an ID's spelling.
    pub fn open_normal(path: &Path, profile_id: &str) -> Result<Self, &'static str> {
        if !identity(profile_id) {
            return Err("invalid journal profile");
        }
        // Refuse symlinks, including dangling ones. The parent directory belongs
        // to the profile manager; this layer does not follow or create it.
        if std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err("journal path is a symlink");
        }
        if !path.exists() {
            let mut options = std::fs::OpenOptions::new();
            options.write(true).create_new(true);
            #[cfg(unix)]
            {
                use std::os::unix::fs::OpenOptionsExt;
                options.mode(0o600);
            }
            options
                .open(path)
                .map_err(|_| "journal file could not be created")?;
        }
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))
                .map_err(|_| "journal permissions unavailable")?;
        }
        let connection = Connection::open(path).map_err(|_| "journal could not be opened")?;
        Self::initialize(connection, profile_id, Some(path))
    }

    /// A snapshot of an existing current journal, without initialization,
    /// migration, permission changes or payload writes. SQLite enforces read-only.
    /// Old/future schemas require explicit maintenance rather than an empty list.
    pub fn read_normal_existing(path: &Path, profile_id: &str) -> Result<Self, &'static str> {
        if !identity(profile_id)
            || !std::fs::symlink_metadata(path)
                .is_ok_and(|m| m.is_file() && !m.file_type().is_symlink())
        {
            return Err("existing recovery journal unavailable");
        }
        let connection = Connection::open_with_flags(
            path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )
        .map_err(|_| "recovery journal read unavailable")?;
        connection
            .execute_batch("BEGIN DEFERRED")
            .map_err(|_| "recovery snapshot unavailable")?;
        let version: i64 = connection
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .map_err(|_| "recovery journal version unavailable")?;
        if version != 2 {
            return Err("recovery journal requires schema maintenance");
        }
        let count: i64 = connection
            .query_row("SELECT count(*) FROM scope", [], |r| r.get(0))
            .map_err(|_| "recovery journal scope unavailable")?;
        if count != 1 {
            return Err("recovery journal scope invalid");
        }
        let journal = Self {
            connection,
            profile_id: profile_id.into(),
            deleted: false,
            record_type: std::marker::PhantomData,
        };
        journal.available()?;
        Ok(journal)
    }

    /// Opens only an existing current journal for a compare-and-swap recovery
    /// claim. Never creates or migrates a missing/unknown database.
    pub fn open_normal_existing(path: &Path, profile_id: &str) -> Result<Self, &'static str> {
        if !identity(profile_id)
            || !std::fs::symlink_metadata(path)
                .is_ok_and(|m| m.is_file() && !m.file_type().is_symlink())
        {
            return Err("existing recovery journal unavailable");
        }
        let connection = Connection::open_with_flags(
            path,
            rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX,
        )
        .map_err(|_| "recovery journal writer unavailable")?;
        let version: i64 = connection
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .map_err(|_| "recovery journal version unavailable")?;
        if version != 2 {
            return Err("recovery journal requires schema maintenance");
        }
        Self::initialize(connection, profile_id, Some(path))
    }

    /// Administrative revocation of an existing current journal. Never creates
    /// a file or migrates unknown storage; repeated calls survive process restart.
    pub fn retire_normal_existing(path: &Path, profile_id: &str) -> Result<(), &'static str> {
        if !identity(profile_id)
            || std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink())
        {
            return Err("invalid journal retirement path or profile");
        }
        if !path
            .try_exists()
            .map_err(|_| "journal retirement path unavailable")?
        {
            return Ok(());
        }
        let mut connection =
            Connection::open_with_flags(path, rusqlite::OpenFlags::SQLITE_OPEN_READ_WRITE)
                .map_err(|_| "journal retirement open failed")?;
        connection
            .busy_timeout(std::time::Duration::from_secs(3))
            .map_err(|_| "journal retirement timeout unavailable")?;
        connection
            .pragma_update(None, "synchronous", "FULL")
            .map_err(|_| "journal retirement durability unavailable")?;
        let tx = connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| "journal retirement transaction unavailable")?;
        let version: i64 = tx
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .map_err(|_| "journal retirement version unavailable")?;
        if version != 2 {
            return Err("journal retirement version unsupported");
        }
        let scopes: i64 = tx
            .query_row("SELECT count(*) FROM scope", [], |r| r.get(0))
            .map_err(|_| "journal retirement scope unavailable")?;
        let matching: i64 = tx.query_row("SELECT count(*) FROM scope WHERE profile_id=?1 AND record_kind=?2 AND deleted IN (0,1)", params![profile_id,T::record_kind()], |r| r.get(0)).map_err(|_| "journal retirement scope unavailable")?;
        if scopes != 1 || matching != 1 {
            return Err("journal retirement scope mismatch");
        }
        tx.execute("DELETE FROM checkpoints", [])
            .map_err(|_| "journal retirement deletion failed")?;
        tx.execute(
            "UPDATE scope SET deleted=1 WHERE profile_id=?1",
            [profile_id],
        )
        .map_err(|_| "journal retirement revocation failed")?;
        tx.commit().map_err(|_| "journal retirement commit failed")
    }

    fn initialize(
        connection: Connection,
        profile_id: &str,
        path: Option<&Path>,
    ) -> Result<Self, &'static str> {
        if !identity(profile_id) {
            return Err("invalid journal profile");
        }
        connection
            .busy_timeout(std::time::Duration::from_secs(3))
            .map_err(|_| "journal timeout unavailable")?;
        connection
            .pragma_update(None, "synchronous", "FULL")
            .map_err(|_| "journal durability unavailable")?;
        let version: i64 = connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|_| "journal version unavailable")?;
        if version > 2 {
            return Err("journal version unsupported");
        }
        if version == 0 {
            let tables: i64 = connection.query_row("SELECT count(*) FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'", [], |r| r.get(0)).map_err(|_| "journal schema unavailable")?;
            if tables != 0 {
                return Err("unrecognized legacy journal; migration required");
            }
            let tx = connection
                .unchecked_transaction()
                .map_err(|_| "journal migration unavailable")?;
            tx.execute_batch("CREATE TABLE scope(profile_id TEXT PRIMARY KEY NOT NULL, deleted INTEGER NOT NULL DEFAULT 0 CHECK(deleted IN (0,1)), record_kind TEXT NOT NULL);
                CREATE TABLE checkpoints(task_id TEXT PRIMARY KEY NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), payload TEXT NOT NULL, checksum TEXT NOT NULL, previous_payload TEXT, previous_checksum TEXT);
                PRAGMA user_version=2;").map_err(|_| "journal migration failed")?;
            tx.execute(
                "INSERT INTO scope(profile_id,record_kind) VALUES (?1,?2)",
                params![profile_id, T::record_kind()],
            )
            .map_err(|_| "journal scope initialization failed")?;
            tx.commit().map_err(|_| "journal migration commit failed")?;
        }
        if version == 1 {
            migrate_untyped_v1(&connection, path, profile_id, T::record_kind())?;
        }
        let scope_count: i64 = connection
            .query_row("SELECT count(*) FROM scope", [], |r| r.get(0))
            .map_err(|_| "journal scope count unavailable")?;
        if scope_count != 1 {
            return Err("journal scope count invalid");
        }
        let kind: String = connection
            .query_row("SELECT record_kind FROM scope", [], |r| r.get(0))
            .map_err(|_| "journal record kind unavailable")?;
        if kind != T::record_kind() {
            return Err("journal record kind mismatch");
        }
        let scope: (String, i64) = connection
            .query_row("SELECT profile_id, deleted FROM scope", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .map_err(|_| "journal scope unavailable")?;
        if scope.0 != profile_id || scope.1 != 0 {
            return Err("journal profile unavailable");
        }
        Ok(Self {
            connection,
            profile_id: profile_id.into(),
            deleted: false,
            record_type: std::marker::PhantomData,
        })
    }

    fn available(&self) -> Result<(), &'static str> {
        if self.deleted {
            return Err("journal profile deleted");
        }
        let active: i64 = self
            .connection
            .query_row(
                "SELECT count(*) FROM scope WHERE profile_id=?1 AND deleted=0 AND record_kind=?2",
                params![self.profile_id, T::record_kind()],
                |r| r.get(0),
            )
            .map_err(|_| "journal scope unavailable")?;
        if active != 1 {
            return Err("journal profile unavailable");
        }
        Ok(())
    }

    pub fn load(&self, task_id: &str) -> Result<Option<LoadedRecord<T>>, &'static str> {
        self.available()?;
        if !identity(task_id) {
            return Err("invalid recovery task");
        }
        let row: Option<StoredRow> = self.connection.query_row("SELECT revision,payload,checksum,previous_payload,previous_checksum FROM checkpoints WHERE task_id=?1", [task_id], |r| Ok((r.get(0)?,r.get(1)?,r.get(2)?,r.get(3)?,r.get(4)?))).optional().map_err(|_| "checkpoint read failed")?;
        let Some((revision, payload, checksum, previous, previous_checksum)) = row else {
            return Ok(None);
        };
        if revision <= 0 {
            return Err("invalid journal revision");
        }
        // Never recover an unsupported future payload by silently downgrading it.
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(&payload) {
            if T::has_future_schema(&value) {
                return Err("checkpoint version unsupported");
            }
        }
        let (checkpoint, recovered_previous) =
            match decode(&payload, &checksum, &self.profile_id, task_id) {
                Ok(checkpoint) => (checkpoint, false),
                Err(_) => (
                    decode(
                        previous
                            .as_deref()
                            .ok_or("checkpoint recovery unavailable")?,
                        previous_checksum
                            .as_deref()
                            .ok_or("checkpoint recovery unavailable")?,
                        &self.profile_id,
                        task_id,
                    )?,
                    true,
                ),
            };
        Ok(Some(LoadedRecord {
            checkpoint,
            revision: revision as u64,
            recovered_previous,
        }))
    }

    /// Atomic CAS, with one validated preceding copy. A full journal rejects new
    /// tasks; it never evicts unresolved tasks to accommodate a new request.
    pub fn save(&mut self, checkpoint: &T, expected_revision: u64) -> Result<u64, &'static str> {
        self.save_with_terminal_retention(checkpoint, expected_revision, None)
    }

    /// Bounded pressure retention. Only verified terminal records not protected
    /// by a live task binding can be removed, in the insertion transaction.
    /// Lexical task-ID order is deterministic; it is not a recency policy.
    pub fn save_with_terminal_retention(
        &mut self,
        checkpoint: &T,
        expected_revision: u64,
        protected_tasks: Option<&[String]>,
    ) -> Result<u64, &'static str> {
        if protected_tasks
            .is_some_and(|ids| ids.len() > MAX_TASKS as usize || ids.iter().any(|id| !identity(id)))
        {
            return Err("invalid retention protection");
        }
        self.available()?;
        checkpoint.validate_record()?;
        let state = checkpoint.state();
        if state.profile_id != self.profile_id {
            return Err("checkpoint profile mismatch");
        }
        let revision = i64::try_from(expected_revision)
            .ok()
            .and_then(|r| r.checked_add(1))
            .ok_or("journal revision exhausted")?;
        let payload =
            serde_json::to_string(checkpoint).map_err(|_| "checkpoint serialization failed")?;
        if payload.len() > T::max_record_bytes() {
            return Err("checkpoint exceeds storage limit");
        }
        let checksum = digest(payload.as_bytes());
        let previous = self.load(&state.task_id)?;
        if previous.as_ref().map_or(0, |r| r.revision) != expected_revision {
            return Err("stale journal revision");
        }
        if let Some(previous) = &previous {
            // A recovered backup proves history, not the budgets or dispatches
            // in the corrupt newer row. It must not overwrite that uncertainty.
            if previous.recovered_previous {
                return Err("corrupt checkpoint requires explicit recovery");
            }
            let old = previous.checkpoint.state();
            if state.objective_revision < old.objective_revision
                || state.action_sequence < old.action_sequence
                || state.budget.action_used < old.budget.action_used
                || state.budget.planning_used < old.budget.planning_used
                || state.budget.action_limit < old.budget.action_limit
                || state.budget.planning_limit < old.budget.planning_limit
                || state.counters.recovery_round < old.counters.recovery_round
                || state.counters.signal_sequence < old.counters.signal_sequence
                || state.counters.inference.local_attempts < old.counters.inference.local_attempts
                || state.counters.inference.local_failures < old.counters.inference.local_failures
                || state.counters.inference.external_attempts
                    < old.counters.inference.external_attempts
                || state.counters.inference.external_failures
                    < old.counters.inference.external_failures
                || state.counters.inference.invalid_outputs < old.counters.inference.invalid_outputs
                || state.counters.total_provider_failures < old.counters.total_provider_failures
                || state.counters.total_proposal_rejections < old.counters.total_proposal_rejections
            {
                return Err("checkpoint counters cannot go backwards");
            }
            if matches!(
                old.disposition,
                CheckpointDisposition::Completed
                    | CheckpointDisposition::Cancelled
                    | CheckpointDisposition::Failed
            ) && checkpoint != &previous.checkpoint
            {
                return Err("terminal checkpoint is immutable");
            }
        }
        let backup = previous
            .as_ref()
            .map(|r| serde_json::to_string(&r.checkpoint))
            .transpose()
            .map_err(|_| "checkpoint backup failed")?;
        let backup_checksum = backup.as_ref().map(|s| digest(s.as_bytes()));
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| "checkpoint transaction unavailable")?;
        let active: i64 = tx
            .query_row(
                "SELECT count(*) FROM scope WHERE profile_id=?1 AND deleted=0",
                [&self.profile_id],
                |r| r.get(0),
            )
            .map_err(|_| "journal scope unavailable")?;
        if active != 1 {
            return Err("journal profile unavailable");
        }
        if expected_revision == 0 {
            let count: i64 = tx
                .query_row("SELECT count(*) FROM checkpoints", [], |r| r.get(0))
                .map_err(|_| "journal capacity unavailable")?;
            if count > MAX_TASKS {
                return Err("invalid journal capacity");
            }
            if count == MAX_TASKS {
                let protected = protected_tasks.ok_or("operational journal full")?;
                let candidates: Vec<(String, i64, String, String)> = {
                    let mut statement = tx.prepare("SELECT task_id,revision,payload,checksum FROM checkpoints WHERE length(CAST(payload AS BLOB))<=?1 AND length(checksum)=64 ORDER BY task_id LIMIT 129")
                        .map_err(|_| "retention scan unavailable")?;
                    let rows = statement
                        .query_map([T::max_record_bytes() as i64], |row| {
                            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
                        })
                        .map_err(|_| "retention scan failed")?;
                    rows.collect::<Result<_, _>>()
                        .map_err(|_| "retention scan invalid")?
                };
                let victim = candidates
                    .into_iter()
                    .find(|(task_id, revision, payload, checksum)| {
                        if *revision <= 0
                            || task_id == &state.task_id
                            || protected.contains(task_id)
                        {
                            return false;
                        }
                        // Decode the current row only. A valid previous copy never
                        // makes corrupt/future/unresolved current state evictable.
                        if serde_json::from_str::<serde_json::Value>(payload)
                            .is_ok_and(|value| T::has_future_schema(&value))
                        {
                            return false;
                        }
                        decode::<T>(payload, checksum, &self.profile_id, task_id).is_ok_and(
                            |record| {
                                matches!(
                                    record.state().disposition,
                                    CheckpointDisposition::Completed
                                        | CheckpointDisposition::Failed
                                        | CheckpointDisposition::Cancelled
                                )
                            },
                        )
                    })
                    .ok_or("operational journal full: no unbound terminal record")?;
                let removed = tx
                    .execute(
                        "DELETE FROM checkpoints WHERE task_id=?1 AND revision=?2",
                        params![victim.0, victim.1],
                    )
                    .map_err(|_| "retention discard failed")?;
                if removed != 1 {
                    return Err("retention discard changed");
                }
            }
            tx.execute(
                "INSERT INTO checkpoints(task_id,revision,payload,checksum) VALUES (?1,?2,?3,?4)",
                params![state.task_id, revision, payload, checksum],
            )
            .map_err(|_| "checkpoint insert failed")?;
        } else {
            let changed = tx.execute("UPDATE checkpoints SET revision=?2,payload=?3,checksum=?4,previous_payload=?5,previous_checksum=?6 WHERE task_id=?1 AND revision=?7", params![state.task_id,revision,payload,checksum,backup,backup_checksum,expected_revision as i64]).map_err(|_| "checkpoint update failed")?;
            if changed != 1 {
                return Err("stale journal revision");
            }
        }
        tx.commit().map_err(|_| "checkpoint commit failed")?;
        Ok(revision as u64)
    }

    pub fn task_ids(&self) -> Result<Vec<String>, &'static str> {
        self.available()?;
        let mut statement = self
            .connection
            .prepare("SELECT task_id FROM checkpoints ORDER BY task_id LIMIT 129")
            .map_err(|_| "journal list unavailable")?;
        let rows = statement
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|_| "journal list failed")?;
        let ids: Vec<String> = rows
            .collect::<Result<_, _>>()
            .map_err(|_| "journal list invalid")?;
        if ids.len() > MAX_TASKS as usize || ids.iter().any(|id| !identity(id)) {
            return Err("invalid journal capacity or task");
        }
        Ok(ids)
    }

    /// Explicit discard only, including the backup. Never inferred from a read ACK.
    pub fn discard_task(
        &mut self,
        task_id: &str,
        expected_revision: u64,
        expected_record_sha256: &str,
    ) -> Result<(), &'static str> {
        self.available()?;
        if !identity(task_id)
            || expected_revision == 0
            || expected_revision > i64::MAX as u64
            || !hash(expected_record_sha256)
        {
            return Err("invalid checkpoint discard");
        }
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| "checkpoint discard unavailable")?;
        let row: Option<StoredRow> = tx.query_row(
            "SELECT revision,payload,checksum,previous_payload,previous_checksum FROM checkpoints WHERE task_id=?1",
            [task_id],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
        ).optional().map_err(|_| "checkpoint discard read failed")?;
        let Some((revision, payload, checksum, _, _)) = row else {
            return Err("stale checkpoint discard");
        };
        if revision != expected_revision as i64 {
            return Err("stale checkpoint discard");
        }
        let checkpoint = decode::<T>(&payload, &checksum, &self.profile_id, task_id)?;
        let serialized =
            serde_json::to_vec(&checkpoint).map_err(|_| "checkpoint discard hash unavailable")?;
        if digest(&serialized) != expected_record_sha256 {
            return Err("stale checkpoint discard");
        }
        let count = tx.execute("DELETE FROM checkpoints WHERE task_id=?1 AND revision=?2 AND checksum=?3 AND EXISTS(SELECT 1 FROM scope WHERE profile_id=?4 AND deleted=0)", params![task_id, expected_revision as i64, checksum, self.profile_id]).map_err(|_| "checkpoint discard failed")?;
        if count != 1 {
            return Err("stale checkpoint discard");
        }
        tx.commit()
            .map_err(|_| "checkpoint discard commit failed")?;
        Ok(())
    }

    /// Host drains writers before removing the normal profile directory. A
    /// persistent tombstone also revokes other handles until that removal.
    pub fn delete_profile(&mut self) -> Result<(), &'static str> {
        self.available()?;
        let tx = self
            .connection
            .transaction_with_behavior(TransactionBehavior::Immediate)
            .map_err(|_| "journal deletion unavailable")?;
        tx.execute("DELETE FROM checkpoints", [])
            .map_err(|_| "journal deletion failed")?;
        tx.execute(
            "UPDATE scope SET deleted=1 WHERE profile_id=?1",
            [&self.profile_id],
        )
        .map_err(|_| "journal revocation failed")?;
        tx.commit().map_err(|_| "journal deletion commit failed")?;
        self.deleted = true;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::runtime::AgentRuntimeCore;
    use crate::state::AgentState;
    use crate::types::{AgentActionCommand, DOMNodePayload};
    use std::sync::atomic::{AtomicU64, Ordering};

    static NEXT: AtomicU64 = AtomicU64::new(0);
    fn directory() -> std::path::PathBuf {
        let root = std::env::temp_dir().join(format!(
            "oyvyo-operational-{}-{}",
            std::process::id(),
            NEXT.fetch_add(1, Ordering::Relaxed)
        ));
        std::fs::create_dir_all(&root).unwrap();
        root
    }
    fn text(value: &str) -> RecoveryText {
        RecoveryText {
            text: value.into(),
            needs_user_input: false,
        }
    }
    fn checkpoint(task: &str) -> OperationalCheckpoint {
        OperationalCheckpoint {
            schema_version: 1,
            profile_id: "profile-a".into(),
            task_id: task.into(),
            objective_revision: 3,
            disposition: CheckpointDisposition::Active,
            objective: text("Compare the observed public results"),
            strategy: text("Reconcile the interrupted operation"),
            budget: RecoveryBudget {
                action_used: 7,
                action_limit: 10,
                planning_used: 19,
                planning_limit: 40,
            },
            action_sequence: 1,
            stage: DispatchStage::DispatchReserved,
            pending_action_id: Some("action-1".into()),
            pending_expectation: Some(text("A second result becomes visible")),
            counters: RecoveryCounters {
                inference: InferenceFailureCounters {
                    local_attempts: 9,
                    local_failures: 3,
                    external_attempts: 2,
                    external_failures: 1,
                    invalid_outputs: 2,
                },
                recovery_round: 2,
                round_local_failures: 1,
                round_external_attempts: 1,
                round_external_failures: 1,
                total_provider_failures: 1,
                round_provider_failures: 1,
                total_proposal_rejections: 2,
                round_proposal_rejections: 0,
                signal_sequence: 12,
                external_status: ExternalRecoveryStatus::StrategyExecuted,
            },
            attempts: vec![RecoveryAttempt {
                action_id: "action-1".into(),
                objective_revision: 3,
                sequence: 1,
                operation_sha256: "a".repeat(64),
                material_state_sha256: "b".repeat(64),
                hypothesis: text("A result is still missing"),
                strategy: text("Inspect current state before acting"),
                expected_effect: text("A second result becomes visible"),
                stage: DispatchStage::DispatchReserved,
                effect: None,
                delivery: Some(TaskCompletionStatus::Pending),
            }],
            last_delivery: Some(TaskCompletionStatus::Pending),
        }
    }
    fn targetless_action() -> AgentActionCommand {
        AgentActionCommand {
            action_id: "new-action".into(),
            action_type: "navigate".into(),
            target_id: None,
            x: None,
            y: None,
            value: Some("https://example.test".into()),
            thought: None,
            effect_dependency: None,
        }
    }

    #[test]
    fn real_disk_reopen_preserves_operational_state_but_never_execution_authority() {
        let root = directory();
        let path = root.join("journal.sqlite3");
        let original = checkpoint("task-1");
        {
            let mut journal = OperationalJournal::open_normal(&path, "profile-a").unwrap();
            assert_eq!(journal.save(&original, 0).unwrap(), 1);
        }
        let mut journal = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        let loaded = journal.load("task-1").unwrap().unwrap();
        assert_eq!(loaded.checkpoint, original);
        assert!(!loaded.recovered_previous);
        assert!(loaded.checkpoint.requires_reconciliation());
        let mut core = AgentRuntimeCore::recover_checkpoint(&loaded, false).unwrap();
        assert_eq!(core.state().task_id, "task-1");
        assert_eq!(core.state().step_count, 7);
        assert_eq!(core.state().status, "Suspended");
        assert!(core.state().active_url.is_empty());
        assert!(core.state().last_action.is_none());
        assert_eq!(core.history_len(), 0);
        assert!(core.pop_action().is_none());
        assert!(core.enqueue_action(targetless_action()).is_err());
        assert!(core.transition(AgentState::Planning).is_err());
        // An ordinary DOM refresh cannot bypass the recovery decision.
        core.process_dom_nodes(Vec::new());
        assert!(core.transition(AgentState::Planning).is_err());
        assert!(core.reconcile_recovery_observation(Vec::new()).is_err());
        core.accept_recovery_decision().unwrap();
        assert!(core.accept_recovery_decision().is_err());
        assert!(core.transition(AgentState::Planning).is_err());
        core.reconcile_recovery_observation(Vec::new()).unwrap();
        assert_eq!(core.state().status, "Suspended");
        // Host checks/reconciles the unknown operation before this transition.
        core.transition(AgentState::Planning).unwrap();
        core.transition(AgentState::Executing).unwrap();
        assert_eq!(core.state().step_count, 8);
        assert!(core.extend_action_budget(0).is_err());
        let expected_hash = digest(&serde_json::to_vec(&original).unwrap());
        journal.discard_task("task-1", 1, &expected_hash).unwrap();
        assert!(journal.load("task-1").unwrap().is_none());
        drop(journal);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn corruption_recovers_history_only_and_cannot_mint_budget_from_backup() {
        let mut journal = OperationalJournal::private("profile-a").unwrap();
        let mut record = checkpoint("task-1");
        journal.save(&record, 0).unwrap();
        record.budget.action_used = 8;
        record.budget.planning_used = 23;
        journal.save(&record, 1).unwrap();
        journal
            .connection
            .execute(
                "UPDATE checkpoints SET payload='broken' WHERE task_id='task-1'",
                [],
            )
            .unwrap();
        let loaded = journal.load("task-1").unwrap().unwrap();
        assert!(loaded.recovered_previous);
        assert_eq!(loaded.revision, 2);
        assert_eq!(loaded.checkpoint.budget.action_used, 7);
        assert!(AgentRuntimeCore::recover_checkpoint(&loaded, false).is_err());
        assert!(journal.save(&loaded.checkpoint, 2).is_err());
        journal
            .connection
            .execute("UPDATE checkpoints SET previous_checksum='invalid'", [])
            .unwrap();
        assert!(journal.load("task-1").is_err());
    }

    #[test]
    fn failed_transaction_preserves_current_and_backup_and_cas_rejects_stale_writers() {
        let root = directory();
        let path = root.join("journal.sqlite3");
        let mut one = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        let mut two = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        let mut record = checkpoint("task-1");
        one.save(&record, 0).unwrap();
        record.budget.action_used = 8;
        one.connection.execute_batch("CREATE TRIGGER fail_update BEFORE UPDATE ON checkpoints BEGIN SELECT RAISE(ABORT,'injected interruption'); END;").unwrap();
        assert!(one.save(&record, 1).is_err());
        let unchanged = two.load("task-1").unwrap().unwrap();
        assert_eq!(unchanged.revision, 1);
        assert_eq!(unchanged.checkpoint.budget.action_used, 7);
        one.connection
            .execute_batch("DROP TRIGGER fail_update")
            .unwrap();
        assert_eq!(one.save(&record, 1).unwrap(), 2);
        assert!(two.save(&record, 1).is_err());
        let stale_hash = digest(&serde_json::to_vec(&checkpoint("task-1")).unwrap());
        assert!(two.discard_task("task-1", 1, &stale_hash).is_err());
        let row: (String, String) = one
            .connection
            .query_row(
                "SELECT payload,previous_payload FROM checkpoints",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        assert_eq!(
            serde_json::from_str::<OperationalCheckpoint>(&row.0)
                .unwrap()
                .budget
                .action_used,
            8
        );
        assert_eq!(
            serde_json::from_str::<OperationalCheckpoint>(&row.1)
                .unwrap()
                .budget
                .action_used,
            7
        );
        drop(one);
        drop(two);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn administrative_retirement_revokes_open_handles_and_survives_repeated_restart() {
        let root = directory();
        let path = root.join("retire.sqlite3");
        let mut one = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        one.save(&checkpoint("before"), 0).unwrap();
        let mut two = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        assert!(OperationalJournal::retire_normal_existing(&path, "foreign").is_err());
        assert!(one.load("before").unwrap().is_some());
        OperationalJournal::retire_normal_existing(&path, "profile-a").unwrap();
        assert!(one.load("before").is_err());
        assert!(two.save(&checkpoint("late"), 0).is_err());
        drop(one);
        drop(two);
        OperationalJournal::retire_normal_existing(&path, "profile-a").unwrap();
        assert!(OperationalJournal::open_normal(&path, "profile-a").is_err());
        let missing = root.join("missing.sqlite3");
        OperationalJournal::retire_normal_existing(&missing, "profile-a").unwrap();
        assert!(!missing.exists());
        std::fs::remove_dir_all(root).unwrap();
    }

    fn fill_retention_fixture(journal: &mut OperationalJournal, terminal: CheckpointDisposition) {
        for n in 0..128 {
            let mut row = checkpoint(&format!("retained-{n:02}"));
            row.disposition = if n < 2 {
                terminal
            } else {
                CheckpointDisposition::Suspended
            };
            journal.save(&row, 0).unwrap();
        }
    }

    #[test]
    fn retention_preserves_bound_terminal_and_all_unresolved_records() {
        for disposition in [
            CheckpointDisposition::Completed,
            CheckpointDisposition::Failed,
            CheckpointDisposition::Cancelled,
        ] {
            let mut journal = OperationalJournal::private("profile-a").unwrap();
            fill_retention_fixture(&mut journal, disposition);
            journal
                .save_with_terminal_retention(
                    &checkpoint("incoming"),
                    0,
                    Some(&["retained-00".into()]),
                )
                .unwrap();
            assert!(journal.load("retained-00").unwrap().is_some());
            assert!(journal.load("retained-01").unwrap().is_none());
            assert!(journal.load("retained-02").unwrap().is_some());
            assert_eq!(journal.task_ids().unwrap().len(), 128);
            // The only remaining terminal is bound; unresolved state is never evicted.
            assert!(journal
                .save_with_terminal_retention(
                    &checkpoint("overflow"),
                    0,
                    Some(&["retained-00".into()])
                )
                .is_err());
            assert!(journal.load("overflow").unwrap().is_none());
        }
    }

    #[test]
    fn retention_does_not_touch_corrupt_future_or_recovered_terminal_rows() {
        for variant in ["corrupt", "future", "recovered", "wrong-scope"] {
            let mut journal = OperationalJournal::private("profile-a").unwrap();
            fill_retention_fixture(&mut journal, CheckpointDisposition::Cancelled);
            if variant == "recovered" {
                let current = journal.load("retained-00").unwrap().unwrap();
                journal.save(&current.checkpoint, 1).unwrap();
            }
            let mut value =
                serde_json::to_value(journal.load("retained-00").unwrap().unwrap().checkpoint)
                    .unwrap();
            if variant == "future" {
                value["schema_version"] = 99.into();
            }
            if variant == "wrong-scope" {
                value["profile_id"] = "other".into();
            }
            let payload = serde_json::to_string(&value).unwrap();
            let checksum = if variant == "corrupt" || variant == "recovered" {
                "0".repeat(64)
            } else {
                digest(payload.as_bytes())
            };
            journal
                .connection
                .execute(
                    "UPDATE checkpoints SET payload=?1,checksum=?2 WHERE task_id='retained-00'",
                    params![payload, checksum],
                )
                .unwrap();
            journal
                .save_with_terminal_retention(&checkpoint("incoming"), 0, Some(&[]))
                .unwrap();
            assert!(journal.load("retained-01").unwrap().is_none());
            let count: i64 = journal
                .connection
                .query_row(
                    "SELECT count(*) FROM checkpoints WHERE task_id='retained-00'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(count, 1, "{variant}");
            assert!(journal
                .save_with_terminal_retention(&checkpoint("overflow"), 0, Some(&[]))
                .is_err());
        }
    }

    #[test]
    fn retention_and_insertion_rollback_together_on_sql_failure() {
        let mut journal = OperationalJournal::private("profile-a").unwrap();
        fill_retention_fixture(&mut journal, CheckpointDisposition::Completed);
        journal.connection.execute_batch("CREATE TRIGGER fail_incoming BEFORE INSERT ON checkpoints WHEN NEW.task_id='incoming' BEGIN SELECT RAISE(ABORT, 'controlled insertion failure'); END;").unwrap();
        assert!(journal
            .save_with_terminal_retention(&checkpoint("incoming"), 0, Some(&[]))
            .is_err());
        assert_eq!(journal.task_ids().unwrap().len(), 128);
        assert!(journal.load("retained-00").unwrap().is_some());
        journal
            .connection
            .execute_batch("DROP TRIGGER fail_incoming")
            .unwrap();
        journal
            .save_with_terminal_retention(&checkpoint("incoming"), 0, Some(&[]))
            .unwrap();
        assert!(journal.load("retained-00").unwrap().is_none());
    }

    #[test]
    fn retention_survives_reopen_and_legacy_save_never_evicts() {
        let root = directory();
        let path = root.join("retention.sqlite3");
        let mut journal = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        fill_retention_fixture(&mut journal, CheckpointDisposition::Cancelled);
        assert!(journal.save(&checkpoint("incoming"), 0).is_err());
        assert!(journal
            .save_with_terminal_retention(
                &checkpoint("incoming"),
                0,
                Some(&vec!["bound".into(); 129])
            )
            .is_err());
        assert!(journal
            .save_with_terminal_retention(&checkpoint("incoming"), 0, Some(&["invalid/id".into()]))
            .is_err());
        journal
            .save_with_terminal_retention(&checkpoint("incoming"), 0, Some(&[]))
            .unwrap();
        drop(journal);
        let journal = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        assert_eq!(journal.task_ids().unwrap().len(), 128);
        assert!(journal.load("retained-00").unwrap().is_none());
        assert_eq!(journal.load("incoming").unwrap().unwrap().revision, 1);
        assert_eq!(
            journal
                .load("retained-02")
                .unwrap()
                .unwrap()
                .checkpoint
                .budget
                .planning_used,
            19
        );
        drop(journal);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn profile_scope_private_lifetime_tombstone_and_capacity_are_enforced() {
        let mut private = OperationalJournal::private("profile-a").unwrap();
        let db: String = private
            .connection
            .query_row(
                "SELECT file FROM pragma_database_list WHERE name='main'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(db.is_empty());
        for n in 0..128 {
            private.save(&checkpoint(&format!("task-{n}")), 0).unwrap();
        }
        assert_eq!(private.task_ids().unwrap().len(), 128);
        assert!(private.save(&checkpoint("extra"), 0).is_err());
        let expected_hash = digest(&serde_json::to_vec(&checkpoint("task-0")).unwrap());
        private.discard_task("task-0", 1, &expected_hash).unwrap();
        private.save(&checkpoint("extra"), 0).unwrap();
        let mut other = checkpoint("foreign");
        other.profile_id = "profile-b".into();
        assert!(private.save(&other, 0).is_err());
        drop(private);
        assert!(OperationalJournal::private("profile-a")
            .unwrap()
            .task_ids()
            .unwrap()
            .is_empty());
        let root = directory();
        let path = root.join("journal.sqlite3");
        let mut one = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        one.save(&checkpoint("task-1"), 0).unwrap();
        assert!(OperationalJournal::open_normal(&path, "profile-b").is_err());
        let mut two = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        one.delete_profile().unwrap();
        assert!(one.load("task-1").is_err());
        assert!(two.load("task-1").is_err());
        assert!(two.save(&checkpoint("task-2"), 0).is_err());
        assert!(OperationalJournal::open_normal(&path, "profile-a").is_err());
        let rows: i64 = two
            .connection
            .query_row("SELECT count(*) FROM checkpoints", [], |r| r.get(0))
            .unwrap();
        assert_eq!(rows, 0);
        drop(one);
        drop(two);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn unknown_schema_is_never_migrated_by_overwriting_existing_data() {
        let root = directory();
        let path = root.join("journal.sqlite3");
        {
            let connection = Connection::open(&path).unwrap();
            connection
                .execute_batch(
                    "CREATE TABLE legacy(value TEXT);INSERT INTO legacy VALUES ('preserve');",
                )
                .unwrap();
        }
        assert!(OperationalJournal::open_normal(&path, "profile-a").is_err());
        {
            let connection = Connection::open(&path).unwrap();
            let value: String = connection
                .query_row("SELECT value FROM legacy", [], |r| r.get(0))
                .unwrap();
            assert_eq!(value, "preserve");
            connection.pragma_update(None, "user_version", 3).unwrap();
        }
        assert!(OperationalJournal::open_normal(&path, "profile-a").is_err());
        std::fs::remove_dir_all(root).unwrap();
        let mut journal = OperationalJournal::private("profile-a").unwrap();
        let record = checkpoint("task-1");
        journal.save(&record, 0).unwrap();
        journal.save(&record, 1).unwrap();
        let mut future = serde_json::to_value(record).unwrap();
        future["schema_version"] = 2.into();
        let payload = serde_json::to_string(&future).unwrap();
        journal
            .connection
            .execute(
                "UPDATE checkpoints SET payload=?1,checksum=?2",
                params![payload, digest(payload.as_bytes())],
            )
            .unwrap();
        assert!(journal.load("task-1").is_err());
    }

    #[test]
    fn schema_cannot_store_executable_authority_and_rejects_oversized_or_unminimized_records() {
        let record = checkpoint("task-1");
        record.validate().unwrap();
        for key in [
            "pending_action",
            "permission_rules",
            "pending_authorized",
            "targets",
            "page_text",
            "screenshot",
            "active_url",
        ] {
            let mut value = serde_json::to_value(&record).unwrap();
            value[key] = true.into();
            assert!(
                serde_json::from_value::<OperationalCheckpoint>(value).is_err(),
                "{key}"
            );
        }
        let mut bad = record.clone();
        bad.objective.text = "Use [PRIVATE-INPUT:old]".into();
        assert!(bad.validate().is_err());
        bad = record.clone();
        bad.objective.text = "a".repeat(MAX_TEXT_BYTES + 1);
        assert!(bad.validate().is_err());
        bad = record.clone();
        bad.attempts[0].operation_sha256 = "not a digest".into();
        assert!(bad.validate().is_err());
        bad = record.clone();
        bad.attempts.push(bad.attempts[0].clone());
        assert!(bad.validate().is_err());
        bad = record.clone();
        bad.budget.action_used = 11;
        assert!(bad.validate().is_err());
        bad = record.clone();
        bad.counters.round_provider_failures = 2;
        assert!(bad.validate().is_err());
        let mut private = OperationalJournal::private("profile-a").unwrap();
        assert!(private.save(&bad, 0).is_err());
        assert!(private.task_ids().unwrap().is_empty());
        let mut redacted = record;
        redacted.objective = RecoveryText {
            text: "Provide [redacted] again".into(),
            needs_user_input: true,
        };
        private.save(&redacted, 0).unwrap();
        assert!(
            private
                .load("task-1")
                .unwrap()
                .unwrap()
                .checkpoint
                .objective
                .needs_user_input
        );
    }

    #[test]
    fn cumulative_budget_and_history_cannot_be_reset_or_terminal_task_reopened() {
        let mut journal = OperationalJournal::private("profile-a").unwrap();
        let record = checkpoint("task-1");
        journal.save(&record, 0).unwrap();
        let mut bad = record.clone();
        bad.budget.planning_used = 0;
        assert!(journal.save(&bad, 1).is_err());
        bad = record.clone();
        bad.action_sequence = 0;
        bad.attempts.clear();
        assert!(journal.save(&bad, 1).is_err());
        bad = record.clone();
        bad.counters.inference.local_attempts = 0;
        assert!(journal.save(&bad, 1).is_err());
        bad = record.clone();
        bad.disposition = CheckpointDisposition::Cancelled;
        journal.save(&bad, 1).unwrap();
        let loaded = journal.load("task-1").unwrap().unwrap();
        assert!(AgentRuntimeCore::recover_checkpoint(&loaded, false).is_err());
        assert!(journal.save(&record, 2).is_err());
        let mut active = loaded;
        active.checkpoint.disposition = CheckpointDisposition::Suspended;
        let mut core = AgentRuntimeCore::recover_checkpoint(&active, false).unwrap();
        core.transition(AgentState::Cancelled("explicit".into()))
            .unwrap();
        assert!(core.accept_recovery_decision().is_err());
    }

    #[test]
    fn redacted_information_is_not_invented_by_an_explicit_continue() {
        let mut journal = OperationalJournal::private("profile-a").unwrap();
        let mut record = checkpoint("task-1");
        record.objective = text("Use the missing [redacted] value");
        record.objective.needs_user_input = true;
        journal.save(&record, 0).unwrap();
        let mut core =
            AgentRuntimeCore::recover_checkpoint(&journal.load("task-1").unwrap().unwrap(), false)
                .unwrap();
        assert_eq!(core.state().status, "Suspended");
        assert!(core.accept_recovery_decision().is_err());
        assert!(core.reconcile_recovery_observation(Vec::new()).is_err());
        assert!(core.enqueue_action(targetless_action()).is_err());
    }

    #[test]
    fn objective_input_cannot_clear_other_missing_recovery_fields() {
        for field in ["strategy", "expectation", "attempt"] {
            let mut record = checkpoint("task-1");
            record.objective = RecoveryText {
                text: "Use [redacted]".into(),
                needs_user_input: true,
            };
            if field == "strategy" {
                record.strategy = RecoveryText {
                    text: "Submit the second [redacted]".into(),
                    needs_user_input: true,
                };
            }
            if field == "expectation" {
                record
                    .pending_expectation
                    .as_mut()
                    .unwrap()
                    .needs_user_input = true;
            }
            if field == "attempt" {
                record.attempts[0].hypothesis.needs_user_input = true;
            }
            let mut journal = OperationalJournal::private("profile-a").unwrap();
            journal.save(&record, 0).unwrap();
            let mut core = AgentRuntimeCore::recover_checkpoint(
                &journal.load("task-1").unwrap().unwrap(),
                false,
            )
            .unwrap();
            let objective = format!("Use [private-input:v1:{}]", "a".repeat(32));
            assert!(
                core.validate_recovery_decision_with_input(&objective)
                    .is_err(),
                "{field}"
            );
            assert!(
                core.accept_recovery_decision_with_input(&objective)
                    .is_err(),
                "{field}"
            );
            assert!(core.reconcile_recovery_observation(Vec::new()).is_err());
            assert_eq!(core.state().status, "Suspended");
            assert_eq!(core.state().step_count, record.budget.action_used);
        }
    }

    fn field_recovery_fixture() -> (
        AgentRuntimeCore,
        Vec<crate::runtime::RecoveryInputTemplate>,
        Vec<crate::runtime::RecoveryInputRestoration>,
    ) {
        use crate::runtime::{RecoveryInputRestoration, RecoveryInputTemplate};
        let mut record = checkpoint("task-1");
        record.objective = RecoveryText {
            text: "Inspect public results".into(),
            needs_user_input: true,
        };
        record.strategy = RecoveryText {
            text: "Use [redacted] without submitting".into(),
            needs_user_input: true,
        };
        record.pending_expectation = None;
        let mut source = vec![
            RecoveryInputTemplate {
                id: "objective".into(),
                text: record.objective.text.clone(),
                needs_user_input: false,
            },
            RecoveryInputTemplate {
                id: "strategy".into(),
                text: record.strategy.text.clone(),
                needs_user_input: true,
            },
        ];
        for attempt in &record.attempts {
            for (part, text) in [
                ("hypothesis", &attempt.hypothesis),
                ("expected_effect", &attempt.expected_effect),
                ("strategy", &attempt.strategy),
            ] {
                source.push(RecoveryInputTemplate {
                    id: format!("attempt:{}:{part}", attempt.action_id),
                    text: text.text.clone(),
                    needs_user_input: text.needs_user_input,
                });
            }
        }
        source.extend([
            RecoveryInputTemplate {
                id: "next_requirement:missing_delivery".into(),
                text: "Need [redacted]".into(),
                needs_user_input: true,
            },
            RecoveryInputTemplate {
                id: "next_requirement:next_step".into(),
                text: "Inspect only".into(),
                needs_user_input: false,
            },
        ]);
        let fields = source
            .iter()
            .enumerate()
            .map(|(i, t)| RecoveryInputRestoration {
                id: t.id.clone(),
                text: t
                    .text
                    .replace("[redacted]", &format!("[private-input:v1:{i:032x}]")),
            })
            .collect();
        let mut journal = OperationalJournal::private("profile-a").unwrap();
        journal.save(&record, 0).unwrap();
        let core =
            AgentRuntimeCore::recover_checkpoint(&journal.load("task-1").unwrap().unwrap(), false)
                .unwrap();
        (core, source, fields)
    }
    #[test]
    fn complete_field_input_is_one_time_and_still_requires_fresh_observation() {
        let (mut core, source, fields) = field_recovery_fixture();
        let used = core.state().step_count;
        core.bind_recovery_input_fields(source.clone()).unwrap();
        assert!(core.bind_recovery_input_fields(source).is_err());
        assert!(core
            .validate_recovery_decision_with_input(&fields[0].text)
            .is_err());
        core.validate_recovery_decision_with_fields(&fields[0].text, &fields)
            .unwrap();
        assert!(core.enqueue_action(targetless_action()).is_err());
        core.accept_recovery_decision_with_fields(&fields[0].text, &fields)
            .unwrap();
        assert_eq!(core.state().status, "Suspended");
        assert_eq!(core.state().step_count, used);
        assert!(core.enqueue_action(targetless_action()).is_err());
        assert!(core
            .accept_recovery_decision_with_fields(&fields[0].text, &fields)
            .is_err());
        core.reconcile_recovery_observation(Vec::new()).unwrap();
        core.transition(AgentState::Planning).unwrap();
        assert_eq!(core.state().step_count, used);
    }
    #[test]
    fn field_restoration_rejects_incomplete_raw_or_changed_context_without_rebinding() {
        for mode in [
            "missing",
            "order",
            "raw",
            "unknown",
            "public",
            "objective",
            "malformed",
            "source",
            "source-attempt",
            "source-omission",
        ] {
            let (mut core, mut source, mut fields) = field_recovery_fixture();
            if mode.starts_with("source") {
                if mode == "source" {
                    source[1].text = "Other source".into();
                } else if mode == "source-attempt" {
                    source[2].text = "Other hypothesis".into();
                } else {
                    source.drain(2..5);
                }
                assert!(core.bind_recovery_input_fields(source).is_err());
                continue;
            }
            core.bind_recovery_input_fields(source).unwrap();
            match mode {
                "missing" => {
                    fields.pop();
                }
                "order" => fields.swap(1, 2),
                "raw" => fields[1].text = "Use PRIVATE_RAW_VALUE without submitting".into(),
                "unknown" => fields[1].id = "permission".into(),
                "public" => fields[3].text = "Submit now".into(),
                "objective" => fields[0].text = "Different goal".into(),
                _ => fields[1].text = "Use [private-input:v1:bad] without submitting".into(),
            };
            assert!(
                core.accept_recovery_decision_with_fields("Inspect public results", &fields)
                    .is_err(),
                "{mode}"
            );
            assert_eq!(core.state().status, "Suspended");
            assert!(core.reconcile_recovery_observation(Vec::new()).is_err());
        }
    }

    #[test]
    fn old_targets_are_not_restored_and_exhausted_action_budget_stays_exhausted() {
        let mut journal = OperationalJournal::private("profile-a").unwrap();
        let mut record = checkpoint("task-1");
        record.budget.action_used = 10;
        journal.save(&record, 0).unwrap();
        let mut core =
            AgentRuntimeCore::recover_checkpoint(&journal.load("task-1").unwrap().unwrap(), false)
                .unwrap();
        core.accept_recovery_decision().unwrap();
        core.reconcile_recovery_observation(Vec::<DOMNodePayload>::new())
            .unwrap();
        let mut action = targetless_action();
        action.action_type = "click".into();
        action.target_id = Some(7);
        action.value = None;
        assert!(core.enqueue_action(action).is_err());
        core.transition(AgentState::Planning).unwrap();
        assert!(core.transition(AgentState::Executing).is_err());
        assert_eq!(core.state().step_count, 10);
        assert_ne!(core.state().status, "Completed");
    }

    #[test]
    fn exhausted_maximum_integer_budget_cannot_overflow_into_new_authority() {
        let mut journal = OperationalJournal::private("profile-a").unwrap();
        let mut record = checkpoint("task-1");
        record.budget.action_limit = u32::MAX;
        record.budget.action_used = u32::MAX;
        journal.save(&record, 0).unwrap();
        let mut core =
            AgentRuntimeCore::recover_checkpoint(&journal.load("task-1").unwrap().unwrap(), false)
                .unwrap();
        core.accept_recovery_decision().unwrap();
        core.reconcile_recovery_observation(Vec::new()).unwrap();
        core.transition(AgentState::Planning).unwrap();
        assert!(core.transition(AgentState::Executing).is_err());
        assert_eq!(core.state().step_count, u32::MAX);
        assert_ne!(core.state().status, "Executing");
    }

    #[cfg(unix)]
    #[test]
    fn normal_file_is_private_and_symlinks_are_rejected() {
        use std::os::unix::{fs::symlink, fs::PermissionsExt};
        let root = directory();
        let path = root.join("journal.sqlite3");
        let journal = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        assert_eq!(
            std::fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            0o600
        );
        drop(journal);
        let link = root.join("link.sqlite3");
        symlink(&path, &link).unwrap();
        assert!(OperationalJournal::open_normal(&link, "profile-a").is_err());
        let dangling = root.join("dangling.sqlite3");
        symlink(root.join("missing"), &dangling).unwrap();
        assert!(OperationalJournal::open_normal(&dangling, "profile-a").is_err());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn interruption_child() {
        let Some(path) = std::env::var_os("OYVYO_OPERATIONAL_CHECKPOINT_TEST_DB") else {
            return;
        };
        let mut journal = OperationalJournal::open_normal(Path::new(&path), "profile-a").unwrap();
        if std::env::var_os("OYVYO_OPERATIONAL_CHECKPOINT_TEST_COMMIT").is_some() {
            let mut record = checkpoint("task-1");
            record.budget.action_used = 8;
            journal.save(&record, 1).unwrap();
        } else {
            journal.connection.execute_batch("BEGIN IMMEDIATE; UPDATE checkpoints SET payload='interrupted',checksum='interrupted',revision=2 WHERE task_id='task-1';").unwrap();
        }
        // Exit without Rust/SQLite destructors, simulating process loss on each
        // side of COMMIT. The parent must reconcile instead of replaying.
        std::process::exit(19);
    }

    #[test]
    fn process_loss_before_and_after_commit_keeps_last_durable_dispatch_state() {
        let root = directory();
        let path = root.join("journal.sqlite3");
        {
            let mut journal = OperationalJournal::open_normal(&path, "profile-a").unwrap();
            journal.save(&checkpoint("task-1"), 0).unwrap();
        }
        for committed in [false, true] {
            let mut child = std::process::Command::new(std::env::current_exe().unwrap());
            child
                .args([
                    "--exact",
                    "operational_checkpoint::tests::interruption_child",
                ])
                .env("OYVYO_OPERATIONAL_CHECKPOINT_TEST_DB", &path)
                .env_remove("OYVYO_OPERATIONAL_CHECKPOINT_TEST_COMMIT")
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null());
            if committed {
                child.env("OYVYO_OPERATIONAL_CHECKPOINT_TEST_COMMIT", "1");
            }
            assert_eq!(child.status().unwrap().code(), Some(19));
            let journal = OperationalJournal::open_normal(&path, "profile-a").unwrap();
            let loaded = journal.load("task-1").unwrap().unwrap();
            assert_eq!(loaded.revision, if committed { 2 } else { 1 });
            assert_eq!(
                loaded.checkpoint.budget.action_used,
                if committed { 8 } else { 7 }
            );
            assert_eq!(loaded.checkpoint.stage, DispatchStage::DispatchReserved);
            assert!(!loaded.recovered_previous);
            let mut core = AgentRuntimeCore::recover_checkpoint(&loaded, false).unwrap();
            assert_eq!(core.state().status, "Suspended");
            assert!(core.pop_action().is_none());
            assert!(core.enqueue_action(targetless_action()).is_err());
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    fn make_v1(path: &Path) -> OperationalCheckpoint {
        let mut journal = OperationalJournal::open_normal(path, "profile-a").unwrap();
        let record = checkpoint("task-1");
        journal.save(&record, 0).unwrap();
        journal.save(&record, 1).unwrap();
        journal
            .connection
            .execute_batch("ALTER TABLE scope DROP COLUMN record_kind; PRAGMA user_version=1;")
            .unwrap();
        record
    }

    #[test]
    fn migration_binds_record_kind_with_verified_backup_and_is_idempotent() {
        let root = directory();
        let path = root.join("journal.sqlite3");
        let record = make_v1(&path);
        let backup = path.with_extension("pre-operational-v2.sqlite3");
        let journal = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        assert_eq!(journal.load("task-1").unwrap().unwrap().checkpoint, record);
        assert_eq!(journal.load("task-1").unwrap().unwrap().revision, 2);
        let version: i64 = journal
            .connection
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, 2);
        let original =
            Connection::open_with_flags(&backup, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                .unwrap();
        let version: i64 = original
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, 1);
        assert_eq!(
            v1_snapshot(&original, "profile-a").unwrap(),
            v1_snapshot(&journal.connection, "profile-a").unwrap()
        );
        drop(original);
        drop(journal);
        let before = digest(&std::fs::read(&backup).unwrap());
        drop(OperationalJournal::open_normal(&path, "profile-a").unwrap());
        assert_eq!(digest(&std::fs::read(&backup).unwrap()), before);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            assert_eq!(
                std::fs::metadata(&backup).unwrap().permissions().mode() & 0o777,
                0o600
            );
        }
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn failed_migration_rolls_back_version_and_schema_retaining_the_recovery_copy() {
        let root = directory();
        let path = root.join("journal.sqlite3");
        make_v1(&path);
        {
            let connection = Connection::open(&path).unwrap();
            connection.execute_batch("CREATE TRIGGER reject_kind BEFORE UPDATE ON scope BEGIN SELECT RAISE(ABORT,'migration interrupted'); END;").unwrap();
        }
        assert!(OperationalJournal::open_normal(&path, "profile-a").is_err());
        let backup = path.with_extension("pre-operational-v2.sqlite3");
        assert!(backup.is_file());
        {
            let connection = Connection::open(&path).unwrap();
            let version: i64 = connection
                .pragma_query_value(None, "user_version", |r| r.get(0))
                .unwrap();
            assert_eq!(version, 1);
            assert!(connection.prepare("SELECT record_kind FROM scope").is_err());
            assert!(v1_snapshot(&connection, "profile-a").is_ok());
            connection
                .execute_batch("DROP TRIGGER reject_kind")
                .unwrap();
        }
        let before = digest(&std::fs::read(&backup).unwrap());
        let journal = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        assert_eq!(journal.load("task-1").unwrap().unwrap().revision, 2);
        assert_eq!(digest(&std::fs::read(&backup).unwrap()), before);
        drop(journal);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn invalid_migration_backup_is_preserved_and_never_overwrites_the_v1_source() {
        let root = directory();
        let path = root.join("journal.sqlite3");
        make_v1(&path);
        let backup = path.with_extension("pre-operational-v2.sqlite3");
        std::fs::write(&backup, b"unrecognized recovery copy").unwrap();
        assert!(OperationalJournal::open_normal(&path, "profile-a").is_err());
        assert_eq!(
            std::fs::read(&backup).unwrap(),
            b"unrecognized recovery copy"
        );
        let connection = Connection::open(&path).unwrap();
        let version: i64 = connection
            .pragma_query_value(None, "user_version", |r| r.get(0))
            .unwrap();
        assert_eq!(version, 1);
        assert!(v1_snapshot(&connection, "profile-a").is_ok());
        drop(connection);
        std::fs::remove_dir_all(root).unwrap();
    }
    #[test]
    fn read_existing_catalog_is_readonly_and_keeps_a_consistent_wal_snapshot() {
        let root = directory();
        let path = root.join("operational.sqlite3");
        let mut writer = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        // Explicit WAL fixture exercises a writer committing during the read snapshot.
        writer
            .connection
            .pragma_update(None, "journal_mode", "WAL")
            .unwrap();
        let mut record = checkpoint("task");
        writer.save(&record, 0).unwrap();
        let reader = OperationalJournal::read_normal_existing(&path, "profile-a").unwrap();
        assert_eq!(reader.load("task").unwrap().unwrap().revision, 1);
        record.budget.planning_used += 1;
        writer.save(&record, 1).unwrap();
        assert_eq!(reader.load("task").unwrap().unwrap().revision, 1);
        assert!(reader
            .connection
            .execute("DELETE FROM checkpoints", [])
            .is_err());
        drop(reader);
        let fresh = OperationalJournal::read_normal_existing(&path, "profile-a").unwrap();
        assert_eq!(fresh.load("task").unwrap().unwrap().revision, 2);
        drop(fresh);
        drop(writer);
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn read_existing_catalog_never_creates_or_migrates_and_refuses_wrong_scope() {
        let root = directory();
        let path = root.join("operational.sqlite3");
        assert!(OperationalJournal::read_normal_existing(&path, "profile-a").is_err());
        assert!(!path.exists());
        let writer = OperationalJournal::open_normal(&path, "profile-a").unwrap();
        drop(writer);
        assert!(OperationalJournal::read_normal_existing(&path, "profile-b").is_err());
        let connection = Connection::open(&path).unwrap();
        connection.pragma_update(None, "user_version", 99).unwrap();
        assert!(OperationalJournal::read_normal_existing(&path, "profile-a").is_err());
        assert_eq!(
            connection
                .pragma_query_value::<i64, _>(None, "user_version", |r| r.get(0))
                .unwrap(),
            99
        );
        drop(connection);
        std::fs::remove_dir_all(root).unwrap();
    }
}
