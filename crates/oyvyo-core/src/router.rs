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
