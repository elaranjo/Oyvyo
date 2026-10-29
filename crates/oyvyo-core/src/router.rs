use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum IntentRoute {
    /// Resposta direta ou ação atômica imediata (local Coder)
    DirectLocalAction,
    /// Meta ambígua com múltiplos critérios (requer escalonamento para nuvem / Ollama macro-planejador)
    ComplexCloudEscalation,
    /// Conversa comum sem interação com a página
    DirectChat,
}

pub struct HeuristicIntentRouter {
    pub is_cloud_enabled: bool,
}

impl HeuristicIntentRouter {
    pub fn new(is_cloud_enabled: bool) -> Self {
        Self { is_cloud_enabled }
    }

    /// Classifies a narrow intent route using deterministic text heuristics, not Laya inference.
    pub fn classify_instruction(&self, instruction: &str) -> IntentRoute {
        let text_lower = instruction.trim().to_lowercase();

        // Keep the fast chat route narrow: a greeting followed by a browser
        // instruction must still reach the page-action path.
        let normalized = text_lower.trim_matches(|character: char| {
            character.is_whitespace() || matches!(character, '!' | '?' | '.' | ',' | ';' | ':')
        });
        if matches!(
            normalized,
            "olá"
                | "ola"
                | "oi"
                | "quem é você"
                | "obrigado"
                | "obrigada"
                | "bom dia"
                | "boa tarde"
                | "boa noite"
        ) {
            return IntentRoute::DirectChat;
        }

        // Palavras-chave que sinalizam complexidade de múltiplos critérios / trade-off
        let complex_keywords = [
            "melhor custo-benefício",
            "pesquise e encontre",
            "compare os preços",
            "mais barato com",
            "analise as opções",
            "planeje",
            "reserve o melhor",
        ];

        let is_complex = complex_keywords.iter().any(|k| text_lower.contains(k));

        if is_complex {
            if self.is_cloud_enabled {
                IntentRoute::ComplexCloudEscalation
            } else {
                // Degradação graciosa para heurísticas locais se a nuvem não estiver ativa
                IntentRoute::DirectLocalAction
            }
        } else {
            IntentRoute::DirectLocalAction
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_classify_direct_chat() {
        let router = HeuristicIntentRouter::new(true);
        assert_eq!(router.classify_instruction("Olá!"), IntentRoute::DirectChat);
        assert_eq!(
            router.classify_instruction("Oi, clique no botão Entrar"),
            IntentRoute::DirectLocalAction
        );
    }

    #[test]
    fn test_classify_direct_action() {
        let router = HeuristicIntentRouter::new(true);
        assert_eq!(
            router.classify_instruction("Clique no botão Entrar"),
            IntentRoute::DirectLocalAction
        );
    }

    #[test]
    fn test_classify_complex_escalation() {
        let router_cloud = HeuristicIntentRouter::new(true);
        assert_eq!(
            router_cloud
                .classify_instruction("pesquise e encontre a melhor opção custo-benefício de voo"),
            IntentRoute::ComplexCloudEscalation
        );

        let router_no_cloud = HeuristicIntentRouter::new(false);
        assert_eq!(
            router_no_cloud
                .classify_instruction("pesquise e encontre a melhor opção custo-benefício de voo"),
            IntentRoute::DirectLocalAction // Graceful fallback to local
        );
    }
}
