//! Terminal native evidence is separate from a page and never authorizes dispatch.
use crate::browser_tools::{BrowserToolCommand, BrowserToolScope};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum TerminalWindowCloseState {
    WindowClosePrepared {
        tab_ids: Vec<String>,
        active_tab_id: String,
    },
    WindowCloseObserved {
        tab_ids: Vec<String>,
        #[serde(deserialize_with = "required_nullable")]
        active_tab_id: Option<String>,
        window_destroyed: bool,
        closing_tab_destroyed: bool,
    },
}
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct TerminalWindowCloseEvidence {
    pub schema_version: u8,
    pub before: BrowserToolScope,
    pub action_id: String,
    pub command_sha256: String,
    pub state: TerminalWindowCloseState,
}
fn required_nullable<'de, D, T>(decoder: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(decoder)
}
impl TerminalWindowCloseEvidence {
    pub fn validate(&self) -> Result<(), &'static str> {
        self.before.validate()?;
        let identity = |id: &str| {
            !id.trim().is_empty() && id.len() <= 128 && !id.chars().any(char::is_control)
        };
        if self.schema_version != 1
            || !identity(&self.action_id)
            || self.command_sha256.len() != 64
            || !self
                .command_sha256
                .bytes()
                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        {
            return Err("invalid_terminal_window_evidence");
        }
        let (ids, active) = match &self.state {
            TerminalWindowCloseState::WindowClosePrepared {
                tab_ids,
                active_tab_id,
            } => {
                if tab_ids != std::slice::from_ref(&self.before.tab_id)
                    || active_tab_id != &self.before.tab_id
                {
                    return Err("invalid_terminal_window_preparation");
                }
                (tab_ids, Some(active_tab_id))
            }
            TerminalWindowCloseState::WindowCloseObserved {
                tab_ids,
                active_tab_id,
                window_destroyed,
                closing_tab_destroyed,
            } => {
                if (*closing_tab_destroyed && tab_ids.contains(&self.before.tab_id))
                    || (*window_destroyed
                        && (!closing_tab_destroyed
                            || !tab_ids.is_empty()
                            || active_tab_id.is_some()))
                {
                    return Err("inconsistent_terminal_window_evidence");
                }
                (tab_ids, active_tab_id.as_ref())
            }
        };
        if ids.len() > 128
            || ids
                .iter()
                .enumerate()
                .any(|(i, id)| !identity(id) || ids[..i].contains(id))
            || active.is_some_and(|id| !ids.contains(id))
        {
            return Err("invalid_terminal_window_inventory");
        }
        Ok(())
    }
    pub fn canonical_bytes(&self) -> Result<Vec<u8>, &'static str> {
        self.validate()?;
        fn canonical(value: serde_json::Value) -> serde_json::Value {
            match value {
                serde_json::Value::Object(object) => {
                    let ordered: std::collections::BTreeMap<_, _> = object
                        .into_iter()
                        .map(|(key, value)| (key, canonical(value)))
                        .collect();
                    serde_json::Value::Object(ordered.into_iter().collect())
                }
                serde_json::Value::Array(items) => {
                    serde_json::Value::Array(items.into_iter().map(canonical).collect())
                }
                value => value,
            }
        }
        serde_json::to_vec(&canonical(
            serde_json::to_value(self).map_err(|_| "invalid_terminal_window_evidence")?,
        ))
        .map_err(|_| "invalid_terminal_window_evidence")
    }
}
/// Constructed by a future terminal service only from its actual admitted pending command.
#[derive(Clone)]
pub struct TerminalWindowCloseAuthority {
    prepared: TerminalWindowCloseEvidence,
}
impl TerminalWindowCloseAuthority {
    pub fn from_pending(
        command: &BrowserToolCommand,
        scope: &BrowserToolScope,
        action_id: &str,
        command_sha256: &str,
        prepared: TerminalWindowCloseEvidence,
    ) -> Option<Self> {
        prepared.validate().ok()?;
        if !matches!(
            &prepared.state,
            TerminalWindowCloseState::WindowClosePrepared { .. }
        ) || !matches!(command, BrowserToolCommand::TabClose { tab_id } if tab_id == &prepared.before.tab_id)
        {
            return None;
        }
        if prepared.before != *scope
            || prepared.action_id != action_id
            || prepared.command_sha256 != command_sha256
        {
            return None;
        }
        Some(Self { prepared })
    }
    pub fn confirms(&self, after: &TerminalWindowCloseEvidence) -> bool {
        after.validate().is_ok()
            && after.before == self.prepared.before
            && after.action_id == self.prepared.action_id
            && after.command_sha256 == self.prepared.command_sha256
            && matches!(&after.state, TerminalWindowCloseState::WindowCloseObserved { tab_ids, active_tab_id: None, window_destroyed: true, closing_tab_destroyed: true } if tab_ids.is_empty())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn vectors() -> serde_json::Value {
        serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/terminal_window_close.v1.json"
        ))
        .unwrap()
    }
    fn packet(index: usize) -> TerminalWindowCloseEvidence {
        serde_json::from_value(vectors()["valid"][index]["packet"].clone()).unwrap()
    }
    fn authority() -> TerminalWindowCloseAuthority {
        let p = packet(0);
        TerminalWindowCloseAuthority::from_pending(
            &BrowserToolCommand::TabClose {
                tab_id: p.before.tab_id.clone(),
            },
            &p.before.clone(),
            &p.action_id.clone(),
            &p.command_sha256.clone(),
            p,
        )
        .unwrap()
    }
    #[test]
    fn shared_vectors_remain_native_only_and_canonical() {
        for vector in vectors()["valid"].as_array().unwrap() {
            let p: TerminalWindowCloseEvidence =
                serde_json::from_value(vector["packet"].clone()).unwrap();
            assert!(p.validate().is_ok());
            assert_eq!(
                String::from_utf8(p.canonical_bytes().unwrap()).unwrap(),
                vector["canonical"].as_str().unwrap()
            );
            assert!(
                serde_json::from_value::<crate::native_tool_observation::NativeToolObservation>(
                    vector["packet"].clone()
                )
                .is_err()
            );
        }
    }
    #[test]
    fn preparation_partial_and_replacement_never_confirm_closure() {
        let authority = authority();
        for i in 0..6 {
            assert_eq!(authority.confirms(&packet(i)), i == 3);
        }
    }
    #[test]
    fn altered_scope_action_digest_and_inconsistent_facts_are_rejected() {
        let authority = authority();
        for mutation in 0..8 {
            let mut p = packet(3);
            match mutation {
                0 => p.before.window_id = "other-window".into(),
                1 => p.action_id = "other-action".into(),
                2 => p.command_sha256 = "f".repeat(64),
                3 => p.before.profile_id = "other-profile".into(),
                4 => p.before.objective_revision += 1,
                5 => p.before.generation += 1,
                6 => {
                    if let TerminalWindowCloseState::WindowCloseObserved {
                        closing_tab_destroyed,
                        ..
                    } = &mut p.state
                    {
                        *closing_tab_destroyed = false;
                    }
                }
                _ => {
                    if let TerminalWindowCloseState::WindowCloseObserved { tab_ids, .. } =
                        &mut p.state
                    {
                        tab_ids.push("replacement".into());
                    }
                }
            }
            assert!(!authority.confirms(&p));
        }
        let mut raw = vectors()["valid"][3]["packet"].clone();
        raw["state"]["page_text"] = "private".into();
        assert!(serde_json::from_value::<TerminalWindowCloseEvidence>(raw).is_err());
    }
    #[test]
    fn preparation_requires_the_actual_pending_own_close_identity() {
        let p = packet(0);
        for command in [
            BrowserToolCommand::ZoomGet {},
            BrowserToolCommand::TabClose {
                tab_id: "other-tab".into(),
            },
            BrowserToolCommand::TabActivate {
                tab_id: p.before.tab_id.clone(),
            },
        ] {
            assert!(TerminalWindowCloseAuthority::from_pending(
                &command,
                &p.before,
                &p.action_id,
                &p.command_sha256,
                p.clone()
            )
            .is_none());
        }
        let command = BrowserToolCommand::TabClose {
            tab_id: p.before.tab_id.clone(),
        };
        assert!(TerminalWindowCloseAuthority::from_pending(
            &command,
            &p.before,
            "other-action",
            &p.command_sha256,
            p.clone()
        )
        .is_none());
        assert!(TerminalWindowCloseAuthority::from_pending(
            &command,
            &p.before,
            &p.action_id,
            &p.command_sha256,
            packet(3)
        )
        .is_none());
    }
}
