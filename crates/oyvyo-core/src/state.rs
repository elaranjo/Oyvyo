use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum AgentState {
    Idle,
    Planning,
    Executing,
    WaitingApproval,
    Paused,
    Completed,
    Failed(String),
}

impl AgentState {
    pub fn as_str(&self) -> &str {
        match self {
            AgentState::Idle => "Idle",
            AgentState::Planning => "Planning",
            AgentState::Executing => "Executing",
            AgentState::WaitingApproval => "WaitingApproval",
            AgentState::Paused => "Paused",
            AgentState::Completed => "Completed",
            AgentState::Failed(_) => "Failed",
        }
    }
}

pub struct AgentStateMachine {
    task_id: String,
    current_state: AgentState,
    step_count: u32,
    max_steps: u32,
}

impl AgentStateMachine {
    pub fn new(task_id: impl Into<String>, max_steps: u32) -> Self {
        Self {
            task_id: task_id.into(),
            current_state: AgentState::Idle,
            step_count: 0,
            max_steps,
        }
    }

    pub fn current_state(&self) -> &AgentState {
        &self.current_state
    }

    pub fn step_count(&self) -> u32 {
        self.step_count
    }

    pub fn task_id(&self) -> &str {
        &self.task_id
    }

    pub fn transition(&mut self, next_state: AgentState) -> Result<(), String> {
        let is_valid = match (&self.current_state, &next_state) {
            (AgentState::Idle, AgentState::Planning) => true,
            (AgentState::Planning, AgentState::Executing) => true,
            (AgentState::Planning, AgentState::Completed) => true,
            (AgentState::Planning, AgentState::WaitingApproval) => true,
            (AgentState::Planning, AgentState::Failed(_)) => true,
            (AgentState::Executing, AgentState::Executing) => true,
            (AgentState::Executing, AgentState::Planning) => true,
            (AgentState::Executing, AgentState::WaitingApproval) => true,
            (AgentState::Executing, AgentState::Paused) => true,
            (AgentState::Executing, AgentState::Completed) => true,
            (AgentState::Executing, AgentState::Failed(_)) => true,
            (AgentState::WaitingApproval, AgentState::Executing) => true,
            (AgentState::WaitingApproval, AgentState::Planning) => true,
            (AgentState::WaitingApproval, AgentState::Failed(_)) => true,
            (AgentState::Paused, AgentState::Executing) => true,
            (AgentState::Paused, AgentState::Idle) => true,
            (AgentState::Completed, AgentState::Idle) => true,
            (AgentState::Failed(_), AgentState::Idle) => true,
            _ => false,
        };

        if is_valid {
            if next_state == AgentState::Executing && self.current_state == AgentState::Planning {
                self.step_count += 1;
                if self.step_count > self.max_steps {
                    self.current_state = AgentState::Failed("Max steps limit reached".into());
                    return Err("Max steps limit exceeded".into());
                }
            }
            self.current_state = next_state;
            Ok(())
        } else {
            Err(format!(
                "Invalid state transition from {:?} to {:?}",
                self.current_state, next_state
            ))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_valid_transitions() {
        let mut sm = AgentStateMachine::new("task_123", 10);
        assert_eq!(sm.current_state(), &AgentState::Idle);

        assert!(sm.transition(AgentState::Planning).is_ok());
        assert_eq!(sm.current_state(), &AgentState::Planning);

        assert!(sm.transition(AgentState::Executing).is_ok());
        assert_eq!(sm.step_count(), 1);

        assert!(sm.transition(AgentState::Completed).is_ok());
        assert_eq!(sm.current_state(), &AgentState::Completed);
    }

    #[test]
    fn test_invalid_transition() {
        let mut sm = AgentStateMachine::new("task_123", 10);
        assert!(sm.transition(AgentState::Executing).is_err());
    }
}
