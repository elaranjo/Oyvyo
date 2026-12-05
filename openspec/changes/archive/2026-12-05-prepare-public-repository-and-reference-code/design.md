## Context

A análise de 05/12/2026 tomou como referência o commit `67c169aa` em `development`. O clone instalou e compilou. A árvore de trabalho incluía correções ainda fora desse SHA. Nela, sob Node 24.22.1 e Rust 1.99.1, o typecheck passou, o lint teve 10 erros e 15 avisos, o Vitest teve 5.973 aprovações e uma falha na preparação dos dados e o Rust teve 801 aprovações e 14 ignorados. No arquivo isolado de recuperação, os 36 testes passaram. Esses números localizam o problema original. O aceite exige nova execução.

No mesmo commit, `docs/evidence` ocupava 1.365,8 MiB dos 1.390,4 MiB da árvore rastreada sem compressão. Os quatro bancos de cookies examinados estavam vazios e os quatro índices de histórico continham uma visita local cada. A amostra orienta a classificação e não comprova a origem do restante.

## Goals / Non-Goals

O marco A qualifica um candidato de código-fonte para abertura. O marco B entrega exemplos de código que um colaborador consegue executar, entender e alterar com testes. Distribuição de instaladores, assinatura, métricas de modelos reais, publicação remota e alterações de visibilidade pertencem a decisões separadas.

## Decisions

1. **Preparar em cópia local e preservar a procedência.** Identificar as branches, tags e o modo de abertura pretendido. Ao abrir um repositório existente, todas as referências que se tornarão públicas precisam de inventário. Se o destino contiver issues, PRs, releases ou artefatos privados preexistentes, apontar essa revisão ao mantenedor. Um candidato em novo repositório pode partir de uma árvore curada com licença e atribuições preservadas. Um candidato que conserve o histórico precisa de inspeção dos objetos alcançáveis. Registrar a escolha antes de montar o candidato. Preparação e ensaio ocorrem em cópia descartável. Qualquer intervenção no remoto ou substituição de histórico compartilhado requer autorização própria.
2. **Classificar evidências pelos consumidores.** Para cada família de arquivos registrar tamanho, origem, dependentes em testes/scripts/workflows/docs e destino. Conservar fixtures pequenas indispensáveis, instruções e resumos com origem. Resultados brutos reproduzíveis podem ser gerados no diretório de saída e mantidos como artefatos de CI com retenção definida. Guardar material privado necessário em local previamente autorizado. A raiz da política é o índice Git. Regras de ignore sozinhas não removem arquivos rastreados. Medir bytes e contagens antes e depois, sem meta arbitrária de redução.
3. **Um candidato e evidências rastreáveis.** A change `stabilize-failing-test-baseline` é a origem das correções já feitas. Conferir seu diff e reaproveitar a parte pertinente, inclusive helpers. A falha observada ocorreu antes da revogação. Investigar a preparação sob entradas controladas, preservando a minimização e os testes negativos. Os testes obrigatórios executam em conjunto sobre o candidato final, após a regressão focada. Guardar recibo fora do commit que ele identifica para evitar autorreferência. Usar o CI existente em `.github/workflows/ci.yml` para o fluxo real de contribuição. Marcar execuções locais e remotas separadamente.
4. **Reutilizar contratos de domínio.** Para isolamento, usar `browser-security-hardening` e conciliar com `enforce-browser-context-isolation`. Para verificação de efeitos, usar `agent-effect-verification`, os cenários de `complete-agent-architecture` e o contrato Rust já negociado. A extração move primeiro lógica determinística e depois a posse das capturas. A coleta de página, o transporte e a publicação do resultado permanecem no adaptador até que seus contratos sejam exercitados. Usar `BeforeUnloadCoordinator` e `AgentStateMachine` como exemplos de regra pequena com entrada e resultado explícitos.
5. **Refatorar por consumidor.** Primeiro tipar os serviços realmente usados em `TabsRuntime`. Depois migrar leituras e mutações separadamente, incluindo os consumidores CJS de diagnóstico. No Rust, escolher a projeção limitada de campos para o prompt, preservando conteúdo e orçamento. Para lint CJS, começar pelos comandos ativos de admissão, recursos e recibo de instalação. A primeira entrega cobre um conjunto nominal e revisável. A qualidade melhora quando o mesmo comportamento é mais fácil de testar e a representação mutável perde consumidores. Contagem de arquivos ou linhas não decide o aceite.

## Risks / Trade-offs

| Risco | Como verificar ou recuperar |
|---|---|
| Curadoria quebra um teste que dependia de um relatório antigo | Mapear consumidores antes de mover, substituir por fixture sintética e executar o consumidor em clone limpo. |
| Remoção no topo deixa dados acessíveis pelo histórico | Inspecionar objetos de todas as refs candidatas em cópia local, inclusive objetos binários identificados. Tratar achados duvidosos em privado. |
| Outra change edita runtime, testes ou abas durante a extração | Registrar SHA inicial por fatia, conferir diff das changes sobrepostas e reexecutar o contrato no SHA integrado. |
| Extração altera tempo de vida de uma captura ou validade de uma observação | Caracterizar sucesso, descarte, erro e cancelamento com adaptador falso antes de mover a lógica. Preservar a liberação e o resultado incerto. |
| Verificação local é confundida com release de três plataformas | Informar ambiente e resultado por comando. Usar o fluxo separado de `validate-browser-production-release` para alegações de distribuição. |

## Migration Plan

Separar as entregas em commits revisáveis de conteúdo, correção e refatoração. Qualificar o marco A antes de iniciar o B. Em caso de regressão, descartar a cópia candidata ou reverter apenas a fatia responsável e repetir o respectivo contrato. Requalificar o SHA final quando houver alterações. O material de origem permanece disponível até a revisão da migração e das atribuições.
