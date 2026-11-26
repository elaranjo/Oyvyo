use crate::types::AgentActionCommand;
use rusqlite::{params, Connection, Result as SqlResult};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Camada L1: Memória de Trabalho em RAM (Curto Prazo)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StepMemoryRecord {
    pub step_index: u32,
    pub action: AgentActionCommand,
    pub result_summary: String,
    pub timestamp_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub provenance: Option<ActionProvenance>,
}

/// Safe correlation data for diagnosing/replaying a decision without saving a page snapshot.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ActionProvenance {
    pub observation_generation: u64,
    pub observed_at_ms: u64,
    pub observation_sha256: String,
    pub risk: String,
    pub authorization: String,
    pub successful: bool,
    pub resulting_origin: String,
}

/// A privacy-minimized, completed task episode. Objective tokens are digests,
/// while outcomes contain only action classes and coarse observed effects.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct VerifiedExperience {
    pub action_outcomes: Vec<ExperienceOutcome>,
    pub domain_hint: String,
    pub evidence_sha256: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
pub struct ExperienceOutcome {
    pub action_type: String,
    pub effect: String,
    pub source: String,
}

// Experiences are transferable hints, not operational checkpoints. Validate the
// same minimized representation before writing and before returning legacy rows.
fn experience_origin(value: &str) -> String {
    url::Url::parse(value)
        .ok()
        .filter(|url| matches!(url.scheme(), "http" | "https") && url.host_str().is_some())
        .map(|url| url.origin().ascii_serialization())
        .unwrap_or_default()
}

fn sanitized_experience(experience: &VerifiedExperience) -> Option<VerifiedExperience> {
    if !matches!(experience.source.as_str(), "agent" | "user_assisted")
        || experience.evidence_sha256.len() != 64
        || !experience
            .evidence_sha256
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit())
    {
        return None;
    }
    let action_outcomes = experience
        .action_outcomes
        .iter()
        .filter(|outcome| {
            matches!(
                outcome.action_type.as_str(),
                "click"
                    | "type"
                    | "select"
                    | "key"
                    | "scroll"
                    | "navigate"
                    | "back"
                    | "wait"
                    | "visual_ground"
                    | "finish"
                    | "human_intervention"
                    | "unknown"
            ) && matches!(
                outcome.effect.as_str(),
                "changed"
                    | "unchanged"
                    | "failed"
                    | "oscillated"
                    | "confirmed"
                    | "not_confirmed"
                    | "uncertain"
            ) && matches!(outcome.source.as_str(), "agent" | "human" | "unknown")
        })
        .cloned()
        .collect::<Vec<_>>();
    if !action_outcomes.iter().any(|outcome| {
        outcome.action_type == "finish"
            && outcome.effect == "confirmed"
            && outcome.source == "agent"
    }) {
        return None;
    }
    Some(VerifiedExperience {
        action_outcomes,
        domain_hint: experience_origin(&experience.domain_hint),
        evidence_sha256: experience.evidence_sha256.clone(),
        source: experience.source.clone(),
    })
}

fn recovery_behavior(outcomes: &[ExperienceOutcome]) -> Vec<(String, String)> {
    let relevant = outcomes
        .iter()
        .filter(|outcome| outcome.action_type != "finish" && outcome.effect != "confirmed")
        .collect::<Vec<_>>();
    relevant
        .iter()
        .skip(relevant.len().saturating_sub(8))
        .map(|outcome| (outcome.action_type.clone(), outcome.effect.clone()))
        .collect()
}

fn ordered_behavior_similarity(left: &[(String, String)], right: &[(String, String)]) -> f32 {
    if left.is_empty() || right.is_empty() {
        return 0.0;
    }
    let mut lcs = vec![vec![0usize; right.len() + 1]; left.len() + 1];
    for (left_index, left_item) in left.iter().enumerate() {
        for (right_index, right_item) in right.iter().enumerate() {
            lcs[left_index + 1][right_index + 1] = if left_item == right_item {
                lcs[left_index][right_index] + 1
            } else {
                lcs[left_index][right_index + 1].max(lcs[left_index + 1][right_index])
            };
        }
    }
    lcs[left.len()][right.len()] as f32 / left.len().max(right.len()) as f32
}

pub struct WorkingMemoryL1 {
    records: Vec<StepMemoryRecord>,
    max_capacity: usize,
}

impl WorkingMemoryL1 {
    pub fn new(max_capacity: usize) -> Self {
        Self {
            records: Vec::new(),
            max_capacity,
        }
    }

    pub fn push(&mut self, record: StepMemoryRecord) {
        if self.records.len() >= self.max_capacity {
            self.records.remove(0);
        }
        self.records.push(record);
    }

    pub fn get_history(&self) -> &[StepMemoryRecord] {
        &self.records
    }

    pub fn append_latest_result_assessment(&mut self, assessment: &str) {
        if let Some(record) = self.records.last_mut() {
            record
                .result_summary
                .push_str(&format!("; expected_effect_assessment={assessment}"));
        }
    }

    pub fn clear(&mut self) {
        self.records.clear();
    }
}

/// Camada L2: Memória de Sessão Persistida em SQLite Nativo
pub struct SessionMemoryL2 {
    conn: Connection,
}

impl SessionMemoryL2 {
    pub fn in_memory() -> SqlResult<Self> {
        let conn = Connection::open_in_memory()?;
        let mem = Self { conn };
        mem.init_tables()?;
        Ok(mem)
    }

    pub fn open(db_path: &str) -> SqlResult<Self> {
        let conn = Connection::open(db_path)?;
        let mem = Self { conn };
        mem.init_tables()?;
        Ok(mem)
    }

    fn init_tables(&self) -> SqlResult<()> {
        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS session_checkpoints (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                profile_id TEXT NOT NULL DEFAULT 'legacy',
                session_id TEXT NOT NULL,
                url TEXT NOT NULL,
                title TEXT,
                summary TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )",
            [],
        )?;
        self.conn.execute(
            "CREATE TABLE IF NOT EXISTS verified_agent_experiences (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                profile_id TEXT NOT NULL,
                objective_tokens TEXT NOT NULL,
                domain_hint TEXT NOT NULL,
                action_outcomes TEXT NOT NULL,
                evidence_sha256 TEXT NOT NULL,
                source TEXT NOT NULL,
                confirmed INTEGER NOT NULL CHECK (confirmed IN (0, 1)),
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )",
            [],
        )?;
        let mut columns = self
            .conn
            .prepare("PRAGMA table_info(session_checkpoints)")?;
        let has_profile_id = columns
            .query_map([], |row| row.get::<_, String>(1))?
            .collect::<SqlResult<Vec<_>>>()?
            .iter()
            .any(|name| name == "profile_id");
        drop(columns);
        if !has_profile_id {
            self.conn.execute(
                "ALTER TABLE session_checkpoints ADD COLUMN profile_id TEXT NOT NULL DEFAULT 'legacy'",
                [],
            )?;
        }
        // Shared with SessionStorage. INSERT/UPDATE guards execute in the same
        // SQLite statement as the write, including already-open L2 handles.
        self.conn.execute_batch("CREATE TABLE IF NOT EXISTS retired_agent_profiles (profile_id TEXT PRIMARY KEY NOT NULL);
            CREATE TRIGGER IF NOT EXISTS session_checkpoints_retired_insert BEFORE INSERT ON session_checkpoints WHEN EXISTS(SELECT 1 FROM retired_agent_profiles WHERE profile_id=NEW.profile_id) BEGIN SELECT RAISE(ABORT, 'profile retired'); END;
            CREATE TRIGGER IF NOT EXISTS session_checkpoints_retired_update BEFORE UPDATE ON session_checkpoints WHEN EXISTS(SELECT 1 FROM retired_agent_profiles WHERE profile_id=NEW.profile_id) BEGIN SELECT RAISE(ABORT, 'profile retired'); END;
            CREATE TRIGGER IF NOT EXISTS verified_agent_experiences_retired_insert BEFORE INSERT ON verified_agent_experiences WHEN EXISTS(SELECT 1 FROM retired_agent_profiles WHERE profile_id=NEW.profile_id) BEGIN SELECT RAISE(ABORT, 'profile retired'); END;
            CREATE TRIGGER IF NOT EXISTS verified_agent_experiences_retired_update BEFORE UPDATE ON verified_agent_experiences WHEN EXISTS(SELECT 1 FROM retired_agent_profiles WHERE profile_id=NEW.profile_id) BEGIN SELECT RAISE(ABORT, 'profile retired'); END;")?;
        self.conn.busy_timeout(std::time::Duration::from_secs(3))?;
        Ok(())
    }

    pub fn save_checkpoint(
        &self,
        profile_id: &str,
        session_id: &str,
        url: &str,
        title: &str,
        summary: &str,
    ) -> SqlResult<i64> {
        self.conn.execute(
            "INSERT INTO session_checkpoints (profile_id, session_id, url, title, summary) VALUES (?1, ?2, ?3, ?4, ?5)",
            params![profile_id, session_id, url, title, summary],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn get_checkpoints(
        &self,
        profile_id: &str,
        session_id: &str,
    ) -> SqlResult<Vec<(String, String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT url, title, summary FROM session_checkpoints WHERE profile_id = ?1 AND session_id = ?2 AND NOT EXISTS(SELECT 1 FROM retired_agent_profiles WHERE profile_id=?1) ORDER BY id DESC",
        )?;
        let rows = stmt.query_map(params![profile_id, session_id], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })?;

        let mut results = Vec::new();
        for r in rows {
            results.push(r?);
        }
        Ok(results)
    }

    pub fn save_verified_experience(
        &self,
        profile_id: &str,
        objective_tokens: &[String],
        experience: &VerifiedExperience,
    ) -> SqlResult<i64> {
        self.save_experience(profile_id, objective_tokens, experience, false)
    }

    /// Receipt-bound learning can be retried after delivery ACK loss. A single
    /// SQLite statement serializes the existence check with the insertion.
    pub fn save_verified_experience_once(
        &self,
        profile_id: &str,
        objective_tokens: &[String],
        experience: &VerifiedExperience,
    ) -> SqlResult<i64> {
        self.save_experience(profile_id, objective_tokens, experience, true)
    }

    fn save_experience(
        &self,
        profile_id: &str,
        objective_tokens: &[String],
        experience: &VerifiedExperience,
        once: bool,
    ) -> SqlResult<i64> {
        let tokens = objective_tokens
            .iter()
            .filter(|token| token.len() == 64 && token.bytes().all(|b| b.is_ascii_hexdigit()))
            .cloned()
            .collect::<HashSet<_>>();
        if profile_id.trim().is_empty()
            || tokens.is_empty()
            || experience.action_outcomes.is_empty()
            || experience.evidence_sha256.len() != 64
            || !experience
                .evidence_sha256
                .bytes()
                .all(|byte| byte.is_ascii_hexdigit())
        {
            return Ok(0);
        }
        let Some(experience) = sanitized_experience(experience) else {
            return Ok(0);
        };
        let outcomes = &experience.action_outcomes;
        let tokens_json = serde_json::to_string(&tokens.into_iter().collect::<Vec<_>>())
            .unwrap_or_else(|_| "[]".into());
        let outcomes_json = serde_json::to_string(&outcomes).unwrap_or_else(|_| "[]".into());
        self.conn.execute(
            "INSERT INTO verified_agent_experiences
             (profile_id, objective_tokens, domain_hint, action_outcomes, evidence_sha256, source, confirmed)
             SELECT ?1, ?2, ?3, ?4, ?5, ?6, 1
             WHERE ?7 = 0 OR NOT EXISTS (
                 SELECT 1 FROM verified_agent_experiences
                 WHERE profile_id = ?1 AND evidence_sha256 = ?5 AND confirmed = 1
             )",
            params![
                profile_id,
                tokens_json,
                experience.domain_hint,
                outcomes_json,
                experience.evidence_sha256,
                experience.source,
                once,
            ],
        )?;
        Ok(if self.conn.changes() == 0 {
            0
        } else {
            self.conn.last_insert_rowid()
        })
    }

    /// Returns only confirmed experiences. Objective overlap drives ranking;
    /// domain is an optional tie-breaker, never a retrieval requirement.
    pub fn get_relevant_experiences(
        &self,
        profile_id: &str,
        objective_tokens: &[String],
        observed_action_outcomes: &[ExperienceOutcome],
        domain_hint: &str,
        limit: usize,
    ) -> SqlResult<Vec<VerifiedExperience>> {
        let query = objective_tokens.iter().cloned().collect::<HashSet<_>>();
        let query_behavior = recovery_behavior(observed_action_outcomes);
        if query.is_empty() || limit == 0 {
            return Ok(Vec::new());
        }
        let mut stmt = self.conn.prepare(
            "SELECT objective_tokens, domain_hint, action_outcomes, evidence_sha256, source
             FROM verified_agent_experiences
             WHERE profile_id = ?1 AND confirmed = 1 AND NOT EXISTS(SELECT 1 FROM retired_agent_profiles WHERE profile_id=?1)
             ORDER BY id DESC LIMIT 256",
        )?;
        let rows = stmt.query_map([profile_id], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
            ))
        })?;
        let mut ranked = Vec::new();
        for row in rows {
            let (tokens_json, domain, outcomes_json, evidence_sha256, source) = row?;
            let tokens = serde_json::from_str::<Vec<String>>(&tokens_json)
                .unwrap_or_default()
                .into_iter()
                .collect::<HashSet<_>>();
            let overlap = query.intersection(&tokens).count();
            if overlap == 0 {
                continue;
            }
            let Ok(action_outcomes) =
                serde_json::from_str::<Vec<ExperienceOutcome>>(&outcomes_json)
            else {
                continue;
            };
            let Some(experience) = sanitized_experience(&VerifiedExperience {
                action_outcomes,
                domain_hint: domain,
                evidence_sha256,
                source,
            }) else {
                continue;
            };
            let action_outcomes = &experience.action_outcomes;
            let behavior_score =
                ordered_behavior_similarity(&query_behavior, &recovery_behavior(action_outcomes));
            let query_origin = experience_origin(domain_hint);
            let domain_match = !query_origin.is_empty() && experience.domain_hint == query_origin;
            let score = (overlap as f32 / query.len() as f32)
                + behavior_score * 0.4
                + if domain_match { 0.05 } else { 0.0 };
            ranked.push((score, experience));
        }
        ranked.sort_by(|a, b| b.0.total_cmp(&a.0));
        Ok(ranked
            .into_iter()
            .take(limit)
            .map(|(_, experience)| experience)
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_working_memory_l1() {
        let mut l1 = WorkingMemoryL1::new(2);
        l1.push(StepMemoryRecord {
            step_index: 1,
            action: AgentActionCommand {
                action_id: "1".into(),
                action_type: "click".into(),
                target_id: Some(1),
                x: None,
                y: None,
                value: None,
                thought: None,
                effect_dependency: None,
            },
            result_summary: "Clicked".into(),
            timestamp_ms: 1000,
            provenance: None,
        });
        l1.push(StepMemoryRecord {
            step_index: 2,
            action: AgentActionCommand {
                action_id: "2".into(),
                action_type: "type".into(),
                target_id: Some(2),
                x: None,
                y: None,
                value: Some("hi".into()),
                thought: None,
                effect_dependency: None,
            },
            result_summary: "Typed".into(),
            timestamp_ms: 1050,
            provenance: None,
        });
        assert_eq!(l1.get_history().len(), 2);

        // Pushing 3rd item should evict 1st item
        l1.push(StepMemoryRecord {
            step_index: 3,
            action: AgentActionCommand {
                action_id: "3".into(),
                action_type: "finish".into(),
                target_id: None,
                x: None,
                y: None,
                value: None,
                thought: None,
                effect_dependency: None,
            },
            result_summary: "Done".into(),
            timestamp_ms: 1100,
            provenance: None,
        });

        assert_eq!(l1.get_history().len(), 2);
        assert_eq!(l1.get_history()[0].step_index, 2);
    }

    #[test]
    fn test_session_memory_l2_sqlite() {
        let l2 = SessionMemoryL2::in_memory().unwrap();
        l2.save_checkpoint(
            "profile-a",
            "sess_1",
            "https://google.com",
            "Google",
            "Search page",
        )
        .unwrap();

        let cps = l2.get_checkpoints("profile-a", "sess_1").unwrap();
        assert_eq!(cps.len(), 1);
        assert_eq!(cps[0].0, "https://google.com");
        assert!(l2
            .get_checkpoints("profile-b", "sess_1")
            .unwrap()
            .is_empty());
    }

    #[test]
    fn profile_scoped_agent_checkpoints_survive_database_reopen() {
        let path = std::env::temp_dir().join(format!(
            "oyvyo-agent-memory-{}-{}.sqlite3",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        {
            let storage = SessionMemoryL2::open(path.to_str().unwrap()).unwrap();
            storage
                .save_checkpoint(
                    "profile-a",
                    "task-a",
                    "https://example.com",
                    "click",
                    "Action succeeded",
                )
                .unwrap();
        }
        {
            let storage = SessionMemoryL2::open(path.to_str().unwrap()).unwrap();
            assert_eq!(
                storage
                    .get_checkpoints("profile-a", "task-a")
                    .unwrap()
                    .len(),
                1
            );
            assert!(storage
                .get_checkpoints("profile-b", "task-a")
                .unwrap()
                .is_empty());
        }
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(path.with_extension("sqlite3-wal"));
        let _ = std::fs::remove_file(path.with_extension("sqlite3-shm"));
    }

    #[test]
    fn receipt_learning_is_idempotent_across_connections_and_rejects_unfinished_episode() {
        let path = std::env::temp_dir().join(format!(
            "oyvyo-receipt-learning-{}-{}.sqlite3",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let tokens = vec!["a".repeat(64)];
        let mut experience = VerifiedExperience {
            action_outcomes: vec![],
            domain_hint: "https://example.test/private?secret=VALUE".into(),
            evidence_sha256: "b".repeat(64),
            source: "agent".into(),
        };
        let first = SessionMemoryL2::open(path.to_str().unwrap()).unwrap();
        assert_eq!(
            first
                .save_verified_experience_once("profile", &tokens, &experience)
                .unwrap(),
            0
        );
        experience.action_outcomes.push(ExperienceOutcome {
            action_type: "finish".into(),
            effect: "confirmed".into(),
            source: "agent".into(),
        });
        assert!(
            first
                .save_verified_experience_once("profile", &tokens, &experience)
                .unwrap()
                > 0
        );
        let second = SessionMemoryL2::open(path.to_str().unwrap()).unwrap();
        assert_eq!(
            second
                .save_verified_experience_once("profile", &tokens, &experience)
                .unwrap(),
            0
        );
        assert!(
            second
                .save_verified_experience_once("other-profile", &tokens, &experience)
                .unwrap()
                > 0
        );
        let rows = second
            .get_relevant_experiences("profile", &tokens, &[], "https://different.test", 10)
            .unwrap();
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].domain_hint, "https://example.test");
        drop(first);
        drop(second);
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn verified_experiences_are_profile_scoped_and_match_without_domain_identity() {
        let memory = SessionMemoryL2::in_memory().unwrap();
        let objective_tokens = vec!["a".repeat(64), "b".repeat(64)];
        let experience = VerifiedExperience {
            action_outcomes: vec![
                ExperienceOutcome {
                    action_type: "type".into(),
                    effect: "unchanged".into(),
                    source: "agent".into(),
                },
                ExperienceOutcome {
                    action_type: "click".into(),
                    effect: "changed".into(),
                    source: "human".into(),
                },
                ExperienceOutcome {
                    action_type: "finish".into(),
                    effect: "confirmed".into(),
                    source: "agent".into(),
                },
            ],
            domain_hint: "https://previous.example".into(),
            evidence_sha256: "c".repeat(64),
            source: "user_assisted".into(),
        };
        memory
            .save_verified_experience("profile-a", &objective_tokens, &experience)
            .unwrap();

        let matches = memory
            .get_relevant_experiences(
                "profile-a",
                &["a".repeat(64)],
                &[],
                "https://different.example",
                3,
            )
            .unwrap();
        assert_eq!(matches.len(), 1);
        assert_eq!(matches[0].action_outcomes[1].source, "human");
        assert!(memory
            .get_relevant_experiences("profile-b", &objective_tokens, &[], "", 3)
            .unwrap()
            .is_empty());
    }

    #[test]
    fn observed_action_effect_sequence_ranks_matching_experience_ahead_of_same_goal() {
        let memory = SessionMemoryL2::in_memory().unwrap();
        let objective_tokens = vec!["a".repeat(64)];
        let make_experience =
            |action_outcomes: Vec<ExperienceOutcome>, evidence: &str| VerifiedExperience {
                action_outcomes,
                domain_hint: String::new(),
                evidence_sha256: evidence.repeat(64),
                source: "agent".into(),
            };
        let outcome = |action_type: &str, effect: &str| ExperienceOutcome {
            action_type: action_type.into(),
            effect: effect.into(),
            source: "agent".into(),
        };

        memory
            .save_verified_experience(
                "profile-a",
                &objective_tokens,
                &make_experience(
                    vec![
                        outcome("type", "not_confirmed"),
                        outcome("click", "unchanged"),
                        outcome("finish", "confirmed"),
                    ],
                    "c",
                ),
            )
            .unwrap();
        // Save the less similar case last: recency alone should not outrank behavior.
        memory
            .save_verified_experience(
                "profile-a",
                &objective_tokens,
                &make_experience(
                    vec![
                        outcome("click", "unchanged"),
                        outcome("type", "not_confirmed"),
                        outcome("finish", "confirmed"),
                    ],
                    "d",
                ),
            )
            .unwrap();

        let matches = memory
            .get_relevant_experiences(
                "profile-a",
                &objective_tokens,
                &[
                    outcome("type", "not_confirmed"),
                    outcome("click", "unchanged"),
                ],
                "",
                2,
            )
            .unwrap();

        assert_eq!(matches[0].evidence_sha256, "c".repeat(64));
        assert_eq!(matches[1].evidence_sha256, "d".repeat(64));
    }

    #[test]
    fn verified_experience_assessments_survive_reopening_profile_memory() {
        let path = std::env::temp_dir().join(format!(
            "oyvyo-verified-agent-memory-{}-{}.sqlite3",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        let objective_tokens = vec!["e".repeat(64)];
        let experience = VerifiedExperience {
            action_outcomes: vec![
                ExperienceOutcome {
                    action_type: "type".into(),
                    effect: "not_confirmed".into(),
                    source: "agent".into(),
                },
                ExperienceOutcome {
                    action_type: "click".into(),
                    effect: "confirmed".into(),
                    source: "human".into(),
                },
                ExperienceOutcome {
                    action_type: "finish".into(),
                    effect: "confirmed".into(),
                    source: "agent".into(),
                },
            ],
            domain_hint: "https://previous.example".into(),
            evidence_sha256: "f".repeat(64),
            source: "user_assisted".into(),
        };
        {
            let memory = SessionMemoryL2::open(path.to_str().unwrap()).unwrap();
            memory
                .save_verified_experience("profile-a", &objective_tokens, &experience)
                .unwrap();
        }
        {
            let memory = SessionMemoryL2::open(path.to_str().unwrap()).unwrap();
            let matches = memory
                .get_relevant_experiences("profile-a", &objective_tokens, &[], "", 3)
                .unwrap();
            assert_eq!(matches, vec![experience]);
        }
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(path.with_extension("sqlite3-wal"));
        let _ = std::fs::remove_file(path.with_extension("sqlite3-shm"));
    }

    #[test]
    fn experience_without_a_verified_completion_is_not_stored() {
        let memory = SessionMemoryL2::in_memory().unwrap();
        let experience = VerifiedExperience {
            action_outcomes: vec![ExperienceOutcome {
                action_type: "type".into(),
                effect: "not_confirmed".into(),
                source: "agent".into(),
            }],
            domain_hint: "https://example.test".into(),
            evidence_sha256: "d".repeat(64),
            source: "unknown".into(),
        };
        assert_eq!(
            memory
                .save_verified_experience("profile-a", &["a".repeat(64)], &experience)
                .unwrap(),
            0
        );
        assert!(memory
            .get_relevant_experiences("profile-a", &["a".repeat(64)], &[], "", 3)
            .unwrap()
            .is_empty());
    }

    fn completed_experience() -> VerifiedExperience {
        VerifiedExperience {
            action_outcomes: vec![ExperienceOutcome {
                action_type: "finish".into(),
                effect: "confirmed".into(),
                source: "agent".into(),
            }],
            domain_hint: "https://example.test".into(),
            evidence_sha256: "d".repeat(64),
            source: "agent".into(),
        }
    }

    #[test]
    fn persisted_experience_origin_never_stores_url_credentials_path_query_or_fragment() {
        let path = std::env::temp_dir().join(format!(
            "oyvyo-experience-origin-{}-{}.sqlite3",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let marker = "PRIVATE_EXPERIENCE_VALUE_123456";
        let mut experience = completed_experience();
        experience.domain_hint =
            format!("https://{marker}:{marker}@EXAMPLE.test:443/{marker}?token={marker}#{marker}");
        {
            let memory = SessionMemoryL2::open(path.to_str().unwrap()).unwrap();
            assert!(
                memory
                    .save_verified_experience("profile", &["a".repeat(64)], &experience)
                    .unwrap()
                    > 0
            );
            let stored: String = memory
                .conn
                .query_row(
                    "SELECT domain_hint FROM verified_agent_experiences",
                    [],
                    |row| row.get(0),
                )
                .unwrap();
            assert_eq!(stored, "https://example.test");
        }
        {
            let reopened = SessionMemoryL2::open(path.to_str().unwrap()).unwrap();
            let recovered = reopened
                .get_relevant_experiences(
                    "profile",
                    &["a".repeat(64)],
                    &[],
                    "https://example.test/other",
                    3,
                )
                .unwrap();
            assert_eq!(recovered.len(), 1);
            assert_eq!(recovered[0].domain_hint, "https://example.test");
        }
        assert!(!String::from_utf8_lossy(&std::fs::read(&path).unwrap()).contains(marker));
        std::fs::remove_file(path).unwrap();
    }

    #[test]
    fn experience_writer_rejects_free_text_provenance_and_minimizes_non_web_domain_hints() {
        let memory = SessionMemoryL2::in_memory().unwrap();
        let mut experience = completed_experience();
        experience.source = "PRIVATE_SOURCE_VALUE_123456".into();
        assert_eq!(
            memory
                .save_verified_experience("profile", &["a".repeat(64)], &experience)
                .unwrap(),
            0
        );
        let count: i64 = memory
            .conn
            .query_row(
                "SELECT count(*) FROM verified_agent_experiences",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(count, 0);
        experience.source = "agent".into();
        for hint in [
            "file:///private/local-document",
            "javascript:private-data",
            "arbitrary private prose",
        ] {
            experience.domain_hint = hint.into();
            assert!(
                memory
                    .save_verified_experience("profile", &["a".repeat(64)], &experience)
                    .unwrap()
                    > 0
            );
        }
        let nonempty: i64 = memory
            .conn
            .query_row(
                "SELECT count(*) FROM verified_agent_experiences WHERE domain_hint != ''",
                [],
                |row| row.get(0),
            )
            .unwrap();
        assert_eq!(nonempty, 0);
    }

    #[test]
    fn experience_reader_revalidates_legacy_rows_without_mutating_the_database() {
        let memory = SessionMemoryL2::in_memory().unwrap();
        let token = "a".repeat(64);
        let good = completed_experience();
        let valid_outcomes = serde_json::to_string(&good.action_outcomes).unwrap();
        for (outcomes, hash, source) in [
            (
                valid_outcomes.clone(),
                "d".repeat(64),
                "PRIVATE_LEGACY_SOURCE",
            ),
            (valid_outcomes.clone(), "not-a-digest".into(), "agent"),
            ("[]".into(), "d".repeat(64), "agent"),
            (
                serde_json::json!([{"action_type":"type","effect":"confirmed","source":"agent"}])
                    .to_string(),
                "d".repeat(64),
                "agent",
            ),
            ("invalid-json".into(), "d".repeat(64), "agent"),
        ] {
            memory.conn.execute("INSERT INTO verified_agent_experiences (profile_id, objective_tokens, domain_hint, action_outcomes, evidence_sha256, source, confirmed) VALUES (?1,?2,?3,?4,?5,?6,1)",
                params!["profile", serde_json::to_string(&vec![token.clone()]).unwrap(), "https://example.test/PRIVATE_LEGACY_QUERY?token=PRIVATE_LEGACY_QUERY", outcomes, hash, source]).unwrap();
        }
        assert!(memory
            .get_relevant_experiences("profile", std::slice::from_ref(&token), &[], "", 8)
            .unwrap()
            .is_empty());
        memory.conn.execute("INSERT INTO verified_agent_experiences (profile_id, objective_tokens, domain_hint, action_outcomes, evidence_sha256, source, confirmed) VALUES (?1,?2,?3,?4,?5,?6,1)",
            params!["profile", serde_json::to_string(&vec![token.clone()]).unwrap(), "https://example.test/PRIVATE_LEGACY_QUERY?token=PRIVATE_LEGACY_QUERY", valid_outcomes, good.evidence_sha256, "agent"]).unwrap();
        let recovered = memory
            .get_relevant_experiences("profile", &[token], &[], "", 8)
            .unwrap();
        assert_eq!(recovered.len(), 1);
        assert_eq!(recovered[0].domain_hint, "https://example.test");
        assert!(!serde_json::to_string(&recovered)
            .unwrap()
            .contains("PRIVATE_LEGACY"));
        let rows: i64 = memory.conn.query_row("SELECT count(*) FROM verified_agent_experiences WHERE domain_hint LIKE '%PRIVATE_LEGACY_QUERY%'", [], |row| row.get(0)).unwrap();
        assert_eq!(rows, 6); // Read protection is not a destructive migration or erasure.
    }

    #[test]
    fn old_agent_checkpoint_schema_is_upgraded_without_dropping_rows() {
        let path = std::env::temp_dir().join(format!(
            "oyvyo-agent-memory-legacy-{}-{}.sqlite3",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos()
        ));
        {
            let old = Connection::open(&path).unwrap();
            old.execute_batch(
                "CREATE TABLE session_checkpoints (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT NOT NULL,
                    url TEXT NOT NULL,
                    title TEXT,
                    summary TEXT,
                    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
                );
                INSERT INTO session_checkpoints (session_id, url, title, summary)
                VALUES ('task-old', 'https://legacy.example', 'click', 'Action succeeded');",
            )
            .unwrap();
        }
        {
            let migrated = SessionMemoryL2::open(path.to_str().unwrap()).unwrap();
            let old_rows = migrated.get_checkpoints("legacy", "task-old").unwrap();
            assert_eq!(old_rows.len(), 1);
            assert_eq!(old_rows[0].0, "https://legacy.example");
        }
        let _ = std::fs::remove_file(&path);
        let _ = std::fs::remove_file(path.with_extension("sqlite3-wal"));
        let _ = std::fs::remove_file(path.with_extension("sqlite3-shm"));
    }
}
