## Purpose

Define contratos de modelos externos, capacidades verificáveis e a desativação dos modelos embarcados no caminho ativo do navegador.

## Requirements

### Requirement: Contrato ModelClient uniforme
Backends SHALL expor capacidades e resultados tipados compatíveis com seu papel, sem casts que escondam ausência de suporte. Progresso incremental SHALL ser opcional; ações e avaliações SHALL ser interpretadas somente após uma resposta estruturada final válida. Grounding de imagem SHALL ser distinto de raciocínio sobre sua consequência.

#### Scenario: Backend implementa a interface
- **WHEN** um backend é registrado
- **THEN** suas operações e capacidades são validadas antes de receber uma solicitação

#### Scenario: Backend sem suporte a visão
- **WHEN** um backend não aceita imagens
- **THEN** ele pode avaliar evidência textual suficiente, mas não recebe imagem nem se apresenta como verificador visual

#### Scenario: Capacidade visual de provedor externo
- **WHEN** um provedor externo aceita imagens e possui capacidade visual efetiva comprovada
- **THEN** ele pode analisar o frame autorizado, sem que o nome do modelo sozinho comprove sua capacidade

#### Scenario: Backend Embedded com visão multimodal
- **WHEN** um perfil solicita a visão do backend embarcado desativado
- **THEN** o runtime informa indisponibilidade sem carregar modelo ou iniciar download

#### Scenario: Backend com streaming
- **WHEN** um backend fornece eventos incrementais
- **THEN** eles informam progresso e não disparam ações antes da resposta final validada

### Requirement: Backend Embedded funcional ou removido
O produto SHALL desativar Qwen, ShowUI e Laya nos caminhos ativos de seleção, preparação, download, inicialização, inferência e fallback. Código, pesos existentes e evidências históricas SHALL ser preservados para estudo futuro; o browser SHALL NOT baixar ou apagar pesos sem solicitação. Perfis com backend embarcado SHALL receber indisponibilidade clara e escolha explícita de outro provider, sem troca ou envio remoto silencioso.

#### Scenario: Embedded selecionado e funcional
- **WHEN** um perfil ainda seleciona o backend embarcado anteriormente funcional
- **THEN** o runtime informa que ele está desativado e solicita a escolha explícita de um provedor externo

#### Scenario: Download e inicialização de modelo multimodal
- **WHEN** a preparação do modelo multimodal embarcado é solicitada
- **THEN** o pedido é recusado sem download ou inicialização

#### Scenario: Embedded removido da seleção
- **WHEN** o usuário consulta as opções atuais de provedor
- **THEN** o backend embarcado não é oferecido como opção funcional e pesos existentes não são apagados

#### Scenario: Perfil ainda aponta para Embedded
- **WHEN** um perfil configurado com Embedded inicia uma tarefa
- **THEN** nenhum modelo embarcado é carregado ou baixado e o usuário recebe orientação para selecionar um provedor externo

#### Scenario: Inicialização e fallback
- **WHEN** o browser inicia ou um provider externo falha
- **THEN** não é iniciada inferência embarcada nem existe fallback silencioso para Qwen, ShowUI ou Laya

### Requirement: Tipagem forte no pipeline de chat
O caminho ativo de chat SHALL usar contratos de modelo, observação, ação e avaliação tipados, negociando versões/capacidades. Erros de transporte, parsing e limites SHALL permanecer explícitos e passar pela política central de recuperação sem executar saída parcial.

#### Scenario: Cliente tipado
- **WHEN** o chat solicita uma decisão
- **THEN** a chamada usa contrato compatível com o papel e capacidade do modelo, sem depender do loop TypeScript removido

#### Scenario: Erro de provider
- **WHEN** o provider falha antes de resposta válida
- **THEN** o runtime distingue o erro, limita recuperação e não executa comandos parciais

### Requirement: Capacidade efetiva e verificação multimodal
O roteamento SHALL distinguir texto, grounding, entrada de imagem e raciocínio visual, sua disponibilidade e autorização de exposição. Quando pixels forem indispensáveis, o frame original SHALL ser entregue por payload nativo a um avaliador capaz e permitido; descrição auxiliar ou nome do provider não comprova capacidade. Ausência de avaliador SHALL manter incerteza e orientar recuperação elegível, sem ativar modelos embarcados.

#### Scenario: Modelo apenas textual configurado
- **WHEN** um modelo configurado não oferece raciocínio visual
- **THEN** o runtime não tenta confirmar pixels por esse modelo nem presume suporte pelo nome do provider

#### Scenario: Avaliador local ou remoto disponível
- **WHEN** existe modelo de raciocínio visual configurado, local ou remoto autorizado
- **THEN** ele recebe imagem, objetivo, expectativa e proveniência exatos e retorna avaliação validada

#### Scenario: Nenhum avaliador visual permitido
- **WHEN** a entrega depende de pixels e não há avaliador capaz autorizado
- **THEN** o runtime tenta evidência alternativa fundamentada e, se impossível, informa a limitação específica sem fabricar sucesso

### Requirement: Falhas e recursos limitados por chamada
Chamadas SHALL limitar bytes, dimensões, tempo e recursos, propagar cancelamento e distinguir autenticação, capacidade, parsing e erro transitório. No máximo uma repetição automática por falha transitória SHALL ocorrer antes da política central; autenticação/capacidade SHALL NOT repetir sem mudança pertinente. Imagens SHALL ser transitórias, limitadas ao par atual e ausentes de logs e memória de experiências.

#### Scenario: Chamada obsoleta ou malformada
- **WHEN** o prazo expira, o contexto é invalidado ou a resposta é incompatível
- **THEN** o resultado não altera a tarefa, buffers são liberados e o motivo chega à recuperação com contadores próprios

### Requirement: Modelo externo configurado e testado
O navegador SHALL preservar suporte aos provedores OpenAI, Gemini, Claude e Ollama. A presente rodada de avaliação SHALL usar exclusivamente `deepseek-v4.1-flash:cloud` via Ollama e dados sintéticos. O processamento desse modelo SHALL ser tratado como remoto mesmo usando endpoint loopback. Capacidade visual anunciada SHALL ser comprovada antes de sustentar avaliação de pixels; provedores não testados SHALL NOT ser apresentados como validados por essa rodada.

#### Scenario: Ollama local encaminha modelo cloud
- **WHEN** o modelo selecionado executa em nuvem através de endpoint Ollama local
- **THEN** a política considera a exposição remota e exige consentimento antes de transmitir screenshots

#### Scenario: Visão não comprovada
- **WHEN** a capacidade de visão é anunciada mas não validada para a tarefa
- **THEN** o resultado não é considerado prova de interpretação visual correta

### Requirement: Proposta declarativa de efeito
O planejador SHALL propor apenas sujeito e predicado no contrato fechado de expectativa tipada, preservando explicação pública separada. O host SHALL recusar código/regex como operador e autoridade proposta pelo modelo; correção SHALL consumir o orçamento existente sem defaults silenciosos. O provider externo selecionado SHALL produzir propostas sujeitas às mesmas guardas, e validade de schema SHALL NOT atestar correção semântica do objetivo.

#### Scenario: Modelo propõe comando em vez de predicado
- **WHEN** a resposta omite o predicado ou fornece texto imperativo no lugar do objeto tipado
- **THEN** o planejamento é corrigido antes da admissão, sem interpretar esse texto como prova de efeito

### Requirement: Compatibilidade efetiva por anexo
Para cada arquivo, o sistema SHALL determinar automaticamente a representação necessária ao pedido, verificar capacidades e selecionar uma rota elegível do provedor atual. O modelo configurado SHALL ser preferido quando suficiente. Outro modelo já disponível no mesmo provedor e endpoint pode ser usado para a leitura dentro das permissões aplicáveis e sem alterar configurações globais. A identificação comercial sozinha é insuficiente. O sistema SHALL distinguir capacidade comprovada, incompatibilidade, verificação inconclusiva e impedimento por autorização. Nenhum conteúdo do usuário SHALL ser enviado antes de validar a capacidade, a representação e a autorização efetivas.

#### Scenario: PDF legível por um modelo textual
- **WHEN** o prazo solicitado consta no texto extraível da segunda página de um PDF e o modelo atual consegue processar texto
- **THEN** o agente usa texto extraído com origem e página, sem intervenção técnica do usuário nem envio de pixels desnecessários

#### Scenario: PDF digitalizado e imagem
- **WHEN** o pedido depende de um gráfico, de uma foto ou de pixels em uma página de PDF, inclusive um PDF que também contém texto
- **THEN** o Oyvyo seleciona automaticamente leitura visual comprovada do arquivo ou da página pertinente, ou PDF nativo quando o adaptador comprova a cobertura necessária
- **AND** se o modelo preferido for apenas textual e houver um leitor visual elegível no provedor atual, o pedido usa esse leitor e preserva o Controller e o Action configurados

#### Scenario: Provedor atual sem capacidade suficiente
- **WHEN** o gráfico solicitado exige interpretação visual e nenhum modelo utilizável do provedor atual oferece essa leitura
- **THEN** o agente identifica o arquivo, explica que precisa de leitura de imagens e orienta o usuário a buscar um modelo compatível
- **AND** preserva o pedido e o arquivo para nova tentativa, sem transmitir a outro provedor nem declarar que leu o gráfico

#### Scenario: Prova ausente ou falha de conexão
- **WHEN** falta evidência vigente ou a verificação encontra timeout, indisponibilidade ou credencial inválida
- **THEN** o sistema tenta obter prova sintética automaticamente dentro de um orçamento limitado e explica a falha específica quando não puder concluir
- **AND** uma falha de conexão não é apresentada como incapacidade comprovada do modelo

#### Scenario: Mudança de modelo ou revisão da permissão
- **WHEN** o usuário altera o modelo, endpoint, perfil ou permissão durante a preparação ou antes da retomada
- **THEN** o Oyvyo descarta resultados obsoletos e reavalia a rota automaticamente antes de expor conteúdo ao destino vigente

### Requirement: Destino e autorização do conteúdo anexado
O sistema SHALL identificar o destino real e a representação, obter autorização correspondente e aplicá-la também aos derivados entregues ao Controller ou outro consumidor. Uma prova de capacidade SHALL usar material sintético. O sistema SHALL reutilizar autorização ainda válida apenas para os arquivos, finalidade e destino cobertos. A escolha automática de leitor SHALL respeitar o provedor atual. Permissões de screenshot, leitura e upload a sites SHALL permanecer independentes.

#### Scenario: Ollama com destino de processamento incerto
- **WHEN** o endpoint Ollama é loopback e o local de processamento do modelo é desconhecido ou remoto
- **THEN** a interface informa a condição antes da autorização e a entrega do texto, imagem ou PDF segue a política para exposição potencialmente remota

#### Scenario: Consentimento recusado
- **WHEN** o usuário recusa compartilhar o arquivo com o destino apresentado
- **THEN** nenhum conteúdo ou derivado é transmitido por outra rota para contornar a recusa, inclusive para classificar intenção ou resumir histórico

#### Scenario: Leitor com destino diferente do já autorizado
- **WHEN** a rota escolhida para o gráfico envolve um modelo ou representação fora do escopo autorizado
- **THEN** o Oyvyo apresenta o destino e solicita somente a decisão sobre compartilhamento antes da entrega, sem exigir que o usuário configure ou teste o modelo
