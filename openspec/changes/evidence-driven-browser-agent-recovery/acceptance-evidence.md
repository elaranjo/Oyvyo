# Registro de validação

Data: 2026-10-05  
Escopo: aplicação de `evidence-driven-browser-agent-recovery` no checkout atual.

## Critério de leitura

Despachar uma ação, preencher um campo, mudar URL/DOM ou receber resposta do provider não conta como entrega. O cenário de pesquisa só passa quando a página controlada registra o envio e exibe resultados que correspondem à solicitação. O fixture de autocomplete não padronizado é um teste holdout; sua estrutura serve apenas como entrada de teste, não como regra de runtime.

## Validação automatizada

| Área | Evidência | Resultado |
| --- | --- | --- |
| Tipos e contratos TypeScript | `npm run typecheck` | Passou após os ajustes de timeout e retomada. |
| Regressão completa TypeScript | `npm test` | 120 arquivos e 798 testes passaram. |
| Estado, política, ledger, contratos e providers Rust | `cargo test -p oyvyo-core -p oyvyo-agent-sidecar` | 91 testes do sidecar e 32 do core passaram; um teste Laya foi ignorado por exigir o bundle local de 1,7 GB e ONNX Runtime preparado. |
| Runtime do navegador | `src/tests/browser_task_runtime.test.ts` | 56 testes passaram, incluindo submissão distinta de preenchimento, reconciliação do objetivo, interrupção humana, retomada e escalonamento de avaliação inconclusiva. |
| Serialização e cliente do sidecar | `src/tests/rust_sidecar_client.test.ts`, `src/tests/chat_rust_authority_contract.test.ts` | Cobrem negociação aditiva, escopo/geração, imagens correlacionadas, suspensão retomável e runtime Rust como autoridade. |
| Intervenção e liberação da interface | `src/tests/chat_abort_and_ui_feedback.test.ts`, `src/tests/browser_manager.test.ts` | Cobrem origem de atividade, mudanças de aba, cancelamento e liberação do estado ocupado. |
| Sintaxe da avaliação de navegador | `node --check src/scripts/smoke_browser_runtime.cjs` | Passou. |
| Protocolo do sidecar | `npm run smoke:sidecar` | Handshake, ping e encerramento gracioso passaram. |
| Navegador e recuperação visual | `npm run smoke:browser` | Passou fora do sandbox: ação SPA via CDP, seleção de opções do fixture, calendário somente leitura, efeito e entrega reconciliados; grounding visual local → ShowUI → clique CDP também passou. |
| ShowUI isolado | `npm run smoke:showui` | Qwen estruturado, modelo ShowUI GGUF + mmproj e grounding do botão sintético em `[0.790, 0.650]` passaram; sidecar encerrou normalmente. |

Os smokes que inicializam Electron abortaram sob o sandbox com `SIGABRT` em `_RegisterApplication`/`NSApplication init`; repetidos fora do sandbox, ambos passaram. O crash foi de inicialização nativa do Electron, antes de executar o cenário. O registro preserva abaixo o resultado dos cenários reais de modelo, inclusive a limitação encontrada no holdout.

## Avaliações com modelos e páginas controladas

| Cenário | Configuração e evidência | Resultado |
| --- | --- | --- |
| Pesquisa em fixture padrão | Planner local configurado `ornith-1.5:9b`, raciocinador embutido `qwen2.5-0.5b`; 3 execuções independentes. Cada execução produziu ações `type → click → click`, registrou submissão e resultados correspondentes, sem pedir ajuda. | 3/3 entregas confirmadas; nenhuma foi contada como sucesso só por preencher o campo. |
| Avaliação visual real | Sidecar Rust enviou screenshot sintético de um botão ao Ollama local `ornith-1.5:9b`; resposta tipada preservou provider, modelo, tarefa, aba e geração. Repetido 3 vezes. | 3/3 avaliações recebidas com proveniência; nenhuma página ou screenshot de usuário foi enviado a serviço externo. |
| Autocomplete holdout sem semântica ARIA convencional | Fixture controlado com campo que limpa ao perder foco, opção focável sem papel/atributos de combobox e botão de aplicação. Com `qwen2.5-0.5b` e o planner configurado `ornith-1.5:9b`, o modelo não produziu uma sequência válida de ação: o limite observado foi de 4 falhas locais e 2 chamadas externas por rodada; as respostas externas terminaram em timeout ou saída inválida. | Não submeteu, não mostrou resultados e não declarou sucesso. Após orientação para continuar a mesma tarefa, retomou o planejamento e preservou o histórico; voltou a pedir assistência somente após esgotar a rodada limitada seguinte. A tarefa permaneceu cancelável/retomável. **Este par de modelos não concluiu o holdout.** |

O resultado do holdout é uma falha de capacidade/saída do par de modelos testado, não uma aprovação do cenário. Ele demonstra que não houve falso sucesso nem repetição infinita, mas deixa aberto melhorar a taxa de conclusão do modelo pequeno em páginas não padronizadas. Não foi acrescentado tratamento específico de autocomplete ao runtime.

O harness foi também executado em modo de três repetições para esse holdout. O stdout estruturado por execução excedeu o limite de saída preservado no registro desta conversa; por isso, não atribuo métricas individuais às três tentativas aqui. A tabela acima descreve a execução detalhada cujo resultado foi integralmente inspecionado. Os cenários padrão de pesquisa e avaliação visual têm, cada um, três resultados registrados.

## Cobertura ligada às tarefas

| Grupo | Evidência principal |
| --- | --- |
| 2. Checkpoint e contratos | Tipos Rust/Core, protocolo versionado e testes de serialização, limites, escopo, revisão do objetivo e correlação no cliente TypeScript. |
| 3. Efeito, impacto e imagem | Avaliações de efeito/completion correlacionadas no sidecar; triagem Laya; roteamento de imagem original para raciocínio visual; ShowUI separado de confirmação de efeito. |
| 4. Reconciliação do objetivo | Testes de preenchimento sem submissão, entrega após operação seguinte, texto de confirmação atual e rejeição de evidência ausente/stale. |
| 5. Diagnóstico e aprendizagem | Ledger por tentativa, bloqueio de repetição sem progresso e memória de experiências sanitizadas com conclusão verificada. |
| 6. Escalonamento | Testes de planner local, provider configurado, saída inválida, timeout, autenticação, payload visual e correlação de frame. |
| 7. Ajuda e limites | Testes que bloqueiam pedido direto de ajuda, distinguem suspensão e assistência e mantêm o checkpoint diante de limites. |
| 8. Intervenção | Testes de pausa, invalidação de proposta stale, reobservação e retomada automática da mesma identidade; orientação abre apenas uma nova rodada limitada, sem zerar histórico ou orçamento global. |
| 9. Integração e privacidade | Testes da rota de produção com autoridade Rust, telemetria sanitizada, transporte limitado e ausência de clientes/loops concorrentes. |
| 10. Aceitação | Testes determinísticos, smokes de sidecar/ShowUI/navegador e avaliações reais acima. O caso holdout permanece documentado como não concluído por este par de modelos. |

## Limites desta validação

- O modelo maior testado foi um modelo local servido pelo Ollama; isso exercita o adaptador externo ao modelo embutido sem enviar dados à nuvem. Outros destinos configuráveis (Anthropic e Gemini) são cobertos por testes de contrato/mock, não por chamadas reais nesta validação.
- O fixture controlado não representa toda a web. O código de produção recebe observações e propostas genéricas; o caso não padronizado é um holdout para detectar dependência indevida de semântica convencional.
- O modelo de 9B e o modelo embutido especificados acima não resolveram o holdout. A política mantém a tarefa incompleta, tenta novamente dentro de limites e pede contribuição após esgotar as rotas configuradas; não há garantia de que um modelo fraco consiga inferir qualquer interação arbitrária.
