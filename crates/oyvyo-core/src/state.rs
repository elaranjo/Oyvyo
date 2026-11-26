use crate::types::SuspensionReason;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum AgentState {
    Idle,
    Planning,
    Executing,
    WaitingApproval,
    Paused,
    WaitingForHelp(String),
    Suspended(SuspensionReason),
    Completed,
    Failed(String),
    Cancelled(String),
}

impl AgentState {
    pub fn as_str(&self) -> &str {
        match self {
            AgentState::Idle => "Idle",
            AgentState::Planning => "Planning",
            AgentState::Executing => "Executing",
            AgentState::WaitingApproval => "WaitingApproval",
            AgentState::Paused => "Paused",
            AgentState::WaitingForHelp(_) => "WaitingForHelp",
            AgentState::Suspended(_) => "Suspended",
            AgentState::Completed => "Completed",
            AgentState::Failed(_) => "Failed",
            AgentState::Cancelled(_) => "Cancelled",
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
    /// Recovery never reconstructs Executing/WaitingApproval. The checkpoint is
    /// history, and the browser must reconcile a fresh scope before resuming.
    pub fn recover_suspended(
        task_id: impl Into<String>,
        used_steps: u32,
        max_steps: u32,
    ) -> Result<Self, String> {
        if max_steps == 0 || used_steps > max_steps {
            return Err("invalid recovered action budget".into());
        }
        Ok(Self {
            task_id: task_id.into(),
            current_state: AgentState::Suspended(SuspensionReason::ResourceUnavailable),
            step_count: used_steps,
            max_steps,
        })
    }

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

    pub fn suspend_for_operational_recovery(&mut self) -> Result<(), String> {
        if matches!(
            self.current_state,
            AgentState::Cancelled(_) | AgentState::Failed(_)
        ) {
            return Err("terminal task cannot enter operational recovery".into());
        }
        self.current_state = AgentState::Suspended(SuspensionReason::ResourceUnavailable);
        Ok(())
    }

    pub fn extend_max_steps(&mut self, additional_steps: u32) -> Result<(), String> {
        if additional_steps == 0 {
            return Err("additional step budget must be positive".into());
        }
        self.max_steps = self
            .max_steps
            .checked_add(additional_steps)
            .ok_or_else(|| "maximum step budget overflowed".to_string())?;
        Ok(())
    }

    pub fn transition(&mut self, next_state: AgentState) -> Result<(), String> {
        let is_valid = match (&self.current_state, &next_state) {
            (AgentState::Idle, AgentState::Planning) => true,
            (AgentState::Planning, AgentState::Executing) => true,
            (AgentState::Planning, AgentState::Completed) => true,
            (AgentState::Planning, AgentState::WaitingApproval) => true,
            (AgentState::Planning, AgentState::Paused) => true,
            (AgentState::Planning, AgentState::WaitingForHelp(_)) => true,
            (AgentState::Planning, AgentState::Suspended(_)) => true,
            (AgentState::Planning, AgentState::Failed(_)) => true,
            (AgentState::Executing, AgentState::Executing) => true,
            (AgentState::Executing, AgentState::Planning) => true,
            (AgentState::Executing, AgentState::WaitingApproval) => true,
            (AgentState::Executing, AgentState::Paused) => true,
            (AgentState::Executing, AgentState::WaitingForHelp(_)) => true,
            (AgentState::Executing, AgentState::Suspended(_)) => true,
            (AgentState::Executing, AgentState::Completed) => true,
            (AgentState::Executing, AgentState::Failed(_)) => true,
            (AgentState::WaitingApproval, AgentState::Executing) => true,
            (AgentState::WaitingApproval, AgentState::Planning) => true,
            (AgentState::WaitingApproval, AgentState::Failed(_)) => true,
            (AgentState::WaitingApproval, AgentState::Paused) => true,
            (AgentState::WaitingApproval, AgentState::Suspended(_)) => true,
            (AgentState::Paused, AgentState::Executing) => true,
            (AgentState::Paused, AgentState::Planning) => true,
            (AgentState::Paused, AgentState::WaitingForHelp(_)) => true,
            (AgentState::Paused, AgentState::Suspended(_)) => true,
            (AgentState::Paused, AgentState::Idle) => true,
            (AgentState::WaitingForHelp(_), AgentState::Planning) => true,
            (AgentState::WaitingForHelp(_), AgentState::Paused) => true,
            (AgentState::WaitingForHelp(_), AgentState::Failed(_)) => true,
            (AgentState::WaitingForHelp(_), AgentState::Suspended(_)) => true,
            (AgentState::Suspended(_), AgentState::Planning) => true,
            (AgentState::Completed, AgentState::Idle) => true,
            (AgentState::Failed(_), AgentState::Idle) => true,
            (AgentState::Cancelled(_), AgentState::Idle) => true,
            (_, AgentState::Cancelled(_)) => !matches!(
                &self.current_state,
                AgentState::Completed | AgentState::Failed(_) | AgentState::Cancelled(_)
            ),
            _ => false,
        };

        if is_valid {
            if next_state == AgentState::Executing
                && matches!(
                    &self.current_state,
                    AgentState::Planning | AgentState::WaitingApproval
                )
            {
                if self.step_count >= self.max_steps {
                    self.current_state = AgentState::Failed("Max steps limit reached".into());
                    return Err("Max steps limit exceeded".into());
                }
                self.step_count += 1;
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

    #[test]
    fn help_and_user_pause_remain_recoverable_nonterminal_states() {
        let mut sm = AgentStateMachine::new("task_help", 10);
        sm.transition(AgentState::Planning).unwrap();
        sm.transition(AgentState::WaitingForHelp("need guidance".into()))
            .unwrap();
        assert_eq!(sm.current_state().as_str(), "WaitingForHelp");
        sm.transition(AgentState::Planning).unwrap();
        sm.transition(AgentState::Paused).unwrap();
        sm.transition(AgentState::Planning).unwrap();
        assert_eq!(sm.current_state(), &AgentState::Planning);
    }

    #[test]
    fn action_count_includes_actions_released_from_approval() {
        let mut sm = AgentStateMachine::new("task_approval", 2);
        sm.transition(AgentState::Planning).unwrap();
        sm.transition(AgentState::WaitingApproval).unwrap();
        assert_eq!(sm.step_count(), 0);
        sm.transition(AgentState::Executing).unwrap();
        assert_eq!(sm.step_count(), 1);
        sm.transition(AgentState::Planning).unwrap();
        sm.transition(AgentState::Executing).unwrap();
        assert_eq!(sm.step_count(), 2);
    }

    #[test]
    fn suspension_and_resume_preserve_step_count_and_extend_the_budget() {
        let mut sm = AgentStateMachine::new("task_suspend", 1);
        sm.transition(AgentState::Planning).unwrap();
        sm.transition(AgentState::Executing).unwrap();
        sm.transition(AgentState::Planning).unwrap();
        sm.transition(AgentState::Suspended(SuspensionReason::GlobalActionBudget))
            .unwrap();
        assert_eq!(sm.current_state().as_str(), "Suspended");
        assert_eq!(sm.step_count(), 1);

        sm.extend_max_steps(2).unwrap();
        sm.transition(AgentState::Planning).unwrap();
        sm.transition(AgentState::Executing).unwrap();
        assert_eq!(sm.step_count(), 2);
        assert!(sm.extend_max_steps(0).is_err());
    }

    #[test]
    fn cancellation_is_distinct_from_terminal_failure() {
        let mut sm = AgentStateMachine::new("task_cancel", 5);
        sm.transition(AgentState::Planning).unwrap();
        sm.transition(AgentState::Cancelled("user cancelled".into()))
            .unwrap();
        assert_eq!(sm.current_state().as_str(), "Cancelled");
        assert!(sm.transition(AgentState::Planning).is_err());
    }
}
