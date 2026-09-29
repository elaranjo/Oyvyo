## ADDED Requirements

### Requirement: Loop de execução local de alta velocidade com Qwen2.5-Coder-1.5B
O backend de modelo local SHALL suportar execução prioritária com o modelo `Qwen2.5-Coder-1.5B` quantizado, gerando planos em JSON estrito contendo um campo `thought` conciso para micro-raciocínio (máximo de 30 tokens) e os parâmetros da ação com latência média inferior a 150ms.

#### Scenario: Geração de ação estruturada em tempo real
- **WHEN** o snapshot resumido do DOM e a meta atual são passados ao `Qwen2.5-Coder-1.5B`
- **THEN** o modelo emite um objeto JSON estrito com o raciocínio breve e a ação (`click`, `type`, `scroll` ou `finish`) sem gerar prosa adicional fora do schema

#### Scenario: Validação de conformidade estruturada
- **WHEN** o modelo emite a resposta
- **THEN** o parser nativo em Rust valida o schema JSON em menos de 1ms, disparando re-tentativa imediata com prompt de correção caso ocorra má formatação

### Requirement: Escalonamento inteligente para macro-planejador em nuvem
O sistema SHALL suportar provedores em nuvem (Gemini, Claude, OpenAI, DeepSeek Cloud ou Ollama via endpoint local/remoto/cloud) acionados pelo motor de decisão do Laya para decomposição de tarefas complexas, análise de critérios de trade-off ou resolução de ambiguidades.

#### Scenario: Decomposição de meta ambígua na nuvem
- **WHEN** o usuário envia um comando com critérios abertos (ex.: "encontre o voo mais barato com bagagem") e um provider em nuvem (ou Ollama Cloud/remoto) está configurado
- **THEN** o macro-planejador em nuvem gera uma lista de sub-metas objetivas e critérios de decisão, devolvendo o controle ao executor local para realização dos passos

#### Scenario: Nuvem desativada, não configurada ou com falha
- **WHEN** uma tarefa complexa é submetida mas nenhuma credencial de nuvem está ativa ou a requisição externa falha
- **THEN** o Laya degrada graciosamente para planejamento local guiado por heurísticas em Rust com auxílio do modelo de reasoning local (`Qwen2.5-Coder-1.5B`), sem interromper a execução

### Requirement: Grounder visual de fallback sob demanda
O sistema SHALL permitir a execução de um micro-modelo de visão (< 1B a 2B) com chamada sob demanda como ferramenta, sem acumular tokens visuais no histórico de contexto das ações textuais. O modelo visual SHALL ser carregado na memória exclusivamente no momento da abertura do painel do agente.

#### Scenario: Carregamento preguiçoso na abertura do painel
- **WHEN** o usuário abre o painel do agente
- **THEN** o runtime inicializa os pesos do modelo visual em segundo plano, mantendo o consumo de VRAM zerado enquanto o painel permanecer fechado

#### Scenario: Localização de elemento em canvas
- **WHEN** o executor local determina que o elemento alvo não possui nó no DOM e chama a ferramenta visual
- **THEN** o micro-grounder recebe apenas o screenshot atual e a descrição textual, retorna as coordenadas $[x, y]$ e descarta a imagem da memória imediatamente
