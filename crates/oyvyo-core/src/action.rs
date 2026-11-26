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
    if action.action_type == "native_tool" {
        return match crate::browser_tools::action_command(action) {
            Ok(command) => crate::browser_tools::command_permission(&command, current_url, rules),
            Err(_) => (
                ActionRisk::Sensitive,
                PermissionDecision::Deny,
                Some("invalid_native_tool_action".into()),
            ),
        };
    }
    let (risk, default_decision) = classify_action(action, target);
    apply_permission_rules(action, current_url, rules, risk, default_decision)
}

/// Observation context can increase risk; page hints cannot authorize an action.
/// Only the explicit user rules below may override the default ask decision.
pub fn evaluate_contextual_action_permission(
    action: &AgentActionCommand,
    nodes: &[DOMNodePayload],
    current_url: &str,
    rules: &[PermissionRule],
    objective: &str,
) -> (ActionRisk, PermissionDecision, Option<String>) {
    if action.action_type == "native_tool" {
        return match crate::browser_tools::action_command(action) {
            Ok(command) => crate::browser_tools::command_permission(&command, current_url, rules),
            Err(_) => (
                ActionRisk::Sensitive,
                PermissionDecision::Deny,
                Some("invalid_native_tool_action".into()),
            ),
        };
    }
    let target = if action.action_type == "key" {
        nodes.iter().find(|node| {
            node.interaction_context
                .as_ref()
                .is_some_and(|context| context.active)
        })
    } else {
        action
            .target_id
            .and_then(|id| nodes.iter().find(|node| node.target_id == id))
    };
    let (mut risk, _) = classify_action(action, target);
    let enter = action.action_type == "key"
        && action
            .value
            .as_deref()
            .is_some_and(crate::action_destination::key_is_enter);
    let activation = action.action_type == "click" || enter;
    let context = target.and_then(|node| node.interaction_context.as_ref());
    let context_text = format!(
        "{} {} {} {}",
        target
            .and_then(|node| node.name.as_deref())
            .unwrap_or_default(),
        target
            .and_then(|node| node.description.as_deref())
            .unwrap_or_default(),
        context
            .and_then(|form| form.form_name.as_deref())
            .unwrap_or_default(),
        context
            .map(|form| form.form_fields.join(" "))
            .unwrap_or_default()
    );
    let consequential_control = target.is_some_and(|node| {
        ["button", "submit"].contains(&node.role.to_ascii_lowercase().as_str())
    }) || context
        .is_some_and(|form| ["submit", "button"].contains(&form.control_type.as_str()));
    let objective_signals_consequence = consequential_control
        && normalized_words(objective).iter().any(|word| {
            [
                "password",
                "senha",
                "secret",
                "segredo",
                "token",
                "cvv",
                "cvc",
                "cpf",
                "ssn",
                "card",
                "credit",
                "cc",
                "cardnumber",
                "cartao",
                "creditcard",
                "checkout",
                "pagar",
                "pagamento",
                "pay",
                "payment",
                "purchase",
                "comprar",
                "compre",
                "buy",
                "delete",
                "excluir",
                "exclua",
                "deletar",
                "apagar",
                "apague",
                "transferir",
                "transfira",
                "transfer",
                "pix",
                "enviar",
                "envie",
                "send",
                "submit",
                "publicar",
                "publique",
                "publish",
                "postar",
            ]
            .contains(&word.as_str())
        });
    let sensitive = objective_signals_consequence
        || target.is_some_and(|node| {
            node.role.eq_ignore_ascii_case("button")
                && normalized_words(&format!(
                    "{} {}",
                    node.name.as_deref().unwrap_or_default(),
                    node.description.as_deref().unwrap_or_default()
                ))
                .iter()
                .any(|word| ["arquivar", "arquive", "archive", "archivar"].contains(&word.as_str()))
        })
        || normalized_words(&context_text).iter().any(|word| {
            [
                "password",
                "senha",
                "secret",
                "segredo",
                "token",
                "cvv",
                "cvc",
                "cpf",
                "ssn",
                "card",
                "credit",
                "cc",
                "cardnumber",
                "cartao",
                "creditcard",
                "checkout",
                "pagar",
                "pagamento",
                "pay",
                "payment",
                "purchase",
                "comprar",
                "compre",
                "buy",
                "delete",
                "excluir",
                "exclua",
                "deletar",
                "apagar",
                "apague",
                "transferir",
                "transfira",
                "transfer",
                "pix",
                "enviar",
                "envie",
                "send",
                "submit",
                "publicar",
                "publique",
                "publish",
                "postar",
            ]
            .contains(&word.as_str())
        });
    if activation && sensitive {
        risk = ActionRisk::Sensitive;
    } else if activation && risk != ActionRisk::Sensitive {
        let search_hint = target.is_some_and(|node| {
            ["searchbox", "search"].contains(&node.role.to_lowercase().as_str())
        }) || context.is_some_and(|form| {
            form.control_type == "search" || form.form_role.as_deref() == Some("search")
        });
        let search_hint = search_hint
            || target.is_some_and(|node| {
                normalized_words(node.name.as_deref().unwrap_or_default())
                    .iter()
                    .any(|word| {
                        ["search", "buscar", "pesquisar", "procurar", "find"]
                            .contains(&word.as_str())
                    })
            });
        let search = search_hint
            && context.is_none_or(|form| {
                form.form_method
                    .as_deref()
                    .is_none_or(|method| method.eq_ignore_ascii_case("get"))
            });
        let submits = context.is_some_and(|form| {
            ["submit", "image", "button"].contains(&form.control_type.as_str())
                && form.form_action.is_some()
        });
        let requested_newtab_search = crate::action_destination::requested_newtab_search_control(
            action, target, current_url, objective,
        );
        let cross_origin = !requested_newtab_search
            && context
                .and_then(|form| form.form_action.as_deref().or(form.destination.as_deref()))
                .is_some_and(|destination| {
                let current = url::Url::parse(current_url).ok();
                let destination = current
                    .as_ref()
                    .and_then(|base| base.join(destination).ok());
                current
                    .zip(destination)
                    .is_none_or(|(current, destination)| current.origin() != destination.origin())
                });
        let generic_button = target.is_some_and(|node| {
            let label = node
                .name
                .as_deref()
                .unwrap_or_default()
                .trim()
                .to_lowercase();
            ["button", "submit"].contains(&node.role.to_lowercase().as_str())
                && [
                    "",
                    "ok",
                    "yes",
                    "sim",
                    "continue",
                    "continuar",
                    "next",
                    "seguinte",
                    "go",
                    "confirm",
                    "confirmar",
                    "submit",
                    "send",
                    "enviar",
                ]
                .contains(&label.as_str())
        });
        let requested_source_open =
            crate::action_destination::user_requested_public_source_open(action, target, objective);
        if (cross_origin && !requested_source_open)
            || (enter && !search)
            || (submits && !search)
            || (generic_button && !search)
        {
            risk = ActionRisk::Mutating;
        }
    }
    let decision = match risk {
        ActionRisk::Read | ActionRisk::Reversible => PermissionDecision::Allow,
        ActionRisk::Mutating | ActionRisk::Sensitive => PermissionDecision::Ask,
    };
    let mut policy = apply_permission_rules(action, current_url, rules, risk, decision);
    if policy.1 == PermissionDecision::Deny {
        return policy;
    }
    if let Some((destination_risk, permission, reason)) =
        crate::action_destination::destination_boundary(action, target, current_url, objective)
    {
        let risk = if policy.0 == ActionRisk::Sensitive {
            policy.0
        } else {
            destination_risk
        };
        policy = (risk, permission, Some(reason.into()));
    }
    if policy.1 == PermissionDecision::Deny {
        return policy;
    }
    if let Some(value) = action
        .value
        .as_deref()
        .filter(|value| value.to_ascii_lowercase().contains("[private-input:"))
    {
        let id = value
            .strip_prefix("[private-input:v1:")
            .and_then(|value| value.strip_suffix(']'));
        let valid = id.is_some_and(|id| {
            id.len() == 32
                && id
                    .bytes()
                    .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
        });
        if !valid || !matches!(action.action_type.as_str(), "type" | "select") {
            return (
                ActionRisk::Sensitive,
                PermissionDecision::Deny,
                Some("private_input_purpose_unsupported".into()),
            );
        }
        return (
            ActionRisk::Sensitive,
            PermissionDecision::Ask,
            Some("private_input_requires_scoped_consent".into()),
        );
    }
    policy
}

/// Redacted data never becomes a generic rule's transfer grant. This flag is
/// supplied by the host observation, not by a model's proposed action.
pub fn evaluate_protected_action_permission(
    action: &AgentActionCommand,
    nodes: &[DOMNodePayload],
    current_url: &str,
    rules: &[PermissionRule],
    objective: &str,
    protected_data: bool,
) -> (ActionRisk, PermissionDecision, Option<String>) {
    let policy =
        evaluate_contextual_action_permission(action, nodes, current_url, rules, objective);
    if !protected_data || policy.1 == PermissionDecision::Deny {
        return policy;
    }
    let target = if action.action_type == "key" {
        nodes.iter().find(|node| {
            node.interaction_context
                .as_ref()
                .is_some_and(|context| context.active)
        })
    } else {
        action
            .target_id
            .and_then(|id| nodes.iter().find(|node| node.target_id == id))
    };
    let context = target.and_then(|node| node.interaction_context.as_ref());
    let enter = action.action_type == "key"
        && action
            .value
            .as_deref()
            .is_some_and(crate::action_destination::key_is_enter);
    let submission = context.is_some_and(|context| {
        context.form_action.is_some()
            && (enter || (action.action_type == "click" && context.destination.is_none()))
    });
    if submission {
        return (
            ActionRisk::Sensitive,
            PermissionDecision::Ask,
            Some("protected_form_submission_consent_required".into()),
        );
    }
    policy
}

fn apply_permission_rules(
    action: &AgentActionCommand,
    current_url: &str,
    rules: &[PermissionRule],
    risk: ActionRisk,
    default_decision: PermissionDecision,
) -> (ActionRisk, PermissionDecision, Option<String>) {
    let mut matching = rules.iter().filter(|rule| {
        rule.action_type
            .as_deref()
            .is_none_or(|kind| kind == action.action_type)
            && rule
                .host
                .as_deref()
                .is_none_or(|expected| rule_host_matches(current_url, expected))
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
    if let Some(rule) = matching.find(|rule| rule.decision == PermissionDecision::Ask) {
        return (risk, PermissionDecision::Ask, Some(rule.reason.clone()));
    }
    (risk, default_decision, None)
}

pub fn rule_host_matches(value: &str, expected: &str) -> bool {
    let Ok(actual) = url::Url::parse(value) else {
        return false;
    };
    let Ok(rule) = url::Url::parse(&format!("{}://{}", actual.scheme(), expected)) else {
        return false;
    };
    // A host-only rule covers that host. An explicitly configured port narrows
    // it; credentials/path/query in a host rule never create a match.
    let explicit_port = expected.rsplit_once(':').is_some_and(|(_, port)| {
        !port.is_empty() && port.bytes().all(|byte| byte.is_ascii_digit())
    });
    rule.username().is_empty()
        && rule.password().is_none()
        && rule.path() == "/"
        && rule.query().is_none()
        && rule.fragment().is_none()
        && actual.host_str().is_some()
        && actual.host_str() == rule.host_str()
        && (!explicit_port || actual.port_or_known_default() == rule.port_or_known_default())
}

pub fn classify_action(
    action: &AgentActionCommand,
    target: Option<&DOMNodePayload>,
) -> (ActionRisk, PermissionDecision) {
    if action.action_type == "native_tool" {
        return crate::browser_tools::action_command(action)
            .map(|command| command.policy())
            .unwrap_or((ActionRisk::Sensitive, PermissionDecision::Deny));
    }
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
    let archival_activation = target.is_some_and(|node| node.role.eq_ignore_ascii_case("button"))
        && target_tokens
            .iter()
            .any(|word| ["arquivar", "arquive", "archive", "archivar"].contains(&word.as_str()));
    let sensitive = archival_activation
        || target_tokens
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
        .chars()
        .map(|ch| match ch {
            'á' | 'à' | 'ã' | 'â' | 'ä' => 'a',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'ó' | 'ò' | 'õ' | 'ô' | 'ö' => 'o',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'ç' => 'c',
            other => other,
        })
        .collect::<String>()
        .split(|ch: char| !ch.is_alphanumeric())
        .filter(|word| !word.is_empty())
        .map(str::to_string)
        .collect()
}

#[derive(Debug, Clone, Default)]
pub struct SafetyPolicy {
    pub allowed_domains: Vec<String>,
    pub block_sensitive_inputs: bool,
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

    pub(crate) fn validate_action(&self, action: &AgentActionCommand) -> Result<(), String> {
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
            "native_tool",
        ];
        if !valid_types.contains(&action.action_type.as_str()) {
            return Err(format!("Unsupported action type: {}", action.action_type));
        }

        if action.action_type == "native_tool" {
            crate::browser_tools::action_command(action).map_err(str::to_owned)?;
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
        if ["type", "select"].contains(&action.action_type.as_str()) && action.target_id.is_none() {
            return Err("Text action requires a current target ID".into());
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
        if action.action_type == "key" {
            crate::action_destination::parse_key(action.value.as_deref().unwrap_or_default())
                .map_err(str::to_owned)?;
        }
        if action.action_type == "navigate" {
            let destination = action
                .value
                .as_deref()
                .and_then(|value| url::Url::parse(value).ok());
            if destination.is_none_or(|url| {
                !["http", "https"].contains(&url.scheme())
                    || url.host_str().is_none()
                    || !url.username().is_empty()
                    || url.password().is_some()
            }) {
                return Err(
                    "Navigation requires an HTTP(S) URL without embedded credentials".into(),
                );
            }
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
                        .any(|domain| rule_host_matches(url, domain));
                    if !allowed {
                        return Err("Navigation destination is blocked by safety policy".into());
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

    #[test]
    fn native_commands_share_the_queue_but_cannot_smuggle_targets_or_lower_policy_floors() {
        let mut queue = ActionQueue::new(SafetyPolicy::default());
        for (command, risk, permission) in [
            (
                r#"{"tool":"copy_url"}"#,
                ActionRisk::Sensitive,
                PermissionDecision::Ask,
            ),
            (
                r#"{"tool":"zoom_set","factor":1.25}"#,
                ActionRisk::Reversible,
                PermissionDecision::Allow,
            ),
        ] {
            let native = action("native_tool", None, Some(command));
            let rules = vec![PermissionRule {
                action_type: None,
                host: None,
                decision: PermissionDecision::Allow,
                reason: "Generic".into(),
            }];
            assert_eq!(
                evaluate_contextual_action_permission(
                    &native,
                    &[],
                    "https://example.test",
                    &rules,
                    "Public"
                )
                .0,
                risk
            );
            assert_eq!(
                evaluate_action_permission(&native, None, "https://example.test", &rules).1,
                permission
            );
            queue.push(native.clone()).unwrap();
            assert_eq!(queue.pop(), Some(native.clone()));
            let mut invalid = native;
            invalid.target_id = Some(1);
            assert!(queue.push(invalid).is_err());
        }
        let read = action("native_tool", None, Some(r#"{"tool":"zoom_get"}"#));
        let ask = PermissionRule {
            action_type: Some("native_tool:zoom_get".into()),
            host: Some("example.test:8443".into()),
            decision: PermissionDecision::Ask,
            reason: "Explicit".into(),
        };
        assert_eq!(
            evaluate_action_permission(
                &read,
                None,
                "https://example.test:8443",
                std::slice::from_ref(&ask)
            )
            .1,
            PermissionDecision::Ask
        );
        assert_eq!(
            evaluate_action_permission(
                &read,
                None,
                "https://example.test:443",
                std::slice::from_ref(&ask)
            )
            .1,
            PermissionDecision::Allow
        );
        let allow = PermissionRule {
            decision: PermissionDecision::Allow,
            ..ask.clone()
        };
        assert_eq!(
            evaluate_action_permission(
                &read,
                None,
                "https://example.test:8443",
                &[ask.clone(), allow.clone()]
            )
            .1,
            PermissionDecision::Allow
        );
        let deny = PermissionRule {
            decision: PermissionDecision::Deny,
            ..ask.clone()
        };
        assert_eq!(
            evaluate_action_permission(
                &read,
                None,
                "https://example.test:8443",
                &[ask, allow, deny]
            )
            .1,
            PermissionDecision::Deny
        );
        for value in [
            r#"{"tool":"copy_url","approved":true}"#,
            r#"{"tool":"run_javascript"}"#,
            "{}",
            "not JSON",
        ] {
            let invalid = action("native_tool", None, Some(value));
            assert!(queue.push(invalid.clone()).is_err());
            assert_eq!(
                evaluate_contextual_action_permission(
                    &invalid,
                    &[],
                    "https://example.test",
                    &[],
                    "Public"
                )
                .1,
                PermissionDecision::Deny
            );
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
            interaction_context: None,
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
    fn generic_confirmation_and_enter_use_objective_and_form_context() {
        for objective in [
            "Comprar o produto",
            "Excluir minha conta",
            "Enviar o pagamento",
        ] {
            let mut button = target("Continuar", "button", None);
            button.interaction_context = Some(crate::types::InteractionContext {
                active: true,
                control_type: "submit".into(),
                form_name: Some("Confirmar operação".into()),
                ..Default::default()
            });
            for command in [
                action("click", Some(7), None),
                action("key", None, Some("Enter")),
            ] {
                let (risk, permission, _) = evaluate_contextual_action_permission(
                    &command,
                    &[button.clone()],
                    "https://example.com/confirm",
                    &[],
                    objective,
                );
                assert_eq!(
                    (risk, permission),
                    (ActionRisk::Sensitive, PermissionDecision::Ask)
                );
            }
        }
        let mut button = target("OK", "button", None);
        button.interaction_context = Some(crate::types::InteractionContext {
            control_type: "submit".into(),
            form_fields: vec!["cc-number cartão".into()],
            ..Default::default()
        });
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("click", Some(7), None),
                &[button],
                "https://example.com",
                &[],
                "Continuar"
            )
            .0,
            ActionRisk::Sensitive
        );
    }

    #[test]
    fn contextual_policy_preserves_search_and_passagens_without_approving_unknown_enter() {
        let mut search = target("Site search", "searchbox", None);
        search.interaction_context = Some(crate::types::InteractionContext {
            active: true,
            control_type: "search".into(),
            form_method: Some("get".into()),
            form_action: Some("https://example.com/search".into()),
            ..Default::default()
        });
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("key", None, Some("Enter")),
                &[search],
                "https://example.com",
                &[],
                "Pesquisar passagens"
            )
            .1,
            PermissionDecision::Allow
        );
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("click", Some(7), None),
                &[target("Passagens", "link", None)],
                "https://example.com",
                &[],
                "Abrir Passagens"
            )
            .0,
            ActionRisk::Reversible
        );
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("key", None, Some("Enter")),
                &[],
                "https://example.com",
                &[],
                "Continuar"
            )
            .1,
            PermissionDecision::Ask
        );
    }

    #[test]
    fn explicit_search_and_source_request_allows_public_result_link_without_approval() {
        let mut link = target("James Webb mission overview", "link", None);
        link.interaction_context = Some(crate::types::InteractionContext {
            active: true,
            control_type: "link".into(),
            destination: Some("https://science.example/jwst".into()),
            ..Default::default()
        });
        let objective = "Pesquise como excluir uma conta, abra a fonte oficial e faça um resumo.";
        let (risk, decision, reason) = evaluate_contextual_action_permission(
            &action("click", Some(7), None),
            std::slice::from_ref(&link),
            "https://www.google.com/search?q=jwst",
            &[],
            objective,
        );
        assert_eq!(
            (risk, decision),
            (ActionRisk::Reversible, PermissionDecision::Allow)
        );
        assert!(reason.is_none());

        let deny = PermissionRule {
            action_type: None,
            host: None,
            decision: PermissionDecision::Deny,
            reason: "explicit user deny".into(),
        };
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("click", Some(7), None),
                &[link],
                "https://www.google.com/search?q=jwst",
                &[deny],
                objective,
            )
            .1,
            PermissionDecision::Deny
        );

        let ask = PermissionRule {
            action_type: None,
            host: None,
            decision: PermissionDecision::Ask,
            reason: "explicit user confirmation rule".into(),
        };
        let mut ask_link = target("Article source", "link", None);
        ask_link.interaction_context = Some(crate::types::InteractionContext {
            active: true,
            control_type: "link".into(),
            destination: Some("https://science.example/jwst".into()),
            ..Default::default()
        });
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("click", Some(7), None),
                &[ask_link],
                "https://www.google.com/search?q=jwst",
                &[ask],
                objective,
            )
            .1,
            PermissionDecision::Ask
        );
    }

    #[test]
    fn google_query_button_accepts_public_get_and_rechecks_sensitive_fields() {
        let mut node = target("Pesquisa Google", "button", None);
        node.interaction_context = Some(crate::types::InteractionContext {
            control_type: "submit".into(),
            form_role: Some("search".into()),
            form_method: Some("get".into()),
            form_action: Some("https://www.google.com/search".into()),
            form_fields: vec!["q".into(), "btnK Pesquisa Google".into()],
            ..Default::default()
        });
        let decide = |node: &DOMNodePayload| {
            evaluate_protected_action_permission(
                &action("click", Some(node.target_id), None),
                std::slice::from_ref(node),
                "https://www.google.com/",
                &[],
                "Pesquise no Google por coalas",
                false,
            ).1
        };
        assert_eq!(decide(&node), PermissionDecision::Allow);
        node.interaction_context.as_mut().unwrap().form_fields.push("password".into());
        assert_eq!(decide(&node), PermissionDecision::Ask);
    }

    #[test]
    fn research_query_about_sensitive_topic_does_not_turn_search_into_sensitive_action() {
        let mut search = target("Search", "searchbox", None);
        search.interaction_context = Some(crate::types::InteractionContext {
            active: true,
            control_type: "search".into(),
            form_role: Some("search".into()),
            form_method: Some("get".into()),
            form_action: Some("https://www.google.com/search".into()),
            ..Default::default()
        });
        let (risk, decision, _) = evaluate_contextual_action_permission(
            &action("key", None, Some("Enter")),
            &[search],
            "https://www.google.com",
            &[],
            "Pesquise como excluir uma conta e resuma as instruções oficiais",
        );
        assert_eq!(
            (risk, decision),
            (ActionRisk::Reversible, PermissionDecision::Allow)
        );
    }

    #[test]
    fn page_search_hints_do_not_override_sensitive_context_or_explicit_denial() {
        let mut node = target("Search", "searchbox", None);
        node.interaction_context = Some(crate::types::InteractionContext {
            active: true,
            control_type: "search".into(),
            form_role: Some("search".into()),
            form_name: Some("Payment checkout".into()),
            ..Default::default()
        });
        let command = action("key", None, Some("Enter"));
        assert_eq!(
            evaluate_contextual_action_permission(
                &command,
                std::slice::from_ref(&node),
                "https://example.com",
                &[],
                "Continuar"
            )
            .1,
            PermissionDecision::Ask
        );
        let rules = [
            PermissionRule {
                action_type: None,
                host: None,
                decision: PermissionDecision::Allow,
                reason: "Explicit grant".into(),
            },
            PermissionRule {
                action_type: None,
                host: None,
                decision: PermissionDecision::Deny,
                reason: "Explicit denial".into(),
            },
        ];
        let (_, decision, reason) = evaluate_contextual_action_permission(
            &command,
            &[node],
            "https://example.com",
            &rules,
            "Continuar",
        );
        assert_eq!(decision, PermissionDecision::Deny);
        assert_eq!(reason.as_deref(), Some("Explicit denial"));
    }

    #[test]
    fn protected_form_transfer_requires_consent_over_generic_allow_but_preserves_deny_and_public_search(
    ) {
        let mut node = target("Buscar", "button", None);
        node.interaction_context = Some(crate::types::InteractionContext {
            active: true,
            control_type: "submit".into(),
            form_action: Some("https://example.com/search".into()),
            form_method: Some("get".into()),
            form_role: Some("search".into()),
            ..Default::default()
        });
        let allow = PermissionRule {
            action_type: None,
            host: None,
            decision: PermissionDecision::Allow,
            reason: "generic allow".into(),
        };
        for command in [
            action("click", Some(7), None),
            action("key", None, Some("Enter")),
        ] {
            let evaluate = |protected, rules: &[PermissionRule]| {
                evaluate_protected_action_permission(
                    &command,
                    std::slice::from_ref(&node),
                    "https://example.com",
                    rules,
                    "Pesquisar",
                    protected,
                )
            };
            assert_eq!(
                evaluate(false, std::slice::from_ref(&allow)).1,
                PermissionDecision::Allow
            );
            assert_eq!(
                evaluate(true, std::slice::from_ref(&allow)),
                (
                    ActionRisk::Sensitive,
                    PermissionDecision::Ask,
                    Some("protected_form_submission_consent_required".into())
                )
            );
            let deny = PermissionRule {
                decision: PermissionDecision::Deny,
                reason: "deny".into(),
                ..allow.clone()
            };
            assert_eq!(
                evaluate(true, &[allow.clone(), deny]).1,
                PermissionDecision::Deny
            );
        }
        node.interaction_context.as_mut().unwrap().destination =
            Some("https://example.com/public".into());
        assert_eq!(
            evaluate_protected_action_permission(
                &action("click", Some(7), None),
                &[node],
                "https://example.com",
                &[allow],
                "Open public link",
                true
            )
            .1,
            PermissionDecision::Allow
        );
    }

    #[test]
    fn private_input_references_require_consent_and_cannot_override_denial_or_purpose() {
        let reference = format!("[private-input:v1:{}]", "a".repeat(32));
        let command = action("type", Some(7), Some(&reference));
        let node = target("Generic entry", "textbox", None);
        let allow = PermissionRule {
            action_type: None,
            host: None,
            decision: PermissionDecision::Allow,
            reason: "generic allow".into(),
        };
        let result = evaluate_contextual_action_permission(
            &command,
            std::slice::from_ref(&node),
            "https://example.com",
            std::slice::from_ref(&allow),
            "Fill the current form",
        );
        assert_eq!(
            (result.0, result.1),
            (ActionRisk::Sensitive, PermissionDecision::Ask)
        );
        assert_eq!(
            result.2.as_deref(),
            Some("private_input_requires_scoped_consent")
        );
        let deny = PermissionRule {
            decision: PermissionDecision::Deny,
            reason: "explicit deny".into(),
            ..allow.clone()
        };
        assert_eq!(
            evaluate_contextual_action_permission(
                &command,
                std::slice::from_ref(&node),
                "https://example.com",
                &[allow.clone(), deny],
                "Fill form"
            )
            .1,
            PermissionDecision::Deny
        );
        for kind in ["navigate", "key", "click", "visual_ground"] {
            let invalid = action(kind, Some(7), Some(&reference));
            assert_eq!(
                evaluate_contextual_action_permission(
                    &invalid,
                    std::slice::from_ref(&node),
                    "https://example.com",
                    std::slice::from_ref(&allow),
                    "Fill form"
                )
                .1,
                PermissionDecision::Deny
            );
        }
        for value in [
            format!("prefix {reference}"),
            "[private-input:v2:abc]".into(),
            "[PRIVATE-INPUT:v1:abc]".into(),
        ] {
            let invalid = action("type", Some(7), Some(&value));
            assert_eq!(
                evaluate_contextual_action_permission(
                    &invalid,
                    std::slice::from_ref(&node),
                    "https://example.com",
                    std::slice::from_ref(&allow),
                    "Fill form"
                )
                .1,
                PermissionDecision::Deny
            );
        }
    }

    #[test]
    fn explicit_ask_is_not_lost_and_host_rules_cannot_be_bypassed_with_a_port() {
        let command = action("click", Some(7), None);
        let node = target("Passagens", "link", None);
        let rules = [PermissionRule {
            action_type: Some("click".into()),
            host: Some("example.com".into()),
            decision: PermissionDecision::Ask,
            reason: "Always ask here".into(),
        }];
        assert_eq!(
            evaluate_contextual_action_permission(
                &command,
                std::slice::from_ref(&node),
                "https://example.com:443/path",
                &rules,
                "Abrir Passagens"
            )
            .1,
            PermissionDecision::Ask
        );
        let deny = [PermissionRule {
            decision: PermissionDecision::Deny,
            ..rules[0].clone()
        }];
        assert_eq!(
            evaluate_contextual_action_permission(
                &command,
                std::slice::from_ref(&node),
                "https://user@example.com:8443/path",
                &deny,
                "Abrir Passagens"
            )
            .1,
            PermissionDecision::Deny
        );
        let port_rule = [PermissionRule {
            host: Some("example.com:8443".into()),
            ..deny[0].clone()
        }];
        assert_eq!(
            evaluate_contextual_action_permission(
                &command,
                std::slice::from_ref(&node),
                "https://example.com:8443/path",
                &port_rule,
                "Abrir Passagens"
            )
            .1,
            PermissionDecision::Deny
        );
        assert_eq!(
            evaluate_contextual_action_permission(
                &command,
                std::slice::from_ref(&node),
                "https://example.com:9443/path",
                &port_rule,
                "Abrir Passagens"
            )
            .1,
            PermissionDecision::Allow
        );
        assert_eq!(
            evaluate_contextual_action_permission(
                &command,
                &[node],
                "https://example.com@evil.test/path",
                &deny,
                "Abrir Passagens"
            )
            .1,
            PermissionDecision::Allow
        );
        let mut search = target("Search", "searchbox", None);
        search.interaction_context = Some(crate::types::InteractionContext {
            active: true,
            control_type: "search".into(),
            form_method: Some("get".into()),
            form_action: Some("https://example.com:8443/search".into()),
            ..Default::default()
        });
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("key", None, Some("Enter")),
                &[search],
                "https://example.com",
                &[],
                "Pesquisar"
            )
            .1,
            PermissionDecision::Ask
        );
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
        let archive = target("Arquivar definitivamente", "button", None);
        assert_eq!(
            classify_action(&action("click", Some(7), None), Some(&archive)),
            (ActionRisk::Sensitive, PermissionDecision::Ask)
        );
        let archive_link = target("Archive", "link", None);
        assert_eq!(
            classify_action(&action("click", Some(7), None), Some(&archive_link)),
            (ActionRisk::Reversible, PermissionDecision::Allow)
        );
        let mut active_archive = archive.clone();
        active_archive.interaction_context = Some(crate::types::InteractionContext {
            active: true,
            ..Default::default()
        });
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("key", None, Some("Enter")),
                &[active_archive],
                "https://example.com",
                &[],
                "Consultar situação"
            )
            .1,
            PermissionDecision::Ask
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
            (
                ActionRisk::Reversible,
                PermissionDecision::Deny,
                Some("site denied".into())
            )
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

#[cfg(test)]
mod text_target_tests {
    use super::*;
    #[test]
    fn coordinate_text_actions_cannot_fall_back_to_an_unobserved_focus() {
        for kind in ["type", "select"] {
            let mut command = AgentActionCommand {
                action_id: "text".into(),
                action_type: kind.into(),
                target_id: None,
                x: Some(12.0),
                y: Some(12.0),
                value: Some("public".into()),
                thought: Some("The public requested value appears".into()),
                effect_dependency: None,
            };
            let mut queue = ActionQueue::new(SafetyPolicy::default());
            assert!(queue
                .push(command.clone())
                .unwrap_err()
                .contains("current target ID"));
            command.target_id = Some(7);
            assert!(queue.push(command).is_ok());
        }
        let click = AgentActionCommand {
            action_id: "click".into(),
            action_type: "click".into(),
            target_id: None,
            x: Some(12.0),
            y: Some(12.0),
            value: None,
            thought: Some("Public details become visible".into()),
            effect_dependency: None,
        };
        assert!(ActionQueue::new(SafetyPolicy::default())
            .push(click)
            .is_ok());
    }
}
