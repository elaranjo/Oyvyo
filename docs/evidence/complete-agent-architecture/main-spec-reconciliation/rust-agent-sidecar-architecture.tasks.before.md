> **Fila restante incorporada em 2026-10-29:** executar `complete-agent-architecture` como plano único. Os itens abertos abaixo são histórico de critérios pendentes/parciais, mapeados individualmente em [traceability.md](../complete-agent-architecture/traceability.md); transferência não significa conclusão. Não implementar ou arquivar estes deltas em paralelo.

## 1. Inventário e critérios de referência

- [x] 1.1 Mapear cada responsabilidade atual em `src/main.ts`, `src/main/`, `src/core/`, `src/agents/`, `src/ai/` e `crates/oyvyo-core` para dono futuro (sidecar Rust, adaptador Electron, renderer ou removido); verificar completude por revisão do inventário contra imports, IPC handlers e testes encontrados por `rg` em `implementation-inventory.md`.
- [x] 1.2 Inventariar APIs/eventos de preload e IPC, estados do agente, tipos de ação, permissões, downloads, telemetria e erros; verificar entregando tabela de contrato atual → contrato sidecar → consumidor Electron em `implementation-inventory.md`.
- [x] 1.3 Inventariar dependências de produção Node e ferramentas apenas de desenvolvimento, classificando N-API, Laya/ONNX, llama, providers, SQLite, CDP e APIs nativas; verificar com árvore de dependências e buscas estáticas em `implementation-inventory.md`, sem classificar Electron/Node interno como removível.
- [x] 1.4 Fixar matriz real de build/instalação (macOS arm64, Windows x64, Linux x64 como alvos declarados inicialmente), toolchains, bibliotecas e limites de distribuição; verificar com build mínimo por alvo e uma matriz aprovada documentada.
- [x] 1.5 Preservar fixtures, replays e resultados esperados dos fluxos existentes de Laya, ações, páginas, memória e UI; verificar executando a suíte de referência antes de alterar a implementação e registrando resultados em `implementation-inventory.md`.

## 2. Provas técnicas e contratos

- [x] 2.1 Criar binário Rust independente no workspace e um comando de desenvolvimento reproduzível; verificar `cargo build` gera e executa o processo sidecar em cada alvo suportado.
- [x] 2.2 Definir schema versionado de protocolo JSONL com handshake, capabilities, request/event IDs, sequências, erro tipado, cancelamento, status e limites de payload; verificar fixtures válidas/inválidas e compatibilidade de versão em testes de contrato.
- [x] 2.3 Definir envelope de observação de página e comando browser com perfil/aba, URL/origem, geração, timestamp, proveniência, categoria de risco e referência de decisão; verificar validação rejeita contexto ausente ou obsoleto.
- [x] 2.4 Provar a execução e equivalência do modelo Laya/ONNX no runtime Rust selecionado, incluindo tokenização, entradas/saídas, idioma, latência, memória e golden fixtures; verificar replay retorna a mesma decisão dentro da tolerância registrada.
- [x] 2.5 Resolver proveniência do modelo ShowUI-2B e do `mmproj` compatível (origem, revisão, licenças, arquitetura, hashes e metadados); verificar um teste de carga e inferência com imagem de referência, ou registrar capacidade visual explicitamente bloqueada sem falso estado `installed`.
- [ ] 2.6 Provar worker llama.cpp/mtmd oficial fixado, execução e inferência real dos modelos-alvo em todos os SO/arquiteturas; verificar pipeline produz binários carregáveis e teste real de texto e imagem, sem depender de PATH ou de `node-llama-cpp`.
- [x] 2.7 Medir baseline de startup, interação do browser, CPU/RAM e tempo até Laya pronto em máquina de referência; verificar relatório registra hardware, procedimento e limites de regressão para a comparação pós-migração (`performance-baseline.md`; o limite de regressão permanece pendente da comparação integral em 9.5).
- [x] 2.8 Fixar manifesto e identidade dos dois modelos escolhidos: `Qwen/Qwen2.5-0.5B-Instruct-GGUF` para reasoning e `localattention/ShowUI-2B-Q4_K_M-GGUF` para visão; verificar nomes, papéis, revisões/arquivos quantizados e hashes conferem com as origens e nenhum catálogo referencia Qwen3-VL como substituto em `implementation-inventory.md` e `src/ai/embedded_models.ts`.

## 3. Sidecar e protocolo IPC

- [x] 3.1 Separar crate executável do addon N-API e estabelecer módulos de protocolo, runtime, serviço e configuração; verificar `cargo build --release --manifest-path crates/oyvyo-agent-sidecar/Cargo.toml` compila e `cargo tree` confirma que o binário não depende de N-API/Node.
- [x] 3.2 Implementar transporte bidirecional stdio/JSONL com stdout reservado a mensagens, logs em stderr, enquadramento, schema validation, limites, backpressure e encerramento; verificar testes cobrem frames fragmentados, entrada/saída acima de 1 MiB, campos desconhecidos, protocolo ainda vivo após frame inválido e saída sem listener TCP.
- [x] 3.3 Implementar handshake, versão/capabilities, correlação, ordenação de eventos, timeout, cancelamento e erros tipados; verificar testes de contrato exercitam cada estado e versões incompatíveis falham com diagnóstico.
- [x] 3.4 Implementar ciclo de vida readiness/health, shutdown gracioso, heartbeat e estados de capacidade independentes; verificar sidecar lento ou indisponível não impede browser de abrir nem de navegar.
- [x] 3.5 Implementar fila e limites de inferência/threads/memória, isolamento de caminhos de dados e rejeição de payloads com path traversal; verificar testes de carga limitada e mensagens maliciosas são rejeitadas.
- [x] 3.6 Implementar logs diagnósticos sem prompt/conteúdo de página/segredos por padrão e IDs de correlação entre processos; verificar testes de redação não encontram credenciais ou dados proibidos em logs.

## 4. Adaptador Electron e execução no browser

- [x] 4.1 Implementar supervisor Electron para escolher executável de desenvolvimento ou recurso empacotado, iniciar sidecar sem bloquear startup, negociar protocolo e expor estado ao renderer; verificar teste de integração cobre binário ausente, início lento e handshake incompatível mantendo janela navegável.
- [x] 4.2 Reduzir main/preload/IPC a operações de UI, browser, CDP, OS e transporte sidecar; verificar inventário de 1.1/1.2 fica sem handlers concorrentes de raciocínio ou estado do agente após a migração da fatia.
- [x] 4.3 Implementar captura DOM/acessibilidade/CDP com IDs de alvo vinculados à geração da página e retorno de observação limitada com proveniência; verificar navegação ou mutação invalida referências antigas.
- [x] 4.4 Implementar executor Electron para envelopes tipados e autorizados (DOM/CDP, screenshot sob demanda e APIs OS necessárias), retornando resultado correlacionado ao sidecar; verificar teste impede comando fora da allowlist e coordenadas de snapshot obsoleto.
- [x] 4.5 Migrar UI de progresso, prontidão, falhas, consentimento e interrupção para eventos do sidecar sem alterar o modelo visual aprovado; verificar testes/inspeção visual cobrem estados pronto, aquecendo, erro e consentimento.
- [x] 4.6 Implementar reconexão/restart com backoff e interrupção segura: pausar comandos no crash, marcar ação incerta e não repetir ação não idempotente; verificar teste mata sidecar em cada fase de ação e confirma ausência de replay automático.
- [x] 4.7 Implementar/ligar diálogo de consentimento no renderer para pedidos `ask`, com ação, alvo, risco, expiração e botões de aprovação/negação; verificar pedido real aparece na UI, retorna resposta correlacionada e timeout/negação é visível sem deixar promessa pendente por 60 segundos sem feedback.
- [x] 4.8 Corrigir semântica de `aiControlEnabled` na UI/logs para indicar apenas RobotJS/entrada virtual do SO; verificar com flag false que CDP ainda executa ação autorizada e mensagem não diz que controle do agente está desabilitado.

## 5. Core do agente, ações e permissões

- [x] 5.1 Migrar estado de conversa/tarefa, loop de planejamento, retries, cancelamento, estagnação e encerramento seguro para Rust; verificar replays dos cenários existentes preservam sequência de estados e resultados esperados.
- [x] 5.2 Migrar construção/validação de ações e fila serial por aba para Rust com DOM/CDP como primeira opção e ShowUI apenas por escalonamento visual; verificar teste comprova grounding DOM normal e fallback só quando não suficiente.
- [x] 5.3 Migrar classificação de risco e regra deny → allow → ask para uma política Rust autoritativa; verificar testes demonstram comando negado não chega ao adaptador e Electron não consegue baixar classificação.
- [x] 5.4 Implementar consentimento com request ID, ação, alvo, risco, sessão e geração da página, expiração/cancelamento e resposta correlacionada; verificar teste de navegação durante o diálogo invalida consentimento pendente.
- [x] 5.5 Implementar observabilidade de origem da decisão, resultado de ação e freshness para diagnóstico/replay; verificar cada ação persistida aponta observação, autorização e resultado correspondentes sem registrar dados sensíveis.
- [x] 5.6 Substituir matching sensível por substring crua por reconhecimento de termos/palavras seguras (`password`, `passcode`, `senha`, `pwd`); verificar "Passagens", "passo" e "passaporte" não viram falsos positivos enquanto campos de senha continuam classificados como sensíveis.
- [x] 5.7 Implementar tratamento terminal/visível para autorização negada, timeout e falha de execução, incluindo motivo no evento e política de recuperação; verificar um comando negado não desaparece em `continue` silencioso nem causa repetição do mesmo plano.
- [x] 5.8 Garantir uma ação CDP efetiva por comando em elementos de SPA (`a`, `[role=tab]`, `menuitem`) e não emitir clique DOM sintético duplicado após interação CDP; verificar página fixture alterna de aba uma vez e passa pela verificação de mutação/rota.
- [x] 5.9 Implementar recuperação de formulário causal para autocompletes e calendários: confirmar sugestão antes de avançar e escolher datas pela UI do calendário quando não forem campos editáveis; verificar fixtures de autocomplete e calendário mantêm origem/destino confirmados e não apagam campos ao mudar foco.

## 6. Modelos, provedores e ciclo de vida

- [x] 6.1 Implementar serviço Laya no sidecar com download em streaming para arquivo temporário, cancelamento, tamanho/hash, ativação atômica, inicialização em background, progresso e sessão residente; verificar falha/atraso de download não bloqueia browser e Laya não descarrega ao fechar chat.
- [x] 6.2 Integrar Qwen2.5-0.5B-Instruct GGUF com inferência Rust empacotada e saída estruturada validada; verificar fixtures de raciocínio local geram ações tipadas e nenhuma chamada passa pelo renderer/Node.
- [x] 6.3 Migrar adaptadores Ollama e providers cloud/configurados como opções de macro-planejamento, incluindo timeout, erro, segredo e fallback local; verificar app opera com rede/providers ausentes e testes asseguram que segredo não aparece no protocolo/log.
- [x] 6.4 Implementar registro/armazenamento de modelos sob diretório app-managed com licença, origem, versão, hash, espaço/progresso, cancelamento, retomada e estado missing/partial/verified; verificar download truncado ou hash incorreto nunca é anunciado como instalado.
- [x] 6.5 Integrar ShowUI-2B ao adapter llama.cpp/mtmd somente após gate 2.5, carregar apenas quando painel aberto e descarregar conforme fim do uso/política de memória; verificar painel fechado mantém peso fora da memória e imagem de teste usa par de artefatos aprovado.
- [ ] 6.6 Empacotar runtime ONNX e os workers/bibliotecas llama.cpp/mtmd por plataforma, incluindo licenças e versões fixadas; verificar app instalado carrega cada runtime em ambiente sem toolchain, executável externo ou runtime pré-instalado.
- [x] 6.7 Implementar cards na Settings UI para Qwen2.5-0.5B e ShowUI-2B com baixar/completar/reinstalar/verificar, badge de estado e progresso; verificar um usuário consegue iniciar/retomar/verificar cada download inteiramente pela UI do Oyvyo sem comando de shell.
- [x] 6.8 Implementar detecção dinâmica Ollama por endpoint configurado e escolhas salvas para cada papel do agente; verificar `/api/tags` atualiza a lista, modelos customizados/cloud podem ser informados e reiniciar o app preserva a escolha sem substituição por Ornith/default.
- [x] 6.9 Aplicar restrição de privacidade no roteamento: contexto padrão para Ollama/cloud contém snapshot textual estruturado e não screenshot; verificar páginas de busca/DOM rico não chamam ShowUI e nenhum payload remoto contém base64 de tela sem consentimento explícito para análise remota.
- [x] 6.10 Implementar contrato do micro-grounder visual como chamada stateless de uma imagem atual e um pedido objetivo, sem histórico de screenshots no modelo de reasoning; verificar chamada de grounding libera contexto/imagem ao concluir e reasoning posterior recebe resultado textual/coords com proveniência.
- [x] 6.11 Garantir Laya, quando instalado, como serviço permanente durante a vida do navegador, independente do painel e sem toggle comum e com migração de qualquer `laya.mode=off` antigo para ativo; verificar estado `ready` após warmup independentemente de painel/provider e nenhum fluxo de download do Laya aguarda ou bloqueia abertura do browser.
- [x] 6.12 Instrumentar chamadas do Laya por gate (pré-ação, pós-observação, recuperação) e eliminar avaliações redundantes/defer sem efeito; verificar replay registra razão/latência por gate, preserva decisões úteis e mantém orçamento acordado por passo sem desabilitar Laya.

## 7. Persistência e migração de dados

- [x] 7.1 Migrar memória/session store para SQLite do lado Rust com esquema versionado, isolamento por perfil e operações transacionais; verificar migração de fixture real preserva sessões, ordenação e buscas existentes.
- [x] 7.2 Migrar dados existentes de `better-sqlite3` de modo idempotente, criando backup antes de conversão e confirmando integridade antes de trocar a fonte autoritativa; verificar teste repete migração sem duplicar e compara contagens/checksums.
- [x] 7.3 Implementar falha/rollback de migração e recuperação de backup sem perda de dados; verificar simulação de interrupção em cada etapa volta para banco legível e mantém cópia de recuperação.
- [x] 7.4 Definir localização e ACLs de estado, downloads e configurações por perfil; verificar testes rejeitam caminho externo e instalação multiusuário não cruza dados entre perfis.
- [x] 7.5 Manter segredos em armazenamento seguro do sistema e passar ao sidecar apenas credenciais estritamente necessárias pelo canal protegido de runtime; verificar segredos não persistem em texto claro em banco, arquivos temporários ou logs.
- [x] 7.6 Migrar `~/Library/Application Support/ybytu` para `~/Library/Application Support/oyvyo` (e equivalentes por SO) sem apagar o original até sucesso; verificar fixture legado mantém settings, modelos baixados, providers escolhidos e cria backup/rollback verificável.
- [x] 7.7 Estabelecer precedência de configuração entre defaults, arquivo, preferências de UI e IPC de atualização sem sobrescrever seleção existente no startup; verificar escolher Gemma/Ollama persiste no arquivo e o modelo efetivamente chamado corresponde ao mostrado na UI/log.

## 8. Distribuição, atualização e remoção do legado

- [x] 8.1 Atualizar scripts de build e `electron-builder` para incluir sidecar e bibliotecas em macOS arm64, Windows x64 e Linux x64, com permissões e resolução de recursos explícita; verificar conteúdo dos pacotes por plataforma inclui todos os binários e nenhum caminho depende de PATH.
- [ ] 8.2 Integrar assinatura/notarização e tratamento das bibliotecas nativas para cada alvo de release; verificar inspeção do artefato final confirma assinatura válida e recursos executáveis carregáveis (`release-signing.md` e `.github/workflows/release-validation.yml` definem o fluxo nativo; artefatos assinados ainda dependem de credenciais válidas e execução da matriz).
- [ ] 8.3 Validar instaladores em ambientes limpos sem Node/Rust/Cargo/llama.cpp/Ollama; verificar smoke test completo abre browser, inicia sidecar, navega, prepara Laya e mostra estado correto dos demais modelos.
- [x] 8.4 Remover carregamento e publicação do addon `.node`, crate N-API, scripts de cópia e testes de ponte somente após todos os consumidores migrados; verificar build e busca de referências comprovam ausência de N-API em produção.
- [x] 8.5 Remover `@receptron/laya`, `node-llama-cpp`, SDKs Node substituídos e subprocessos/duplicações de inferência; remover persistência Node exclusiva do agente, mantendo `better-sqlite3` enquanto necessário ao histórico, Electron, React, CDP e demais dependências usadas pelo browser; verificar árvore production e lint/build sem imports residuais.
- [x] 8.6 Remover fallback legado de agente e timers de unload conflitantes por capacidade depois da equivalência; verificar uma única implementação de produção controla cada estado e o Laya permanece ativo durante todo o ciclo do browser.

## 9. Verificação integrada e liberação

- [x] 9.1 Rodar testes Rust para protocolo, máquina de estados, permissões, persistência, inferência e falhas de runtime; verificar `cargo test --workspace` passa para cada alvo aplicável.
- [x] 9.2 Rodar testes TypeScript/Electron de adapter, preload, IPC, UI e ações browser, atualizados para o contrato do sidecar; verificar `npm test`, `npm run typecheck` e `npm run lint` passam sem testes removidos para esconder regressões.
- [x] 9.3 Executar replay comparativo dos fluxos críticos: abrir/navegar, pesquisa e formulário, ação mutável com consentimento, DOM insuficiente → visão, cancelamento, provider indisponível e recuperação após crash; verificar relatório lista resultados esperados/observados e cada divergência resolvida.
- [x] 9.4 Executar matriz de falhas (rede fora, download parcial, modelo ausente/incompatível, disco insuficiente, sidecar encerrado, IPC inválido, provider lento e consentimento expirado); verificar browser continua operável e cada capacidade mostra erro/fallback honesto sem ação duplicada.
- [ ] 9.5 Medir startup, interação, CPU/RAM, resident set do Laya e pico do ShowUI contra baseline 2.7; verificar Laya começa desde startup sem bloquear browser e ShowUI não carrega com painel fechado.
- [ ] 9.6 Validar instaladores finais nos três alvos declarados em máquinas limpas e percorrer fluxo de usuário sem ferramentas externas; verificar evidências versionadas de instalação, logs diagnósticos redigidos e critério de release por plataforma.
- [x] 9.7 Executar `openspec validate rust-agent-sidecar-architecture --strict` e revisar cada requisito/scenario contra os testes e evidências de release; verificar validação estrita passa e nenhum requisito da change fica sem cobertura rastreável.
- [x] 9.8 Executar regressões baseadas nos incidentes registrados: clique "Passagens" sem falso risco de senha, mudança de aba SPA, autocomplete/calendário, nenhum screenshot remoto por padrão, modelo escolhido igual ao realmente chamado e erro de autorização sem loop; verificar cada caso tem resultado observável e passa em replay ponta a ponta.

## Reconciliação do legado — 2026-10-29

Os itens 8.5 e 8.6 foram reabertos: ainda existem dependências Node substituídas, módulos antigos e caminhos concorrentes no repositório. A aprovação do usuário autoriza o seguinte escopo de limpeza, cuja implementação não foi realizada em modo explore:

- Conferir consumidores e retirar `AgenticCore`/`LlmGateway` antigos.
- Remover clientes Node e dependências substituídos apenas quando não houver consumidor necessário; preservar as dependências ainda usadas pelo navegador.
- Extrair os helpers de execução ainda usados de `assistant_response.ts` e aposentar sua orquestração antiga.
- Retirar promessas de memória semântica/vetorial ou integração Qdrant que as implementações simples atuais não oferecem.
- Renomear `LayaCoreRouter` para refletir sua classificação heurística, preservando o serviço real de inferência Laya.
- Reclassificar o benchmark com modelo/executor simulados como teste sintético; retirar a alegação de ciclo real abaixo de 50 ms sem eliminar cobertura útil.
- Investigar consumidores do WebSocket direto de ações e removê-lo se não houver necessidade comprovada.

DOM-first é uma decisão intencional motivada pela demora e pelos erros observados com vision-first. Laya permanece residente durante a vida do navegador quando instalado; isso não autoriza presumir que seus pesos já estejam instalados em todo ambiente.

### Aplicação da consolidação — 2026-10-29

`consolidate-agent-architecture` removeu os módulos antigos, a ponte WebSocket opcional, os clientes Node e a memória sem consumidores; extraiu `task_contracts.ts` e `command_executor.ts`; renomeou o roteador heurístico e reclassificou o teste sintético. `better-sqlite3` permanece necessário a `history/history_index_repository.ts`, portanto sua remoção indiscriminada não faz parte do critério de limpeza. Evidências e resultados finais constam do relatório da consolidação.

Os itens 8.5 e 8.6 voltam a concluídos após a implementação e as verificações registradas em `consolidate-agent-architecture/implementation-report.md`: suíte TypeScript/Rust, typecheck, lint sem erros, build release e smoke com Electron/CDP/Qwen/ShowUI reais. Isso não conclui os itens de instaladores, assinatura ou aceitação multimodal externa real ainda pendentes.
