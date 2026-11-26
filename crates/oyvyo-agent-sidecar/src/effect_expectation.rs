//! Shape and privacy checks for the exact public effect expectation. These
//! lexical guards do not establish semantic correctness or verified delivery.
use oyvyo_core::types::AgentActionCommand;
const MAX_EFFECT_SCALARS: usize = 160;

pub(super) fn for_action(action: &mut AgentActionCommand) -> Result<(), &'static str> {
    let raw = action
        .thought
        .as_deref()
        .ok_or("action requires an effect expectation")?;
    if raw.is_empty()
        || raw.chars().take(MAX_EFFECT_SCALARS + 1).count() > MAX_EFFECT_SCALARS
        || raw.contains('\0')
    {
        return Err("action expectation exceeds the 160 character contract or is invalid");
    }
    let public = sanitize(raw);
    if public.chars().count() > MAX_EFFECT_SCALARS {
        return Err("sanitized action expectation exceeds the 160 character contract");
    }
    if !has_distinct_public_terms(action, &public) {
        return Err("action must include a specific public expected effect distinct from its command and input");
    }
    action.thought = Some(public);
    Ok(())
}

fn has_distinct_public_terms(action: &AgentActionCommand, thought: &str) -> bool {
    const NON_EVIDENCE_TERMS: &[&str] = &[
        "redacted", "the", "a", "an", "to", "and", "that", "this", "will", "should", "after", "is",
        "are", "be", "then", "o", "os", "as", "de", "da", "do", "para", "e", "que", "será", "sera",
        "depois", "em", "na", "no", "button", "field", "input", "option", "link", "control",
        "page", "botão", "campo", "opção", "link", "controle", "página",
    ];
    let command_terms = std::iter::once(action.action_type.as_str())
        .chain(action.value.as_deref().into_iter())
        .flat_map(|value| {
            value
                .split(|character: char| !character.is_alphanumeric())
                .filter(|token| !token.is_empty())
                .map(str::to_lowercase)
        })
        .collect::<std::collections::HashSet<_>>();
    let distinct_terms = thought
        .split(|character: char| !character.is_alphanumeric())
        .map(str::to_lowercase)
        .filter(|token| !token.is_empty())
        .filter(|token| !NON_EVIDENCE_TERMS.contains(&token.as_str()))
        .filter(|token| !command_terms.contains(token))
        .collect::<std::collections::HashSet<_>>();
    distinct_terms.len() >= 2
}

pub(super) fn sanitize(value: &str) -> String {
    value
        .split_whitespace()
        .map(|token| {
            if token.contains('@')
                || token
                    .chars()
                    .filter(|character| character.is_numeric())
                    .count()
                    >= 5
            {
                "[redacted]"
            } else {
                token
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;
    fn proposal(thought: Option<&str>) -> AgentActionCommand {
        serde_json::from_value(serde_json::json!({"action_type":"click","target_id":7,"x":null,"y":null,"value":null,"thought":thought})).unwrap()
    }
    #[test]
    fn rejects_absent_blank_nul_and_command_only_expectations() {
        for value in [
            None,
            Some(""),
            Some("  \t "),
            Some("Public\0 result visible"),
            Some("Click the field"),
        ] {
            assert!(for_action(&mut proposal(value)).is_err());
        }
    }
    #[test]
    fn rejects_effect_present_only_beyond_the_public_limit_without_modifying_proposal() {
        let raw = "click field input button ".repeat(8) + "Requested results become visible";
        let mut action = proposal(Some(&raw));
        assert!(for_action(&mut action).is_err());
        assert_eq!(action.thought.as_deref(), Some(raw.as_str()));
    }
    #[test]
    fn checks_the_public_redacted_text_instead_of_the_private_original() {
        for raw in [
            "user@public.test receipt@public.test",
            "12345 67890",
            "[redacted] [redacted]",
        ] {
            assert!(for_action(&mut proposal(Some(raw))).is_err());
        }
    }
    #[test]
    fn rejects_sanitizer_expansion_instead_of_cutting_off_the_effect() {
        let raw = "a@b ".repeat(25) + "Results become visible";
        assert!(raw.chars().count() < 160);
        assert!(sanitize(&raw).chars().count() > 160);
        assert!(for_action(&mut proposal(Some(&raw))).is_err());
    }
    #[test]
    fn repeated_spelling_is_not_two_distinct_public_terms() {
        for raw in [
            "result result",
            "RESULT result",
            "receipt [redacted] receipt",
        ] {
            assert!(for_action(&mut proposal(Some(raw))).is_err());
        }
    }
    #[test]
    fn uses_the_same_canonical_public_expectation_for_the_action() {
        let mut action = proposal(Some("  Public  receipt\tuser@public.test is available  "));
        for_action(&mut action).unwrap();
        assert_eq!(
            action.thought.as_deref(),
            Some("Public receipt [redacted] is available")
        );
        let original = action.thought.clone();
        for_action(&mut action).unwrap();
        assert_eq!(action.thought, original);
    }
    #[test]
    fn accepts_160_unicode_scalars_and_rejects_161_without_slicing_characters() {
        let prefix = "Requested results become visible ";
        let exact = prefix.to_owned() + &"🦜".repeat(160 - prefix.chars().count());
        assert!(exact.len() > 160);
        let mut action = proposal(Some(&exact));
        for_action(&mut action).unwrap();
        assert_eq!(action.thought.as_deref(), Some(exact.as_str()));
        assert!(for_action(&mut proposal(Some(&(exact + "🦜")))).is_err());
    }
    #[test]
    fn input_terms_cannot_count_as_the_two_distinct_effect_terms() {
        let mut action = proposal(Some("Type public query"));
        action.action_type = "type".into();
        action.value = Some("public query".into());
        assert!(for_action(&mut action).is_err());
        action.thought = Some("Requested results become visible".into());
        for_action(&mut action).unwrap();
    }
}
