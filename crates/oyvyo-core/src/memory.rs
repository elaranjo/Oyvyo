use crate::types::AgentActionCommand;
use rusqlite::{params, Connection, Result as SqlResult};
use serde::{Deserialize, Serialize};

/// Camada L1: Memória de Trabalho em RAM (Curto Prazo)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StepMemoryRecord {
    pub step_index: u32,
    pub action: AgentActionCommand,
    pub result_summary: String,
    pub timestamp_ms: u64,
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
                session_id TEXT NOT NULL,
                url TEXT NOT NULL,
                title TEXT,
                summary TEXT,
                created_at DATETIME DEFAULT CURRENT_TIMESTAMP
            )",
            [],
        )?;
        Ok(())
    }

    pub fn save_checkpoint(&self, session_id: &str, url: &str, title: &str, summary: &str) -> SqlResult<i64> {
        self.conn.execute(
            "INSERT INTO session_checkpoints (session_id, url, title, summary) VALUES (?1, ?2, ?3, ?4)",
            params![session_id, url, title, summary],
        )?;
        Ok(self.conn.last_insert_rowid())
    }

    pub fn get_checkpoints(&self, session_id: &str) -> SqlResult<Vec<(String, String, String)>> {
        let mut stmt = self.conn.prepare(
            "SELECT url, title, summary FROM session_checkpoints WHERE session_id = ?1 ORDER BY id DESC",
        )?;
        let rows = stmt.query_map(params![session_id], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?))
        })?;

        let mut results = Vec::new();
        for r in rows {
            results.push(r?);
        }
        Ok(results)
    }
}

/// Camada L3: Memória Semântica Básica (Preferências / Fatos de Longo Prazo)
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SemanticFact {
    pub key: String,
    pub value: String,
    pub category: String,
}

pub struct SemanticMemoryL3 {
    facts: Vec<SemanticFact>,
}

impl SemanticMemoryL3 {
    pub fn new() -> Self {
        Self { facts: Vec::new() }
    }

    pub fn store(&mut self, key: impl Into<String>, value: impl Into<String>, category: impl Into<String>) {
        let key_str = key.into();
        self.facts.retain(|f| f.key != key_str);
        self.facts.push(SemanticFact {
            key: key_str,
            value: value.into(),
            category: category.into(),
        });
    }

    pub fn query(&self, query: &str) -> Vec<&SemanticFact> {
        let q_lower = query.to_lowercase();
        self.facts
            .iter()
            .filter(|f| f.key.to_lowercase().contains(&q_lower) || f.value.to_lowercase().contains(&q_lower))
            .collect()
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
            },
            result_summary: "Clicked".into(),
            timestamp_ms: 1000,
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
            },
            result_summary: "Typed".into(),
            timestamp_ms: 1050,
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
            },
            result_summary: "Done".into(),
            timestamp_ms: 1100,
        });

        assert_eq!(l1.get_history().len(), 2);
        assert_eq!(l1.get_history()[0].step_index, 2);
    }

    #[test]
    fn test_session_memory_l2_sqlite() {
        let l2 = SessionMemoryL2::in_memory().unwrap();
        l2.save_checkpoint("sess_1", "https://google.com", "Google", "Search page").unwrap();

        let cps = l2.get_checkpoints("sess_1").unwrap();
        assert_eq!(cps.len(), 1);
        assert_eq!(cps[0].0, "https://google.com");
    }

    #[test]
    fn test_semantic_memory_l3() {
        let mut l3 = SemanticMemoryL3::new();
        l3.store("user_email", "user@example.com", "user_profile");
        l3.store("favorite_airline", "LATAM", "preferences");

        let results = l3.query("email");
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].value, "user@example.com");
    }
}
