use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const SCHEMA_VERSION: i64 = 4;

pub struct SessionStorage {
    connection: Connection,
}

impl SessionStorage {
    pub fn database_path(&self) -> Option<&str> {
        self.connection.path().filter(|path| !path.is_empty())
    }
    pub fn from_env() -> Result<Self, String> {
        let root = std::env::var_os("OYVYO_USER_DATA_DIR")
            .map(PathBuf::from)
            .ok_or_else(|| "profile database directory is unavailable".to_string())?;
        let root = root.join("state");
        std::fs::create_dir_all(&root)
            .map_err(|_| "profile database directory could not be created".to_string())?;
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&root, std::fs::Permissions::from_mode(0o700)).map_err(
                |_| "profile database directory permissions could not be set".to_string(),
            )?;
        }
        let path = root.join("browser-state.sqlite3");
        let mut storage = Self::open(&path)?;
        let legacy_checklist = std::env::var_os("OYVYO_USER_DATA_DIR")
            .map(PathBuf::from)
            .map(|user_data| user_data.join("agent_checklist.sqlite"));
        if let Some(source) = legacy_checklist {
            if let Err(_error) = storage.import_legacy_checklists(&source) {
                eprintln!("legacy checklist migration failed; recovery copy was retained when available [LEGACY_CHECKLIST_IMPORT_FAILED]");
            }
        }
        Ok(storage)
    }

    pub fn open(path: &Path) -> Result<Self, String> {
        let connection = Connection::open(path)
            .map_err(|_| "profile database could not be opened".to_string())?;
        #[cfg(unix)]
        if path != Path::new(":memory:") {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))
                .map_err(|_| "profile database permissions could not be set".to_string())?;
        }
        connection
            .busy_timeout(std::time::Duration::from_secs(3))
            .map_err(|_| "profile database timeout could not be configured".to_string())?;
        connection
            .pragma_update(None, "journal_mode", "WAL")
            .map_err(|_| "profile database journal mode could not be configured".to_string())?;
        connection
            .pragma_update(None, "foreign_keys", "ON")
            .map_err(|_| "profile database constraints could not be enabled".to_string())?;
        let storage = Self { connection };
        storage.migrate()?;
        Ok(storage)
    }

    fn migrate(&self) -> Result<(), String> {
        let current: i64 = self
            .connection
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .map_err(|_| "profile database schema version could not be read".to_string())?;
        if current > SCHEMA_VERSION {
            return Err("profile database schema is newer than this application".into());
        }
        if current == SCHEMA_VERSION {
            return Ok(());
        }
        let tx = self
            .connection
            .unchecked_transaction()
            .map_err(|_| "profile database migration could not begin".to_string())?;
        tx.execute_batch(
            "CREATE TABLE IF NOT EXISTS retired_agent_profiles (profile_id TEXT PRIMARY KEY NOT NULL);
            CREATE TABLE IF NOT EXISTS session_snapshots (
                profile_id TEXT PRIMARY KEY NOT NULL,
                schema_version INTEGER NOT NULL CHECK(schema_version > 0),
                updated_at INTEGER NOT NULL,
                data_json TEXT NOT NULL CHECK(json_valid(data_json))
            );
            CREATE TABLE IF NOT EXISTS recently_closed (
                profile_id TEXT PRIMARY KEY NOT NULL,
                schema_version INTEGER NOT NULL CHECK(schema_version > 0),
                updated_at INTEGER NOT NULL,
                data_json TEXT NOT NULL CHECK(json_valid(data_json))
            );
            CREATE TABLE IF NOT EXISTS browsing_history (
                profile_id TEXT PRIMARY KEY NOT NULL,
                schema_version INTEGER NOT NULL CHECK(schema_version > 0),
                updated_at INTEGER NOT NULL,
                data_json TEXT NOT NULL CHECK(json_valid(data_json))
            );
            CREATE TABLE IF NOT EXISTS legacy_agent_checklists (
                profile_id TEXT NOT NULL,
                session_id TEXT NOT NULL,
                goal TEXT NOT NULL,
                current_step_index INTEGER NOT NULL,
                steps_json TEXT NOT NULL CHECK(json_valid(steps_json)),
                updated_at INTEGER NOT NULL,
                source_sha256 TEXT NOT NULL,
                PRIMARY KEY(profile_id, session_id)
            );
            CREATE TABLE IF NOT EXISTS legacy_imports (
                source_name TEXT PRIMARY KEY NOT NULL,
                source_sha256 TEXT NOT NULL,
                row_count INTEGER NOT NULL,
                backup_path TEXT NOT NULL,
                imported_at INTEGER NOT NULL
            );",
        )
        .map_err(|_| "profile database schema migration failed".to_string())?;
        for table in ["session_snapshots", "recently_closed", "browsing_history"] {
            for operation in ["INSERT", "UPDATE"] {
                tx.execute_batch(&format!("CREATE TRIGGER IF NOT EXISTS {table}_retired_{operation} BEFORE {operation} ON {table} WHEN EXISTS(SELECT 1 FROM retired_agent_profiles WHERE profile_id=NEW.profile_id) BEGIN SELECT RAISE(ABORT, 'profile retired'); END;"))
                    .map_err(|_| "profile revocation guard migration failed".to_string())?;
            }
        }
        tx.pragma_update(None, "user_version", SCHEMA_VERSION)
            .map_err(|_| "profile database schema version could not be written".to_string())?;
        tx.commit()
            .map_err(|_| "profile database schema migration could not commit".to_string())
    }

    fn import_legacy_checklists(&mut self, source_path: &Path) -> Result<(), String> {
        if !source_path.is_file() {
            return Ok(());
        }
        let source =
            Connection::open_with_flags(source_path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                .map_err(|_| {
                    "legacy checklist database could not be opened read-only".to_string()
                })?;
        let has_table: bool = source
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name='agent_checklists')",
                [],
                |row| row.get(0),
            )
            .map_err(|_| "legacy checklist schema could not be inspected".to_string())?;
        if !has_table {
            return Ok(());
        }

        let backup_dir = self
            .connection
            .path()
            .map(Path::new)
            .and_then(Path::parent)
            .unwrap_or_else(|| Path::new("."));
        let temporary_backup_path = backup_dir.join("agent_checklist.sqlite.pre-rust.tmp");
        let mut backup = Connection::open(&temporary_backup_path)
            .map_err(|_| "legacy checklist recovery backup could not be created".to_string())?;
        {
            let online_backup = rusqlite::backup::Backup::new(&source, &mut backup)
                .map_err(|_| "legacy checklist online backup could not start".to_string())?;
            online_backup
                .run_to_completion(32, std::time::Duration::from_millis(10), None)
                .map_err(|_| "legacy checklist online backup could not complete".to_string())?;
        }
        drop(backup);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(
                &temporary_backup_path,
                std::fs::Permissions::from_mode(0o600),
            )
            .map_err(|_| "legacy checklist backup permissions could not be set".to_string())?;
        }
        let backup_bytes = std::fs::read(&temporary_backup_path)
            .map_err(|_| "legacy checklist backup could not be verified".to_string())?;
        let source_sha256 = format!("{:x}", Sha256::digest(&backup_bytes));
        let backup_path = backup_dir.join(format!(
            "agent_checklist.sqlite.pre-rust-{source_sha256}.bak"
        ));
        if backup_path.exists() {
            std::fs::remove_file(&temporary_backup_path).map_err(|_| {
                "duplicate legacy checklist backup could not be removed".to_string()
            })?;
        } else {
            std::fs::rename(&temporary_backup_path, &backup_path).map_err(|_| {
                "verified legacy checklist backup could not be retained".to_string()
            })?;
        }

        let backup_db =
            Connection::open_with_flags(&backup_path, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                .map_err(|_| "legacy checklist backup could not be reopened".to_string())?;
        let mut statement = backup_db
            .prepare("SELECT session_id, goal, current_step_index, steps_json, updated_at FROM agent_checklists ORDER BY session_id")
            .map_err(|_| "legacy checklist rows could not be read".to_string())?;
        let rows = statement
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, Option<String>>(1)?.unwrap_or_default(),
                    row.get::<_, Option<i64>>(2)?.unwrap_or_default(),
                    row.get::<_, String>(3)?,
                    row.get::<_, Option<i64>>(4)?.unwrap_or_default(),
                ))
            })
            .map_err(|_| "legacy checklist rows could not be enumerated".to_string())?;
        let mut imported = Vec::new();
        for row in rows {
            let (session_id, goal, current_step_index, steps_json, updated_at) =
                row.map_err(|_| "legacy checklist row is malformed".to_string())?;
            if session_id.is_empty() || session_id.len() > 512 || current_step_index < 0 {
                return Err("legacy checklist row is outside supported bounds".into());
            }
            let steps: Value = serde_json::from_str(&steps_json)
                .map_err(|_| "legacy checklist steps contain invalid JSON".to_string())?;
            if !steps.is_array() || steps_json.len() > 2 * 1024 * 1024 {
                return Err("legacy checklist steps exceed supported bounds".into());
            }
            imported.push((session_id, goal, current_step_index, steps_json, updated_at));
        }
        if imported.len() > 100_000 {
            return Err("legacy checklist database exceeds the migration row limit".into());
        }
        let tx = self
            .connection
            .transaction()
            .map_err(|_| "legacy checklist migration transaction could not begin".to_string())?;
        let prior_hash: Option<String> = tx
            .query_row(
                "SELECT source_sha256 FROM legacy_imports WHERE source_name='agent_checklist.sqlite'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|_| "legacy checklist migration state could not be read".to_string())?;
        if prior_hash.as_deref() == Some(source_sha256.as_str()) {
            return Ok(());
        }
        tx.execute(
            "DELETE FROM legacy_agent_checklists WHERE profile_id='legacy'",
            [],
        )
        .map_err(|_| "previous legacy checklist rows could not be replaced".to_string())?;
        for (session_id, goal, current_step_index, steps_json, updated_at) in &imported {
            tx.execute(
                "INSERT INTO legacy_agent_checklists (profile_id,session_id,goal,current_step_index,steps_json,updated_at,source_sha256) VALUES ('legacy',?1,?2,?3,?4,?5,?6) ON CONFLICT(profile_id,session_id) DO UPDATE SET goal=excluded.goal,current_step_index=excluded.current_step_index,steps_json=excluded.steps_json,updated_at=excluded.updated_at,source_sha256=excluded.source_sha256",
                params![session_id, goal, current_step_index, steps_json, updated_at, source_sha256],
            )
            .map_err(|_| "legacy checklist row could not be imported".to_string())?;
        }
        tx.execute(
            "INSERT INTO legacy_imports (source_name,source_sha256,row_count,backup_path,imported_at) VALUES ('agent_checklist.sqlite',?1,?2,?3,?4) ON CONFLICT(source_name) DO UPDATE SET source_sha256=excluded.source_sha256,row_count=excluded.row_count,backup_path=excluded.backup_path,imported_at=excluded.imported_at",
            params![source_sha256, imported.len() as i64, backup_path.to_string_lossy(), now_ms()],
        )
        .map_err(|_| "legacy checklist migration receipt could not be saved".to_string())?;
        let imported_count: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM legacy_agent_checklists WHERE profile_id='legacy'",
                [],
                |row| row.get(0),
            )
            .map_err(|_| "legacy checklist migration could not be verified".to_string())?;
        if imported_count != imported.len() as i64 {
            return Err("legacy checklist row count did not verify after import".into());
        }
        let mut verification = tx
            .prepare("SELECT session_id,goal,current_step_index,steps_json,updated_at,source_sha256 FROM legacy_agent_checklists WHERE profile_id='legacy' ORDER BY session_id")
            .map_err(|_| "legacy checklist rows could not be verified".to_string())?;
        let verified_rows = verification
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, i64>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, i64>(4)?,
                    row.get::<_, String>(5)?,
                ))
            })
            .map_err(|_| "legacy checklist rows could not be verified".to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|_| "legacy checklist rows could not be verified".to_string())?;
        drop(verification);
        let expected_rows = imported
            .iter()
            .map(|(session_id, goal, step_index, steps_json, updated_at)| {
                (
                    session_id.clone(),
                    goal.clone(),
                    *step_index,
                    steps_json.clone(),
                    *updated_at,
                    source_sha256.clone(),
                )
            })
            .collect::<Vec<_>>();
        if verified_rows != expected_rows {
            return Err("legacy checklist row contents did not verify after import".into());
        }
        tx.commit()
            .map_err(|_| "legacy checklist migration could not commit".to_string())
    }

    pub fn ensure_profile_available(&self, profile_id: &str) -> Result<(), String> {
        let retired: bool = self
            .connection
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM retired_agent_profiles WHERE profile_id=?1)",
                [profile_id],
                |r| r.get(0),
            )
            .map_err(|_| "profile revocation state unavailable".to_string())?;
        if retired {
            return Err("profile storage retired".into());
        }
        Ok(())
    }

    /// Exact-profile deletion only. Unattributed legacy imports/backups are not
    /// guessed to belong to this profile and are deliberately preserved.
    pub fn retire_profile(&mut self, profile_id: &str) -> Result<(), String> {
        validate_scope(profile_id, "session")?;
        let tx = self
            .connection
            .transaction_with_behavior(rusqlite::TransactionBehavior::Immediate)
            .map_err(|_| "profile retirement transaction unavailable".to_string())?;
        tx.execute(
            "INSERT OR IGNORE INTO retired_agent_profiles(profile_id) VALUES (?1)",
            [profile_id],
        )
        .map_err(|_| "profile retirement revocation failed".to_string())?;
        for table in [
            "session_snapshots",
            "recently_closed",
            "browsing_history",
            "session_checkpoints",
            "verified_agent_experiences",
        ] {
            let exists: bool = tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='table' AND name=?1)",
                    [table],
                    |r| r.get(0),
                )
                .map_err(|_| "profile retirement schema unavailable".to_string())?;
            if exists {
                tx.execute(
                    &format!("DELETE FROM {table} WHERE profile_id=?1"),
                    [profile_id],
                )
                .map_err(|_| "profile retirement deletion failed".to_string())?;
            }
        }
        tx.commit()
            .map_err(|_| "profile retirement commit failed".to_string())
    }

    pub fn read(&self, profile_id: &str, kind: &str) -> Result<Option<(i64, Value)>, String> {
        validate_scope(profile_id, kind)?;
        self.ensure_profile_available(profile_id)?;
        let table = table_for(kind);
        let sql = format!("SELECT schema_version, data_json FROM {table} WHERE profile_id = ?1");
        let row: Option<(i64, String)> = self
            .connection
            .query_row(&sql, params![profile_id], |row| {
                Ok((row.get(0)?, row.get(1)?))
            })
            .optional()
            .map_err(|_| "profile data could not be read".to_string())?;
        row.map(|(version, value)| {
            serde_json::from_str(&value)
                .map(|value| (version, value))
                .map_err(|_| "stored profile data is invalid".to_string())
        })
        .transpose()
    }

    pub fn write(
        &mut self,
        profile_id: &str,
        kind: &str,
        schema_version: i64,
        data: &Value,
    ) -> Result<(), String> {
        validate_scope(profile_id, kind)?;
        self.ensure_profile_available(profile_id)?;
        if schema_version <= 0 {
            return Err("profile data schema version must be positive".into());
        }
        let json = serde_json::to_string(data)
            .map_err(|_| "profile data could not be serialized".to_string())?;
        if json.len() > 4 * 1024 * 1024 {
            return Err("profile data exceeds the 4 MiB storage limit".into());
        }
        let table = table_for(kind);
        let sql = format!(
            "INSERT INTO {table} (profile_id, schema_version, updated_at, data_json)
             VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(profile_id) DO UPDATE SET schema_version=excluded.schema_version,
             updated_at=excluded.updated_at, data_json=excluded.data_json"
        );
        let tx = self
            .connection
            .transaction()
            .map_err(|_| "profile data transaction could not begin".to_string())?;
        tx.execute(&sql, params![profile_id, schema_version, now_ms(), json])
            .map_err(|_| "profile data could not be written".to_string())?;
        tx.commit()
            .map_err(|_| "profile data transaction could not commit".to_string())
    }
}

fn validate_scope(profile_id: &str, kind: &str) -> Result<(), String> {
    if profile_id.is_empty()
        || profile_id.len() > 128
        || !profile_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || b"_-".contains(&byte))
    {
        return Err("profile ID is invalid".into());
    }
    if !matches!(kind, "session" | "recently_closed" | "history") {
        return Err("profile store kind is unsupported".into());
    }
    Ok(())
}

fn table_for(kind: &str) -> &'static str {
    match kind {
        "session" => "session_snapshots",
        "recently_closed" => "recently_closed",
        "history" => "browsing_history",
        _ => unreachable!("kind validated before SQL statement construction"),
    }
}

fn now_ms() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn retirement_deletes_only_exact_profile_and_blocks_old_l2_and_profile_handles() {
        let path = std::env::temp_dir().join(format!(
            "oyvyo-retire-storage-{}-{}.sqlite3",
            std::process::id(),
            now_ms()
        ));
        let mut one = SessionStorage::open(&path).unwrap();
        let mut other = SessionStorage::open(&path).unwrap();
        let l2 = oyvyo_core::memory::SessionMemoryL2::open(path.to_str().unwrap()).unwrap();
        for profile in ["profile-a", "profile-b", "legacy"] {
            for kind in ["session", "recently_closed", "history"] {
                one.write(profile, kind, 1, &serde_json::json!({"preserve":profile}))
                    .unwrap();
            }
            l2.save_checkpoint(
                profile,
                "session",
                "https://example.test",
                "public",
                "summary",
            )
            .unwrap();
            one.connection.execute("INSERT INTO verified_agent_experiences(profile_id,objective_tokens,domain_hint,action_outcomes,evidence_sha256,source,confirmed) VALUES (?1,'[]','public','[]','fixture','fixture',1)",[profile]).unwrap();
        }
        one.retire_profile("profile-a").unwrap();
        one.retire_profile("profile-a").unwrap();
        assert!(other.read("profile-a", "session").is_err());
        assert!(other
            .write("profile-a", "session", 1, &serde_json::json!({}))
            .is_err());
        assert!(l2
            .save_checkpoint(
                "profile-a",
                "late",
                "https://example.test",
                "public",
                "summary"
            )
            .is_err());
        assert!(l2
            .get_checkpoints("profile-a", "session")
            .unwrap()
            .is_empty());
        let remaining: i64 = one
            .connection
            .query_row(
                "SELECT count(*) FROM verified_agent_experiences WHERE profile_id='profile-a'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(remaining, 0);
        assert!(other.connection.execute("INSERT INTO verified_agent_experiences(profile_id,objective_tokens,domain_hint,action_outcomes,evidence_sha256,source,confirmed) VALUES ('profile-a','[]','public','[]','fixture','fixture',1)",[]).is_err());
        let preserved:i64=one.connection.query_row("SELECT count(*) FROM verified_agent_experiences WHERE profile_id IN ('profile-b','legacy')",[],|r|r.get(0)).unwrap();
        assert_eq!(preserved, 2);
        for profile in ["profile-b", "legacy"] {
            assert!(other.read(profile, "session").unwrap().is_some());
            assert_eq!(l2.get_checkpoints(profile, "session").unwrap().len(), 1);
        }
        drop(one);
        drop(other);
        drop(l2);
        let fresh = SessionStorage::open(&path).unwrap();
        assert!(fresh.ensure_profile_available("profile-a").is_err());
        let fresh_l2 = oyvyo_core::memory::SessionMemoryL2::open(path.to_str().unwrap()).unwrap();
        assert!(fresh_l2
            .save_checkpoint(
                "profile-a",
                "late",
                "https://example.test",
                "public",
                "summary"
            )
            .is_err());
        drop(fresh);
        drop(fresh_l2);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn retirement_failure_rolls_back_rows_and_tombstone_and_v3_migration_preserves_data() {
        let mut storage = SessionStorage::open(Path::new(":memory:")).unwrap();
        storage
            .write("profile-a", "session", 1, &serde_json::json!({"keep":true}))
            .unwrap();
        storage
            .connection
            .execute_batch("DROP TABLE retired_agent_profiles; PRAGMA user_version=3;")
            .unwrap();
        storage.migrate().unwrap();
        assert!(storage.read("profile-a", "session").unwrap().is_some());
        storage.connection.execute_batch("CREATE TRIGGER block_delete BEFORE DELETE ON session_snapshots BEGIN SELECT RAISE(ABORT, 'fixture error'); END;").unwrap();
        assert!(storage.retire_profile("profile-a").is_err());
        assert!(storage.ensure_profile_available("profile-a").is_ok());
        assert!(storage.read("profile-a", "session").unwrap().is_some());
        storage
            .connection
            .execute_batch("DROP TRIGGER block_delete")
            .unwrap();
        storage.retire_profile("profile-a").unwrap();
    }

    #[test]
    fn sqlite_storage_is_versioned_transactional_and_profile_scoped() {
        let mut storage = SessionStorage::open(Path::new(":memory:")).unwrap();
        let first = serde_json::json!({"windows":[{"id":"w1"}]});
        let second = serde_json::json!({"windows":[]});
        storage.write("profile-a", "session", 1, &first).unwrap();
        storage.write("profile-b", "session", 1, &second).unwrap();
        assert_eq!(
            storage.read("profile-a", "session").unwrap(),
            Some((1, first))
        );
        assert_eq!(
            storage.read("profile-b", "session").unwrap(),
            Some((1, second))
        );
        assert_eq!(storage.read("profile-a", "recently_closed").unwrap(), None);
        assert!(storage.read("../outside", "session").is_err());
        assert!(storage.read("profile-a", "unknown").is_err());
    }

    #[test]
    fn sqlite_profile_rows_survive_reopening_the_database() {
        let path = std::env::temp_dir().join(format!(
            "oyvyo-session-storage-{}-{}.sqlite3",
            std::process::id(),
            now_ms()
        ));
        let record = serde_json::json!({"profileId":"profile-persist","windows":[]});
        {
            let mut storage = SessionStorage::open(&path).unwrap();
            storage
                .write("profile-persist", "session", 1, &record)
                .unwrap();
        }
        {
            let storage = SessionStorage::open(&path).unwrap();
            assert_eq!(
                storage.read("profile-persist", "session").unwrap(),
                Some((1, record))
            );
        }
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(path.with_extension("sqlite3-wal"));
        let _ = std::fs::remove_file(path.with_extension("sqlite3-shm"));
    }

    #[test]
    fn legacy_checklist_import_creates_backup_verifies_rows_and_is_idempotent() {
        let nonce = format!("{}-{}", std::process::id(), now_ms());
        let root = std::env::temp_dir().join(format!("oyvyo-legacy-import-{nonce}"));
        std::fs::create_dir_all(&root).unwrap();
        let source_path = root.join("agent_checklist.sqlite");
        let destination_path = root.join("browser-state.sqlite3");
        {
            let source = Connection::open(&source_path).unwrap();
            source.execute_batch(
                "CREATE TABLE agent_checklists (session_id TEXT PRIMARY KEY, goal TEXT, current_step_index INTEGER, steps_json TEXT, updated_at INTEGER);
                 INSERT INTO agent_checklists VALUES ('session-a','find a page',2,'[{\"id\":\"1\",\"status\":\"completed\"}]',100);
                 INSERT INTO agent_checklists VALUES ('session-b','compare pages',0,'[]',200);",
            ).unwrap();
        }
        let mut storage = SessionStorage::open(&destination_path).unwrap();
        storage.import_legacy_checklists(&source_path).unwrap();
        let first_count: i64 = storage
            .connection
            .query_row(
                "SELECT COUNT(*) FROM legacy_agent_checklists WHERE profile_id='legacy'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(first_count, 2);
        let backup_path = std::fs::read_dir(&root)
            .unwrap()
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .find(|path| {
                path.file_name().is_some_and(|name| {
                    name.to_string_lossy()
                        .starts_with("agent_checklist.sqlite.pre-rust-")
                        && name.to_string_lossy().ends_with(".bak")
                })
            })
            .unwrap();
        assert!(backup_path.is_file());
        let backup = Connection::open(&backup_path).unwrap();
        let backup_count: i64 = backup
            .query_row("SELECT COUNT(*) FROM agent_checklists", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(backup_count, 2);
        let source_hash_before =
            format!("{:x}", Sha256::digest(std::fs::read(&source_path).unwrap()));
        let backup_hash = format!("{:x}", Sha256::digest(std::fs::read(&backup_path).unwrap()));
        let source_hash_after =
            format!("{:x}", Sha256::digest(std::fs::read(&source_path).unwrap()));
        assert_eq!(source_hash_before, source_hash_after);
        let receipt_hash: String = storage
            .connection
            .query_row("SELECT source_sha256 FROM legacy_imports", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(backup_hash, receipt_hash);
        let imported_rows: Vec<(String, String, i64, String, i64, String)> = storage
            .connection
            .prepare("SELECT session_id,goal,current_step_index,steps_json,updated_at,source_sha256 FROM legacy_agent_checklists WHERE profile_id='legacy' ORDER BY session_id")
            .unwrap()
            .query_map([], |row| {
                Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?, row.get(4)?, row.get(5)?))
            })
            .unwrap()
            .map(Result::unwrap)
            .collect();
        assert_eq!(imported_rows.len(), 2);
        assert!(imported_rows.iter().all(|row| row.5 == backup_hash));
        assert_eq!(imported_rows[0].0, "session-a");
        assert_eq!(
            imported_rows[0].3,
            "[{\"id\":\"1\",\"status\":\"completed\"}]"
        );
        storage.import_legacy_checklists(&source_path).unwrap();
        let repeated_count: i64 = storage
            .connection
            .query_row(
                "SELECT COUNT(*) FROM legacy_agent_checklists WHERE profile_id='legacy'",
                [],
                |row| row.get(0),
            )
            .unwrap();
        let receipt_count: i64 = storage
            .connection
            .query_row("SELECT COUNT(*) FROM legacy_imports", [], |row| row.get(0))
            .unwrap();
        assert_eq!(repeated_count, 2);
        assert_eq!(receipt_count, 1);
        drop(storage);
        let _ = std::fs::remove_dir_all(root);
    }

    #[test]
    fn failed_legacy_checklist_import_rolls_back_all_rows_and_keeps_backup() {
        let nonce = format!("{}-{}", std::process::id(), now_ms());
        let root = std::env::temp_dir().join(format!("oyvyo-legacy-rollback-{nonce}"));
        std::fs::create_dir_all(&root).unwrap();
        let source_path = root.join("agent_checklist.sqlite");
        let destination_path = root.join("browser-state.sqlite3");
        {
            let source = Connection::open(&source_path).unwrap();
            source.execute_batch(
                "CREATE TABLE agent_checklists (session_id TEXT PRIMARY KEY, goal TEXT, current_step_index INTEGER, steps_json TEXT, updated_at INTEGER);
                 INSERT INTO agent_checklists VALUES ('session-a','first',0,'[]',100);
                 INSERT INTO agent_checklists VALUES ('session-b','second',0,'[]',200);",
            ).unwrap();
        }
        let mut storage = SessionStorage::open(&destination_path).unwrap();
        storage
            .connection
            .execute_batch(
                "CREATE TRIGGER fail_second_legacy_checklist BEFORE INSERT ON legacy_agent_checklists
                 WHEN NEW.session_id='session-b' BEGIN SELECT RAISE(ABORT, 'injected migration failure'); END;",
            )
            .unwrap();
        assert!(storage.import_legacy_checklists(&source_path).is_err());
        let imported_after_failure: i64 = storage
            .connection
            .query_row("SELECT COUNT(*) FROM legacy_agent_checklists", [], |row| {
                row.get(0)
            })
            .unwrap();
        let receipt_after_failure: i64 = storage
            .connection
            .query_row("SELECT COUNT(*) FROM legacy_imports", [], |row| row.get(0))
            .unwrap();
        assert_eq!(imported_after_failure, 0);
        assert_eq!(receipt_after_failure, 0);
        let backup_path = std::fs::read_dir(&root)
            .unwrap()
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .find(|path| {
                path.file_name().is_some_and(|name| {
                    name.to_string_lossy()
                        .starts_with("agent_checklist.sqlite.pre-rust-")
                        && name.to_string_lossy().ends_with(".bak")
                })
            })
            .unwrap();
        assert!(Connection::open(backup_path).is_ok());

        storage
            .connection
            .execute_batch("DROP TRIGGER fail_second_legacy_checklist")
            .unwrap();
        storage.import_legacy_checklists(&source_path).unwrap();
        let imported_after_retry: i64 = storage
            .connection
            .query_row("SELECT COUNT(*) FROM legacy_agent_checklists", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(imported_after_retry, 2);
        drop(storage);
        let _ = std::fs::remove_dir_all(root);
    }
}
