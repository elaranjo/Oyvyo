use crate::types::{AgentActionCommand, DOMNodePayload};
use std::collections::VecDeque;

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ActionRisk {
    Read,
    Reversible,
    Mutating,
    Sensitive,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PermissionDecision {
    Deny,
    Allow,
    Ask,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PermissionRule {
    #[serde(default)]
    pub action_type: Option<String>,
    #[serde(default)]
    pub host: Option<String>,
    pub decision: PermissionDecision,
    pub reason: String,
}

pub fn evaluate_action_permission(
    action: &AgentActionCommand,
    target: Option<&DOMNodePayload>,
    current_url: &str,
    rules: &[PermissionRule],
) -> (ActionRisk, PermissionDecision, Option<String>) {
    let (risk, default_decision) = classify_action(action, target);
    let host = url_host(current_url);
    let matching = rules.iter().filter(|rule| {
        rule.action_type
            .as_deref()
            .is_none_or(|kind| kind == action.action_type)
            && rule.host.as_deref().is_none_or(|expected| {
                host.as_deref()
                    .is_some_and(|actual| actual.eq_ignore_ascii_case(expected))
            })
    });
    if let Some(rule) = matching
        .clone()
        .find(|rule| rule.decision == PermissionDecision::Deny)
    {
        return (risk, PermissionDecision::Deny, Some(rule.reason.clone()));
    }
    if let Some(rule) = matching
        .clone()
        .find(|rule| rule.decision == PermissionDecision::Allow)
    {
        return (risk, PermissionDecision::Allow, Some(rule.reason.clone()));
    }
    (risk, default_decision, None)
}

fn url_host(value: &str) -> Option<String> {
    let authority = value.split_once("://")?.1.split(['/', '?', '#']).next()?;
    let authority = authority.rsplit('@').next()?.trim();
    (!authority.is_empty()).then(|| authority.to_ascii_lowercase())
}

pub fn classify_action(
    action: &AgentActionCommand,
    target: Option<&DOMNodePayload>,
) -> (ActionRisk, PermissionDecision) {
    let target_text = target
        .map(|node| {
            format!(
                "{} {} {}",
                node.role,
                node.name.as_deref().unwrap_or_default(),
                node.description.as_deref().unwrap_or_default()
            )
        })
        .unwrap_or_default();
    let target_tokens = normalized_words(&target_text);
    let sensitive_terms = [
        "password",
        "passcode",
        "senha",
        "pwd",
        "pass",
        "cartao",
        "credit",
        "card",
        "creditcard",
        "cardnumber",
        "cc",
        "cvv",
        "cvc",
        "cpf",
        "ssn",
        "segredo",
        "secret",
        "token",
        "excluir",
        "deletar",
        "delete",
        "remover",
        "remove",
        "pagar",
        "pay",
        "comprar",
        "buy",
        "checkout",
        "transferir",
        "transfer",
        "pix",
    ];
    let sensitive = target_tokens
        .iter()
        .any(|word| sensitive_terms.contains(&word.as_str()));
    let search_terms = [
        "search",
        "busca",
        "buscar",
        "pesquisa",
        "pesquisar",
        "query",
        "find",
        "procurar",
        "filter",
        "filtro",
    ];
    let search = target_tokens
        .iter()
        .any(|word| search_terms.contains(&word.as_str()))
        || target.is_some_and(|node| {
            ["searchbox", "search"].contains(&node.role.to_ascii_lowercase().as_str())
        });
    let risk = match action.action_type.as_str() {
        "scroll" | "wait" => ActionRisk::Read,
        "visual_ground" => ActionRisk::Mutating,
        "back" | "navigate" => ActionRisk::Reversible,
        "click" if sensitive => ActionRisk::Sensitive,
        "click" if target.is_none() => ActionRisk::Mutating,
        "click" => ActionRisk::Reversible,
        "key"
            if action.value.as_deref().is_some_and(|key| {
                [
                    "Enter",
                    "Tab",
                    "ArrowUp",
                    "ArrowDown",
                    "ArrowLeft",
                    "ArrowRight",
                    "Escape",
                ]
                .contains(&key)
            }) =>
        {
            ActionRisk::Reversible
        }
        "key" => ActionRisk::Mutating,
        "select" if sensitive => ActionRisk::Sensitive,
        "select" if target.is_some() => ActionRisk::Reversible,
        "select" => ActionRisk::Mutating,
        "type" if sensitive => ActionRisk::Sensitive,
        "type" if search => ActionRisk::Reversible,
        "type" => ActionRisk::Mutating,
        _ => ActionRisk::Mutating,
    };
    let decision = match risk {
        ActionRisk::Read | ActionRisk::Reversible => PermissionDecision::Allow,
        ActionRisk::Mutating | ActionRisk::Sensitive => PermissionDecision::Ask,
    };
    (risk, decision)
}

fn normalized_words(value: &str) -> Vec<String> {
    value
        .to_lowercase()
        .split(|ch: char| !ch.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_string)
        .collect()
}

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

        if action.target_id == Some(0) {
            return Err("Invalid target ID".into());
        }
        if action.x.is_some() != action.y.is_some()
            || action
                .x
                .iter()
                .chain(action.y.iter())
                .any(|v| !v.is_finite() || *v < 0.0)
        {
            return Err("Invalid coordinates".into());
        }
        if ["click", "type", "select"].contains(&action.action_type.as_str())
            && action.target_id.is_none()
            && action.x.is_none()
        {
            return Err("Action requires a grounded target".into());
        }
        if ["type", "select", "key", "navigate", "visual_ground"]
            .contains(&action.action_type.as_str())
            && action.value.as_deref().unwrap_or("").is_empty()
        {
            return Err("Action requires a non-empty value".into());
        }
        if action.action_type == "navigate"
            && !action
                .value
                .as_deref()
                .map(|v| v.starts_with("https://") || v.starts_with("http://"))
                .unwrap_or(false)
        {
            return Err("Navigation requires an HTTP(S) URL".into());
        }
        if action.action_type == "scroll"
            && action
                .value
                .as_deref()
                .unwrap_or("")
                .parse::<f64>()
                .map(|v| !v.is_finite() || v == 0.0 || v.abs() > 3000.0)
                .unwrap_or(true)
        {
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
                        return Err(format!(
                            "Navigation to domain is blocked by safety policy: {}",
                            url
                        ));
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

    fn action(
        action_type: &str,
        target_id: Option<u32>,
        value: Option<&str>,
    ) -> AgentActionCommand {
        AgentActionCommand {
            action_id: "a".into(),
            action_type: action_type.into(),
            target_id,
            x: None,
            y: None,
            value: value.map(str::to_string),
            thought: None,
            effect_dependency: None,
        }
    }

    fn target(name: &str, role: &str, description: Option<&str>) -> DOMNodePayload {
        DOMNodePayload {
            target_id: 7,
            node_id: "n7".into(),
            role: role.into(),
            name: Some(name.into()),
            description: description.map(str::to_string),
            value: None,
            is_actionable: true,
            bounding_box: Some(crate::types::BoundingBox::new(0.0, 0.0, 10.0, 10.0)),
        }
    }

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
            effect_dependency: None,
        };
        let cmd2 = AgentActionCommand {
            action_id: "2".into(),
            action_type: "type".into(),
            target_id: Some(3),
            x: None,
            y: None,
            value: Some("hello".into()),
            thought: None,
            effect_dependency: None,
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
            effect_dependency: None,
        };
        assert!(q.push(cmd).is_err());
    }

    #[test]
    fn policy_is_authoritative_and_uses_word_boundaries_for_sensitive_targets() {
        let passagens = target("Passagens", "link", None);
        assert_eq!(
            classify_action(&action("click", Some(7), None), Some(&passagens)),
            (ActionRisk::Reversible, PermissionDecision::Allow)
        );
        let delete = target("Excluir conta", "button", None);
        assert_eq!(
            classify_action(&action("click", Some(7), None), Some(&delete)),
            (ActionRisk::Sensitive, PermissionDecision::Ask)
        );
        let password = target("Account", "textbox", Some("password"));
        assert_eq!(
            classify_action(&action("type", Some(7), Some("secret")), Some(&password)),
            (ActionRisk::Sensitive, PermissionDecision::Ask)
        );
        let search = target("Site search", "searchbox", None);
        assert_eq!(
            classify_action(&action("type", Some(7), Some("cats")), Some(&search)),
            (ActionRisk::Reversible, PermissionDecision::Allow)
        );
    }

    #[test]
    fn explicit_rules_use_deny_then_allow_then_ask_and_exact_host_matching() {
        let target = target("Continue", "button", None);
        let command = action("click", Some(7), None);
        let rules = [
            PermissionRule {
                action_type: Some("click".into()),
                host: Some("example.com".into()),
                decision: PermissionDecision::Allow,
                reason: "allowed for this site".into(),
            },
            PermissionRule {
                action_type: None,
                host: Some("example.com".into()),
                decision: PermissionDecision::Deny,
                reason: "site denied".into(),
            },
        ];
        assert_eq!(
            evaluate_action_permission(&command, Some(&target), "https://example.com/path", &rules),
            (
                ActionRisk::Reversible,
                PermissionDecision::Deny,
                Some("site denied".into())
            )
        );
        assert_eq!(
            evaluate_action_permission(
                &command,
                Some(&target),
                "https://other.example/path",
                &rules
            ),
            (ActionRisk::Reversible, PermissionDecision::Allow, None)
        );
        assert_eq!(
            evaluate_action_permission(
                &command,
                Some(&target),
                "https://example.com:8443/path",
                &rules
            ),
            (ActionRisk::Reversible, PermissionDecision::Allow, None)
        );
        let sensitive = action("type", Some(7), Some("secret"));
        assert_eq!(
            evaluate_action_permission(
                &sensitive,
                Some(&target),
                "https://other.example/path",
                &[]
            ),
            (ActionRisk::Mutating, PermissionDecision::Ask, None)
        );
    }
}
