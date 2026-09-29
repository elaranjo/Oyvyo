use napi_derive::napi;
use serde::{Deserialize, Serialize};

/// Coordenadas matemáticas exatas no layout da página
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[napi(object)]
pub struct BoundingBox {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub center_x: f64,
    pub center_y: f64,
}

impl BoundingBox {
    pub fn new(x: f64, y: f64, width: f64, height: f64) -> Self {
        Self {
            x,
            y,
            width,
            height,
            center_x: x + width / 2.0,
            center_y: y + height / 2.0,
        }
    }
}

/// Nó do DOM / AXTree normalizado com ID numérico e coordenadas
#[derive(Serialize, Deserialize, Debug, Clone)]
#[napi(object)]
pub struct DOMNodePayload {
    pub target_id: u32,
    pub node_id: String,
    pub role: String,
    pub name: Option<String>,
    pub description: Option<String>,
    pub value: Option<String>,
    pub is_actionable: bool,
    pub bounding_box: Option<BoundingBox>,
}

/// Ação atômica gerada pelo modelo local de raciocínio ou nuvem
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[napi(object)]
pub struct AgentActionCommand {
    pub action_id: String,
    pub action_type: String, // "click", "type", "scroll", "navigate", "visual_ground", "finish"
    pub target_id: Option<u32>,
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub value: Option<String>,
    pub thought: Option<String>,
}

/// Snapshot do estado do agente exposto para NAPI-rs
#[derive(Serialize, Deserialize, Debug, Clone)]
#[napi(object)]
pub struct AgentRuntimeState {
    pub task_id: String,
    pub status: String, // "Idle", "Planning", "Executing", "WaitingApproval", "Paused", "Completed", "Failed"
    pub step_count: u32,
    pub active_url: String,
    pub last_action: Option<AgentActionCommand>,
    pub error_message: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_bounding_box_center_calculation() {
        let bbox = BoundingBox::new(100.0, 200.0, 50.0, 20.0);
        assert_eq!(bbox.center_x, 125.0);
        assert_eq!(bbox.center_y, 210.0);
    }
}
