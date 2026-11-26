## Purpose

Define um contrato `ModelClient` coerente entre todos os backends de modelo (Ollama, Anthropic, Gemini, Embedded) e garante que o backend Embedded seja funcional ou removido da seleção de provider.

## Requirements

### Requirement: Contrato ModelClient uniforme
Backends SHALL expor capacidades e resultados tipados compatíveis com seu papel, sem casts que escondam ausência de suporte. Progresso incremental SHALL ser opcional; ações e avaliações SHALL ser interpretadas somente após uma resposta estruturada final válida. Grounding de imagem SHALL ser distinto de raciocínio sobre sua consequência.

#### Scenario: Backend implementa a interface
- **WHEN** um backend é registrado
- **THEN** suas operações e capacidades são validadas antes de receber uma solicitação

#### Scenario: Backend sem suporte a visão
- **WHEN** um backend não aceita imagens
- **THEN** ele pode avaliar evidência textual suficiente, mas não recebe imagem nem se apresenta como verificador visual

#### Scenario: Backend Embedded com visão multimodal
- **WHEN** o modelo visual embarcado e seu projetor estão verificados
- **THEN** ele realiza grounding real da imagem atual sem assumir a função de avaliador visual geral

#### Scenario: Backend com streaming
- **WHEN** um backend fornece eventos incrementais
- **THEN** eles informam progresso e não disparam ações antes da resposta final validada

### Requirement: Backend Embedded funcional ou removido
O backend local SHALL executar inferência real supervisionada pelo sidecar empacotado, com Qwen2.5-0.5B-Instruct para reasoning e ShowUI-2B com projetor compatível para grounding visual. Artefatos SHALL ter origem, licença, revisão e hashes verificados e ser preparados de modo assíncrono com progresso. Nenhum cliente Node aposentado ou resposta hardcoded SHALL simular sucesso. Modelos escolhidos SHALL NOT ser substituídos silenciosamente.

#### Scenario: Embedded selecionado e funcional
- **WHEN** o usuário seleciona o backend local com artefatos disponíveis
- **THEN** o runtime utiliza o modelo e papel exibidos na interface, sem inferência Node ou dependência de runtime externo instalado pelo usuário

#### Scenario: Download e inicialização de modelo multimodal
- **WHEN** a preparação visual é solicitada
- **THEN** pesos e projetor são preparados e verificados com progresso, cancelamento e estados de ausência/erro honestos

#### Scenario: Embedded removido da seleção
- **WHEN** a inferência local não está implementada para a distribuição
- **THEN** ela não pode ser oferecida como capacidade funcional; peso ausente em uma implementação válida é apresentado como não instalado, não como sucesso

### Requirement: Tipagem forte no pipeline de chat
O caminho ativo de chat SHALL usar contratos de modelo, observação, ação e avaliação tipados, negociando versões/capacidades. Erros de transporte, parsing e limites SHALL permanecer explícitos e passar pela política central de recuperação sem executar saída parcial.

#### Scenario: Cliente tipado
- **WHEN** o chat solicita uma decisão
- **THEN** a chamada usa contrato compatível com o papel e capacidade do modelo, sem depender do loop TypeScript removido

#### Scenario: Erro de provider
- **WHEN** o provider falha antes de resposta válida
- **THEN** o runtime distingue o erro, limita recuperação e não executa comandos parciais

### Requirement: Capacidade efetiva e verificação multimodal
O roteamento SHALL distinguir texto, grounding, entrada de imagem e raciocínio visual, sua disponibilidade e autorização de exposição. Quando pixels forem indispensáveis, o frame original SHALL ser entregue por payload nativo a um avaliador capaz e permitido; descrição auxiliar ou nome do provider não comprova capacidade. Ausência de avaliador SHALL manter incerteza e orientar recuperação elegível, sem trocar os modelos embarcados.

#### Scenario: Modelo apenas textual configurado
- **WHEN** um modelo configurado não oferece raciocínio visual
- **THEN** o runtime não tenta confirmar pixels por esse modelo nem presume suporte pelo nome do provider

#### Scenario: Avaliador local ou remoto disponível
- **WHEN** existe modelo de raciocínio visual configurado, local ou remoto autorizado
- **THEN** ele recebe imagem, objetivo, expectativa e proveniência exatos e retorna avaliação validada

#### Scenario: Nenhum avaliador visual permitido
- **WHEN** a entrega depende de pixels e não há avaliador capaz autorizado
- **THEN** o runtime tenta evidência alternativa fundamentada e, se impossível, informa a limitação específica sem fabricar sucesso

### Requirement: Serviço Laya instalado permanente e consultivo por evidência
Quando instalado, Laya SHALL preparar-se sem bloquear navegação e permanecer residente durante a vida do browser, independente do painel. Ele SHALL triar estado estruturado, sem confirmar pixels, autorizar ações ou se confundir com roteamento heurístico. Limiares que dispensem avaliação adicional SHALL depender de calibração separada de holdout. Falha, baixa confiança e truncamento SHALL usar avaliação disponível em vez de tornar visão remota obrigatória para toda tarefa textual.

#### Scenario: Serviço ausente ou aquecendo
- **WHEN** Laya está ausente, aquecendo ou indisponível
- **THEN** a navegação permanece operável e a tarefa textual verificável pode seguir por avaliador disponível sem sucesso presumido nem instalação presumida

#### Scenario: Painel fechado
- **WHEN** o painel é fechado após Laya instalado ficar pronto
- **THEN** sua sessão permanece residente, enquanto capacidades visuais seguem a política sob demanda

### Requirement: Falhas e recursos limitados por chamada
Chamadas SHALL limitar bytes, dimensões, tempo e recursos, propagar cancelamento e distinguir autenticação, capacidade, parsing e erro transitório. No máximo uma repetição automática por falha transitória SHALL ocorrer antes da política central; autenticação/capacidade SHALL NOT repetir sem mudança pertinente. Imagens SHALL ser transitórias, limitadas ao par atual e ausentes de logs e memória de experiências.

#### Scenario: Chamada obsoleta ou malformada
- **WHEN** o prazo expira, o contexto é invalidado ou a resposta é incompatível
- **THEN** o resultado não altera a tarefa, buffers são liberados e o motivo chega à recuperação com contadores próprios
