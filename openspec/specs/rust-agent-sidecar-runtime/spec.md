# rust-agent-sidecar-runtime Specification

## Purpose

Definir o runtime agêntico isolado, supervisionado e distribuível que preserva escopo, segurança e recuperação em cada plataforma suportada pelo navegador.

## Requirements

### Requirement: Serviço independente e não bloqueante
O serviço agêntico SHALL iniciar e encerrar sob supervisão do navegador, informar prontidão por capacidade e não bloquear abertura ou navegação durante falha ou preparação de modelos. Reinícios SHALL ser limitados por backoff e SHALL NOT repetir requisições com possível efeito já aplicado.

#### Scenario: Binário ausente ou incompatível
- **WHEN** o runtime não inicia ou anuncia contrato incompatível
- **THEN** o navegador permanece operável, mostra a indisponibilidade e não cria um executor legado alternativo

### Requirement: Protocolo privado e correlacionado
Pedidos, eventos, avaliações e resultados SHALL usar contrato versionado, capacidades negociadas, IDs, ordenação, limites de bytes/fila/prazo e cancelamento. Comandos SHALL ser vinculados a perfil, aba, revisão do objetivo e observação atual. Diagnósticos SHALL permanecer separados do canal de protocolo e sem dados brutos sensíveis.

#### Scenario: Resposta obsoleta ou de outro perfil
- **WHEN** uma resposta não corresponde ao pedido, revisão, geração ou escopo
- **THEN** o runtime rejeita seu efeito sobre estado e execução e registra um motivo sanitizado

#### Scenario: Operação lenta e cancelamento
- **WHEN** um modelo está lento e o usuário cancela a tarefa
- **THEN** cancelamento e controle permanecem responsivos dentro de prazo configurado, sem confundir inferência lenta com autorização para repetir uma ação

### Requirement: Persistência operacional recuperável
O runtime SHALL usar persistência versionada, transacional, limitada e isolada por perfil para checkpoints duráveis, com migração recuperável e exclusão. Aprovações antigas e resultados desconhecidos SHALL NOT ser convertidos em autorização válida após reinício.

#### Scenario: Escrita interrompida ou versão inválida
- **WHEN** a gravação de checkpoint é interrompida ou um esquema incompatível é encontrado
- **THEN** o sistema mantém o último estado íntegro ou declara recuperação indisponível, sem inventar conclusão ou executar replay

### Requirement: Distribuição nativa comprovada por alvo
Os alvos macOS arm64, Windows x64 e Linux x64 SHALL incluir sidecar compatível com licenças, versões, hashes e permissões verificáveis. O browser SHALL iniciar sem toolchain ou provedor externo pré-instalado e informar indisponibilidade do agente quando o provider não estiver disponível; o candidato ativo não exige runtimes ou pesos embarcados. Assinatura/notarização aplicável e instalação limpa SHALL ser comprovadas para os mesmos artefatos aceitos.

#### Scenario: Ambiente limpo
- **WHEN** o candidato é instalado num alvo sem Node, Rust, Cargo, llama.cpp ou Ollama
- **THEN** o browser abre e inicia o sidecar sem preparar pesos; o agente informa indisponibilidade enquanto não houver provedor externo configurado e acessível

#### Scenario: Alvo sem evidência
- **WHEN** assinatura ou instalação limpa não foram verificadas naquele alvo
- **THEN** esse alvo permanece pendente para release; execução cross-host ou pacote sem assinatura não substitui o aceite nativo

### Requirement: Orçamento de recursos medido
O serviço SHALL limitar filas, inferências, memória de contexto, workers e retenção de imagens. Startup frio/quente, latência p50/p95, CPU e memória agregada SHALL ser medidos por alvo com baseline e budgets versionados.

#### Scenario: Regressão ou carga prolongada
- **WHEN** a carga excede budgets aceitos ou mantém crescimento após liberar tarefas/visão
- **THEN** o gate de desempenho falha com medição rastreável, sem usar tempos de mocks como substituto

### Requirement: Negociação privada de expectativa tipada
SDK e ator SHALL negociar agent.typed-effect-expectation.v1 antes de planejar/admitir mutações pelo contrato tipado. O parsing SHALL ser fechado e limitado; IDs/escopo/proveniência SHALL ser vinculados pelo ator. Checkpoint antigo SHALL permanecer histórico e exigir observação/reconciliação atual, sem autorização, predicado ou replay inventado. Referências privadas SHALL permanecer efêmeras e exigir reentrada se ausentes.

#### Scenario: Par sem capacidade tipada
- **WHEN** um dos pares não anuncia ou não valida a capacidade tipada
- **THEN** não há admissão silenciosa do contrato novo nem tradução automática de expectativa textual antiga
