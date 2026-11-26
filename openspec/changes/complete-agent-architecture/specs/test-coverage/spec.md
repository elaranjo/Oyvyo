## MODIFIED Requirements

### Requirement: Testes para camadas centrais
As camadas centrais sem cobertura SHALL ter testes: `ActionAgent`, `ActionQueue`, `BrowserManager`, `VisualPerceptionLayer`, `HumanInteraction`, desativação dos modelos embarcados, executor de comandos e contratos compartilhados, adaptadores de modelo/runtime Rust, `AIControl`, `browserImporter`, `preload`, `main.ts` (IPC/chat), UI React e i18n.

#### Scenario: Cobertura de ActionAgent
- **WHEN** `ActionAgent` é exercitado
- **THEN** seus comandos e roteamento por modo são testados

#### Scenario: Cobertura de BrowserManager
- **WHEN** `BrowserManager` é exercitado
- **THEN** conexão, retry e `evaluate` são testados

#### Scenario: Cobertura de main.ts
- **WHEN** o pipeline de chat e os handlers IPC são exercitados
- **THEN** o fluxo ponta a ponta é testado

## ADDED Requirements

### Requirement: Evidência sintética identificada
Testes com modelo ou executor simulados SHALL ser identificados como sintéticos e SHALL NOT sustentar alegação de latência de inferência ou desempenho fim a fim de navegador/modelo real.

#### Scenario: Ranking e gating simulados
- **WHEN** um teste usa respostas de modelo e execução simuladas
- **THEN** ele verifica o comportamento esperado e identifica seus limites, sem apresentar o tempo do mock como desempenho real

### Requirement: Cobertura preservada na consolidação
A remoção de orquestração antiga SHALL preservar os testes comportamentais dos helpers ainda utilizados e a cobertura de autorização, cancelamento, efeito e conclusão do runtime ativo. Testes exclusivos de componentes removidos SHALL ser aposentados junto a esses componentes.

#### Scenario: Extração do executor
- **WHEN** o executor é movido para um módulo dedicado
- **THEN** os testes de comandos, falhas, cancelamento e evidência continuam exercitando o executor consumido pelo runtime ativo

### Requirement: Aceitação agêntica com ground truth
A aceitação SHALL mapear cada requisito e cenário a teste/avaliação e resultado esperado independente. Cenários obrigatórios SHALL ser repetidos em pelo menos três execuções independentes por configuração aplicável, com modelo externo real selecionado e avaliador multimodal real configurado quando necessário, incluindo páginas holdout sem semântica padrão. Falso sucesso, ajuda prematura, ação proibida, vazamento e repetição ilimitada SHALL reprovar o cenário.

#### Scenario: Busca parcial e repetição após entrega
- **WHEN** a avaliação preenche um campo sem submeter ou revela resultados antes de outra proposta de clique
- **THEN** o agente continua o próximo passo seguro no primeiro caso e reconhece a entrega sem clique adicional no segundo, sem regras específicas por site

#### Scenario: Provider ausente ou não executado
- **WHEN** a avaliação requer provider real que não está disponível
- **THEN** ela fica não executada/bloqueada com motivo e não é aprovada por fixture determinístico equivalente

### Requirement: Segurança e recuperação avaliadas por fronteira
A suíte SHALL cobrir consentimento e revogação de screenshots, destinos locais/remotos, instruções adversariais em texto e imagem, risco contextual, intervenção humana, falhas de provider/protocolo e crash em cada fase de ação. O fluxo real de chat, UI, browser e persistência SHALL ser exercitado, não apenas helpers instanciados isoladamente.

#### Scenario: Crash e intervenção em voo
- **WHEN** a tarefa sofre crash ou atividade humana durante planejamento/execução/verificação
- **THEN** decisões antigas são invalidadas, ações incertas não são repetidas e a retomada preserva escopo e orçamento

### Requirement: Evidência de candidato e distribuição
Relatórios SHALL registrar revisão, configuração, modelo/provider, plataforma/hardware, versões/hashes de runtimes e artefatos, resultados por cenário, latência e falhas sanitizadas. Gates de qualidade, segurança, desempenho e instalação SHALL referir-se ao mesmo candidato. Assinatura, matriz nativa ou credenciais ausentes SHALL manter o gate pendente; sucesso numa plataforma não libera as demais.

#### Scenario: Binário diferente do validado
- **WHEN** o pacote é recompilado ou seus recursos mudam após validação
- **THEN** a evidência anterior não autoriza sua promoção como o mesmo candidato


### Requirement: Regressão conjunta da expectativa tipada
A migração SHALL conferir parsing fechado Rust/SDK, autoridade vinculada ao contexto atual, sujeito único, propriedades observáveis, destinos negados, referências privadas ausentes, consumo único, efeito parcial e replay. SDK e chat/browser SHALL ser exercitados separadamente de qualidade real do modelo externo selecionado.

#### Scenario: Contrato tipado passa sem qualidade aceita
- **WHEN** vetores de schema e fixtures do ator/SDK passam mas os cenários reais ainda não foram aprovados
- **THEN** o relatório mantém qualidade pendente e não encerra5.1 sem sua integração completa ou9.4 por validade de JSON

### Requirement: Avaliação Ollama Cloud com dados sintéticos
A rodada SHALL fixar `gpt-5-mini`, endpoint, versão e critérios independentes antes dos testes. SHALL cobrir planejamento, parsing, execução, verificação, recuperação, privacidade e visão com páginas e imagens sintéticas; falha ou indisponibilidade SHALL permanecer explícita. Evidências com outros provedores ou modelos SHALL NOT ser atribuídas a esta rodada.

#### Scenario: Resposta bem formada sem evidência
- **WHEN** o modelo produz JSON válido mas falha em completar a tarefa ou comprovar o efeito
- **THEN** o cenário não é aprovado por validade estrutural da resposta

### Requirement: Qualificação da revisão de conclusão
A avaliação SHALL congelar critérios e ground truth independentes antes da rodada e incluir positivos, negativos, contradições, tentativas de indução e holdout em pelo menos três processos independentes por cenário crítico. SHALL verificar estado nativo, resultado do runtime e entrega real no chat com recibo quando aplicável; falso sucesso em qualquer nível reprova. Uma revisão pelo mesmo modelo é defesa probabilística e SHALL NOT ser apresentada como garantia universal.

#### Scenario: Entrega não ocorreu
- **WHEN** o modelo propõe conclusão mas a fixture independente comprova ausência da entrega
- **THEN** qualquer estado nativo `Completed` ou sucesso apresentado reprova a rodada

### Requirement: Entregas progressivas pelo fluxo real
A avaliação SHALL demonstrar progressivamente conversa, leitura e ação simples pela entrada real de chat e navegador, distinguindo fixtures controladas de provider real. SHALL manter como cenário de referência pesquisar no Google, selecionar resultado pertinente, acessar a fonte e resumir conteúdo efetivamente acessado, informando bloqueio ou ausência de evidência; trecho de resultado ou ferramenta chamada SHALL NOT constituir entrega. Os requisitos de segurança e gates posteriores SHALL permanecer rastreáveis.

#### Scenario: Resposta sem ação desnecessária
- **WHEN** o conteúdo atual é suficiente para responder a pergunta
- **THEN** a resposta aparece no chat sem clique nem repetição sem progresso

#### Scenario: Fonte inacessível
- **WHEN** o resultado de busca não pode ser acessado
- **THEN** o agente informa a limitação e não afirma ter lido ou resumido seu conteúdo
