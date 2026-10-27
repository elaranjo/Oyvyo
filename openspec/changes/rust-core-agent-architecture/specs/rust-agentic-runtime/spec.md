## Purpose

Provê o motor nativo em Rust (`crates/oyvyo-core`) responsável pela máquina de estados do agente, fila de ações, memória em camadas (L1/L2/L3), verificação de consentimento e coordenação do loop de execução autônomo desacoplado do Electron.

## ADDED Requirements

### Requirement: Núcleo desacoplado do ciclo de vida do agente
O sistema SHALL gerenciar o ciclo de vida da tarefa autônoma (inicialização, transição de passos, pausa, retomada e finalização) inteiramente dentro do crate Rust `oyvyo-core`, tratando o frontend (Electron ou qualquer outra casca) como um mero consumidor de eventos e provedor de IO.

#### Scenario: Transição de estado autônoma
- **WHEN** uma tarefa é despachada para o `NativeAgenticRuntime`
- **THEN** o runtime em Rust gerencia os passos, avalia critérios de parada e emite eventos de progresso tipados via NAPI-rs sem depender de temporizadores ou lógica de estado no processo Electron

#### Scenario: Falha de comunicação com o frontend
- **WHEN** o frontend Electron sofre atraso ou re-renderização da interface
- **THEN** o estado interno da tarefa, histórico de passos e memória em Rust permanecem íntegros e consistentes

### Requirement: Fila de ações atômicas com verificação de segurança em Rust
O sistema SHALL enfileirar, ordenar por prioridade e validar autorizações de segurança para cada ação atômica (`click`, `type`, `scroll`, `navigate`, `evaluate`) em Rust antes de solicitar o despacho ao canal CDP.

#### Scenario: Validação de ação permitida
- **WHEN** uma ação de digitação ou clique em elemento sensível é recebida
- **THEN** o validador nativo em Rust verifica o consentimento de segurança e a lista de permissões antes de liberar o comando para despacho

#### Scenario: Rejeição de comando inseguro ou malformado
- **WHEN** um comando gerado pelo modelo viola restrições de navegação ou formato
- **THEN** o motor em Rust rejeita o comando imediatamente com código de erro específico, sem repassar a execução ao navegador

### Requirement: Sistema de memória nativo em camadas
O sistema SHALL armazenar a memória de trabalho L1 (estado volátil de curto prazo), a memória de sessão L2 (checkpoints estruturados da navegação em SQLite nativo) e a memória semântica L3 diretamente no crate Rust, sem gerar sobrecarga de garbage collection no V8/Node.js.

#### Scenario: Persistência de checkpoint de sessão
- **WHEN** um passo da tarefa é concluído com sucesso
- **THEN** o estado da página, ação executada e resultado são persistidos na base SQLite da L2 gerenciada por Rust em menos de 5ms

#### Scenario: Recuperação rápida de contexto L1
- **WHEN** o modelo de raciocínio solicita o histórico das últimas 5 ações
- **THEN** o Rust retorna o payload estruturado em JSON em menos de 1ms a partir da memória L1

### Requirement: Interface NAPI-rs estrita para o frontend
O módulo nativo `oyvyo-core` SHALL expor contratos de dados estritamente tipados via NAPI-rs para submissão de intenções, registro de callbacks de eventos e despacho de comandos CDP, permitindo a substituição futura do Electron por qualquer casca de UI nativa.

#### Scenario: Registro de eventos de ciclo de vida
- **WHEN** o frontend se conecta ao runtime Rust
- **THEN** assina listeners tipados para `onStepProgress`, `onActionRequired` e `onTaskCompleted`

### Requirement: Motor de triagem Laya nativo sempre ativo no core
O sistema SHALL manter o motor de triagem e decisão do Laya ativo continuamente (24/7) diretamente no core do navegador, independentemente do painel do agente estar visível ou não e sem exigir configuração prévia pelo usuário.

#### Scenario: Operação contínua sem configuração
- **WHEN** o navegador é iniciado
- **THEN** o Laya inicializa integrado ao core nativo pronto para classificar comandos e estados da página sem exigir setup de usuário

#### Scenario: Degradação graciosa para heurísticas locais e reasoning
- **WHEN** um planejamento complexo não conta com provedor de nuvem ativo ou sofre falha de rede
- **THEN** o Laya direciona o planejamento para as heurísticas nativas em Rust combinadas com o modelo de reasoning local, mantendo a autonomia da execução
