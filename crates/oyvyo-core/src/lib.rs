#![deny(clippy::all)]

use napi_derive::napi;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Serialize, Deserialize, Debug, Clone)]
#[napi(object)]
pub struct NativeAXNode {
    pub node_id: String,
    pub role: String,
    pub name: Option<String>,
    pub description: Option<String>,
    pub value: Option<String>,
    pub is_actionable: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[napi(object)]
pub struct ScoredAXNode {
    pub node_id: String,
    pub score: f64,
    pub match_reason: String,
}

#[napi]
pub fn normalize_ax_node(role: String, name: Option<String>) -> bool {
    let actionable_roles = [
        "button",
        "link",
        "textbox",
        "searchbox",
        "checkbox",
        "combobox",
        "menuitem",
        "radio",
        "tab",
        "switch",
        "slider",
    ];
    let lower_role = role.to_lowercase();
    actionable_roles.contains(&lower_role.as_str())
        || (name.is_some() && lower_role != "generic" && lower_role != "none")
}

fn tokenize(text: &str) -> HashSet<String> {
    text.to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| w.len() >= 2)
        .map(|s| s.to_string())
        .collect()
}

fn calculate_token_similarity(text: &str, query: &str) -> f64 {
    let text_tokens = tokenize(text);
    let query_tokens = tokenize(query);

    if text_tokens.is_empty() || query_tokens.is_empty() {
        return 0.0;
    }

    let intersection_count = text_tokens.intersection(&query_tokens).count();
    let union_count = text_tokens.union(&query_tokens).count();

    if union_count == 0 {
        return 0.0;
    }

    let jaccard = (intersection_count as f64) / (union_count as f64);
    let query_coverage = (intersection_count as f64) / (query_tokens.len() as f64);

    // Weighted harmonic/geometric-like blend favoring queries that are fully contained
    0.7 * query_coverage + 0.3 * jaccard
}

#[napi]
pub fn calculate_semantic_relevance(text: String, query: String) -> f64 {
    let text_lower = text.trim().to_lowercase();
    let query_lower = query.trim().to_lowercase();

    if text_lower.is_empty() || query_lower.is_empty() {
        return 0.0;
    }

    if text_lower == query_lower {
        return 1.0;
    }

    if text_lower.contains(&query_lower) {
        return 0.8;
    }

    if query_lower.contains(&text_lower) {
        return 0.8;
    }

    calculate_token_similarity(&text_lower, &query_lower)
}

#[napi]
pub fn rank_ax_nodes_by_relevance(
    nodes: Vec<NativeAXNode>,
    query: String,
    limit: Option<u32>,
    min_score: Option<f64>,
) -> Vec<ScoredAXNode> {
    let threshold = min_score.unwrap_or(0.25);
    let max_results = limit.unwrap_or(10) as usize;

    let mut scored: Vec<ScoredAXNode> = nodes
        .into_iter()
        .filter_map(|node| {
            let mut highest_score = 0.0;
            let mut best_reason = String::from("none");

            // 1. Check Name
            if let Some(ref name) = node.name {
                let name_score = calculate_semantic_relevance(name.clone(), query.clone());
                if name_score > highest_score {
                    highest_score = name_score;
                    best_reason = format!("name_match: {}", name);
                }
            }

            // 2. Check Description / Placeholder / Label
            if let Some(ref desc) = node.description {
                let desc_score = calculate_semantic_relevance(desc.clone(), query.clone()) * 0.95;
                if desc_score > highest_score {
                    highest_score = desc_score;
                    best_reason = format!("description_match: {}", desc);
                }
            }

            // 3. Check Value
            if let Some(ref val) = node.value {
                let val_score = calculate_semantic_relevance(val.clone(), query.clone()) * 0.85;
                if val_score > highest_score {
                    highest_score = val_score;
                    best_reason = format!("value_match: {}", val);
                }
            }

            // 4. Check Role match
            let role_score = calculate_semantic_relevance(node.role.clone(), query.clone()) * 0.7;
            if role_score > highest_score {
                highest_score = role_score;
                best_reason = format!("role_match: {}", node.role);
            }

            // Actionable bonus
            if node.is_actionable && highest_score > 0.3 {
                highest_score = (highest_score + 0.05).min(1.0);
            }

            if highest_score >= threshold {
                Some(ScoredAXNode {
                    node_id: node.node_id,
                    score: (highest_score * 1000.0).round() / 1000.0,
                    match_reason: best_reason,
                })
            } else {
                None
            }
        })
        .collect();

    // Sort descending by score
    scored.sort_by(|a, b| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal));
    scored.truncate(max_results);
    scored
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_ax_node() {
        assert!(normalize_ax_node("button".to_string(), None));
        assert!(normalize_ax_node("link".to_string(), None));
        assert!(normalize_ax_node("searchbox".to_string(), None));
        assert!(normalize_ax_node("custom_widget".to_string(), Some("Search".to_string())));
        assert!(!normalize_ax_node("generic".to_string(), None));
    }

    #[test]
    fn test_semantic_relevance_exact_and_substring() {
        assert_eq!(calculate_semantic_relevance("Submit Order".to_string(), "Submit Order".to_string()), 1.0);
        assert_eq!(calculate_semantic_relevance("Click here to Submit Order now".to_string(), "Submit Order".to_string()), 0.8);
        assert!(calculate_semantic_relevance("Search products or brands".to_string(), "search".to_string()) >= 0.8);
    }

    #[test]
    fn test_rank_ax_nodes_by_relevance() {
        let nodes = vec![
            NativeAXNode {
                node_id: "node_1".to_string(),
                role: "button".to_string(),
                name: Some("Submit Order".to_string()),
                description: None,
                value: None,
                is_actionable: true,
            },
            NativeAXNode {
                node_id: "node_2".to_string(),
                role: "textbox".to_string(),
                name: Some("Search Query".to_string()),
                description: Some("Enter product name".to_string()),
                value: None,
                is_actionable: true,
            },
            NativeAXNode {
                node_id: "node_3".to_string(),
                role: "link".to_string(),
                name: Some("Privacy Policy".to_string()),
                description: None,
                value: None,
                is_actionable: true,
            },
        ];

        let ranked = rank_ax_nodes_by_relevance(nodes, "submit order button".to_string(), Some(5), Some(0.3));
        assert!(!ranked.is_empty());
        assert_eq!(ranked[0].node_id, "node_1");
        assert!(ranked[0].score >= 0.7);
    }
}
