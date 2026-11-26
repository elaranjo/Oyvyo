//! Bounded native-service readback, separate from page text and command receipts.
use crate::browser_tools::{BrowserToolCommand, BrowserToolId, BrowserToolScope, PageSaveFormat};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum NativeToolState {
    ClipboardUrl {
        matches: bool,
    },
    PageFile {
        format: PageSaveFormat,
        document_bytes: u64,
        document_sha256: String,
        asset_files: u32,
        asset_bytes: u64,
        bundle_sha256: String,
    },
    PdfFile {
        bytes: u64,
        sha256: String,
    },
    Zoom {
        factor: f64,
        default_factor: f64,
    },
    FindResult {
        request_id: u32,
        matches: u32,
        active_match_ordinal: u32,
        final_update: bool,
    },
    Tabs {
        tab_ids: Vec<String>,
        active_tab_id: Option<String>,
    },
    TabSelfClose {
        tab_ids: Vec<String>,
        active_tab_id: String,
        closing_tab_id: String,
    },
    TabCloseHandover {
        tab_ids: Vec<String>,
        active_tab_id: String,
        closing_tab_id: String,
    },
    TabCreation {
        previous_tab_ids: Vec<String>,
        tab_ids: Vec<String>,
        active_tab_id: String,
        created_tab_id: String,
    },
    Unavailable {
        reason: NativeReadbackUnavailable,
    },
}
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum NativeReadbackUnavailable {
    ContextChanged,
    ResultPending,
    NotObservable,
    RequestReplaced,
    ServiceUnavailable,
}
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(deny_unknown_fields)]
pub struct NativeToolObservation {
    pub schema_version: u8,
    pub before: BrowserToolScope,
    pub action_id: String,
    pub command_sha256: String,
    pub state: NativeToolState,
}
impl NativeToolObservation {
    pub fn validate(&self) -> Result<(), &'static str> {
        self.before.validate()?;
        if self.schema_version != 1
            || self.action_id.trim().is_empty()
            || self.action_id.len() > 128
            || self.action_id.chars().any(char::is_control)
            || self.command_sha256.len() != 64
            || !self
                .command_sha256
                .bytes()
                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
        {
            return Err("invalid_native_tool_observation");
        }
        match self.state {
            NativeToolState::PageFile {
                format,
                document_bytes,
                ref document_sha256,
                asset_files,
                asset_bytes,
                ref bundle_sha256,
            } => {
                if document_bytes == 0
                    || document_bytes > 9_007_199_254_740_991
                    || asset_bytes > 9_007_199_254_740_991
                    || [document_sha256, bundle_sha256].iter().any(|hash| {
                        hash.len() != 64
                            || !hash
                                .bytes()
                                .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
                    })
                    || asset_files == 0 && asset_bytes != 0
                    || format != PageSaveFormat::HtmlComplete
                        && (asset_files != 0 || asset_bytes != 0)
                {
                    return Err("invalid_native_page_file_readback");
                }
            }
            NativeToolState::PdfFile { bytes, ref sha256 }
                if bytes < 8
                    || bytes > 9_007_199_254_740_991
                    || sha256.len() != 64
                    || !sha256
                        .bytes()
                        .all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c)) =>
            {
                return Err("invalid_native_pdf_readback");
            }
            NativeToolState::Zoom {
                factor,
                default_factor,
            } if ![factor, default_factor]
                .iter()
                .all(|factor| factor.is_finite() && (0.25..=5.0).contains(factor)) =>
            {
                return Err("invalid_native_zoom_readback")
            }
            NativeToolState::FindResult {
                matches,
                active_match_ordinal,
                ..
            } if active_match_ordinal > matches || (matches == 0 && active_match_ordinal != 0) => {
                return Err("invalid_native_find_readback")
            }
            NativeToolState::Tabs {
                ref tab_ids,
                ref active_tab_id,
            } => {
                if tab_ids.len() > 128
                    || tab_ids.iter().enumerate().any(|(index, id)| {
                        id.trim().is_empty()
                            || id.len() > 128
                            || id.chars().any(char::is_control)
                            || tab_ids[..index].contains(id)
                    })
                    || active_tab_id
                        .as_ref()
                        .is_some_and(|id| !tab_ids.contains(id))
                {
                    return Err("invalid_native_tabs_readback");
                }
            }
            NativeToolState::TabSelfClose {
                ref tab_ids,
                ref active_tab_id,
                ref closing_tab_id,
            } => {
                Self {
                    state: NativeToolState::Tabs {
                        tab_ids: tab_ids.clone(),
                        active_tab_id: Some(active_tab_id.clone()),
                    },
                    ..self.clone()
                }
                .validate()?;
                if closing_tab_id != &self.before.tab_id || active_tab_id == closing_tab_id {
                    return Err("invalid_native_self_close_readback");
                }
            }
            NativeToolState::TabCloseHandover {
                ref tab_ids,
                ref active_tab_id,
                ref closing_tab_id,
            } => {
                Self {
                    state: NativeToolState::Tabs {
                        tab_ids: tab_ids.clone(),
                        active_tab_id: Some(active_tab_id.clone()),
                    },
                    ..self.clone()
                }
                .validate()?;
                if closing_tab_id != &self.before.tab_id
                    || active_tab_id == closing_tab_id
                    || !tab_ids.contains(closing_tab_id)
                {
                    return Err("invalid_native_self_close_handover");
                }
            }
            NativeToolState::TabCreation {
                ref previous_tab_ids,
                ref tab_ids,
                ref active_tab_id,
                ref created_tab_id,
            } => {
                let inventory = Self {
                    state: NativeToolState::Tabs {
                        tab_ids: tab_ids.clone(),
                        active_tab_id: Some(active_tab_id.clone()),
                    },
                    ..self.clone()
                };
                inventory.validate()?;
                if previous_tab_ids.len() + 1 != tab_ids.len()
                    || !previous_tab_ids.contains(&self.before.tab_id)
                    || previous_tab_ids.contains(created_tab_id)
                    || active_tab_id != created_tab_id
                    || !tab_ids.contains(created_tab_id)
                    || previous_tab_ids
                        .iter()
                        .enumerate()
                        .any(|(i, id)| previous_tab_ids[..i].contains(id) || !tab_ids.contains(id))
                {
                    return Err("invalid_native_tab_creation_readback");
                }
            }
            _ => {}
        }
        Ok(())
    }
    /// JSON keys are recursively sorted; integer-valued zoom floats use JS's integer spelling.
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
                serde_json::Value::Number(number) if number.is_f64() => {
                    let n = number.as_f64().unwrap();
                    if n.fract() == 0.0 {
                        serde_json::json!(n as i64)
                    } else {
                        serde_json::Value::Number(number)
                    }
                }
                value => value,
            }
        }
        serde_json::to_vec(&canonical(
            serde_json::to_value(self).map_err(|_| "invalid_native_tool_observation")?,
        ))
        .map_err(|_| "invalid_native_tool_observation")
    }
    /// Bounded model projection. The full packet remains the authority for absence and identity.
    pub fn reasoning_state(&self, expected_tab: Option<&str>) -> serde_json::Value {
        match &self.state {
            NativeToolState::PageFile {
                format,
                document_bytes,
                asset_files,
                asset_bytes,
                ..
            } => {
                serde_json::json!({"kind":"page_file","format":format,"document_bytes":document_bytes,"asset_files":asset_files,"asset_bytes":asset_bytes,"delivered":true})
            }
            NativeToolState::PdfFile { bytes, .. } => {
                serde_json::json!({"kind":"pdf_file","bytes":bytes,"delivered":true})
            }
            NativeToolState::Tabs {
                tab_ids,
                active_tab_id,
            } => {
                serde_json::json!({"kind":"tabs","active_tab_id":active_tab_id,"tab_count":tab_ids.len(),
                "task_tab_present":tab_ids.contains(&self.before.tab_id),"expected_tab_id":expected_tab,
                "expected_tab_present":expected_tab.map(|id|tab_ids.iter().any(|tab|tab==id))})
            }
            NativeToolState::TabSelfClose {
                tab_ids,
                active_tab_id,
                closing_tab_id,
            } => {
                serde_json::json!({"kind":"tab_self_close","active_tab_id":active_tab_id,"closing_tab_id":closing_tab_id,"tab_count":tab_ids.len(),"closing_tab_present":tab_ids.contains(closing_tab_id)})
            }
            NativeToolState::TabCloseHandover {
                tab_ids,
                active_tab_id,
                closing_tab_id,
            } => {
                serde_json::json!({"kind":"tab_close_handover","active_tab_id":active_tab_id,"closing_tab_id":closing_tab_id,
                    "tab_count":tab_ids.len(),"closing_tab_present":true,"close_confirmed":false})
            }
            NativeToolState::TabCreation {
                previous_tab_ids,
                tab_ids,
                active_tab_id,
                created_tab_id,
            } => {
                serde_json::json!({"kind":"tab_creation","active_tab_id":active_tab_id,"created_tab_id":created_tab_id,
                    "previous_tab_count":previous_tab_ids.len(),"tab_count":tab_ids.len(),
                    "task_tab_present":tab_ids.contains(&self.before.tab_id),"expected_tab_id":expected_tab,
                    "expected_tab_present":expected_tab.map(|id|tab_ids.iter().any(|tab|tab==id))})
            }
            state => serde_json::to_value(state).expect("typed native state serializes"),
        }
    }

    /// Operational IDs and observation generations are never material progress.
    pub fn material_state(&self) -> serde_json::Value {
        match self.state {
            NativeToolState::ClipboardUrl { matches } => {
                serde_json::json!({"kind":"clipboard_url","matches":matches})
            }
            NativeToolState::PageFile { .. } => {
                serde_json::to_value(&self.state).expect("typed page file serializes")
            }
            NativeToolState::PdfFile { bytes, ref sha256 } => {
                serde_json::json!({"kind":"pdf_file","bytes":bytes,"sha256":sha256})
            }
            NativeToolState::Zoom {
                factor,
                default_factor,
            } => serde_json::json!({"kind":"zoom","factor":factor,"default_factor":default_factor}),
            NativeToolState::FindResult {
                matches,
                active_match_ordinal,
                final_update,
                ..
            } => {
                serde_json::json!({"kind":"find_result","matches":matches,"active_match_ordinal":active_match_ordinal,"final_update":final_update})
            }
            NativeToolState::Tabs {
                ref tab_ids,
                ref active_tab_id,
            } => serde_json::json!({"kind":"tabs","tab_ids":tab_ids,"active_tab_id":active_tab_id}),
            NativeToolState::TabSelfClose {
                ref tab_ids,
                ref active_tab_id,
                ref closing_tab_id,
            } => {
                serde_json::json!({"kind":"tab_self_close","tab_ids":tab_ids,"active_tab_id":active_tab_id,"closing_tab_id":closing_tab_id})
            }
            NativeToolState::TabCloseHandover {
                ref tab_ids,
                ref active_tab_id,
                ref closing_tab_id,
            } => {
                serde_json::json!({"kind":"tab_close_handover","tab_ids":tab_ids,"active_tab_id":active_tab_id,"closing_tab_id":closing_tab_id})
            }
            NativeToolState::TabCreation {
                ref tab_ids,
                ref active_tab_id,
                ref created_tab_id,
                ..
            } => {
                serde_json::json!({"kind":"tab_creation","tab_ids":tab_ids,"active_tab_id":active_tab_id,"created_tab_id":created_tab_id})
            }
            NativeToolState::Unavailable { reason } => {
                serde_json::json!({"kind":"unavailable","reason":reason})
            }
        }
    }
}

/// Only Rust's actual pending command can create this authority; never page/model data.
#[derive(Clone)]
pub struct NativeReadbackAuthority {
    pub before: BrowserToolScope,
    pub action_id: String,
    pub command_sha256: String,
    pub tool: BrowserToolId,
    pub expected_zoom: Option<f64>,
    pub expected_tab: Option<String>,
    expected_page_format: Option<PageSaveFormat>,
    transitioned_tab: Option<String>,
    transition_canonical: Option<Vec<u8>>,
}
pub struct NativeObservationContext<'a> {
    pub task: &'a str,
    pub profile: &'a str,
    pub tab: &'a str,
    pub window: Option<&'a str>,
    pub revision: u64,
    pub generation: u64,
}
impl NativeReadbackAuthority {
    pub fn from_command(
        before: BrowserToolScope,
        action_id: String,
        command_sha256: String,
        command: &BrowserToolCommand,
    ) -> Self {
        Self {
            before,
            action_id,
            command_sha256,
            tool: command.id(),
            transitioned_tab: None,
            transition_canonical: None,
            expected_tab: match command {
                BrowserToolCommand::TabClose { tab_id }
                | BrowserToolCommand::TabActivate { tab_id } => Some(tab_id.clone()),
                _ => None,
            },
            expected_page_format: match command {
                BrowserToolCommand::SavePage { format } => Some(*format),
                _ => None,
            },
            expected_zoom: match command {
                BrowserToolCommand::ZoomSet { factor } => Some(*factor),
                _ => None,
            },
        }
    }
    /// An independent host inventory can bind a dispatched tab change, never grant one.
    pub fn activation_target(&self, observation: &NativeToolObservation) -> Option<String> {
        if observation.validate().is_err()
            || observation.before != self.before
            || observation.action_id != self.action_id
            || observation.command_sha256 != self.command_sha256
        {
            return None;
        }
        match (&self.tool, &observation.state) {
            (
                BrowserToolId::TabActivate,
                NativeToolState::Tabs {
                    tab_ids,
                    active_tab_id,
                },
            ) => {
                let expected = self.expected_tab.as_ref()?;
                (expected != &self.before.tab_id
                    && active_tab_id.as_ref() == Some(expected)
                    && tab_ids.contains(expected)
                    && tab_ids.contains(&self.before.tab_id))
                .then(|| expected.clone())
            }
            (BrowserToolId::TabCreate, NativeToolState::TabCreation { created_tab_id, .. }) => {
                Some(created_tab_id.clone())
            }
            (
                BrowserToolId::TabClose,
                NativeToolState::TabCloseHandover {
                    active_tab_id,
                    closing_tab_id,
                    ..
                },
            ) if self.expected_tab.as_ref() == Some(closing_tab_id)
                && closing_tab_id == &self.before.tab_id =>
            {
                Some(active_tab_id.clone())
            }
            _ => None,
        }
    }
    /// Called only after the task service validates the action-specific transfer phase.
    pub fn bind_activated_tab(&mut self, observation: &NativeToolObservation) -> Option<String> {
        if self.transitioned_tab.is_some() {
            return None;
        }
        let target = self.activation_target(observation)?;
        self.transition_canonical = Some(observation.canonical_bytes().ok()?);
        self.transitioned_tab = Some(target.clone());
        Some(target)
    }
    pub fn committed_activation(&self, observation: &NativeToolObservation) -> bool {
        self.transitioned_tab.is_some()
            && observation
                .canonical_bytes()
                .is_ok_and(|bytes| self.transition_canonical.as_ref() == Some(&bytes))
    }
    pub fn observation_tab(&self) -> &str {
        self.transitioned_tab
            .as_deref()
            .unwrap_or(&self.before.tab_id)
    }
    pub fn admits(
        &self,
        observation: &NativeToolObservation,
        context: &NativeObservationContext<'_>,
    ) -> bool {
        observation.validate().is_ok()
            && observation.before == self.before
            && observation.action_id == self.action_id
            && observation.command_sha256 == self.command_sha256
            && self.before.task_id == context.task
            && self.before.profile_id == context.profile
            && self.observation_tab() == context.tab
            && context.window == Some(self.before.window_id.as_str())
            && self.before.objective_revision == context.revision
            && context.generation > self.before.generation
            && match observation.state {
                NativeToolState::ClipboardUrl { .. } => self.tool == BrowserToolId::CopyUrl,
                NativeToolState::PageFile { format, .. } => {
                    self.tool == BrowserToolId::SavePage
                        && self.expected_page_format == Some(format)
                }
                NativeToolState::PdfFile { .. } => self.tool == BrowserToolId::SavePdf,
                NativeToolState::Zoom { .. } => matches!(
                    self.tool,
                    BrowserToolId::ZoomGet | BrowserToolId::ZoomSet | BrowserToolId::ZoomReset
                ),
                NativeToolState::FindResult { .. } => {
                    matches!(self.tool, BrowserToolId::Find | BrowserToolId::FindNext)
                }
                NativeToolState::Tabs { .. } => {
                    self.tool == BrowserToolId::TabActivate
                        || (self.tool == BrowserToolId::TabClose
                            && self.expected_tab.as_ref() != Some(&self.before.tab_id))
                }
                NativeToolState::TabSelfClose { .. } => {
                    self.tool == BrowserToolId::TabClose
                        && self.expected_tab.as_ref() == Some(&self.before.tab_id)
                        && self.transitioned_tab.is_some()
                }
                NativeToolState::TabCloseHandover { .. } => false,
                NativeToolState::TabCreation { .. } => {
                    self.tool == BrowserToolId::TabCreate && self.committed_activation(observation)
                }
                NativeToolState::Unavailable { .. } => true,
            }
    }
    pub fn supports_confirmation(&self, observation: &NativeToolObservation) -> bool {
        if observation.validate().is_err()
            || observation.before != self.before
            || observation.action_id != self.action_id
            || observation.command_sha256 != self.command_sha256
        {
            return false;
        }
        match observation.state {
            NativeToolState::ClipboardUrl { matches } => {
                self.tool == BrowserToolId::CopyUrl && matches
            }
            NativeToolState::PageFile { format, .. } => {
                self.tool == BrowserToolId::SavePage && self.expected_page_format == Some(format)
            }
            NativeToolState::PdfFile { .. } => self.tool == BrowserToolId::SavePdf,
            NativeToolState::Zoom {
                factor,
                default_factor,
            } => match self.tool {
                BrowserToolId::ZoomGet => true,
                BrowserToolId::ZoomSet => self
                    .expected_zoom
                    .is_some_and(|expected| (factor - expected).abs() <= 0.00001),
                BrowserToolId::ZoomReset => (factor - default_factor).abs() <= 0.00001,
                _ => false,
            },
            NativeToolState::FindResult {
                final_update,
                matches,
                active_match_ordinal,
                ..
            } => {
                final_update
                    && (matches == 0 || active_match_ordinal > 0)
                    && matches!(self.tool, BrowserToolId::Find | BrowserToolId::FindNext)
            }
            NativeToolState::Tabs {
                ref tab_ids,
                ref active_tab_id,
            } => {
                if self.tool == BrowserToolId::TabActivate {
                    return self.transitioned_tab.as_ref().is_some_and(|id| {
                        self.activation_target(observation).as_ref() == Some(id)
                    });
                }
                self.tool == BrowserToolId::TabClose
                    && self
                        .expected_tab
                        .as_ref()
                        .is_some_and(|id| id != &self.before.tab_id && !tab_ids.contains(id))
                    && active_tab_id.as_deref() == Some(self.before.tab_id.as_str())
                    && tab_ids.contains(&self.before.tab_id)
            }
            NativeToolState::TabSelfClose {
                ref tab_ids,
                ref active_tab_id,
                ref closing_tab_id,
            } => {
                self.tool == BrowserToolId::TabClose
                    && self.expected_tab.as_ref() == Some(closing_tab_id)
                    && self.transitioned_tab.as_ref() == Some(active_tab_id)
                    && !tab_ids.contains(closing_tab_id)
            }
            NativeToolState::TabCloseHandover { .. } => false,
            NativeToolState::TabCreation { .. } => {
                self.tool == BrowserToolId::TabCreate
                    && self.committed_activation(observation)
                    && self
                        .transitioned_tab
                        .as_ref()
                        .is_some_and(|id| self.activation_target(observation).as_ref() == Some(id))
            }
            NativeToolState::Unavailable { .. } => false,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn clipboard_equality_only_confirms_the_matching_authorized_copy_action() {
        let mut packet = fixture(0);
        packet.state = NativeToolState::ClipboardUrl { matches: true };
        let authority = NativeReadbackAuthority::from_command(
            packet.before.clone(),
            packet.action_id.clone(),
            packet.command_sha256.clone(),
            &BrowserToolCommand::CopyUrl {},
        );
        let context = NativeObservationContext {
            task: &packet.before.task_id,
            profile: &packet.before.profile_id,
            tab: &packet.before.tab_id,
            window: Some(&packet.before.window_id),
            revision: packet.before.objective_revision,
            generation: packet.before.generation + 1,
        };
        assert!(authority.admits(&packet, &context));
        assert!(authority.supports_confirmation(&packet));
        assert!(!authority.admits(
            &packet,
            &NativeObservationContext {
                generation: packet.before.generation,
                ..context
            }
        ));
        packet.state = NativeToolState::ClipboardUrl { matches: false };
        assert!(authority.admits(&packet, &context));
        assert!(!authority.supports_confirmation(&packet));
        let other = NativeReadbackAuthority::from_command(
            packet.before.clone(),
            packet.action_id.clone(),
            packet.command_sha256.clone(),
            &BrowserToolCommand::SharePage {},
        );
        assert!(!other.admits(&packet, &context));
        assert!(!other.supports_confirmation(&packet));
        packet.action_id = "other".into();
        assert!(!authority.supports_confirmation(&packet));
    }
    #[test]
    fn clipboard_state_rejects_raw_content_and_unknown_fields() {
        for raw in [
            r#"{"kind":"clipboard_url","matches":true,"text":"private"}"#,
            r#"{"kind":"clipboard_url","matches":true,"url":"https://private.test"}"#,
            r#"{"kind":"clipboard_url","matches":"true"}"#,
        ] {
            assert!(serde_json::from_str::<NativeToolState>(raw).is_err());
        }
    }
    #[test]
    fn page_file_bounds_formats_and_model_projection_are_closed() {
        let mut packet = fixture(0);
        packet.state = NativeToolState::PageFile {
            format: PageSaveFormat::HtmlComplete,
            document_bytes: 424,
            document_sha256: "c".repeat(64),
            asset_files: 2,
            asset_bytes: 102,
            bundle_sha256: "d".repeat(64),
        };
        packet.validate().unwrap();
        assert_eq!(
            packet.reasoning_state(None),
            serde_json::json!({"kind":"page_file","format":"html_complete","document_bytes":424,"asset_files":2,"asset_bytes":102,"delivered":true})
        );
        let material = packet.material_state();
        packet.action_id = "other-action".into();
        packet.before.generation += 1;
        assert_eq!(packet.material_state(), material);
        for mutation in 0..9 {
            let mut invalid = packet.clone();
            if let NativeToolState::PageFile {
                format,
                document_bytes,
                document_sha256,
                asset_files,
                asset_bytes,
                bundle_sha256,
            } = &mut invalid.state
            {
                match mutation {
                    0 => *document_bytes = 0,
                    1 => *document_bytes = 9_007_199_254_740_992,
                    2 => *document_sha256 = "A".repeat(64),
                    3 => *bundle_sha256 = "short".into(),
                    4 => *asset_bytes = 9_007_199_254_740_992,
                    5 => *asset_files = 0,
                    6 => *format = PageSaveFormat::Mhtml,
                    7 => *format = PageSaveFormat::HtmlOnly,
                    _ => *document_sha256 = "".into(),
                }
            }
            assert!(invalid.validate().is_err());
        }
    }
    #[test]
    fn page_file_confirmation_requires_the_authorized_format_action_and_fresh_scope() {
        for format in [
            PageSaveFormat::HtmlOnly,
            PageSaveFormat::HtmlComplete,
            PageSaveFormat::Mhtml,
        ] {
            let mut packet = fixture(0);
            packet.state = NativeToolState::PageFile {
                format,
                document_bytes: 424,
                document_sha256: "c".repeat(64),
                asset_files: 0,
                asset_bytes: 0,
                bundle_sha256: "d".repeat(64),
            };
            let authority = NativeReadbackAuthority::from_command(
                packet.before.clone(),
                packet.action_id.clone(),
                packet.command_sha256.clone(),
                &BrowserToolCommand::SavePage { format },
            );
            let context = NativeObservationContext {
                task: &packet.before.task_id,
                profile: &packet.before.profile_id,
                tab: &packet.before.tab_id,
                window: Some(&packet.before.window_id),
                revision: packet.before.objective_revision,
                generation: packet.before.generation + 1,
            };
            assert!(authority.admits(&packet, &context));
            assert!(authority.supports_confirmation(&packet));
            assert!(!authority.admits(
                &packet,
                &NativeObservationContext {
                    generation: packet.before.generation,
                    ..context
                }
            ));
            assert!(!authority.admits(
                &packet,
                &NativeObservationContext {
                    profile: "foreign",
                    ..context
                }
            ));
            let other = NativeReadbackAuthority::from_command(
                packet.before.clone(),
                packet.action_id.clone(),
                packet.command_sha256.clone(),
                &BrowserToolCommand::SavePdf {
                    landscape: false,
                    print_background: true,
                },
            );
            assert!(!other.admits(&packet, &context));
            assert!(!other.supports_confirmation(&packet));
            let mut different = packet.clone();
            if let NativeToolState::PageFile { format: actual, .. } = &mut different.state {
                *actual = if format == PageSaveFormat::Mhtml {
                    PageSaveFormat::HtmlOnly
                } else {
                    PageSaveFormat::Mhtml
                };
            }
            assert!(!authority.admits(&different, &context));
            assert!(!authority.supports_confirmation(&different));
            different = packet.clone();
            different.action_id = "foreign".into();
            assert!(!authority.supports_confirmation(&different));
            different = packet.clone();
            different.command_sha256 = "e".repeat(64);
            assert!(!authority.supports_confirmation(&different));
        }
    }

    #[test]
    fn pdf_requires_positive_js_safe_bytes_closed_hash_and_omits_digest_from_reasoning() {
        let mut packet = fixture(0);
        packet.state = NativeToolState::PdfFile {
            bytes: 18946,
            sha256: "c".repeat(64),
        };
        packet.validate().unwrap();
        assert_eq!(
            packet.reasoning_state(None),
            serde_json::json!({"kind":"pdf_file","bytes":18946,"delivered":true})
        );
        assert_eq!(packet.material_state()["sha256"], "c".repeat(64));
        for (bytes, sha256) in [
            (0, "c".repeat(64)),
            (1, "c".repeat(64)),
            (9_007_199_254_740_992, "c".repeat(64)),
            (18946, "A".repeat(64)),
            (18946, "c".repeat(63)),
        ] {
            packet.state = NativeToolState::PdfFile { bytes, sha256 };
            assert!(packet.validate().is_err());
        }
    }
    #[test]
    fn pdf_confirmation_is_bound_to_save_pdf_scope_action_digest_and_fresh_generation() {
        let mut packet = fixture(0);
        packet.state = NativeToolState::PdfFile {
            bytes: 18946,
            sha256: "c".repeat(64),
        };
        let authority = NativeReadbackAuthority::from_command(
            packet.before.clone(),
            packet.action_id.clone(),
            packet.command_sha256.clone(),
            &BrowserToolCommand::SavePdf {
                landscape: false,
                print_background: true,
            },
        );
        let context = NativeObservationContext {
            task: &packet.before.task_id,
            profile: &packet.before.profile_id,
            tab: &packet.before.tab_id,
            window: Some(&packet.before.window_id),
            revision: packet.before.objective_revision,
            generation: packet.before.generation + 1,
        };
        assert!(authority.admits(&packet, &context));
        assert!(authority.supports_confirmation(&packet));
        assert!(!authority.admits(
            &packet,
            &NativeObservationContext {
                generation: packet.before.generation,
                ..context
            }
        ));
        assert!(!authority.admits(
            &packet,
            &NativeObservationContext {
                task: "foreign",
                ..context
            }
        ));
        let other = NativeReadbackAuthority::from_command(
            packet.before.clone(),
            packet.action_id.clone(),
            packet.command_sha256.clone(),
            &BrowserToolCommand::CopyUrl {},
        );
        assert!(!other.admits(&packet, &context));
        assert!(!other.supports_confirmation(&packet));
        let mut invalid = packet.clone();
        invalid.action_id = "foreign".into();
        assert!(!authority.supports_confirmation(&invalid));
        invalid = packet.clone();
        invalid.command_sha256 = "d".repeat(64);
        assert!(!authority.supports_confirmation(&invalid));
        packet.state = NativeToolState::Unavailable {
            reason: NativeReadbackUnavailable::NotObservable,
        };
        assert!(!authority.supports_confirmation(&packet));
    }

    #[test]
    fn activation_requires_explicit_binding_and_retains_original_action_identity() {
        let mut packet = fixture(6);
        packet.state = NativeToolState::Tabs {
            tab_ids: vec![packet.before.tab_id.clone(), "destination".into()],
            active_tab_id: Some("destination".into()),
        };
        let mut authority = NativeReadbackAuthority::from_command(
            packet.before.clone(),
            packet.action_id.clone(),
            packet.command_sha256.clone(),
            &BrowserToolCommand::TabActivate {
                tab_id: "destination".into(),
            },
        );
        assert_eq!(
            authority.activation_target(&packet).as_deref(),
            Some("destination")
        );
        assert!(!authority.supports_confirmation(&packet));
        let context = NativeObservationContext {
            task: &packet.before.task_id,
            profile: &packet.before.profile_id,
            tab: "destination",
            window: Some(&packet.before.window_id),
            revision: packet.before.objective_revision,
            generation: packet.before.generation + 1,
        };
        assert!(!authority.admits(&packet, &context));
        let mut wrong = packet.clone();
        wrong.state = NativeToolState::Tabs {
            tab_ids: vec![packet.before.tab_id.clone(), "third".into()],
            active_tab_id: Some("third".into()),
        };
        assert!(authority.bind_activated_tab(&wrong).is_none());
        assert_eq!(
            authority.bind_activated_tab(&packet).as_deref(),
            Some("destination")
        );
        assert!(authority.bind_activated_tab(&packet).is_none());
        assert!(authority.admits(&packet, &context));
        assert!(authority.supports_confirmation(&packet));
        assert!(!authority.admits(
            &packet,
            &NativeObservationContext {
                tab: &packet.before.tab_id,
                ..context
            }
        ));
        packet.state = NativeToolState::Tabs {
            tab_ids: vec!["destination".into()],
            active_tab_id: Some("destination".into()),
        };
        assert!(!authority.supports_confirmation(&packet));
    }

    #[test]
    fn creation_requires_new_identity_explicit_binding_and_unchanged_creation_witness() {
        let values: serde_json::Value = serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/native_tool_observation.v1.json"
        ))
        .unwrap();
        let packet: NativeToolObservation = serde_json::from_value(
            values["valid"]
                .as_array()
                .unwrap()
                .iter()
                .find(|row| row["packet"]["state"]["kind"] == "tab_creation")
                .unwrap()["packet"]
                .clone(),
        )
        .unwrap();
        packet.validate().unwrap();
        for mutation in 0..7 {
            let mut invalid = packet.clone();
            if let NativeToolState::TabCreation {
                previous_tab_ids,
                tab_ids,
                active_tab_id,
                created_tab_id,
            } = &mut invalid.state
            {
                match mutation {
                    0 => previous_tab_ids.push(created_tab_id.clone()),
                    1 => previous_tab_ids.clear(),
                    2 => previous_tab_ids.push(previous_tab_ids[0].clone()),
                    3 => tab_ids.push("unrelated-new-tab".into()),
                    4 => *active_tab_id = invalid.before.tab_id.clone(),
                    5 => *created_tab_id = "".into(),
                    _ => {
                        *previous_tab_ids = (0..127)
                            .map(|i| format!("old-{i}"))
                            .chain(std::iter::once(invalid.before.tab_id.clone()))
                            .collect();
                        *tab_ids = previous_tab_ids
                            .iter()
                            .cloned()
                            .chain(std::iter::once(created_tab_id.clone()))
                            .collect();
                    }
                }
            }
            assert!(invalid.validate().is_err());
        }
        let command = BrowserToolCommand::TabCreate {
            url: "https://example.test/new".into(),
        };
        let mut authority = NativeReadbackAuthority::from_command(
            packet.before.clone(),
            packet.action_id.clone(),
            packet.command_sha256.clone(),
            &command,
        );
        let context = NativeObservationContext {
            task: &packet.before.task_id,
            profile: &packet.before.profile_id,
            tab: "created-tab",
            window: Some(&packet.before.window_id),
            revision: packet.before.objective_revision,
            generation: packet.before.generation + 1,
        };
        assert_eq!(
            authority.activation_target(&packet).as_deref(),
            Some("created-tab")
        );
        assert!(!authority.admits(&packet, &context));
        assert!(!authority.supports_confirmation(&packet));
        let activation = NativeReadbackAuthority::from_command(
            packet.before.clone(),
            packet.action_id.clone(),
            packet.command_sha256.clone(),
            &BrowserToolCommand::TabActivate {
                tab_id: "created-tab".into(),
            },
        );
        assert!(activation.activation_target(&packet).is_none());
        let mut reused = packet.clone();
        reused.state = NativeToolState::Tabs {
            tab_ids: vec![packet.before.tab_id.clone(), "created-tab".into()],
            active_tab_id: Some("created-tab".into()),
        };
        assert!(authority.activation_target(&reused).is_none());
        assert_eq!(
            authority.bind_activated_tab(&packet).as_deref(),
            Some("created-tab")
        );
        assert!(authority.admits(&packet, &context));
        assert!(authority.supports_confirmation(&packet));
        assert!(authority.committed_activation(&packet));
        assert!(authority.bind_activated_tab(&packet).is_none());
        let mut replaced_inventory = packet.clone();
        if let NativeToolState::TabCreation {
            previous_tab_ids,
            tab_ids,
            ..
        } = &mut replaced_inventory.state
        {
            previous_tab_ids.push("another".into());
            tab_ids.push("another".into());
        }
        replaced_inventory.validate().unwrap();
        assert!(!authority.committed_activation(&replaced_inventory));
        assert!(!authority.admits(&replaced_inventory, &context));
        assert!(!authority.supports_confirmation(&replaced_inventory));
    }

    #[test]
    fn self_close_handover_does_not_confirm_closure_and_requires_a_live_bound_survivor() {
        let mut packet = fixture(0);
        packet.state = NativeToolState::TabCloseHandover {
            tab_ids: vec![packet.before.tab_id.clone(), "survivor".into()],
            active_tab_id: "survivor".into(),
            closing_tab_id: packet.before.tab_id.clone(),
        };
        packet.validate().unwrap();
        for mutation in 0..5 {
            let mut bad = packet.clone();
            if let NativeToolState::TabCloseHandover {
                tab_ids,
                active_tab_id,
                closing_tab_id,
            } = &mut bad.state
            {
                match mutation {
                    0 => {
                        tab_ids.remove(0);
                    }
                    1 => *active_tab_id = closing_tab_id.clone(),
                    2 => *closing_tab_id = "survivor".into(),
                    3 => tab_ids.push(closing_tab_id.clone()),
                    _ => *active_tab_id = "foreign".into(),
                };
            }
            assert!(bad.validate().is_err());
        }
        let command = BrowserToolCommand::TabClose {
            tab_id: packet.before.tab_id.clone(),
        };
        let mut authority = NativeReadbackAuthority::from_command(
            packet.before.clone(),
            packet.action_id.clone(),
            packet.command_sha256.clone(),
            &command,
        );
        assert_eq!(
            authority.activation_target(&packet).as_deref(),
            Some("survivor")
        );
        assert!(!authority.supports_confirmation(&packet));
        let context = NativeObservationContext {
            task: &packet.before.task_id,
            profile: &packet.before.profile_id,
            tab: "survivor",
            window: Some(&packet.before.window_id),
            revision: packet.before.objective_revision,
            generation: packet.before.generation + 1,
        };
        let mut after = packet.clone();
        after.state = NativeToolState::TabSelfClose {
            closing_tab_id: packet.before.tab_id.clone(),
            tab_ids: vec!["survivor".into()],
            active_tab_id: "survivor".into(),
        };
        assert!(!authority.admits(&after, &context));
        assert!(!authority.supports_confirmation(&after));
        assert_eq!(
            authority.bind_activated_tab(&packet).as_deref(),
            Some("survivor")
        );
        assert!(!authority.admits(&packet, &context));
        assert!(!authority.supports_confirmation(&packet));
        assert!(authority.admits(&after, &context));
        assert!(authority.supports_confirmation(&after));
        let mut refused = after.clone();
        refused.state = NativeToolState::TabSelfClose {
            closing_tab_id: packet.before.tab_id.clone(),
            tab_ids: vec![packet.before.tab_id.clone(), "survivor".into()],
            active_tab_id: "survivor".into(),
        };
        assert!(authority.admits(&refused, &context));
        assert!(!authority.supports_confirmation(&refused));
        after.state = NativeToolState::TabSelfClose {
            closing_tab_id: packet.before.tab_id.clone(),
            tab_ids: vec!["survivor".into(), "foreign".into()],
            active_tab_id: "foreign".into(),
        };
        assert!(!authority.supports_confirmation(&after));
        let other_close = NativeReadbackAuthority::from_command(
            packet.before.clone(),
            packet.action_id.clone(),
            packet.command_sha256.clone(),
            &BrowserToolCommand::TabClose {
                tab_id: "survivor".into(),
            },
        );
        assert!(other_close.activation_target(&packet).is_none());
    }

    fn fixture(index: usize) -> NativeToolObservation {
        let values: serde_json::Value = serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/native_tool_observation.v1.json"
        ))
        .unwrap();
        serde_json::from_value(values["valid"][index]["packet"].clone()).unwrap()
    }
    #[test]
    fn shared_native_vectors_have_closed_bounds_and_canonical_js_compatible_json() {
        let values: serde_json::Value = serde_json::from_str(include_str!(
            "../../../src/tests/fixtures/native_tool_observation.v1.json"
        ))
        .unwrap();
        for vector in values["valid"].as_array().unwrap() {
            let packet: NativeToolObservation =
                serde_json::from_value(vector["packet"].clone()).unwrap();
            packet.validate().unwrap();
            assert_eq!(
                packet.canonical_bytes().unwrap(),
                vector["canonical"].as_str().unwrap().as_bytes()
            );
            assert_eq!(
                serde_json::from_slice::<NativeToolObservation>(&packet.canonical_bytes().unwrap())
                    .unwrap(),
                packet
            );
        }
        let mut extra = serde_json::to_value(fixture(0)).unwrap();
        extra["query"] = serde_json::json!("private");
        assert!(serde_json::from_value::<NativeToolObservation>(extra).is_err());
        let mut packet = fixture(0);
        packet.state = NativeToolState::Zoom {
            factor: f64::INFINITY,
            default_factor: 1.0,
        };
        assert!(packet.validate().is_err());
        packet.state = NativeToolState::FindResult {
            request_id: 0,
            matches: 0,
            active_match_ordinal: 1,
            final_update: true,
        };
        assert!(packet.validate().is_err());
    }
    #[test]
    fn readback_admission_requires_the_actual_dispatch_identity_and_current_task() {
        let packet = fixture(0);
        let command = BrowserToolCommand::ZoomSet { factor: 1.0 };
        let authority = NativeReadbackAuthority::from_command(
            packet.before.clone(),
            packet.action_id.clone(),
            packet.command_sha256.clone(),
            &command,
        );
        let context = NativeObservationContext {
            task: "native-task",
            profile: "native-profile",
            tab: "native-tab",
            window: Some("native-window"),
            revision: 1,
            generation: 2,
        };
        assert!(authority.admits(&packet, &context));
        assert!(authority.supports_confirmation(&packet));
        assert!(!authority.admits(
            &packet,
            &NativeObservationContext {
                generation: 1,
                ..context
            }
        ));
        assert!(!authority.admits(
            &packet,
            &NativeObservationContext {
                task: "other-task",
                ..context
            }
        ));
        assert!(!authority.admits(
            &packet,
            &NativeObservationContext {
                window: Some("foreign-window"),
                ..context
            }
        ));
        let mut stale = packet.clone();
        stale.command_sha256 = "c".repeat(64);
        assert!(!authority.admits(&stale, &context));
        assert!(!authority.supports_confirmation(&stale));
        stale = packet;
        stale.state = NativeToolState::Zoom {
            factor: 1.25,
            default_factor: 1.0,
        };
        assert!(!authority.supports_confirmation(&stale));
    }
    #[test]
    fn partial_find_and_unavailable_receipts_cannot_substitute_for_native_effect_readback() {
        let mut packet = fixture(3);
        let command = BrowserToolCommand::Find {
            text: "Public".into(),
            match_case: false,
        };
        let authority = NativeReadbackAuthority::from_command(
            packet.before.clone(),
            packet.action_id.clone(),
            packet.command_sha256.clone(),
            &command,
        );
        assert!(authority.supports_confirmation(&packet));
        packet.state = fixture(4).state;
        assert!(!authority.supports_confirmation(&packet));
        packet.state = fixture(5).state;
        assert!(!authority.supports_confirmation(&packet));
        packet.state = NativeToolState::FindResult {
            request_id: 0,
            matches: 0,
            active_match_ordinal: 0,
            final_update: true,
        };
        assert!(authority.supports_confirmation(&packet));
    }
    #[test]
    fn operation_ids_and_generations_are_not_new_material_state() {
        let mut next = fixture(3);
        let original = next.material_state();
        next.action_id = "next-action".into();
        next.before.generation = 2;
        if let NativeToolState::FindResult { request_id, .. } = &mut next.state {
            *request_id = 10;
        }
        assert_eq!(next.material_state(), original);
        if let NativeToolState::FindResult { matches, .. } = &mut next.state {
            *matches = 3;
        }
        assert_ne!(next.material_state(), original);
    }
    #[test]
    fn closing_another_tab_requires_current_inventory_and_preserves_the_task_anchor() {
        let mut packet = fixture(6);
        let authority = NativeReadbackAuthority::from_command(
            packet.before.clone(),
            packet.action_id.clone(),
            packet.command_sha256.clone(),
            &BrowserToolCommand::TabClose {
                tab_id: "other-tab".into(),
            },
        );
        assert!(authority.supports_confirmation(&packet));
        packet.state = NativeToolState::Tabs {
            tab_ids: vec!["native-tab".into(), "other-tab".into()],
            active_tab_id: Some("native-tab".into()),
        };
        assert!(!authority.supports_confirmation(&packet));
        packet.state = NativeToolState::Tabs {
            tab_ids: vec!["native-tab".into(), "new-active".into()],
            active_tab_id: Some("new-active".into()),
        };
        assert!(!authority.supports_confirmation(&packet));
        let self_close = NativeReadbackAuthority::from_command(
            packet.before.clone(),
            packet.action_id.clone(),
            packet.command_sha256.clone(),
            &BrowserToolCommand::TabClose {
                tab_id: "native-tab".into(),
            },
        );
        packet.state = NativeToolState::Tabs {
            tab_ids: vec!["new-active".into()],
            active_tab_id: Some("new-active".into()),
        };
        assert!(!self_close.supports_confirmation(&packet));
        packet.state = NativeToolState::Tabs {
            tab_ids: vec!["native-tab".into(), "native-tab".into()],
            active_tab_id: Some("native-tab".into()),
        };
        assert!(packet.validate().is_err());
    }

    #[test]
    fn complete_inventory_is_preserved_while_model_context_is_bounded() {
        let mut packet = fixture(6);
        let mut tab_ids = vec![packet.before.tab_id.clone()];
        tab_ids.extend((0..127).map(|index| format!("{index:03}{}", "x".repeat(125))));
        let target = tab_ids.last().unwrap().clone();
        packet.state = NativeToolState::Tabs {
            tab_ids,
            active_tab_id: Some(packet.before.tab_id.clone()),
        };
        let original = packet.canonical_bytes().unwrap();
        assert!(original.len() > 16_000);
        let summary = packet.reasoning_state(Some(&target));
        assert_eq!(summary["tab_count"], 128);
        assert_eq!(summary["expected_tab_present"], true);
        assert!(serde_json::to_vec(&summary).unwrap().len() < 512);
        assert_eq!(packet.canonical_bytes().unwrap(), original);
    }
}
