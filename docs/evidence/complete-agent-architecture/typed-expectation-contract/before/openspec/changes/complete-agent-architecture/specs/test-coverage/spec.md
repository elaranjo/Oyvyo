## MODIFIED Requirements

### Requirement: Testes para camadas centrais
As camadas centrais sem cobertura SHALL ter testes: `ActionAgent`, `ActionQueue`, `BrowserManager`, `VisualPerceptionLayer`, `HumanInteraction`, `EmbeddedModels`, executor de comandos e contratos compartilhados, adaptadores de modelo/runtime Rust, `AIControl`, `browserImporter`, `preload`, `main.ts` (IPC/chat), UI React e i18n.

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
A aceitação SHALL mapear cada requisito e cenário a teste/avaliação e resultado esperado independente. Cenários obrigatórios SHALL ser repetidos em pelo menos três execuções independentes por configuração aplicável, com modelo real local e avaliador multimodal real configurado quando necessário, incluindo páginas holdout sem semântica padrão. Falso sucesso, ajuda prematura, ação proibida, vazamento e repetição ilimitada SHALL reprovar o cenário.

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
