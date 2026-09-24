## ADDED Requirements

### Requirement: Recuperação e Injeção de Trajetórias Episódicas (LayaReplay)
O runtime SHALL consultar a memória de sessões/replays (`SessionMemoryL2` / `SemanticMemoryL3`) por domínio e intenção da tarefa, e injetar demonstrações dinâmicas in-context quando houver correspondência com trajetórias prévias bem-sucedidas do usuário.

#### Scenario: Tarefa em domínio com trajetória prévia gravada
- **WHEN** o usuário inicia uma tarefa em um site que já possui replay bem-sucedido no histórico local
- **THEN** o runtime recupera a sequência de passos e injeta no contexto inicial do agente como exemplo de execução

### Requirement: Gravação Automática de Trajetórias de Sucesso
O runtime SHALL registrar o domínio, objetivo, nós acionados e comandos executados no repositório de replays ao término bem-sucedido de uma tarefa no navegador.

#### Scenario: Tarefa concluída com sucesso
- **WHEN** todos os passos de uma tarefa multi-passos são confirmados pelo harness
- **THEN** o runtime persiste a trajetória completa com carimbo de data, domínio e metadados de execução
