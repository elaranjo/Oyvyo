use serde::{Deserialize, Serialize};
use std::collections::HashSet;
fn required_nullable<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct EvidenceRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StructureFragment {
    pub reference: String,
    #[serde(deserialize_with = "required_nullable")]
    pub region_reference: Option<String>,
    pub kind: String,
    pub text: String,
    #[serde(deserialize_with = "required_nullable")]
    pub rect: Option<EvidenceRect>,
    pub states: Vec<String>,
    pub sources: Vec<String>,
    pub confidence: f64,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct StructureReadReceipt {
    pub source_reference: String,
    #[serde(deserialize_with = "required_nullable")]
    pub result_reference: Option<String>,
    pub start_utf16: u32,
    pub read_utf16: u32,
    #[serde(deserialize_with = "required_nullable")]
    pub total_utf16: Option<u32>,
    pub status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_partial: Option<bool>,
    #[serde(deserialize_with = "required_nullable")]
    pub reason: Option<String>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PageStructureEvidence {
    pub schema_version: u8,
    pub capture_epoch: u64,
    pub document_sha256: String,
    pub read_only: bool,
    pub status: String,
    pub limitations: Vec<String>,
    pub regions: Vec<StructureFragment>,
    pub blocks: Vec<StructureFragment>,
    pub controls: Vec<StructureFragment>,
    pub accessibility: Vec<StructureFragment>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub read: Option<StructureReadReceipt>,
}
impl PageStructureEvidence {
    pub fn validate(&self, document_sha: &str) -> Result<(), &'static str> {
        let invalid = "invalid read-only page structure evidence";
        let known = |items: &[String], values: &[&str], max: usize| {
            items.len() <= max
                && items.iter().collect::<HashSet<_>>().len() == items.len()
                && items.iter().all(|item| values.contains(&item.as_str()))
        };
        if self.schema_version != 1
            || self.capture_epoch > 9_007_199_254_740_991
            || self.document_sha256 != document_sha
            || document_sha.len() != 64
            || !document_sha
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
            || !self.read_only
            || !matches!(self.status.as_str(), "available" | "unavailable")
            || !known(
                &self.limitations,
                &[
                    "capture_unavailable",
                    "context_changed",
                    "ax_unavailable",
                    "partial_document",
                    "entries_limit",
                    "text_limit",
                    "protected_data_redacted",
                ],
                7,
            )
            || serde_json::to_vec(self).map_or(true, |bytes| bytes.len() > 8192)
        {
            return Err(invalid);
        }
        let mut refs = HashSet::new();
        for (group, prefix, max) in [
            (&self.regions, b'r', 8),
            (&self.blocks, b'b', 12),
            (&self.controls, b'c', 12),
            (&self.accessibility, b'a', 16),
        ] {
            if group.len() > max {
                return Err(invalid);
            }
            for item in group {
                let reference = item.reference.as_bytes();
                let valid_ref = reference.len() >= 40
                    && reference.len() <= 96
                    && reference[0] == prefix
                    && reference[1] == b'-'
                    && reference[38] == b'-'
                    && reference[2..38].iter().enumerate().all(|(index, value)| {
                        if [8, 13, 18, 23].contains(&index) {
                            *value == b'-'
                        } else {
                            value.is_ascii_hexdigit() && !value.is_ascii_uppercase()
                        }
                    })
                    && reference[39..].iter().all(u8::is_ascii_digit);
                if !valid_ref
                    || !refs.insert(&item.reference)
                    || item.kind.len() > 48
                    || item.text.len() > 600
                    || !item.confidence.is_finite()
                    || !(0.0..=1.0).contains(&item.confidence)
                    || item.rect.as_ref().is_some_and(|rect| {
                        [rect.x, rect.y, rect.width, rect.height]
                            .iter()
                            .any(|v| !v.is_finite() || v.abs() > 1e7)
                            || rect.width < 0.0
                            || rect.height < 0.0
                    })
                    || !known(
                        &item.states,
                        &[
                            "editable",
                            "disabled",
                            "focused",
                            "expanded",
                            "collapsed",
                            "selected",
                            "checked",
                            "unchecked",
                            "visible",
                            "mixed",
                        ],
                        10,
                    )
                    || !known(
                        &item.sources,
                        &[
                            "html",
                            "aria",
                            "attribute",
                            "layout",
                            "style",
                            "behavior",
                            "text",
                            "visual",
                            "accessibility",
                        ],
                        4,
                    )
                    || item.region_reference.as_ref().is_some_and(|parent| {
                        !self
                            .regions
                            .iter()
                            .any(|region| &region.reference == parent)
                    })
                {
                    return Err(invalid);
                }
            }
        }
        if let Some(read) = &self.read {
            oyvyo_core::types::StructureReadRequest {
                reference: read.source_reference.clone(),
                start_utf16: read.start_utf16,
                max_utf16: 1,
            }
            .validate()?;
            let selected = self
                .regions
                .iter()
                .chain(&self.blocks)
                .chain(&self.controls)
                .chain(&self.accessibility)
                .find(|item| Some(&item.reference) == read.result_reference.as_ref());
            let available = read.status == "available"
                && read.reason.is_none()
                && (read.source_partial != Some(true)
                    || self.limitations.iter().any(|limit| limit == "text_limit"))
                && selected.is_some_and(|item| {
                    read.read_utf16 as usize == item.text.encode_utf16().count()
                        && read.read_utf16 <= 4096
                        && read.total_utf16.is_some_and(|total| {
                            total <= 2_000_000
                                && read.start_utf16.saturating_add(read.read_utf16) <= total
                        })
                });
            let unavailable = read.status == "unavailable"
                && read.source_partial.is_none()
                && read.result_reference.is_none()
                && read.total_utf16.is_none()
                && read.read_utf16 == 0
                && matches!(
                    read.reason.as_deref(),
                    Some(
                        "reference_unavailable"
                            | "context_changed"
                            | "fragment_changed"
                            | "range_unavailable"
                    )
                );
            if !available && !unavailable {
                return Err(invalid);
            }
        }
        if self.status == "unavailable" && (self.limitations.is_empty() || !refs.is_empty()) {
            return Err(invalid);
        }
        Ok(())
    }
    /// Only a read receipt already admitted on this observation can support a
    /// quote outside page_text. Labels, references and adjacent fragments cannot.
    pub fn requested_read_text(&self) -> Option<&str> {
        let receipt = self.read.as_ref()?;
        if self.status != "available" || receipt.status != "available" {
            return None;
        }
        let reference = receipt.result_reference.as_deref()?;
        self.regions
            .iter()
            .chain(&self.blocks)
            .chain(&self.controls)
            .chain(&self.accessibility)
            .find(|item| item.reference == reference)
            .map(|item| item.text.as_str())
    }

    /// Model context only. References stay read-only and all fields remain data.
    pub fn compact(&self, query: &str) -> String {
        let terms = query
            .split(|c: char| !c.is_alphanumeric())
            .filter(|v| v.len() >= 3)
            .take(100)
            .map(str::to_lowercase)
            .collect::<HashSet<_>>();
        let mut items = [
            (&self.regions, "regions"),
            (&self.blocks, "blocks"),
            (&self.controls, "controls"),
            (&self.accessibility, "accessibility"),
        ]
        .into_iter()
        .flat_map(|(group, source)| group.iter().map(move |item| (source, item)))
        .enumerate()
        .map(|(index, (source, item))| {
            (
                terms
                    .iter()
                    .filter(|term| item.text.to_lowercase().contains(term.as_str()))
                    .count(),
                index,
                source,
                item,
            )
        })
        .collect::<Vec<_>>();
        items.sort_by(|a, b| b.0.cmp(&a.0).then_with(|| a.1.cmp(&b.1)));
        serde_json::json!({"read_only":true,"status":self.status,"limitations":self.limitations,"partial":true,
            "read":self.read,"items":items.iter().take(8).map(|(_,_,source,item)| serde_json::json!({"source":source,"evidence":item})).collect::<Vec<_>>()}).to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn evidence() -> PageStructureEvidence {
        let fragment = StructureFragment {
            reference: "r-00000000-0000-4000-8000-000000000001-0".into(),
            region_reference: None,
            kind: "main".into(),
            text: "Cobalto threshold: 37.".into(),
            rect: Some(EvidenceRect {
                x: 0.0,
                y: 0.0,
                width: 800.0,
                height: 120.0,
            }),
            states: vec![],
            sources: vec!["html".into()],
            confidence: 0.9,
        };
        PageStructureEvidence {
            read: None,
            schema_version: 1,
            capture_epoch: 4,
            document_sha256: "a".repeat(64),
            read_only: true,
            status: "available".into(),
            limitations: vec!["partial_document".into()],
            regions: vec![fragment],
            blocks: vec![],
            controls: vec![],
            accessibility: vec![],
        }
    }
    #[test]
    fn expanded_source_coverage_is_typed_and_partiality_is_explicit() {
        let value = evidence();
        let mut json = serde_json::to_value(&value).unwrap();
        json["read"] = serde_json::json!({"source_reference":value.regions[0].reference,"result_reference":value.regions[0].reference,
            "start_utf16":0,"read_utf16":value.regions[0].text.encode_utf16().count(),"total_utf16":100,"status":"available","source_partial":true,"reason":null});
        let missing: PageStructureEvidence = serde_json::from_value(json.clone()).unwrap();
        assert!(missing.validate(&"a".repeat(64)).is_err());
        json["limitations"] = serde_json::json!(["partial_document", "text_limit"]);
        assert!(
            serde_json::from_value::<PageStructureEvidence>(json.clone())
                .unwrap()
                .validate(&"a".repeat(64))
                .is_ok()
        );
        json["read"]["source_partial"] = "false".into();
        assert!(serde_json::from_value::<PageStructureEvidence>(json).is_err());
    }

    #[test]
    fn semantic_evidence_is_bounded_correlated_and_never_execution_authority() {
        let valid = evidence();
        assert!(valid.validate(&"a".repeat(64)).is_ok());
        assert!(valid.compact("Cobalto").contains("Cobalto threshold"));
        for case in 0..10 {
            let mut invalid = valid.clone();
            match case {
                0 => invalid.read_only = false,
                1 => invalid.document_sha256 = "b".repeat(64),
                2 => invalid.regions[0].rect.as_mut().unwrap().width = -1.0,
                3 => invalid.regions[0].confidence = 1.1,
                4 => invalid.regions[0].states.push("approved".into()),
                5 => invalid.regions.push(invalid.regions[0].clone()),
                6 => invalid.regions[0].region_reference = Some("foreign-region".into()),
                7 => invalid.status = "unavailable".into(),
                8 => invalid.capture_epoch = u64::MAX,
                _ => invalid.regions[0].text = "x".repeat(601),
            }
            assert!(invalid.validate(&"a".repeat(64)).is_err(), "case {case}");
        }
    }
    #[test]
    fn structure_round_trip_rejects_unknown_targets_and_missing_nullable_fields() {
        let valid = serde_json::to_value(evidence()).unwrap();
        assert!(
            serde_json::from_value::<PageStructureEvidence>(valid.clone())
                .unwrap()
                .validate(&"a".repeat(64))
                .is_ok()
        );
        let mut unknown = valid.clone();
        unknown["regions"][0]["target_id"] = serde_json::json!(73);
        assert!(serde_json::from_value::<PageStructureEvidence>(unknown).is_err());
        for field in ["rect", "region_reference"] {
            let mut missing = valid.clone();
            missing["regions"][0].as_object_mut().unwrap().remove(field);
            assert!(serde_json::from_value::<PageStructureEvidence>(missing).is_err());
        }
    }
}
