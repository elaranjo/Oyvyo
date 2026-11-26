//! Closed proposals for browser-native services. Validation grants no execution.
use crate::action::{ActionRisk, PermissionDecision};
use serde::{Deserialize, Serialize};
use url::Url;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum BrowserToolId {
    TabCreate,
    TabActivate,
    TabClose,
    Find,
    FindNext,
    FindStop,
    ZoomGet,
    ZoomSet,
    ZoomReset,
    SavePage,
    SavePdf,
    CopyUrl,
    SharePage,
}

pub const BROWSER_TOOL_IDS: [BrowserToolId; 13] = [
    BrowserToolId::TabCreate,
    BrowserToolId::TabActivate,
    BrowserToolId::TabClose,
    BrowserToolId::Find,
    BrowserToolId::FindNext,
    BrowserToolId::FindStop,
    BrowserToolId::ZoomGet,
    BrowserToolId::ZoomSet,
    BrowserToolId::ZoomReset,
    BrowserToolId::SavePage,
    BrowserToolId::SavePdf,
    BrowserToolId::CopyUrl,
    BrowserToolId::SharePage,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PageSaveFormat {
    HtmlComplete,
    HtmlOnly,
    Mhtml,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "tool", rename_all = "snake_case", deny_unknown_fields)]
pub enum BrowserToolCommand {
    TabCreate {
        url: String,
    },
    TabActivate {
        tab_id: String,
    },
    TabClose {
        tab_id: String,
    },
    Find {
        text: String,
        match_case: bool,
    },
    FindNext {
        forward: bool,
    },
    FindStop {
        keep_selection: bool,
    },
    ZoomGet {},
    ZoomSet {
        factor: f64,
    },
    ZoomReset {},
    SavePage {
        format: PageSaveFormat,
    },
    SavePdf {
        landscape: bool,
        print_background: bool,
    },
    CopyUrl {},
    // Only the scoped page can be shared. Model-supplied text/URL/destinations
    // and filesystem paths are deliberately outside this contract.
    SharePage {},
}

fn valid_id(value: &str) -> bool {
    !value.trim().is_empty() && value.len() <= 128 && !value.chars().any(char::is_control)
}

impl BrowserToolCommand {
    pub fn canonical_bytes(&self) -> Result<Vec<u8>, &'static str> {
        self.validate()?;
        let mut value = serde_json::to_value(self).map_err(|_| "invalid_native_tool_contract")?;
        if let Some(factor) = value.get_mut("factor") {
            if let Some(number) = factor.as_f64().filter(|number| number.fract() == 0.0) {
                *factor = serde_json::json!(number as i64);
            }
        }
        let ordered: std::collections::BTreeMap<_, _> = value
            .as_object()
            .ok_or("invalid_native_tool_contract")?
            .iter()
            .collect();
        serde_json::to_vec(&ordered).map_err(|_| "invalid_native_tool_contract")
    }
    pub fn id(&self) -> BrowserToolId {
        match self {
            Self::TabCreate { .. } => BrowserToolId::TabCreate,
            Self::TabActivate { .. } => BrowserToolId::TabActivate,
            Self::TabClose { .. } => BrowserToolId::TabClose,
            Self::Find { .. } => BrowserToolId::Find,
            Self::FindNext { .. } => BrowserToolId::FindNext,
            Self::FindStop { .. } => BrowserToolId::FindStop,
            Self::ZoomGet { .. } => BrowserToolId::ZoomGet,
            Self::ZoomSet { .. } => BrowserToolId::ZoomSet,
            Self::ZoomReset { .. } => BrowserToolId::ZoomReset,
            Self::SavePage { .. } => BrowserToolId::SavePage,
            Self::SavePdf { .. } => BrowserToolId::SavePdf,
            Self::CopyUrl { .. } => BrowserToolId::CopyUrl,
            Self::SharePage { .. } => BrowserToolId::SharePage,
        }
    }
    pub fn validate(&self) -> Result<(), &'static str> {
        match self {
            Self::TabCreate { url } => {
                if url.len() > 8192 || url.chars().any(char::is_control) {
                    return Err("invalid_native_tool_url");
                }
                let parsed = Url::parse(url).map_err(|_| "invalid_native_tool_url")?;
                if !["http", "https"].contains(&parsed.scheme())
                    || parsed.host_str().is_none()
                    || !parsed.username().is_empty()
                    || parsed.password().is_some()
                {
                    return Err("invalid_native_tool_url");
                }
            }
            Self::TabActivate { tab_id } | Self::TabClose { tab_id } if !valid_id(tab_id) => {
                return Err("invalid_native_tool_tab")
            }
            Self::Find { text, .. }
                if text.trim().is_empty()
                    || text.len() > 4096
                    || text.chars().any(char::is_control) =>
            {
                return Err("invalid_native_tool_query")
            }
            Self::ZoomSet { factor } if !factor.is_finite() || !(0.25..=5.0).contains(factor) => {
                return Err("invalid_native_tool_zoom")
            }
            _ => {}
        }
        Ok(())
    }
    /// The policy floor is independent from availability and OS consent.
    pub fn policy(&self) -> (ActionRisk, PermissionDecision) {
        match self {
            Self::ZoomGet {}
            | Self::Find { .. }
            | Self::FindNext { .. }
            | Self::FindStop { .. } => (ActionRisk::Read, PermissionDecision::Allow),
            Self::ZoomSet { .. } | Self::ZoomReset {} => {
                (ActionRisk::Reversible, PermissionDecision::Allow)
            }
            Self::TabCreate { .. } | Self::TabActivate { .. } | Self::TabClose { .. } => {
                (ActionRisk::Mutating, PermissionDecision::Ask)
            }
            Self::SavePage { .. }
            | Self::SavePdf { .. }
            | Self::CopyUrl {}
            | Self::SharePage {} => (ActionRisk::Sensitive, PermissionDecision::Ask),
        }
    }
}

/// Host service assertions bound to one already accepted task observation.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BrowserToolPlanningContext {
    pub scope: BrowserToolScope,
    pub available_tools: Vec<BrowserToolId>,
    pub scoped_tabs: Vec<String>,
}
impl BrowserToolPlanningContext {
    pub fn validate(&self) -> Result<(), &'static str> {
        self.scope.validate()?;
        if self.available_tools.len() > BROWSER_TOOL_IDS.len()
            || self
                .available_tools
                .iter()
                .enumerate()
                .any(|(i, tool)| self.available_tools[..i].contains(tool))
            || self.scoped_tabs.len() > 128
            || self
                .scoped_tabs
                .iter()
                .enumerate()
                .any(|(i, tab)| !valid_id(tab) || self.scoped_tabs[..i].contains(tab))
        {
            return Err("invalid_native_tool_context");
        }
        Ok(())
    }
    pub fn admit(
        &self,
        command: BrowserToolCommand,
        current: &BrowserToolScope,
    ) -> Result<(ActionRisk, PermissionDecision), &'static str> {
        self.validate()?;
        BrowserToolProposal {
            schema_version: 1,
            scope: self.scope.clone(),
            command,
        }
        .admit(current, &self.available_tools, &self.scoped_tabs)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BrowserToolDispatchRequest {
    pub context: BrowserToolPlanningContext,
    pub action_id: String,
    pub command_sha256: String,
}
impl BrowserToolDispatchRequest {
    pub fn validate(&self) -> Result<(), &'static str> {
        self.context.validate()?;
        if !valid_id(&self.action_id)
            || self.command_sha256.len() != 64
            || !self
                .command_sha256
                .bytes()
                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        {
            return Err("invalid_native_tool_dispatch");
        }
        Ok(())
    }
}

/// Invalid native payloads are never treated as ordinary reversible commands.
pub fn action_command(
    action: &crate::types::AgentActionCommand,
) -> Result<BrowserToolCommand, &'static str> {
    if action.action_type != "native_tool"
        || action.target_id.is_some()
        || action.x.is_some()
        || action.y.is_some()
    {
        return Err("invalid_native_tool_action");
    }
    let value = action
        .value
        .as_deref()
        .filter(|value| value.len() <= 16384)
        .ok_or("invalid_native_tool_action")?;
    let command: BrowserToolCommand =
        serde_json::from_str(value).map_err(|_| "invalid_native_tool_action")?;
    command.validate()?;
    Ok(command)
}

pub fn command_permission(
    command: &BrowserToolCommand,
    current_url: &str,
    rules: &[crate::action::PermissionRule],
) -> (ActionRisk, PermissionDecision, Option<String>) {
    let (risk, permission) = command.policy();
    let name = serde_json::to_value(command.id()).expect("closed tool id serializes");
    let name = name.as_str().expect("closed tool id is a string");
    let matching = rules.iter().filter(|rule| {
        rule.action_type
            .as_deref()
            .is_none_or(|kind| kind == "native_tool" || kind == format!("native_tool:{name}"))
            && rule
                .host
                .as_deref()
                .is_none_or(|host| crate::action::rule_host_matches(current_url, host))
    });
    if matching
        .clone()
        .any(|rule| rule.decision == PermissionDecision::Deny)
    {
        return (
            risk,
            PermissionDecision::Deny,
            Some("native_tool_denied".into()),
        );
    }
    if permission == PermissionDecision::Allow
        && !matching
            .clone()
            .any(|rule| rule.decision == PermissionDecision::Allow)
        && matching
            .clone()
            .any(|rule| rule.decision == PermissionDecision::Ask)
    {
        return (
            risk,
            PermissionDecision::Ask,
            Some("native_tool_explicit_consent_required".into()),
        );
    }
    (risk, permission, None)
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BrowserToolScope {
    pub task_id: String,
    pub profile_id: String,
    pub window_id: String,
    pub tab_id: String,
    pub objective_revision: u64,
    pub generation: u64,
    pub observation_fingerprint: String,
}
impl BrowserToolScope {
    pub fn validate(&self) -> Result<(), &'static str> {
        if [
            &self.task_id,
            &self.profile_id,
            &self.window_id,
            &self.tab_id,
        ]
        .iter()
        .any(|value| !valid_id(value))
            || self.objective_revision == 0
            || self.generation == 0
            || self.objective_revision > 9_007_199_254_740_991
            || self.generation > 9_007_199_254_740_991
            || self.observation_fingerprint.len() != 64
            || !self
                .observation_fingerprint
                .bytes()
                .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        {
            return Err("invalid_native_tool_scope");
        }
        Ok(())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BrowserToolProposal {
    pub schema_version: u8,
    pub scope: BrowserToolScope,
    pub command: BrowserToolCommand,
}
impl BrowserToolProposal {
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.schema_version != 1 {
            return Err("unsupported_native_tool_contract");
        }
        self.scope.validate()?;
        self.command.validate()
    }
    /// Caller supplies current authoritative scope/allowlist. A successful
    /// check is admission only, never consent, a dispatch lease or delivery.
    pub fn admit(
        &self,
        current: &BrowserToolScope,
        available: &[BrowserToolId],
        scoped_tabs: &[String],
    ) -> Result<(ActionRisk, PermissionDecision), &'static str> {
        self.validate()?;
        current.validate()?;
        if &self.scope != current {
            return Err("stale_native_tool_scope");
        }
        if !available.contains(&self.command.id()) {
            return Err("native_tool_unavailable");
        }
        if let BrowserToolCommand::TabActivate { tab_id }
        | BrowserToolCommand::TabClose { tab_id } = &self.command
        {
            if !scoped_tabs.contains(tab_id) {
                return Err("native_tool_tab_outside_scope");
            }
        }
        Ok(self.command.policy())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn scope() -> BrowserToolScope {
        BrowserToolScope {
            task_id: "task".into(),
            profile_id: "profile".into(),
            window_id: "window".into(),
            tab_id: "tab".into(),
            objective_revision: 1,
            generation: 2,
            observation_fingerprint: "a".repeat(64),
        }
    }
    #[test]
    fn shared_host_wire_vectors_cover_the_entire_native_tool_allowlist() {
        let fixture: serde_json::Value = serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/browser_native_tools.v1.json"
        ))
        .unwrap();
        let commands = fixture["valid"].as_array().unwrap();
        assert_eq!(commands.len(), BROWSER_TOOL_IDS.len());
        for (index, (value, id)) in commands.iter().zip(BROWSER_TOOL_IDS).enumerate() {
            let command: BrowserToolCommand = serde_json::from_value(value.clone()).unwrap();
            command.validate().unwrap();
            assert_eq!(command.id(), id);
            let (risk, permission) = command.policy();
            assert_eq!(
                serde_json::json!({ "risk": risk, "permission": permission }),
                fixture["policy"][index]
            );
            assert_eq!(serde_json::to_value(command).unwrap(), *value);
        }
        for value in fixture["invalid"].as_array().unwrap() {
            let parsed = serde_json::from_value::<BrowserToolCommand>(value.clone());
            assert!(parsed.is_err() || parsed.is_ok_and(|command| command.validate().is_err()));
        }
    }
    #[test]
    fn closed_commands_reject_paths_authority_and_raw_share_destinations() {
        for raw in [
            r#"{"tool":"save_pdf","landscape":false,"print_background":true,"file_path":"/tmp/private"}"#,
            r#"{"tool":"share_page","url":"https://foreign.test"}"#,
            r#"{"tool":"copy_url","approved":true}"#,
            r#"{"tool":"find","text":"Public","match_case":false,"sender_id":1}"#,
            r#"{"tool":"execute_javascript","code":"alert(1)"}"#,
        ] {
            assert!(serde_json::from_str::<BrowserToolCommand>(raw).is_err());
        }
        for command in [
            BrowserToolCommand::TabCreate {
                url: "javascript:alert(1)".into(),
            },
            BrowserToolCommand::TabCreate {
                url: "https://user:secret@site.test".into(),
            },
            BrowserToolCommand::Find {
                text: "x".repeat(4097),
                match_case: false,
            },
            BrowserToolCommand::ZoomSet { factor: f64::NAN },
        ] {
            assert!(command.validate().is_err());
        }
    }
    #[test]
    fn admission_is_exact_scoped_available_and_never_a_generic_export_grant() {
        let current = scope();
        let proposal = BrowserToolProposal {
            schema_version: 1,
            scope: current.clone(),
            command: BrowserToolCommand::CopyUrl {},
        };
        assert_eq!(
            proposal.admit(&current, &BROWSER_TOOL_IDS, &[]),
            Ok((ActionRisk::Sensitive, PermissionDecision::Ask))
        );
        assert_eq!(
            proposal.admit(&current, &[], &[]),
            Err("native_tool_unavailable")
        );
        for changed in [
            BrowserToolScope {
                profile_id: "other".into(),
                ..current.clone()
            },
            BrowserToolScope {
                window_id: "other".into(),
                ..current.clone()
            },
            BrowserToolScope {
                generation: 3,
                ..current.clone()
            },
        ] {
            assert_eq!(
                proposal.admit(&changed, &BROWSER_TOOL_IDS, &[]),
                Err("stale_native_tool_scope")
            );
        }
        let foreign = BrowserToolProposal {
            command: BrowserToolCommand::TabActivate {
                tab_id: "other".into(),
            },
            ..proposal
        };
        assert_eq!(
            foreign.admit(&current, &BROWSER_TOOL_IDS, &["tab".into()]),
            Err("native_tool_tab_outside_scope")
        );
    }
    #[test]
    fn all_tools_round_trip_without_implicit_paths_or_approval() {
        let commands = [
            BrowserToolCommand::TabCreate {
                url: "https://example.test/".into(),
            },
            BrowserToolCommand::TabActivate {
                tab_id: "tab".into(),
            },
            BrowserToolCommand::TabClose {
                tab_id: "tab".into(),
            },
            BrowserToolCommand::Find {
                text: "Public receipt".into(),
                match_case: false,
            },
            BrowserToolCommand::FindNext { forward: true },
            BrowserToolCommand::FindStop {
                keep_selection: false,
            },
            BrowserToolCommand::ZoomGet {},
            BrowserToolCommand::ZoomSet { factor: 1.25 },
            BrowserToolCommand::ZoomReset {},
            BrowserToolCommand::SavePage {
                format: PageSaveFormat::HtmlComplete,
            },
            BrowserToolCommand::SavePdf {
                landscape: false,
                print_background: true,
            },
            BrowserToolCommand::CopyUrl {},
            BrowserToolCommand::SharePage {},
        ];
        assert_eq!(commands.len(), BROWSER_TOOL_IDS.len());
        for (command, id) in commands.into_iter().zip(BROWSER_TOOL_IDS) {
            assert_eq!(command.id(), id);
            command.validate().unwrap();
            assert_eq!(
                serde_json::from_value::<BrowserToolCommand>(
                    serde_json::to_value(&command).unwrap()
                )
                .unwrap(),
                command
            );
        }
    }
}
