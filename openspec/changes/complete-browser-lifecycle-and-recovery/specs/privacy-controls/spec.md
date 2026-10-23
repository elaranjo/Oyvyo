## ADDED Requirements

### Requirement: Abertura privada cria sessão temporária funcional

O comando de janela privada SHALL abrir uma janela identificada como privada com partição não persistente, ações de aba e políticas de segurança já configuradas; MUST NOT confirmar sucesso se a janela não foi aberta.

#### Scenario: Abre janela privada
- **WHEN** o usuário escolhe nova janela privada
- **THEN** pode navegar e receber downloads/permissões do contexto privado sem compartilhar cookies ou histórico persistente com o perfil comum

#### Scenario: Encerra último contexto privado
- **WHEN** a última janela privada fecha e a política de downloads privados é resolvida
- **THEN** os dados temporários, sugestões e permissões daquela sessão são descartados sem afetar perfil comum
