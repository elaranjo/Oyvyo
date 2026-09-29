use crate::types::AgentActionCommand;
use std::collections::VecDeque;

#[derive(Debug, Clone)]
pub struct SafetyPolicy {
    pub allowed_domains: Vec<String>,
    pub block_sensitive_inputs: bool,
}

impl Default for SafetyPolicy {
    fn default() -> Self {
        Self {
            allowed_domains: vec![],
            block_sensitive_inputs: false,
        }
    }
}

pub struct ActionQueue {
    queue: VecDeque<AgentActionCommand>,
    policy: SafetyPolicy,
}

impl ActionQueue {
    pub fn new(policy: SafetyPolicy) -> Self {
        Self {
            queue: VecDeque::new(),
            policy,
        }
    }

    pub fn push(&mut self, action: AgentActionCommand) -> Result<(), String> {
        self.validate_action(&action)?;
        self.queue.push_back(action);
        Ok(())
    }

    pub fn push_priority(&mut self, action: AgentActionCommand) -> Result<(), String> {
        self.validate_action(&action)?;
        self.queue.push_front(action);
        Ok(())
    }

    pub fn pop(&mut self) -> Option<AgentActionCommand> {
        self.queue.pop_front()
    }

    pub fn len(&self) -> usize {
        self.queue.len()
    }

    pub fn is_empty(&self) -> bool {
        self.queue.is_empty()
    }

    pub fn clear(&mut self) {
        self.queue.clear();
    }

    fn validate_action(&self, action: &AgentActionCommand) -> Result<(), String> {
        let valid_types = [
            "click",
            "type",
            "scroll",
            "navigate",
            "visual_ground",
            "finish",
            "key",
            "select",
            "back",
            "wait",
        ];
        if !valid_types.contains(&action.action_type.as_str()) {
            return Err(format!("Unsupported action type: {}", action.action_type));
        }

        if action.target_id == Some(0) { return Err("Invalid target ID".into()); }
        if action.x.is_some() != action.y.is_some() || action.x.iter().chain(action.y.iter()).any(|v| !v.is_finite() || *v < 0.0) {
            return Err("Invalid coordinates".into());
        }
        if ["click", "type", "select"].contains(&action.action_type.as_str()) && action.target_id.is_none() && action.x.is_none() {
            return Err("Action requires a grounded target".into());
        }
        if ["type", "select", "key", "navigate", "visual_ground"].contains(&action.action_type.as_str()) && action.value.as_deref().unwrap_or("").is_empty() {
            return Err("Action requires a non-empty value".into());
        }
        if action.action_type == "navigate" && !action.value.as_deref().map(|v| v.starts_with("https://") || v.starts_with("http://")).unwrap_or(false) {
            return Err("Navigation requires an HTTP(S) URL".into());
        }
        if action.action_type == "scroll" && action.value.as_deref().unwrap_or("").parse::<f64>().map(|v| !v.is_finite() || v == 0.0 || v.abs() > 3000.0).unwrap_or(true) {
            return Err("Scroll requires a finite pixel amount within +/-3000".into());
        }
        if action.action_type == "navigate" {
            if let Some(ref url) = action.value {
                if !self.policy.allowed_domains.is_empty() {
                    let allowed = self
                        .policy
                        .allowed_domains
                        .iter()
                        .any(|domain| url.contains(domain));
                    if !allowed {
                        return Err(format!("Navigation to domain is blocked by safety policy: {}", url));
                    }
                }
            }
        }

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_action_queue_push_pop() {
        let mut q = ActionQueue::new(SafetyPolicy::default());
        let cmd1 = AgentActionCommand {
            action_id: "1".into(),
            action_type: "click".into(),
            target_id: Some(2),
            x: None,
            y: None,
            value: None,
            thought: Some("Clicking button".into()),
        };
        let cmd2 = AgentActionCommand {
            action_id: "2".into(),
            action_type: "type".into(),
            target_id: Some(3),
            x: None,
            y: None,
            value: Some("hello".into()),
            thought: None,
        };

        assert!(q.push(cmd1.clone()).is_ok());
        assert!(q.push_priority(cmd2.clone()).is_ok());

        assert_eq!(q.pop().unwrap().action_id, "2");
        assert_eq!(q.pop().unwrap().action_id, "1");
        assert!(q.is_empty());
    }

    #[test]
    fn test_invalid_action_type() {
        let mut q = ActionQueue::new(SafetyPolicy::default());
        let cmd = AgentActionCommand {
            action_id: "1".into(),
            action_type: "hack_system".into(),
            target_id: None,
            x: None,
            y: None,
            value: None,
            thought: None,
        };
        assert!(q.push(cmd).is_err());
    }
}
