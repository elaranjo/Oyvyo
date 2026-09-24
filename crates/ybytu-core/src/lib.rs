#![deny(clippy::all)]

use napi_derive::napi;
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug)]
#[napi(object)]
pub struct NativeAXNode {
    pub node_id: String,
    pub role: String,
    pub name: Option<String>,
    pub is_actionable: bool,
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

#[napi]
pub fn calculate_semantic_relevance(text: String, query: String) -> f64 {
    let text_lower = text.to_lowercase();
    let query_lower = query.to_lowercase();
    if text_lower == query_lower {
        return 1.0;
    }
    if text_lower.contains(&query_lower) {
        return 0.8;
    }
    0.0
}
