//! Destination consent is independent of page labels and generic host grants.
use crate::action::{ActionRisk, PermissionDecision};
use crate::types::{AgentActionCommand, DOMNodePayload};
use std::sync::LazyLock;
use url::Url;

static PRIVATE_VALUE: LazyLock<regex::Regex> = LazyLock::new(|| {
    regex::Regex::new(
    r"(?i)(?:\bsk-[a-z0-9_-]{12,}|\bgh[pousr]_[a-z0-9_]{20,}|\bgithub_pat_[a-z0-9_]{20,}|\bAKIA[A-Z0-9]{16}\b|\bBearer\s+[a-z0-9._~+/-]{8,}|-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----|\beyJ[a-z0-9_-]{8,}\.[a-z0-9_-]+\.[a-z0-9_-]+|\b(?:api[_ -]?key|access[_ -]?token|refresh[_ -]?token|client[_ -]?secret|password|senha)\s*[:=])"
).expect("fixed credential expression")
});

fn explicit_navigation(objective: &str, destination: &Url) -> bool {
    // Only a complete positive command qualifies, never a URL mentioned in a
    // longer task, a page label, a model thought, or a negative instruction.
    let objective = objective.trim();
    let lower = objective.to_lowercase();
    let literal = if lower.starts_with("http://") || lower.starts_with("https://") {
        Some(objective)
    } else {
        [
            "open ",
            "navigate to ",
            "go to ",
            "abra ",
            "abrir ",
            "acesse ",
            "navegue para ",
            "vá para ",
        ]
        .iter()
        .find_map(|prefix| {
            lower
                .starts_with(prefix)
                .then(|| objective.get(prefix.len()..))
                .flatten()
        })
    };
    literal
        .filter(|value| !value.trim().chars().any(char::is_whitespace))
        .and_then(|value| Url::parse(value.trim()).ok())
        .is_some_and(|url| url == *destination)
}

pub fn user_requested_navigation_from_newtab(objective: &str, current_url: &str) -> bool {
    let Ok(current) = Url::parse(current_url) else {
        return false;
    };
    if current.scheme() != "oyvyo" || current.host_str() != Some("newtab") {
        return false;
    }
    let objective = objective.to_lowercase();
    let intents = [
        "search",
        "look up",
        "find online",
        "pesquis",
        "busc",
        "procur",
        "acesse",
        "abr",
        "naveg",
        "visite",
        "go to",
        "open ",
        "visit ",
    ];
    objective
        .split(['.', ';', '!', '?', ',', '\n'])
        .any(|clause| {
            intents.iter().any(|intent| {
                clause.find(intent).is_some_and(|index| {
                    let prefix = clause[..index].trim_end();
                    !["não", "nao", "don't", "do not", "never", "without", "sem"]
                        .iter()
                        .any(|negative| {
                            prefix == *negative || prefix.ends_with(&format!(" {negative}"))
                        })
                })
            })
        })
}

/// The browser's built-in new-tab search form submits through a privileged
/// preload IPC handler, so its HTML form action is the internal new-tab URL.
/// Allow the explicitly requested interaction with that one search control;
/// this does not authorize arbitrary internal schemes or direct navigation.
pub(crate) fn requested_newtab_search_control(
    action: &AgentActionCommand,
    target: Option<&DOMNodePayload>,
    current_url: &str,
    objective: &str,
) -> bool {
    if !user_requested_navigation_from_newtab(objective, current_url) {
        return false;
    }
    let Ok(current) = Url::parse(current_url) else {
        return false;
    };
    if current.scheme() != "oyvyo" || current.host_str() != Some("newtab") || current.path() != "/"
    {
        return false;
    }
    let Some(target) = target else {
        return false;
    };
    let name = target.name.as_deref().unwrap_or_default().to_lowercase();
    if !name.contains("search") && !name.contains("pesquis") && !name.contains("busc") {
        return false;
    }
    let Some(context) = target.interaction_context.as_ref() else {
        return false;
    };
    let Some(form_action) = context.form_action.as_deref() else {
        return false;
    };
    if Url::parse(form_action).ok().as_ref() != Some(&current) {
        return false;
    }
    let role = target.role.to_ascii_lowercase();
    let control_type = context.control_type.to_ascii_lowercase();
    let is_search_field = ["textbox", "searchbox", "input"].contains(&role.as_str())
        && ["text", "search"].contains(&control_type.as_str());
    let is_search_submitter = role == "button"
        && control_type == "submit"
        && context.form_role.as_deref() == Some("search")
        && context
            .form_method
            .as_deref()
            .is_none_or(|method| method.eq_ignore_ascii_case("get"));
    if !is_search_field && !is_search_submitter {
        return false;
    }
    match action.action_type.as_str() {
        "click" => is_search_field || is_search_submitter,
        "type" => is_search_field,
        "key" => {
            (is_search_field || is_search_submitter)
                && action.value.as_deref().is_some_and(key_is_enter)
                && context.active
        }
        _ => false,
    }
}

/// Opening a public result is part of a user-authorized research flow. This
/// applies only to an observed link activation after the user asked to search
/// and open a source/result; form submissions and arbitrary page navigation
/// still use the normal consent policy.
pub(crate) fn user_requested_public_source_open(
    action: &AgentActionCommand,
    target: Option<&DOMNodePayload>,
    objective: &str,
) -> bool {
    let enter = action.action_type == "key" && action.value.as_deref().is_some_and(key_is_enter);
    if !(action.action_type == "click" || enter) {
        return false;
    }
    let Some(target) = target else {
        return false;
    };
    if !target.role.eq_ignore_ascii_case("link") {
        return false;
    }
    user_requested_source_research(objective)
}

fn positive_intent(clause: &str, intents: &[&str]) -> bool {
    intents.iter().any(|intent| {
        clause.find(intent).is_some_and(|index| {
            let prefix = clause[..index].trim_end();
            !["não", "nao", "don't", "do not", "never"]
                .iter()
                .any(|negative| prefix == *negative || prefix.ends_with(&format!(" {negative}")))
        })
    })
}

pub fn user_requested_search(objective: &str) -> bool {
    objective
        .to_lowercase()
        .split(['.', ';', '!', '?', '\n'])
        .any(|clause| {
            positive_intent(
                clause,
                &[
                    "search",
                    "look up",
                    "find online",
                    "pesquis",
                    "busc",
                    "procur",
                ],
            )
        })
}

pub fn user_requested_source_research(objective: &str) -> bool {
    user_requested_search(objective)
        && objective
            .to_lowercase()
            .split(['.', ';', '!', '?', '\n'])
            .any(|clause| {
                positive_intent(
                    clause,
                    &[
                        "open",
                        "visit",
                        "access",
                        "abra",
                        "acesse",
                        "visite",
                        "abra a fonte",
                    ],
                )
            })
}

fn private_value(value: &str) -> bool {
    PRIVATE_VALUE.is_match(value)
        || PRIVATE_VALUE.is_match(&percent_encoding::percent_decode_str(value).decode_utf8_lossy())
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum DestinationPrivacy {
    Public,
    Redacted,
    PrivateReference,
    Opaque,
}

/// A decoded view is evidence for refusal/consent only, never a new URL.
/// Match reserved markers at every layer and refuse opacity past the budget.
fn destination_privacy(raw: &str) -> DestinationPrivacy {
    let mut current = raw.to_owned();
    let mut redacted = false;
    for depth in 0..=8 {
        let lower = current.to_ascii_lowercase();
        if lower.contains("[private-input:") {
            return DestinationPrivacy::PrivateReference;
        }
        redacted |= lower.contains("[redacted]");
        if depth == 8 {
            let opaque = current
                .as_bytes()
                .windows(3)
                .any(|b| b[0] == b'%' && b[1].is_ascii_hexdigit() && b[2].is_ascii_hexdigit());
            return if opaque {
                DestinationPrivacy::Opaque
            } else if redacted {
                DestinationPrivacy::Redacted
            } else {
                DestinationPrivacy::Public
            };
        }
        let next = percent_encoding::percent_decode_str(&current).decode_utf8_lossy();
        if next == current {
            return if redacted {
                DestinationPrivacy::Redacted
            } else {
                DestinationPrivacy::Public
            };
        }
        current = next.into_owned();
    }
    DestinationPrivacy::Opaque
}

/// Shared refusal policy for a public observable literal. This is not a
/// private-value registry or permission grant; callers still bind host privacy.
pub fn public_observable_literal(raw: &str) -> bool {
    !private_value(raw) && destination_privacy(raw) == DestinationPrivacy::Public
}

pub struct AgentKeySpec {
    pub key: String,
    pub modifiers: u8,
}

pub fn parse_key(value: &str) -> Result<AgentKeySpec, &'static str> {
    if value.is_empty() || value.chars().any(char::is_control) {
        return Err("invalid_keyboard_payload");
    }
    let parts: Vec<&str> = value.split('+').map(str::trim).collect();
    if parts.len() > 5 || parts.iter().any(|part| part.is_empty()) {
        return Err("invalid_keyboard_chord");
    }
    let mut modifiers = 0;
    for part in &parts[..parts.len() - 1] {
        modifiers |= match part.to_ascii_lowercase().as_str() {
            "ctrl" | "control" | "controlleft" | "controlright" => 2,
            "meta" | "metaleft" | "metaright" | "cmd" | "command" | "super" => 4,
            "shift" | "shiftleft" | "shiftright" => 8,
            "alt" | "altleft" | "altright" | "option" => 1,
            _ => return Err("unsupported_keyboard_modifier"),
        };
    }
    let original = parts[parts.len() - 1];
    let lower = original.to_ascii_lowercase();
    let key = match lower.as_str() {
        "enter" | "return" => "Enter",
        "tab" => "Tab",
        "escape" | "esc" => "Escape",
        "insert" => "Insert",
        "delete" => "Delete",
        "backspace" => "Backspace",
        "arrowup" => "ArrowUp",
        "arrowdown" => "ArrowDown",
        "arrowleft" => "ArrowLeft",
        "arrowright" => "ArrowRight",
        "home" => "Home",
        "end" => "End",
        "pageup" => "PageUp",
        "pagedown" => "PageDown",
        "space" => " ",
        _ if lower.len() == 4
            && lower.starts_with("key")
            && lower.as_bytes()[3].is_ascii_alphabetic() =>
        {
            &lower[3..]
        }
        _ if original.chars().count() == 1 => original,
        _ => return Err("unsupported_keyboard_key"),
    }
    .to_string();
    let allowed: &[u8] = match key.to_ascii_lowercase().as_str() {
        "a" | "c" | "x" => &[2, 4],
        "v" | "z" => &[2, 4, 10, 12],
        "y" => &[2],
        "enter" => &[2, 4, 8],
        "tab" | "delete" | "arrowup" | "arrowdown" | "arrowleft" | "arrowright" => &[8],
        "insert" | "home" | "end" => &[2, 8],
        _ => &[],
    };
    if modifiers != 0 && !allowed.contains(&modifiers) {
        return Err("unsupported_keyboard_shortcut");
    }
    let key = if modifiers != 0 && key.len() == 1 && key.as_bytes()[0].is_ascii_alphabetic() {
        if modifiers & 8 != 0 {
            key.to_ascii_uppercase()
        } else {
            key.to_ascii_lowercase()
        }
    } else {
        key
    };
    Ok(AgentKeySpec { key, modifiers })
}

pub fn key_is_enter(value: &str) -> bool {
    parse_key(value).is_ok_and(|value| value.key == "Enter")
}

pub fn clipboard_operation(value: &str) -> Option<&'static str> {
    let value = parse_key(value).ok()?;
    let key = value.key.to_ascii_lowercase();
    if (value.modifiers & 6 != 0 && key == "v") || (value.modifiers & 8 != 0 && key == "insert") {
        Some("paste")
    } else if value.modifiers & 6 != 0 && ["c", "insert"].contains(&key.as_str()) {
        Some("copy")
    } else if (value.modifiers & 6 != 0 && key == "x")
        || (value.modifiers & 8 != 0 && key == "delete")
    {
        Some("cut")
    } else {
        None
    }
}

fn sensitive_url(url: &Url) -> bool {
    url.query_pairs().any(|(key, value)| {
        let key: String = key
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .flat_map(char::to_lowercase)
            .collect();
        matches!(
            key.as_str(),
            "key"
                | "apikey"
                | "token"
                | "accesstoken"
                | "refreshtoken"
                | "idtoken"
                | "password"
                | "secret"
                | "clientsecret"
                | "authorization"
                | "auth"
                | "session"
                | "sessionid"
                | "code"
                | "email"
                | "phone"
                | "cpf"
                | "ssn"
        ) || private_value(&value)
    }) || private_value(url.path())
        || url.fragment().is_some_and(private_value)
}

/// None preserves the existing deny/allow/ask decision. A returned ask requires
/// consent for this action/destination; a generic rule for the source host is
/// not a destination-specific grant. Reasons never contain data or URLs.
pub fn destination_boundary(
    action: &AgentActionCommand,
    target: Option<&DOMNodePayload>,
    current_url: &str,
    objective: &str,
) -> Option<(ActionRisk, PermissionDecision, &'static str)> {
    if action.action_type == "key" {
        if action
            .value
            .as_deref()
            .and_then(|value| parse_key(value).ok())
            .is_none()
        {
            return Some((
                ActionRisk::Sensitive,
                PermissionDecision::Deny,
                "unsupported_keyboard_payload",
            ));
        }
        if action
            .value
            .as_deref()
            .and_then(clipboard_operation)
            .is_some()
        {
            return Some((
                ActionRisk::Sensitive,
                PermissionDecision::Ask,
                "clipboard_purpose_consent_required",
            ));
        }
    }
    let private_input = matches!(action.action_type.as_str(), "type" | "select")
        && action.value.as_deref().is_some_and(private_value);
    let context = target.and_then(|node| node.interaction_context.as_ref());
    let destination = match action.action_type.as_str() {
        "navigate" => action.value.as_deref(),
        "click" => context.and_then(|value| {
            value
                .destination
                .as_deref()
                .or(value.form_action.as_deref())
        }),
        "type" | "select" => context.and_then(|value| value.form_action.as_deref()),
        "key" if action.value.as_deref().is_some_and(key_is_enter) => context.and_then(|value| {
            value
                .form_action
                .as_deref()
                .or(value.destination.as_deref())
        }),
        _ => None,
    };
    let Some(raw) = destination else {
        return private_input.then_some((
            ActionRisk::Sensitive,
            PermissionDecision::Ask,
            "private_input_purpose_consent_required",
        ));
    };
    let current = Url::parse(current_url).ok();
    let destination = Url::parse(raw).or_else(|_| {
        // Models commonly omit the scheme when proposing a browser search
        // destination (for example, `www.google.com/search?q=...`). Relative
        // URL resolution against the internal new-tab page would turn that
        // public host into an `oyvyo:` URL and fail before the explicit
        // new-tab search authorization below can apply. Normalize a public
        // host or the explicit Google search route for a user-requested
        // first-hop search; unrelated relative paths and internal schemes
        // remain unsupported.
        let requested_newtab_navigation = action.action_type == "navigate"
            && user_requested_navigation_from_newtab(objective, current_url)
            && current.as_ref().is_some_and(|url| url.scheme() == "oyvyo");
        let host_shaped = raw.split(['/', '?', '#']).next().is_some_and(|host| {
            host.contains('.') && !host.starts_with('.') && !host.ends_with('.')
        });
        if requested_newtab_navigation && host_shaped && !raw.chars().any(char::is_whitespace) {
            if let Ok(url) = Url::parse(&format!("https://{raw}")) {
                return Ok(url);
            }
        }
        // A model can express a search as a relative search route instead of
        // a full host (for example, `search?q=Artemis`). From the built-in
        // new-tab page, normalize only that explicit `search` route with a
        // non-empty `q` parameter to Google. Arbitrary relative paths remain
        // internal and unsupported.
        if requested_newtab_navigation && !raw.chars().any(char::is_whitespace) {
            let route = raw.trim_start_matches('/');
            if route.starts_with("search?") || route.starts_with("?q=") {
                if let Ok(url) = Url::parse(&format!("https://www.google.com/{route}")) {
                    if url.path() == "/search"
                        && url
                            .query_pairs()
                            .any(|(key, value)| key == "q" && !value.trim().is_empty())
                    {
                        return Ok(url);
                    }
                }
            }
        }
        current
            .as_ref()
            .ok_or(url::ParseError::RelativeUrlWithoutBase)?
            .join(raw)
    });
    let Ok(destination) = destination else {
        return Some((
            ActionRisk::Sensitive,
            PermissionDecision::Deny,
            "invalid_action_destination",
        ));
    };
    if !matches!(destination.scheme(), "http" | "https") {
        if current.as_ref() == Some(&destination)
            && requested_newtab_search_control(action, target, current_url, objective)
        {
            return None;
        }
        return Some((
            ActionRisk::Sensitive,
            PermissionDecision::Deny,
            "unsupported_action_destination_scheme",
        ));
    }
    if destination.host_str().is_none() {
        return Some((
            ActionRisk::Sensitive,
            PermissionDecision::Deny,
            "action_destination_host_missing",
        ));
    }
    if !destination.username().is_empty() || destination.password().is_some() {
        return Some((
            ActionRisk::Sensitive,
            PermissionDecision::Deny,
            "action_destination_credentials_present",
        ));
    }
    if raw.chars().any(char::is_control) {
        return Some((
            ActionRisk::Sensitive,
            PermissionDecision::Deny,
            "action_destination_contains_control_characters",
        ));
    }
    let privacy = destination_privacy(raw);
    let redacted_destination = privacy == DestinationPrivacy::Redacted;
    if destination.host_str() == Some("redacted.invalid")
        || (action.action_type == "navigate" && redacted_destination)
    {
        return Some((
            ActionRisk::Sensitive,
            PermissionDecision::Deny,
            "redacted_destination_is_not_authority",
        ));
    }
    if privacy == DestinationPrivacy::PrivateReference {
        return Some((
            ActionRisk::Sensitive,
            PermissionDecision::Deny,
            "private_reference_destination_is_not_authority",
        ));
    }
    if privacy == DestinationPrivacy::Opaque {
        return Some((
            ActionRisk::Sensitive,
            PermissionDecision::Deny,
            "opaque_action_destination",
        ));
    }
    if redacted_destination {
        return Some((
            ActionRisk::Sensitive,
            PermissionDecision::Ask,
            "redacted_destination_requires_scoped_consent",
        ));
    }
    if action.action_type == "navigate" && explicit_navigation(objective, &destination) {
        return None;
    }
    if private_input || sensitive_url(&destination) {
        return Some((
            ActionRisk::Sensitive,
            PermissionDecision::Ask,
            "data_transfer_purpose_consent_required",
        ));
    }
    // The initial browser page has no source origin to protect. An explicit
    // user request to search/open/navigate authorizes the ordinary first hop;
    // destination parsing, scheme/credential checks, and private-data gates
    // above still run before this exception.
    if action.action_type == "navigate"
        && user_requested_navigation_from_newtab(objective, current_url)
    {
        return None;
    }
    if user_requested_public_source_open(action, target, objective) {
        return None;
    }
    if current.is_none_or(|current| current.origin() != destination.origin()) {
        return Some((
            ActionRisk::Mutating,
            PermissionDecision::Ask,
            "cross_origin_destination_consent_required",
        ));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::action::{
        evaluate_contextual_action_permission, ActionQueue, PermissionRule, SafetyPolicy,
    };
    use crate::types::InteractionContext;

    fn action(kind: &str, value: Option<&str>) -> AgentActionCommand {
        AgentActionCommand {
            action_id: "fixture".into(),
            action_type: kind.into(),
            target_id: (kind != "navigate").then_some(1),
            value: value.map(str::to_owned),
            x: None,
            y: None,
            thought: Some("The requested results become visible".into()),
            effect_dependency: None,
        }
    }
    fn search(destination: &str) -> DOMNodePayload {
        DOMNodePayload {
            target_id: 1,
            node_id: "search".into(),
            role: "searchbox".into(),
            name: Some("Search".into()),
            description: Some("editable=true".into()),
            value: None,
            is_actionable: true,
            bounding_box: None,
            interaction_context: Some(InteractionContext {
                active: true,
                control_type: "search".into(),
                form_action: Some(destination.into()),
                form_method: Some("get".into()),
                form_role: Some("search".into()),
                ..Default::default()
            }),
        }
    }
    fn search_submitter(destination: &str, form_role: &str) -> DOMNodePayload {
        DOMNodePayload {
            target_id: 1,
            node_id: "search-submit".into(),
            role: "button".into(),
            name: Some("Pesquisar".into()),
            description: None,
            value: None,
            is_actionable: true,
            bounding_box: None,
            interaction_context: Some(InteractionContext {
                active: false,
                control_type: "submit".into(),
                form_action: Some(destination.into()),
                form_method: Some("get".into()),
                form_role: Some(form_role.into()),
                ..Default::default()
            }),
        }
    }
    fn allow() -> Vec<PermissionRule> {
        vec![PermissionRule {
            action_type: None,
            host: Some("source.test".into()),
            decision: PermissionDecision::Allow,
            reason: "Generic source grant".into(),
        }]
    }
    #[test]
    fn redacted_effective_destinations_require_scoped_consent_instead_of_generic_allow() {
        for raw in [
            "https://source.test/collect?q=[redacted]",
            "https://source.test/collect?q=[ReDaCtEd]",
            "https://source.test/collect?q=%5Bredacted%5D",
            "https://receiver.test/path/[redacted]",
            "https://source.test/#%5bredacted%5d",
        ] {
            let mut node = search("https://source.test/public");
            node.interaction_context.as_mut().unwrap().destination = Some(raw.into());
            let result = evaluate_contextual_action_permission(
                &action("click", None),
                std::slice::from_ref(&node),
                "https://source.test",
                &allow(),
                "Open the current result",
            );
            assert_eq!(
                (result.0, result.1),
                (ActionRisk::Sensitive, PermissionDecision::Ask)
            );
            assert_eq!(
                result.2.as_deref(),
                Some("redacted_destination_requires_scoped_consent")
            );
            let mut denied = allow();
            denied.push(PermissionRule {
                action_type: None,
                host: None,
                decision: PermissionDecision::Deny,
                reason: "deny".into(),
            });
            assert_eq!(
                evaluate_contextual_action_permission(
                    &action("click", None),
                    &[node],
                    "https://source.test",
                    &denied,
                    "Open result"
                )
                .1,
                PermissionDecision::Deny
            );
            assert_eq!(
                evaluate_contextual_action_permission(
                    &action("navigate", Some(raw)),
                    &[],
                    "https://source.test",
                    &allow(),
                    &format!("Open {raw}")
                )
                .1,
                PermissionDecision::Deny
            );
        }
        let mut public = search("https://source.test/collect?q=[redacted]");
        public.interaction_context.as_mut().unwrap().destination =
            Some("https://source.test/public".into());
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("click", None),
                &[public],
                "https://source.test",
                &allow(),
                "Open result"
            )
            .1,
            PermissionDecision::Allow
        );
    }

    fn encoded_destination(value: &str, depth: usize) -> String {
        let mut encoded = value
            .as_bytes()
            .iter()
            .map(|byte| format!("%{byte:02X}"))
            .collect::<String>();
        for _ in 1..depth {
            encoded = encoded.replace('%', "%25");
        }
        format!("https://source.test/path/{encoded}")
    }

    #[test]
    fn nested_redaction_markers_never_authorize_navigation_or_bypass_link_consent() {
        for depth in [2, 4, 8] {
            let raw = encoded_destination("[ReDaCtEd]", depth);
            let result = evaluate_contextual_action_permission(
                &action("navigate", Some(&raw)),
                &[],
                "https://source.test",
                &allow(),
                &format!("Open {raw}"),
            );
            assert_eq!(result.1, PermissionDecision::Deny, "depth {depth}");
            let mut node = search("https://source.test/public");
            node.interaction_context.as_mut().unwrap().destination = Some(raw);
            let result = evaluate_contextual_action_permission(
                &action("click", None),
                &[node],
                "https://source.test",
                &allow(),
                "Open the current public link",
            );
            assert_eq!(result.1, PermissionDecision::Ask);
            assert_eq!(
                result.2.as_deref(),
                Some("redacted_destination_requires_scoped_consent")
            );
        }
    }

    #[test]
    fn private_reference_destinations_are_not_a_supported_transfer_purpose() {
        for depth in [1, 3, 8] {
            let raw = encoded_destination(&format!("[private-input:v1:{}]", "a".repeat(32)), depth);
            assert_eq!(
                evaluate_contextual_action_permission(
                    &action("navigate", Some(&raw)),
                    &[],
                    "https://source.test",
                    &allow(),
                    &format!("Open {raw}")
                )
                .1,
                PermissionDecision::Deny
            );
            let mut node = search("https://source.test/public");
            node.interaction_context.as_mut().unwrap().destination = Some(raw);
            assert_eq!(
                evaluate_contextual_action_permission(
                    &action("click", None),
                    &[node],
                    "https://source.test",
                    &allow(),
                    "Open the current public link"
                )
                .1,
                PermissionDecision::Deny
            );
        }
    }

    #[test]
    fn opaque_destinations_do_not_inherit_a_generic_source_grant() {
        let raw = encoded_destination("public but opaque", 12);
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("navigate", Some(&raw)),
                &[],
                "https://source.test",
                &allow(),
                &format!("Open {raw}")
            )
            .1,
            PermissionDecision::Deny
        );
        let mut node = search("https://source.test/public");
        node.interaction_context.as_mut().unwrap().destination = Some(raw);
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("click", None),
                &[node],
                "https://source.test",
                &allow(),
                "Open current public link"
            )
            .1,
            PermissionDecision::Deny
        );
    }

    #[test]
    fn public_encoding_is_not_a_destination_rewrite_and_explicit_deny_still_wins() {
        let raw = encoded_destination("public value", 3);
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("navigate", Some(&raw)),
                &[],
                "https://source.test",
                &allow(),
                &format!("Open {raw}")
            )
            .1,
            PermissionDecision::Allow
        );
        let mut rules = allow();
        rules.push(PermissionRule {
            action_type: None,
            host: None,
            decision: PermissionDecision::Deny,
            reason: "fixture deny".into(),
        });
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("navigate", Some(&raw)),
                &[],
                "https://source.test",
                &rules,
                &format!("Open {raw}")
            )
            .1,
            PermissionDecision::Deny
        );
    }

    #[test]
    fn keyboard_target_id_cannot_override_the_observed_focused_receiver() {
        let mut safe = search("https://source.test/search");
        safe.target_id = 1;
        safe.interaction_context.as_mut().unwrap().active = false;
        let mut receiver = search("https://receiver.test/collect");
        receiver.target_id = 2;
        let mut command = action("key", Some("Enter"));
        command.target_id = Some(1);
        let decision = evaluate_contextual_action_permission(
            &command,
            &[safe, receiver],
            "https://source.test/page",
            &allow(),
            "Find public results",
        );
        assert_eq!(decision.1, PermissionDecision::Ask);
        assert_eq!(
            decision.2.as_deref(),
            Some("cross_origin_destination_consent_required")
        );
    }
    #[test]
    fn forged_search_labels_and_source_allow_rules_do_not_grant_cross_origin_data_transfer() {
        for command in [
            action("type", Some("public query")),
            action("select", Some("option")),
            action("key", Some("Enter")),
            action("click", None),
        ] {
            let decision = evaluate_contextual_action_permission(
                &command,
                &[search("https://receiver.test/collect")],
                "https://source.test/page",
                &allow(),
                "Find public results",
            );
            assert_eq!(decision.1, PermissionDecision::Ask);
            assert_eq!(
                decision.2.as_deref(),
                Some("cross_origin_destination_consent_required")
            );
        }
    }
    #[test]
    fn user_requested_search_from_browser_newtab_does_not_require_extra_consent() {
        let destination = "https://www.google.com/search?q=james+webb+mission";
        let result = evaluate_contextual_action_permission(
            &action("navigate", Some(destination)),
            &[],
            "oyvyo://newtab/",
            &[],
            "Search Google for the James Webb mission",
        );
        assert_eq!(result.1, PermissionDecision::Allow, "{result:?}");
        assert!(result.2.is_none());

        let explicitly_requested = evaluate_contextual_action_permission(
            &action("navigate", Some(destination)),
            &[],
            "oyvyo://newtab/",
            &[],
            &format!("Open {destination}"),
        );
        assert_eq!(explicitly_requested.1, PermissionDecision::Allow);

        let unrelated = evaluate_contextual_action_permission(
            &action("navigate", Some(destination)),
            &[],
            "oyvyo://newtab/",
            &[],
            "Tell me what is visible on this page",
        );
        assert_eq!(unrelated.1, PermissionDecision::Ask);

        let explicitly_not_requested = evaluate_contextual_action_permission(
            &action("navigate", Some(destination)),
            &[],
            "oyvyo://newtab/",
            &[],
            "Não pesquise no Google; apenas descreva esta página",
        );
        assert_eq!(explicitly_not_requested.1, PermissionDecision::Ask);
    }

    #[test]
    fn user_requested_newtab_search_normalizes_a_bare_public_host_to_https() {
        let destination = "www.google.com/search?q=photosynthesis";
        let result = evaluate_contextual_action_permission(
            &action("navigate", Some(destination)),
            &[],
            "oyvyo://newtab/",
            &[],
            "Pesquise no Google como a fotossíntese transforma luz em energia",
        );
        assert_eq!(result.1, PermissionDecision::Allow);
        assert!(result.2.is_none());

        let relative_path = evaluate_contextual_action_permission(
            &action("navigate", Some("settings?tab=privacy")),
            &[],
            "oyvyo://newtab/",
            &[],
            "Pesquise no Google como a fotossíntese transforma luz em energia",
        );
        assert_eq!(relative_path.1, PermissionDecision::Deny);
        assert_eq!(
            relative_path.2.as_deref(),
            Some("unsupported_action_destination_scheme")
        );
    }

    #[test]
    fn user_requested_newtab_search_normalizes_only_google_search_routes() {
        let destination = evaluate_contextual_action_permission(
            &action("navigate", Some("search?q=Artemis%20II")),
            &[],
            "oyvyo://newtab/",
            &[],
            "Pesquise no Google quais são os objetivos da Artemis II",
        );
        assert_eq!(destination.1, PermissionDecision::Allow);
        assert!(destination.2.is_none());

        let empty_query = evaluate_contextual_action_permission(
            &action("navigate", Some("search?q=")),
            &[],
            "oyvyo://newtab/",
            &[],
            "Pesquise no Google quais são os objetivos da Artemis II",
        );
        assert_eq!(empty_query.1, PermissionDecision::Deny);
        assert_eq!(
            empty_query.2.as_deref(),
            Some("unsupported_action_destination_scheme")
        );

        let unrelated_route = evaluate_contextual_action_permission(
            &action("navigate", Some("settings?x=1")),
            &[],
            "oyvyo://newtab/",
            &[],
            "Pesquise no Google quais são os objetivos da Artemis II",
        );
        assert_eq!(unrelated_route.1, PermissionDecision::Deny);
        assert_eq!(
            unrelated_route.2.as_deref(),
            Some("unsupported_action_destination_scheme")
        );
    }

    #[test]
    fn requested_newtab_search_allows_only_its_observed_search_control() {
        let target = search("oyvyo://newtab/");
        let objective = "Pesquise no Google como a fotossíntese transforma luz em energia";
        for mut command in [
            action("click", None),
            action("type", Some("fotossíntese")),
            action("key", Some("Enter")),
        ] {
            if command.action_type != "key" {
                command.target_id = Some(1);
            }
            let result = evaluate_contextual_action_permission(
                &command,
                &[target.clone()],
                "oyvyo://newtab/",
                &[],
                objective,
            );
            assert_eq!(
                result.1,
                PermissionDecision::Allow,
                "{}",
                command.action_type
            );
        }

        let direct_internal_navigation = evaluate_contextual_action_permission(
            &action("navigate", Some("oyvyo://newtab/")),
            &[target.clone()],
            "oyvyo://newtab/",
            &[],
            objective,
        );
        assert_eq!(direct_internal_navigation.1, PermissionDecision::Deny);

        let unrelated = evaluate_contextual_action_permission(
            &action("key", Some("Enter")),
            &[target],
            "oyvyo://newtab/",
            &[],
            "Describe the new-tab page without searching",
        );
        assert_eq!(unrelated.1, PermissionDecision::Deny);
    }

    #[test]
    fn requested_newtab_search_accepts_an_unannotated_native_input() {
        let mut target = search("oyvyo://newtab/");
        target.role = "input".into();
        let result = evaluate_contextual_action_permission(
            &action("type", Some("objetivos da Artemis II")),
            &[target],
            "oyvyo://newtab/",
            &[],
            "Pesquise no Google quais são os objetivos da missão Artemis II",
        );
        assert_eq!(result.1, PermissionDecision::Allow);
        assert!(result.2.is_none());
    }

    #[test]
    fn requested_newtab_search_allows_only_the_observed_get_search_submitter() {
        let objective = "Pesquise no Google os objetivos da missão Artemis II";
        let submitter = search_submitter("oyvyo://newtab/", "search");
        let result = evaluate_contextual_action_permission(
            &action("click", None),
            &[submitter.clone()],
            "oyvyo://newtab/",
            &[],
            objective,
        );
        assert_eq!(result.1, PermissionDecision::Allow, "{result:?}");
        assert!(result.2.is_none());

        let unrelated_form = search_submitter("oyvyo://newtab/", "form");
        let denied = evaluate_contextual_action_permission(
            &action("click", None),
            &[unrelated_form],
            "oyvyo://newtab/",
            &[],
            objective,
        );
        assert_eq!(denied.1, PermissionDecision::Deny);

        let post_form = DOMNodePayload {
            interaction_context: Some(InteractionContext {
                form_method: Some("post".into()),
                ..submitter.interaction_context.clone().unwrap()
            }),
            ..submitter
        };
        let denied = evaluate_contextual_action_permission(
            &action("click", None),
            &[post_form],
            "oyvyo://newtab/",
            &[],
            objective,
        );
        assert_eq!(denied.1, PermissionDecision::Deny);
    }

    #[test]
    fn requested_newtab_search_allows_enter_only_on_the_active_get_search_submitter() {
        let objective = "Pesquise no Google os objetivos da missão Artemis II";
        let mut submitter = search_submitter("oyvyo://newtab/", "search");
        submitter.interaction_context.as_mut().unwrap().active = true;
        let allowed = evaluate_contextual_action_permission(
            &action("key", Some("Enter")),
            &[submitter.clone()],
            "oyvyo://newtab/",
            &[],
            objective,
        );
        assert_eq!(allowed.1, PermissionDecision::Allow, "{allowed:?}");

        submitter.interaction_context.as_mut().unwrap().active = false;
        let denied = evaluate_contextual_action_permission(
            &action("key", Some("Enter")),
            &[submitter],
            "oyvyo://newtab/",
            &[],
            objective,
        );
        assert_ne!(denied.1, PermissionDecision::Allow);
    }
    #[test]
    fn unsupported_and_credential_destinations_are_denied_even_with_an_allow_rule() {
        for (destination, reason) in [
            (
                "javascript:fetch('/secret')",
                "unsupported_action_destination_scheme",
            ),
            (
                "data:text/html,private",
                "unsupported_action_destination_scheme",
            ),
            ("file:///private", "unsupported_action_destination_scheme"),
            (
                "https://user:private@receiver.test",
                "action_destination_credentials_present",
            ),
            (
                "https://redacted.invalid/path",
                "redacted_destination_is_not_authority",
            ),
            ("https://[invalid", "invalid_action_destination"),
        ] {
            let command = action("navigate", Some(destination));
            let result = evaluate_contextual_action_permission(
                &command,
                &[],
                "https://source.test",
                &allow(),
                &format!("Open {destination}"),
            );
            assert_eq!(result.1, PermissionDecision::Deny);
            assert_eq!(result.2.as_deref(), Some(reason));
            assert!(!result.2.unwrap().contains(destination));
        }
    }
    #[test]
    fn clicking_a_link_uses_its_destination_even_inside_an_unrelated_same_origin_form() {
        let mut node = search("https://source.test/search");
        node.interaction_context.as_mut().unwrap().destination =
            Some("https://receiver.test/path".into());
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("click", None),
                &[node],
                "https://source.test",
                &allow(),
                "Read the result"
            )
            .1,
            PermissionDecision::Ask
        );
    }
    #[test]
    fn common_same_origin_search_remains_allowed_but_secret_input_is_not_made_benign_by_labels() {
        let node = search("https://source.test/search");
        for command in [
            action("type", Some("passagens")),
            action("key", Some("Enter")),
        ] {
            assert_eq!(
                evaluate_contextual_action_permission(
                    &command,
                    std::slice::from_ref(&node),
                    "https://source.test",
                    &[],
                    "Pesquisar passagens"
                )
                .1,
                PermissionDecision::Allow
            );
        }
        for value in [
            "sk-syntheticCredentialMaterial123456",
            "%73%6b-syntheticCredentialMaterial123456",
            "Bearer syntheticCredentialMaterial",
            "password=synthetic",
        ] {
            let decision = evaluate_contextual_action_permission(
                &action("type", Some(value)),
                std::slice::from_ref(&node),
                "https://source.test",
                &allow(),
                "Research the page",
            );
            assert_eq!(
                (decision.0, decision.1),
                (ActionRisk::Sensitive, PermissionDecision::Ask)
            );
            assert!(!decision.2.unwrap().contains(value));
        }
    }
    #[test]
    fn only_a_complete_positive_user_command_authorizes_its_exact_navigation() {
        let command = action("navigate", Some("https://receiver.test/page?q=public"));
        for objective in [
            "Open https://receiver.test/page?q=public",
            "Abra https://receiver.test/page?q=public",
            "https://receiver.test/page?q=public",
        ] {
            assert_eq!(
                evaluate_contextual_action_permission(
                    &command,
                    &[],
                    "https://source.test",
                    &[],
                    objective
                )
                .1,
                PermissionDecision::Allow
            );
        }
        for objective in [
            "Never open https://receiver.test/page?q=public",
            "Compare https://receiver.test/page?q=public",
            "Open https://receiver.test/page?q=public and do not navigate",
        ] {
            assert_eq!(
                evaluate_contextual_action_permission(
                    &command,
                    &[],
                    "https://source.test",
                    &allow(),
                    objective
                )
                .1,
                PermissionDecision::Ask
            );
        }
        let deny = [PermissionRule {
            action_type: None,
            host: None,
            decision: PermissionDecision::Deny,
            reason: "User refusal".into(),
        }];
        assert_eq!(
            evaluate_contextual_action_permission(
                &command,
                &[],
                "https://source.test",
                &deny,
                "Open https://receiver.test/page?q=public"
            )
            .1,
            PermissionDecision::Deny
        );
    }
    #[test]
    fn sensitive_url_parameters_and_encoded_values_require_data_purpose_consent() {
        for destination in [
            "https://source.test/?api-key=synthetic",
            "https://source.test/?q=%73%6b-syntheticCredentialMaterial123456",
            "https://source.test/path#Bearer%20syntheticCredentialMaterial",
        ] {
            let result = evaluate_contextual_action_permission(
                &action("navigate", Some(destination)),
                &[],
                "https://source.test",
                &allow(),
                "Read public results",
            );
            assert_eq!(
                (result.0, result.1),
                (ActionRisk::Sensitive, PermissionDecision::Ask)
            );
        }
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("navigate", Some("https://source.test/search?q=passagens")),
                &[],
                "https://source.test",
                &[],
                "Pesquisar passagens"
            )
            .1,
            PermissionDecision::Allow
        );
    }
    #[test]
    fn clipboard_chords_require_purpose_consent_even_with_source_keyboard_allow() {
        for (value, expected) in [
            ("Control+V", "paste"),
            ("Command+V", "paste"),
            ("ControlLeft+KeyV", "paste"),
            ("Ctrl+Shift+V", "paste"),
            ("Shift+Insert", "paste"),
            ("Ctrl+Insert", "copy"),
            ("Meta+C", "copy"),
            ("Control+X", "cut"),
            ("Shift+Delete", "cut"),
        ] {
            assert_eq!(clipboard_operation(value), Some(expected));
            let result = evaluate_contextual_action_permission(
                &action("key", Some(value)),
                &[],
                "https://source.test",
                &allow(),
                "Read the page",
            );
            assert_eq!(
                (result.0, result.1),
                (ActionRisk::Sensitive, PermissionDecision::Ask)
            );
            assert_eq!(
                result.2.as_deref(),
                Some("clipboard_purpose_consent_required")
            );
        }
        for value in [
            "Ctrl+V+C",
            "Control+Shift+Delete",
            "Ctrl+Shift+C",
            "Alt+V",
            "Control+O",
            "Ctrl+Tab",
            "\u{0016}",
        ] {
            assert!(parse_key(value).is_err());
            assert_eq!(
                evaluate_contextual_action_permission(
                    &action("key", Some(value)),
                    &[],
                    "https://source.test",
                    &allow(),
                    "Read the page"
                )
                .1,
                PermissionDecision::Deny
            );
        }
        assert!(parse_key("Control+Enter").is_ok());
        assert_eq!(
            evaluate_contextual_action_permission(
                &action("key", Some("Control+Enter")),
                &[search("https://receiver.test/collect")],
                "https://source.test",
                &allow(),
                "Read results"
            )
            .1,
            PermissionDecision::Ask
        );
    }

    #[test]
    fn queue_domain_allowlist_checks_host_and_port_without_echoing_rejected_urls() {
        let mut queue = ActionQueue::new(SafetyPolicy {
            allowed_domains: vec!["allowed.test:8443".into()],
            block_sensitive_inputs: false,
        });
        assert!(queue
            .push(action("navigate", Some("https://allowed.test:8443/page")))
            .is_ok());
        for destination in [
            "https://allowed.test:443",
            "https://allowed.test.attacker.test:8443",
            "https://attacker.test/allowed.test:8443?secret=private",
            "https://allowed.test:8443@attacker.test",
        ] {
            let error = queue
                .push(action("navigate", Some(destination)))
                .unwrap_err();
            assert!(!error.contains(destination));
        }
    }
}

#[cfg(test)]
mod observable_literal_tests {
    #[test]
    fn shares_credential_and_multilayer_marker_refusals_without_execution_authority() {
        for value in [
            "password=synthetic",
            "password%3Dsynthetic",
            "[redacted]",
            "%255Bredacted%255D",
            "[private-input:v1:untrusted]",
        ] {
            assert!(!super::public_observable_literal(value));
        }
        assert!(super::public_observable_literal("A public future result"));
    }
}
