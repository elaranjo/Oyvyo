//! Closed contract for interpreting what the user expects the browser assistant
//! to deliver. This is a proposal about intent, not permission to perform it.

use serde::{Deserialize, Serialize};

const MAX_OBJECTIVE_BYTES: usize = 16 * 1024;
const MAX_DELIVERIES: usize = 16;
const MAX_CLARIFICATION_BYTES: usize = 2 * 1024;

/// Ordered outcomes requested by the user. Order is significant for mixed work.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IntentDelivery {
    Conversation,
    ReadCurrentPage,
    SearchWeb,
    OpenSource,
    BrowserAction,
}

/// Context the classifier says is needed to satisfy the request.
/// These values identify sources; they do not contain or authorize access to them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum IntentContext {
    ConversationHistory,
    CurrentPage,
    ExternalSources,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct IntentAssessment {
    pub schema_version: u8,
    /// Exact user objective, retained separately from the classifier's breakdown.
    pub objective: String,
    /// Ordered deliverables; a mixed request must keep every requested stage.
    pub deliveries: Vec<IntentDelivery>,
    /// Context requirements only. Permission decisions are made by the runtime.
    pub required_context: Vec<IntentContext>,
    /// When present, no unresolved delivery may execute until the user answers.
    pub clarification: Option<String>,
}

impl IntentAssessment {
    /// Validate a provider response before it is admitted to an execution path.
    pub fn validate(&self) -> Result<(), &'static str> {
        if self.schema_version != 1 {
            return Err("unsupported_intent_assessment_version");
        }
        if self.objective.trim().is_empty()
            || self.objective.len() > MAX_OBJECTIVE_BYTES
            || self.objective.contains('\0')
        {
            return Err("invalid_intent_objective");
        }
        if self.deliveries.is_empty() || self.deliveries.len() > MAX_DELIVERIES {
            return Err("invalid_intent_deliveries");
        }
        for (index, delivery) in self.deliveries.iter().enumerate() {
            if self.deliveries[..index].contains(delivery) {
                return Err("duplicate_intent_delivery");
            }
        }
        if self.required_context.len() > 3 {
            return Err("invalid_intent_context");
        }
        for (index, context) in self.required_context.iter().enumerate() {
            if self.required_context[..index].contains(context) {
                return Err("duplicate_intent_context");
            }
        }

        let needs = |required| self.required_context.contains(&required);
        for delivery in &self.deliveries {
            let satisfied = match delivery {
                IntentDelivery::Conversation => true,
                IntentDelivery::ReadCurrentPage => {
                    needs(IntentContext::CurrentPage)
                        || (needs(IntentContext::ExternalSources)
                            && self.deliveries.contains(&IntentDelivery::OpenSource))
                }
                IntentDelivery::SearchWeb => needs(IntentContext::ExternalSources),
                IntentDelivery::OpenSource => needs(IntentContext::ExternalSources),
                IntentDelivery::BrowserAction => {
                    needs(IntentContext::CurrentPage) || needs(IntentContext::ExternalSources)
                }
            };
            if !satisfied {
                return Err("intent_context_does_not_support_delivery");
            }
        }

        // Context is a request for evidence, not a permission. Reject context
        // that no requested delivery needs so a conversation cannot silently
        // turn into page observation or external research.
        for context in &self.required_context {
            let used = match context {
                IntentContext::ConversationHistory => {
                    self.deliveries.contains(&IntentDelivery::Conversation)
                }
                IntentContext::CurrentPage => self.deliveries.iter().any(|delivery| {
                    matches!(
                        delivery,
                        IntentDelivery::ReadCurrentPage | IntentDelivery::BrowserAction
                    )
                }),
                IntentContext::ExternalSources => self.deliveries.iter().any(|delivery| {
                    matches!(
                        delivery,
                        IntentDelivery::SearchWeb
                            | IntentDelivery::OpenSource
                            | IntentDelivery::BrowserAction
                    )
                }),
            };
            if !used {
                return Err("intent_context_does_not_support_delivery");
            }
        }

        if let Some(question) = &self.clarification {
            if question.trim().is_empty()
                || question.len() > MAX_CLARIFICATION_BYTES
                || question.contains('\0')
            {
                return Err("invalid_intent_clarification");
            }
        }
        Ok(())
    }

    pub fn from_json(json: &str) -> Result<Self, &'static str> {
        let assessment: Self =
            serde_json::from_str(json).map_err(|_| "invalid_intent_assessment")?;
        assessment.validate()?;
        Ok(assessment)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn assessment(
        objective: &str,
        deliveries: Vec<IntentDelivery>,
        required_context: Vec<IntentContext>,
        clarification: Option<&str>,
    ) -> IntentAssessment {
        IntentAssessment {
            schema_version: 1,
            objective: objective.into(),
            deliveries,
            required_context,
            clarification: clarification.map(str::to_owned),
        }
    }

    #[test]
    fn accepts_conversation_without_page_context() {
        let value = assessment(
            "Explique o que é o Aether-Browser.",
            vec![IntentDelivery::Conversation],
            vec![],
            None,
        );
        assert_eq!(value.validate(), Ok(()));

        let unsolicited_page = assessment(
            "Explique o que é o Aether-Browser.",
            vec![IntentDelivery::Conversation],
            vec![IntentContext::CurrentPage],
            None,
        );
        assert_eq!(
            unsolicited_page.validate(),
            Err("intent_context_does_not_support_delivery")
        );
    }

    #[test]
    fn accepts_page_reading_with_current_page_context() {
        let value = assessment(
            "Resuma esta página.",
            vec![IntentDelivery::ReadCurrentPage],
            vec![IntentContext::CurrentPage],
            None,
        );
        assert_eq!(value.validate(), Ok(()));
    }

    #[test]
    fn accepts_search_open_and_later_read_from_an_empty_newtab_with_external_context() {
        let value = assessment(
            "Pesquise uma resposta no Google, abra uma fonte, leia e faça um resumo.",
            vec![
                IntentDelivery::SearchWeb,
                IntentDelivery::OpenSource,
                IntentDelivery::ReadCurrentPage,
            ],
            vec![IntentContext::ExternalSources],
            None,
        );
        assert_eq!(value.validate(), Ok(()));

        let read_without_source = assessment(
            "Leia a página atual.",
            vec![IntentDelivery::ReadCurrentPage],
            vec![IntentContext::ExternalSources],
            None,
        );
        assert_eq!(
            read_without_source.validate(),
            Err("intent_context_does_not_support_delivery")
        );
    }

    #[test]
    fn accepts_action_with_browser_context_without_granting_permission() {
        let value = assessment(
            "Abra a aba seguinte.",
            vec![IntentDelivery::BrowserAction],
            vec![IntentContext::CurrentPage],
            None,
        );
        assert_eq!(value.validate(), Ok(()));
        let wire = serde_json::to_value(value).unwrap();
        assert!(wire.get("permissions").is_none());
    }

    #[test]
    fn preserves_ordered_mixed_deliveries() {
        let value = assessment(
            "Leia a notícia e depois abra a página da fonte.",
            vec![
                IntentDelivery::SearchWeb,
                IntentDelivery::OpenSource,
                IntentDelivery::ReadCurrentPage,
                IntentDelivery::Conversation,
            ],
            vec![IntentContext::ExternalSources, IntentContext::CurrentPage],
            None,
        );
        let wire = serde_json::to_string(&value).unwrap();
        let parsed = IntentAssessment::from_json(&wire).unwrap();
        assert_eq!(parsed, value);
    }

    #[test]
    fn represents_ambiguity_as_a_question_not_an_action() {
        let value = assessment(
            "Encontre uma opção boa.",
            vec![IntentDelivery::SearchWeb],
            vec![IntentContext::ExternalSources],
            Some("Que tipo de opção você quer encontrar?"),
        );
        assert_eq!(value.validate(), Ok(()));
        assert!(value.clarification.is_some());
    }

    #[test]
    fn rejects_incomplete_unknown_or_authority_bearing_contracts() {
        let mut value = assessment(
            "Leia esta página.",
            vec![IntentDelivery::ReadCurrentPage],
            vec![],
            None,
        );
        assert_eq!(
            value.validate(),
            Err("intent_context_does_not_support_delivery")
        );

        value.required_context = vec![IntentContext::CurrentPage, IntentContext::CurrentPage];
        assert_eq!(value.validate(), Err("duplicate_intent_context"));

        let with_permission = json!({
            "schema_version": 1,
            "objective": "Clique em continuar.",
            "deliveries": ["browser_action"],
            "required_context": ["current_page"],
            "clarification": null,
            "permissions": "allow_all"
        });
        assert_eq!(
            IntentAssessment::from_json(&with_permission.to_string()),
            Err("invalid_intent_assessment")
        );
    }

    #[test]
    fn rejects_duplicate_deliveries_without_reordering_valid_mixed_work() {
        let duplicate = assessment(
            "Pesquise e resuma.",
            vec![IntentDelivery::SearchWeb, IntentDelivery::SearchWeb],
            vec![IntentContext::ExternalSources],
            None,
        );
        assert_eq!(duplicate.validate(), Err("duplicate_intent_delivery"));

        let mixed = assessment(
            "Pesquise, leia e responda.",
            vec![
                IntentDelivery::SearchWeb,
                IntentDelivery::OpenSource,
                IntentDelivery::ReadCurrentPage,
                IntentDelivery::Conversation,
            ],
            vec![
                IntentContext::ExternalSources,
                IntentContext::CurrentPage,
                IntentContext::ConversationHistory,
            ],
            None,
        );
        assert_eq!(
            IntentAssessment::from_json(&serde_json::to_string(&mixed).unwrap()).unwrap(),
            mixed
        );
    }

    #[test]
    fn rejects_empty_objective_delivery_and_clarification() {
        let mut value = assessment("  ", vec![IntentDelivery::Conversation], vec![], None);
        assert_eq!(value.validate(), Err("invalid_intent_objective"));
        value = assessment("Oi", vec![], vec![], None);
        assert_eq!(value.validate(), Err("invalid_intent_deliveries"));
        value = assessment("Oi", vec![IntentDelivery::Conversation], vec![], Some("  "));
        assert_eq!(value.validate(), Err("invalid_intent_clarification"));
    }
}
