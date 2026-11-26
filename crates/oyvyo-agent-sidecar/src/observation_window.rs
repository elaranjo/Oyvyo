use serde::{Deserialize, Serialize};
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ObservationWindowEvidence {
    pub schema_version: u8,
    pub document_id: String,
    pub document_graph_sha256: String,
    pub capture_epoch: u64,
    pub status: String,
    #[serde(deserialize_with = "required_reason")]
    pub reason: Option<String>,
    pub attempts: u8,
    pub target_count: usize,
}
impl ObservationWindowEvidence {
    pub fn validate(&self, targets: Option<usize>) -> Result<(), &'static str> {
        if self.schema_version != 1
            || self.document_graph_sha256.len() != 64
            || !self
                .document_graph_sha256
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
            || self.document_id.len() != 32
            || !self
                .document_id
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
            || self.capture_epoch > 9_007_199_254_740_991
            || !(1..=3).contains(&self.attempts)
            || self.target_count > 120
            || targets.is_some_and(|count| count != self.target_count)
            || match self.status.as_str() {
                "consistent" => self.reason.is_some(),
                "targets_unavailable" => {
                    self.target_count != 0
                        || self.attempts != 3
                        || !matches!(
                            self.reason.as_deref(),
                            Some("context_changed" | "capture_failed" | "deadline")
                        )
                }
                _ => true,
            }
        {
            return Err("invalid observation acquisition window");
        }
        Ok(())
    }
}

fn required_reason<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> Result<Option<String>, D::Error> {
    Option::<String>::deserialize(deserializer)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn window() -> ObservationWindowEvidence {
        ObservationWindowEvidence {
            schema_version: 1,
            document_id: "a".repeat(32),
            document_graph_sha256: "b".repeat(64),
            capture_epoch: 2,
            status: "consistent".into(),
            reason: None,
            attempts: 1,
            target_count: 2,
        }
    }
    #[test]
    fn only_a_consistent_correlated_window_can_contain_executable_targets() {
        let valid = window();
        assert!(valid.validate(Some(2)).is_ok());
        assert!(valid.validate(Some(1)).is_err());
        for case in 0..6 {
            let mut invalid = valid.clone();
            match case {
                0 => invalid.status = "targets_unavailable".into(),
                1 => invalid.reason = Some("context_changed".into()),
                2 => invalid.document_id = "foreign".into(),
                3 => invalid.attempts = 4,
                4 => invalid.capture_epoch = u64::MAX,
                _ => invalid.target_count = 121,
            }
            assert!(invalid.validate(Some(2)).is_err());
        }
        let unavailable = ObservationWindowEvidence {
            status: "targets_unavailable".into(),
            reason: Some("context_changed".into()),
            attempts: 3,
            target_count: 0,
            ..valid
        };
        assert!(unavailable.validate(Some(0)).is_ok());
        assert!(unavailable.validate(Some(1)).is_err());
    }
    #[test]
    fn acquisition_round_trip_rejects_unknown_authority_and_missing_reason() {
        let value = serde_json::to_value(window()).unwrap();
        assert!(
            serde_json::from_value::<ObservationWindowEvidence>(value.clone())
                .unwrap()
                .validate(Some(2))
                .is_ok()
        );
        let mut unknown = value.clone();
        unknown["permission"] = serde_json::json!("allow");
        assert!(serde_json::from_value::<ObservationWindowEvidence>(unknown).is_err());
        let mut missing = value;
        missing.as_object_mut().unwrap().remove("reason");
        assert!(serde_json::from_value::<ObservationWindowEvidence>(missing).is_err());
    }
}
