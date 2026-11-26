# Fechamento de outra aba sob autoridade de tarefa — 8.2 parcial

## Serviço compartilhado e proteção manual

O caminho de produção chat/runtime pode propor `tab_close` para outra aba elegível da mesma janela/perfil/partição. O comando passa pela fila, expectativa, consentimento Ask e admissão única Rust existentes. A aba da tarefa permanece ativa; sua revisão, orçamento e contexto não são transferidos neste incremento.

`closeTabForTask` reutiliza `closeTabAndWait`/`closeTab`. Um símbolo privado e um WeakMap criam uma permissão interna de uso único, associada ao escopo e à aba alvo. Opções JSON de IPC não reproduzem essa identidade. O bloqueio manual continua ativo. A entrada confere o recibo exato, copia o escopo antes de esperar, verifica atualidade novamente e recusa reaproveitamento do recibo, inclusive quando o mesmo tab ID é recriado. O registro de recibos usados é limitado por WebContents de origem; sua saturação recusa novas concessões.

Pisos de risco e precedência deny/allow/ask permanecem. A aprovação identifica o fechamento e o título atual do alvo apenas na UI local do mesmo perfil; o título fica fora do planejador e do pacote nativo. Contexto já alterado antes da aprovação é descartado sem pedir consentimento obsoleto. Alvos fixados, fechando, com decisão sensível/beforeunload pendente ou em autenticação protegida ficam fora da lista elegível; o serviço não liga includePinned, confirmSensitive, confirmBeforeUnload ou forceClose. O fechamento respeita a implementação de beforeunload e o lifecycle compartilhados. Este incremento não atesta escolha real em diálogo OS.

## Identidade do alvo antes de planejar

`prepareTaskToolContext` guarda, por view de origem, o escopo e as identidades WebContents dos alvos, contador de navegação principal e digest de URL. Descoberta posterior não renova uma aprovação antiga. O dispatcher confere esse testemunho antes e depois da admissão e imediatamente antes de chamar o serviço. Mudança de documento, perfil, janela ou substituição do WebContents invalida a concessão.

O allowlist enviado ao planejador contém até oito alvos por proposta para preservar seu orçamento; o prompt declara que essa lista não é o inventário completo nem prova ausência. O inventário independente mantém até128 abas e falha fechado se o registro da janela estiver incompleto ou com propriedade inconsistente. Valores, títulos e URLs não entram no pacote ou no contexto nativo.

## Readback e avaliação

`agent.native-tab-observation.v1` negocia o estado `tabs` do pacote de observação nativa v1, mantendo19 operações. Campos fechados: IDs únicos e limitados e ID ativo pertencente à coleção, ou null. Rust e SDK preservam os demais vínculos de despacho/observação. Cliente sem essa capacidade não recebe a ferramenta no planejamento e recusa o pacote antes do IPC.

O collector registra a identidade física do alvo antes do serviço e lê o estado depois. Confirmar ausência exige WebContents original destruído e ID ausente do registro global. Transferência para outra janela/perfil, substituição ou remoção prematura do registro com WebContents vivo produzem contexto alterado, sem falsa confirmação. Um alvo ainda presente e estável permanece no inventário; mudanças durante a coleta invalidam o pacote. O resultado operacional do serviço é `dispatched`; a destruição e remoção são avaliadas separadamente.

A autoridade Rust deriva o ID esperado do comando pendente. Confirmação e entrega exigem inventário atual que demonstre a ausência desse alvo e preserve a aba ativa da tarefa. Citar pixels da página não substitui essa prova de UI nativa; teste do produtor recusa essa tentativa no efeito e na conclusão. A projeção para raciocínio contém contagem, aba ativa, presença da aba da tarefa e presença do alvo esperado, preservando o pacote completo e seu digest. O teste de128 IDs demonstra projeção inferior a512 bytes sem modificar a evidência.

A reconciliação distingue causa e entrega: uma avaliação de efeito válida precisa ser aceita antes da conclusão, mas sua atribuição pode continuar uncertain. Se uma leitura atual suficiente e a avaliação independente comprovam o objetivo, a tarefa pode concluir sem transformar aquele efeito em confirmed. O produtor mantém a incerteza no ledger; fatores incorretos, alvo ainda presente, inventário indisponível e conclusão anterior à avaliação continuam recusados. Esse ajuste de5.3 substitui a restrição anterior que exigia efeito confirmed para toda entrega nativa, evitando repetição/ajuda quando a entrega atual já é comprovável.

Uma nova ação executável invalida a propriedade do readback anterior, inclusive wait e propostas posteriormente descartadas; finish preserva o contexto para avaliação de entrega. A tarefa8.2 ainda precisa de observação nativa geral/reconciliação após ações intermediárias, sem reutilizar autoridade obsoleta.

## Prova atual e limites

`smoke_native_tab_close.cjs` usa a entrada de produção chat, BrowserManager/AgentWorld, dispatcher, Rust release e fechamento/lifecycle reais. As abas alvo são criadas pelo serviço de produção. Modelos, decisão de consentimento e registro inicial da aba de origem são fixtures. Casos: aprovação com fechamento/readback/duas avaliações; negativa mantendo o alvo vivo; navegação e mudança de perfil após planejamento sem despacho; recibo recusado contra um tab ID recriado. O caso adicional de atribuição incerta fecha o alvo e conclui pela leitura atual, preservando o efeito uncertain e sem repetição. Seis tentativas de fechamento manual/JSON ficam bloqueadas. Não há efeito de clipboard/arquivo/share.

Provas de unidade/produtor cobrem shape e digest compartilhados, capacidade ausente, inventário alterado/movido, rejeição de fallback visual e descarte de readback antigo ao enfileirar wait. Eventos e mensagens do chat são evidência de integração; painel renderizado, inferência de modelo real, diálogos OS e pacote instalado continuam sem aceite.

## Continuidade do escopo aprovado

Continuar8.2 por criação/ativação e transferência autorizada do escopo da mesma tarefa Rust, incluindo invalidação dos alvos, callbacks de chat/atividade/privacidade e fechamento da própria aba com transferência ou término explícito. Permanecem seleção/identificação de alvos protegidos, observação nativa geral, recuperação de avaliações inválidas e entregas de arquivo/PDF/clipboard/share com destino e consentimento apropriados. Guardas2.6, journal7.x, UI renderizada e avaliações/distribuição9–10 mantêm seus próprios critérios. Nada disso é promovido por este incremento:18/55 tarefas,10/40/13 origens e aceite `not-attested` preservados.

## Registro do candidato

Relatório próprio: `docs/evidence/complete-agent-architecture/native-tab-close/validation.json`. O snapshot anterior é preservado sem alteração em `previous-baseline-audit.json` e conferido contra o hash do relatório anterior antes de renovar a auditoria. Os relatórios antigos mantêm suas fontes e contagens originais. As verificações deste candidato não promovem8.2, as classificações de origem ou o aceite geral.
