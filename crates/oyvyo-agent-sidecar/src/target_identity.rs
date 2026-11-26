//! Private host-minted correlation, never an execution reference or permission.
use crate::observation_window::ObservationWindowEvidence;
use oyvyo_core::types::DOMNodePayload;
use std::collections::HashSet;
const PREFIX: &str = "agent-element-v1";
pub fn parse(value: &str) -> Result<Option<(&str, &str)>, &'static str> {
    if !value
        .get(..PREFIX.len())
        .is_some_and(|prefix| prefix.eq_ignore_ascii_case(PREFIX))
    {
        return Ok(None);
    }
    let mut parts = value.split(':');
    let hex = |part: &str| {
        part.len() == 32
            && part
                .bytes()
                .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase())
    };
    match (parts.next(), parts.next(), parts.next(), parts.next()) {
        (Some(PREFIX), Some(document), Some(element), None) if hex(document) && hex(element) => {
            Ok(Some((document, element)))
        }
        _ => Err("invalid scoped target identity"),
    }
}
pub fn validate_nodes(
    nodes: &[DOMNodePayload],
    window: Option<&ObservationWindowEvidence>,
) -> Result<(), &'static str> {
    let mut seen = HashSet::new();
    for node in nodes {
        if let Some((document, _)) = parse(&node.node_id)? {
            if window.is_none_or(|window| window.document_id != document)
                || !seen.insert(&node.node_id)
            {
                return Err("scoped target identity is duplicate or belongs to another document");
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn node(id: String) -> DOMNodePayload {
        DOMNodePayload {
            target_id: 7,
            node_id: id,
            role: "button".into(),
            name: Some("Inspect".into()),
            description: None,
            value: None,
            is_actionable: true,
            interaction_context: None,
            bounding_box: None,
        }
    }
    #[test]
    fn scoped_identity_requires_current_document_and_uniqueness_but_legacy_remains_compatible() {
        let id = format!("agent-element-v1:{}:{}", "a".repeat(32), "b".repeat(32));
        let window = ObservationWindowEvidence {
            schema_version: 1,
            document_id: "a".repeat(32),
            document_graph_sha256: "c".repeat(64),
            capture_epoch: 1,
            status: "consistent".into(),
            reason: None,
            attempts: 1,
            target_count: 1,
        };
        assert!(validate_nodes(&[node(id.clone())], Some(&window)).is_ok());
        assert!(validate_nodes(&[node(id.clone())], None).is_err());
        assert!(validate_nodes(&[node(id.clone()), node(id.clone())], Some(&window)).is_err());
        let foreign = ObservationWindowEvidence {
            document_id: "d".repeat(32),
            ..window
        };
        assert!(validate_nodes(&[node(id)], Some(&foreign)).is_err());
        assert!(validate_nodes(&[node("legacy-node".into())], None).is_ok());
    }
    #[test]
    fn reserved_malformed_namespace_cannot_downgrade_to_legacy() {
        for id in [
            "agent-element-v1-forged".into(),
            format!("AGENT-ELEMENT-V1:{}:{}", "a".repeat(32), "b".repeat(32)),
            format!("agent-element-v1:{}:{}", "A".repeat(32), "b".repeat(32)),
            format!(
                "agent-element-v1:{}:{}:authority",
                "a".repeat(32),
                "b".repeat(32)
            ),
        ] {
            assert!(parse(&id).is_err());
        }
    }
}
