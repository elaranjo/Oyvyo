## MODIFIED Requirements

### Requirement: Backend Embedded funcional ou removido
O backend local SHALL ser comandado pelo sidecar Rust empacotado, sem carregar os modelos de agente por `node-llama-cpp` no processo Node do Electron. O sidecar SHALL iniciar workers llama.cpp fixados e empacotados para inferência local de GGUF, limitar os workers a loopback com porta efêmera/chave privada e validar as respostas antes de devolvê-las. O modelo de reasoning local SHALL ser Qwen2.5-0.5B-Instruct GGUF da origem `Qwen/Qwen2.5-0.5B-Instruct-GGUF`. ShowUI-2B SHALL ser a única identidade do modelo visual selecionado, usando a origem `localattention/ShowUI-2B-Q4_K_M-GGUF`, e SHALL operar somente como ferramenta de fallback visual, carregada sob demanda quando o painel do agente for aberto. Ollama (local, remoto ou cloud) e providers de nuvem configurados SHALL permanecer como opções de macro-planejamento. Usuários finais não precisam instalar runtimes de modelo; o app SHALL empacotar os runtimes nativos necessários. O sistema SHALL NOT substituir silenciosamente estas identidades por Qwen3-VL, outro VLM ou outro modelo de reasoning.

#### Scenario: Reasoning local pelo sidecar
- **WHEN** uma tarefa de navegação direta requer decisão local
- **THEN** o sidecar usa o Qwen2.5-0.5B-Instruct local, valida a saída estruturada e retorna uma ação tipada sem encaminhar o modelo ao Electron

#### Scenario: Fallback visual ShowUI
- **WHEN** o DOM/CDP não representa o alvo visual solicitado e o painel do agente está aberto
- **THEN** o sidecar carrega ShowUI-2B sob demanda, recebe um screenshot atual, retorna grounding com coordenadas e descarta o contexto visual após a chamada

#### Scenario: Embedded selecionado e funcional
- **WHEN** o usuário seleciona o provider `embedded`
- **THEN** o assistente gera respostas e executa ações reais via inferência no sidecar Rust

#### Scenario: Download e inicialização de modelo multimodal
- **WHEN** o usuário inicializa o modelo de visão embutido pela primeira vez
- **THEN** o sistema gerencia o download dos artefatos GGUF validados (modelo base e projetor compatível), emite progresso e persiste os arquivos no cache local

#### Scenario: Embedded removido da seleção
- **WHEN** a inferência real do backend Embedded não está disponível ou falha na inicialização
- **THEN** o provider é marcado indisponível e não pode ser escolhido como funcional

#### Scenario: Painel do agente fechado
- **WHEN** o painel permanece fechado
- **THEN** o sidecar não mantém ShowUI carregado nem inicia inferência visual automática

#### Scenario: Artefato multimodal incompleto ou incompatível
- **WHEN** o GGUF do ShowUI ou seu projetor multimodal compatível estiver ausente, incompleto ou sem compatibilidade validada
- **THEN** o ShowUI aparece como indisponível/incompleto e o sistema não o substitui silenciosamente por Qwen-VL, Qwen3-VL ou outro modelo

#### Scenario: Laya instalado permanente e não bloqueante
- **WHEN** o navegador inicia com Laya instalado ou uma tarefa chega durante sua preparação
- **THEN** o serviço prepara a sessão em segundo plano e, após pronto, permanece residente durante a vida do navegador independente do painel, sem bloquear navegação ou a thread do Electron

#### Scenario: Laya não instalado
- **WHEN** os artefatos necessários ao Laya não estão instalados
- **THEN** o navegador mantém a navegação disponível e informa o estado de instalação/prontidão; a exigência de residência permanente não presume pesos instalados nem transforma ausência em estado pronto

#### Scenario: Escalonamento Ollama ou cloud
- **WHEN** Laya classifica uma tarefa como ambígua ou de múltiplos critérios e um provider está configurado
- **THEN** o sidecar encaminha somente o macro-planejamento ao provider escolhido, incluindo Ollama local/remoto/cloud, e mantém o loop atômico local no Qwen

#### Scenario: Provider indisponível
- **WHEN** não há provider macro-planejador configurado ou a chamada falha
- **THEN** o sidecar continua com heurísticas Rust e reasoning local, ou pede esclarecimento quando não puder agir com segurança

#### Scenario: Usuário sem runtime instalado
- **WHEN** o usuário instala e abre uma versão oficial do Oyvyo em um sistema suportado
- **THEN** os modelos locais usam runtimes nativos distribuídos com o app, sem exigir instalação separada de Node.js, Rust, llama.cpp, Ollama ou outro runtime

#### Scenario: Identidades dos modelos fixadas
- **WHEN** o catálogo de modelos locais é apresentado ou um modelo é ativado
- **THEN** Qwen2.5-0.5B-Instruct continua no papel de reasoning e ShowUI-2B continua no papel visual, com origem/versionamento visíveis e sem substituição por Qwen3-VL

#### Scenario: Ollama e modelo escolhido pelo usuário
- **WHEN** o usuário seleciona Ollama e escolhe um modelo local, remoto ou Ollama Cloud para um papel do agente
- **THEN** a escolha por papel é persistida e o runtime chama exatamente o modelo escolhido, sem trocar silenciosamente para um default como `ornith-1.5:9b`

#### Scenario: Modelos Ollama detectados
- **WHEN** o usuário atualiza a lista de modelos Ollama disponíveis
- **THEN** o app consulta o endpoint configurado, lista tags locais/remotas retornadas e permite escolher ou informar um nome customizado sem sobrescrever outras escolhas salvas

#### Scenario: Download iniciado no navegador
- **WHEN** o usuário solicita baixar, completar ou reinstalar Qwen2.5-0.5B ou ShowUI-2B no painel de configurações do navegador
- **THEN** o app baixa os artefatos por streaming para arquivos temporários no diretório Oyvyo, apresenta progresso e só os ativa depois de validar tamanho, hash e compatibilidade

#### Scenario: Artefato parcial e ação de reparar
- **WHEN** apenas parte dos arquivos de um modelo multimodal existe ou um arquivo falha na verificação
- **THEN** a UI identifica o estado parcial/inválido e oferece completar ou reinstalar os componentes necessários sem declarar o modelo pronto

#### Scenario: Visão local não é usada para DOM rico
- **WHEN** a página possui DOM/AX/CDP suficiente e o usuário não solicitou análise de imagem
- **THEN** o modelo visual não é chamado e nenhum screenshot é incluído em pedido Ollama/cloud

#### Scenario: Visão necessária permanece local
- **WHEN** uma tarefa requer grounding visual por canvas, superfície opaca ou pedido explícito de análise de imagem
- **THEN** o screenshot atual é encaminhado apenas ao ShowUI local sob demanda, salvo consentimento explícito e específico para envio remoto

#### Scenario: Laya ativo independente de configuração legada
- **WHEN** as configurações persistidas contêm `laya.mode = off` de uma versão antiga
- **THEN** a migração mantém Laya ativo como serviço do core do navegador e não expõe opção para desligá-lo nas configurações comuns
