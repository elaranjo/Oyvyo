use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NativeZoomBaseline {
    pub factor: f64,
    pub default_factor: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct NativeTabsBaseline {
    pub tab_ids: Vec<String>,
    pub active_tab_id: String,
}
fn present_tabs<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<NativeTabsBaseline>, D::Error> {
    let value = serde_json::Value::deserialize(d)?;
    if !value.is_object() {
        return Err(serde::de::Error::custom("invalid tabs baseline"));
    }
    serde_json::from_value(value)
        .map(Some)
        .map_err(serde::de::Error::custom)
}
fn present_zoom<'de, D: serde::Deserializer<'de>>(
    d: D,
) -> Result<Option<NativeZoomBaseline>, D::Error> {
    let value = serde_json::Value::deserialize(d)?;
    if !value.is_object() {
        return Err(serde::de::Error::custom("invalid zoom baseline"));
    }
    serde_json::from_value(value)
        .map(Some)
        .map_err(serde::de::Error::custom)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Viewport {
    pub offset_y: u32,
    pub height: u32,
    pub document_height: u32,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PageContentEvidence {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub viewport: Option<Viewport>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present_tabs"
    )]
    pub native_tabs_baseline: Option<NativeTabsBaseline>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "present_zoom"
    )]
    pub native_zoom_baseline: Option<NativeZoomBaseline>,
    #[serde(
        default,
        skip_serializing_if = "Option::is_none",
        deserialize_with = "crate::control_facts::present_facts"
    )]
    pub control_facts: Option<crate::control_facts::ControlFacts>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub window: Option<crate::observation_window::ObservationWindowEvidence>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub structure: Option<crate::page_structure::PageStructureEvidence>,
    pub schema_version: u8,
    pub source_utf16_units: u32,
    pub observed_utf16_units: u32,
    pub selected_utf16_units: u32,
    pub selection: String,
    pub document_sha256: String,
    pub query_sha256: String,
    pub limitations: Vec<String>,
    pub omitted_fields: u32,
}
impl PageContentEvidence {
    pub fn validate(&self, page_text: &str) -> Result<(), &'static str> {
        let hex = |value: &str| value.len() == 64 && value.bytes().all(|b| b.is_ascii_hexdigit());
        let unique = self
            .limitations
            .iter()
            .collect::<std::collections::HashSet<_>>();
        let has = |name: &str| self.limitations.iter().any(|value| value == name);
        if self.schema_version != 1
            || self.source_utf16_units < self.observed_utf16_units
            || self.observed_utf16_units > 2_000_000
            || self.observed_utf16_units < self.selected_utf16_units
            || page_text.encode_utf16().count() != self.selected_utf16_units as usize
            || !matches!(
                self.selection.as_str(),
                "prefix" | "task_relevance" | "requested_evidence"
            )
            || !hex(&self.document_sha256)
            || !hex(&self.query_sha256)
            || unique.len() != self.limitations.len()
            || self.limitations.len() > 6
            || self.limitations.iter().any(|name| {
                !matches!(
                    name.as_str(),
                    "text_limit"
                        | "selection_limit"
                        | "inaccessible_frames"
                        | "possible_virtualization"
                        | "shadow_text_unrepresented"
                        | "fields_limit"
                )
            })
            || has("text_limit") != (self.source_utf16_units > self.observed_utf16_units)
            || has("selection_limit") != (self.selected_utf16_units < self.observed_utf16_units)
            || has("fields_limit") != (self.omitted_fields > 0)
        {
            return Err("invalid rendered content selection provenance");
        }
        if let Some(window) = &self.window {
            window.validate(None)?;
        }
        if let Some(viewport) = &self.viewport {
            if viewport.height == 0
                || viewport.offset_y > viewport.document_height
                || self
                    .window
                    .as_ref()
                    .is_none_or(|window| window.status != "consistent")
            {
                return Err("invalid observed viewport");
            }
        }
        if let Some(zoom) = &self.native_zoom_baseline {
            if self
                .window
                .as_ref()
                .is_none_or(|window| window.status != "consistent")
                || ![zoom.factor, zoom.default_factor]
                    .iter()
                    .all(|n| n.is_finite() && (0.25..=5.0).contains(n))
            {
                return Err("invalid scoped native zoom baseline");
            }
        }
        if let Some(tabs) = &self.native_tabs_baseline {
            if self
                .window
                .as_ref()
                .is_none_or(|window| window.status != "consistent")
                || tabs.tab_ids.len() > 128
                || !tabs.tab_ids.contains(&tabs.active_tab_id)
                || tabs.tab_ids.iter().enumerate().any(|(i, id)| {
                    id.trim().is_empty()
                        || id.len() > 128
                        || id.chars().any(char::is_control)
                        || tabs.tab_ids[..i].contains(id)
                })
            {
                return Err("invalid scoped native tabs baseline");
            }
        }
        if let Some(facts) = &self.control_facts {
            facts.validate(self.window.as_ref())?;
        }
        if let Some(structure) = &self.structure {
            structure.validate(&self.document_sha256)?;
            if structure.status == "available"
                && self
                    .window
                    .as_ref()
                    .is_some_and(|window| window.capture_epoch != structure.capture_epoch)
            {
                return Err("structure is outside the observation acquisition window");
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn valid() -> PageContentEvidence {
        PageContentEvidence {
            viewport: None,
            native_tabs_baseline: None,
            native_zoom_baseline: None,
            control_facts: None,
            window: None,
            structure: None,
            schema_version: 1,
            source_utf16_units: 1000,
            observed_utf16_units: 800,
            selected_utf16_units: 7,
            selection: "requested_evidence".into(),
            document_sha256: "a".repeat(64),
            query_sha256: "b".repeat(64),
            limitations: vec![
                "text_limit".into(),
                "selection_limit".into(),
                "inaccessible_frames".into(),
            ],
            omitted_fields: 0,
        }
    }
    #[test]
    fn coverage_counts_use_utf16_and_never_imply_document_completeness() {
        let value = valid();
        assert!(value.validate("Ação 😀").is_ok());
        assert!(value.validate("Ação ❓").is_err());
        for case in 0..8 {
            let mut invalid = value.clone();
            match case {
                0 => invalid.source_utf16_units = 1,
                1 => invalid.selected_utf16_units = 6,
                2 => invalid.document_sha256 = "not-a-digest".into(),
                3 => invalid.query_sha256 = "c".repeat(63),
                4 => invalid.limitations.retain(|v| v != "selection_limit"),
                5 => invalid.limitations.push("execute_anything".into()),
                6 => invalid.omitted_fields = 1,
                _ => invalid.limitations.push("text_limit".into()),
            }
            assert!(invalid.validate("Ação 😀").is_err(), "case {case}");
        }
    }
    #[test]
    fn rendered_coverage_rejects_unknown_authority_fields() {
        let mut serialized = serde_json::to_value(valid()).unwrap();
        serialized["permission"] = serde_json::json!("allow");
        assert!(serde_json::from_value::<PageContentEvidence>(serialized).is_err());
    }
}
