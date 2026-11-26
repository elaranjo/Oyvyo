use crate::types::DOMNodePayload;

pub struct DOMParserEngine;

impl DOMParserEngine {
    /// Normaliza e filtra nós DOM invisíveis ou sem utilidade de interatividade
    pub fn filter_and_index_nodes(mut raw_nodes: Vec<DOMNodePayload>) -> Vec<DOMNodePayload> {
        let mut target_counter: u32 = 1;
        let mut processed = Vec::new();

        for mut node in raw_nodes.drain(..) {
            // Rejeita nós com bounding box de tamanho zero ou invisíveis
            if let Some(ref bbox) = node.bounding_box {
                if bbox.width <= 0.0 || bbox.height <= 0.0 {
                    continue;
                }
            } else {
                continue;
            }

            // Atribui ID numérico sequencial simples para o modelo local
            if node.target_id == 0 {
                node.target_id = target_counter;
            }
            target_counter += 1;
            processed.push(node);
        }

        processed
    }

    /// Calcula a relevância semântica e ranqueia os nós em relação à intenção do usuário
    pub fn rank_nodes(nodes: &[DOMNodePayload], query: &str) -> Vec<(u32, f64, String)> {
        let q_lower = query.trim().to_lowercase();
        let q_words: Vec<&str> = q_lower.split_whitespace().collect();

        let mut scored: Vec<(u32, f64, String)> = nodes
            .iter()
            .map(|node| {
                let mut score = 0.0;
                let mut reason = String::from("none");

                if let Some(ref name) = node.name {
                    let name_lower = name.to_lowercase();
                    if name_lower == q_lower {
                        score = 1.0;
                        reason = format!("exact_name: {}", name);
                    } else if name_lower.contains(&q_lower) {
                        score = 0.85;
                        reason = format!("contains_name: {}", name);
                    } else {
                        let word_matches =
                            q_words.iter().filter(|&&w| name_lower.contains(w)).count();
                        if word_matches > 0 && !q_words.is_empty() {
                            let match_ratio = (word_matches as f64) / (q_words.len() as f64);
                            if match_ratio > score {
                                score = 0.6 * match_ratio;
                                reason = format!("token_match: {}", name);
                            }
                        }
                    }
                }

                if node.is_actionable && score > 0.0 {
                    score += 0.1;
                }

                (node.target_id, (score * 100.0).round() / 100.0, reason)
            })
            .filter(|(_, s, _)| *s > 0.1)
            .collect();

        scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
        scored
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::types::BoundingBox;

    #[test]
    fn test_filter_and_index_nodes() {
        let nodes = vec![
            DOMNodePayload {
                target_id: 0,
                node_id: "1".into(),
                role: "button".into(),
                name: Some("Submit".into()),
                description: None,
                value: None,
                is_actionable: true,
                interaction_context: None,
                bounding_box: Some(BoundingBox::new(10.0, 10.0, 100.0, 30.0)),
            },
            DOMNodePayload {
                target_id: 0,
                node_id: "2".into(),
                role: "div".into(),
                name: None,
                description: None,
                value: None,
                is_actionable: false,
                interaction_context: None,
                bounding_box: Some(BoundingBox::new(0.0, 0.0, 0.0, 0.0)), // Invisible
            },
        ];

        let filtered = DOMParserEngine::filter_and_index_nodes(nodes);
        assert_eq!(filtered.len(), 1);
        assert_eq!(filtered[0].target_id, 1);
        assert_eq!(filtered[0].bounding_box.as_ref().unwrap().center_x, 60.0);
    }

    #[test]
    fn test_rank_nodes() {
        let nodes = vec![
            DOMNodePayload {
                target_id: 1,
                node_id: "1".into(),
                role: "button".into(),
                name: Some("Buy Now".into()),
                description: None,
                value: None,
                is_actionable: true,
                interaction_context: None,
                bounding_box: Some(BoundingBox::new(10.0, 10.0, 100.0, 30.0)),
            },
            DOMNodePayload {
                target_id: 2,
                node_id: "2".into(),
                role: "link".into(),
                name: Some("Cancel".into()),
                description: None,
                value: None,
                is_actionable: true,
                interaction_context: None,
                bounding_box: Some(BoundingBox::new(10.0, 50.0, 100.0, 30.0)),
            },
        ];

        let ranked = DOMParserEngine::rank_nodes(&nodes, "Buy Now");
        assert_eq!(ranked.len(), 1);
        assert_eq!(ranked[0].0, 1);
        assert!(ranked[0].1 >= 0.9);
    }
}
