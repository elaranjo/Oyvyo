# Consolidação da arquitetura agêntica

## Inventário anterior às remoções

Buscas de imports/exports, referências em scripts, exemplos, testes e documentação realizadas em 2026-10-29.

| Componente | Consumidores encontrados | Decisão |
| --- | --- | --- |
| AgenticCore / LlmGateway | Próprios módulos e testes antigos | Remover; inicialização real usa sidecar |
| Clientes Node Ollama, Anthropic, Gemini, OpenAI e Laya | Testes específicos e módulos antigos | Remover; providers/inferência ativos em Rust |
| LocalModels e memória TypeScript | Loop antigo/testes; nenhum bootstrap ativo | Remover; manter experiências verificadas Rust |
| assistant_response | Executor e tipos usados pelo runtime/chat/tabs; loop e parser apenas em testes antigos | Extrair executor/contratos; aposentar loop, parser e testes exclusivos |
| agent_loop_runtime / context_builder / FastActionLoop | Loop TypeScript aposentado e testes | Remover; migrar tipos de resultado usados e teste sintético |
| WebSocketBridge | Bootstrap condicionado por env, exemplo antigo e testes da ponte | Remover entrada opcional e exemplo; preservar chat IPC |
| better-sqlite3 | `history/history_index_repository.ts` e smoke nativo | Manter, necessário ao histórico |
| chrome-remote-interface / RobotJS / ONNX runtime | Adaptador browser, entrada OS consentida e empacotamento ONNX | Manter |
| SemanticMemoryL3 Rust | Apenas teste próprio; não integra runtime | Remover estrutura sem consumidores, sem afetar L1/L2/experiências |
| LayaCoreRouter | Runtime core e classificador do sidecar | Renomear HeuristicIntentRouter, preservar comportamento |

A busca não demonstra ausência de integrações externas particulares. A retirada do protocolo WebSocket opcional é uma mudança breaking registrada na proposta; nenhuma necessidade adicional foi demonstrada no repositório.

## Verificação

- Node 24.22.1 usado nas verificações finais, conforme o engine do projeto.
- `npm test`: 136 arquivos e 897 testes aprovados. Regressões do runtime ativo preservadas; 8 testes do executor extraído e watcher cobrem despacho serial, autorização negada, cancelamento, alvo obsoleto, erro sem retry e verificação operacional.
- `cargo test -p oyvyo-core -p oyvyo-agent-sidecar --locked`: 91 testes sidecar + 31 core aprovados; 1 teste real Laya ignorado por exigir o bundle/ONNX local. Removido somente o teste da estrutura semântica Rust sem consumidores.
- `npm run typecheck`: aprovado.
- `npm run lint`: aprovado, 0 erros e 15 avisos de diretivas eslint desnecessárias já presentes em arquivos existentes.
- `npm run build`: aprovado; sidecar release, UI, TypeScript, preload e ícones gerados.
- `npm uninstall --ignore-scripts ...`: 47 pacotes removidos; `npm ls --omit=dev --depth=0` confirma somente os consumidores de produção retidos. O pacote `ws` pode continuar transitivamente pelo CDP; não existe servidor de ações de produto.
- O teste estático de startup continha uma expressão regular que exigia `WebContentsView` como primeiro import. Corrigida para aceitar a ordem já existente sem remover verificações de isolamento/prontidão.

- `OYVYO_SIDECAR_PATH=.../target/release/oyvyo-agent npm run smoke:browser`: aprovado, exit 0, com release compilado nesta execução. Confirmou clique único em SPA, seleção de origem/destino por autocomplete e calendário readonly. No canvas sem alvo DOM, Qwen local selecionou `visual_ground`, ShowUI-2B recebeu screenshot real, o clique CDP ocorreu exatamente uma vez e a confirmação apareceu na página. O harness exigiu duas avaliações sobre os frames originais (efeito e entrega final).
- Limite desta evidência: os adaptadores externos de planejamento/verificação são servidos por um fixture Ollama determinístico local; isto comprova transporte e encadeamento, não qualidade de um provider remoto real, calibração do Laya ou aceitação geral do agente.
- Comparação AST dos helpers movidos confirmou preservação de `executeCommands`, normalização de URL, espera DOM/navegação e telemetria operacional; única remoção deliberada no verificador foi o crítico legado não fornecido em produção.
- Validação estrita da nova change e das changes relacionadas passou; `git diff --check` sem erros.

## Compatibilidade e preservação

Os módulos e testes exclusivamente legados foram aposentados, sem mover o loop antigo para outro nome nem deixar um barrel de compatibilidade. Parsing do formato do loop antigo não tinha consumidor de produção; seus helpers também foram removidos. `ParsedAgentResponse` permanece somente como contrato do resultado exibido pelo runtime atual.

Estado, experiências e dados de histórico existentes não foram apagados ou migrados. Não foram alterados modelos, thresholds Laya, ações autorizadas do runtime ou recuperação. O executor extraído conserva as verificações operacionais; a integração de um crítico `LocalModels` nunca fornecido pelo caminho de produção foi retirada.

Esta change não resolve os gaps de consentimento de screenshot remoto, risco contextual, prompt injection ou recuperação durável. Avaliações de qualidade com modelos reais e validação de instaladores por plataforma permanecem no escopo das changes correspondentes.

The first smoke invocation selected an existing debug binary because of the harness default search order. It was stopped during visual loading; its partial results are not used as final acceptance. The final invocation explicitly selects the freshly built `target/release/oyvyo-agent` using `OYVYO_SIDECAR_PATH`.

## Resultado

Escopo aprovado implementado: módulos antigos e ponte removidos, executor/contratos extraídos, dependências sem consumidores retiradas, roteador heurístico renomeado, memória não implementada sem promessa de produto e teste sintético reclassificado. As 11 tarefas da consolidação estão completas. Nenhum commit, push, instalação ou deploy foi realizado.
