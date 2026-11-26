# Evidência terminal sem página posterior — 8.2 parcial

## Contrato preparado

`TerminalWindowCloseEvidence` tem envelope fechado com escopo anterior, ação/digest e uma de duas variantes. `window_close_prepared` exige inventário completo com apenas a aba original ativa; não comprova fechamento. `window_close_observed` carrega inventário, aba ativa e fatos separados de destruição da janela e da view original. Não transporta URL, texto de página, labels, screenshots ou conteúdo privado. Janela destruída com aba viva, aba destruída ainda no inventário, aba ativa estrangeira, duplicatas, excesso de IDs e campos extras são inválidos.

A confirmação exige janela e view original destruídas, inventário vazio e nenhuma aba ativa, sob a mesma identidade de tarefa/perfil/janela/aba/revisão/geração/ação/digest anterior. Destruição da aba sozinha, remoção do registro, criação de substituta e preparação não confirmam fechamento. Vetores canônicos compartilhados são conferidos por Rust e TypeScript; a autoridade Rust só pode ser construída para o comando próprio tab_close e identidades do pending command fornecidas pelo serviço. É classificador puro, não recibo de despacho, consumo de ação, prova criptográfica ou conclusão do objetivo.

O contrato é separado de NativeToolObservation de página e ambos os parsers rejeitam usá-lo como esse pacote. Não criar documento HTML vazio ou citação de página fechada para passar por AgentObserve. Nenhuma operação/capacidade nova foi negociada por esta base, nem close-window foi liberado na descoberta.

## Testemunho físico do host

`captureTerminalWindowClose`, no módulo de abas de produção, captura referências físicas originais, preferência close-window e recibo de admissão correlacionado. É read-only: não fecha, não altera preferência, não transfere tarefa e não concede dispensa de cancelamento. A preparação exposta é cópia; mutação pelo consumidor não altera a identidade retida. Navegação invalida. Recriação observada de ID, mudança de política ou perfil/owner divergente torna o testemunho indisponível sem reviver após restauração. Exceção de getter/lifecycle falha fechada. Descarte remove o listener próprio.

O futuro executor deve cercar suas mutações com revalidação/lease e consumir o pending action uma vez: este coletor não observa atomicamente toda mudança entre leituras nem estabelece atribuição causal de ações concorrentes. Indisponibilidade/inconsistência não é prova de falha física nem autorização para replay.

## Prova física e limites

`smoke_terminal_window_evidence.cjs` usa BrowserWindow, WebContentsView e serviços de criação/fechamento reais. Seis variantes: fechado, ID recriado, navegado, política alterada, perfil divergente e testemunho descartado. Fechar outra janela não confirma a original; view destruída com janela ainda viva continua parcial. Somente a variante sem invalidação confirma ausência física final. Testes também recusam campos de página/segredo e contexto/ação/digest trocados.

Recibo de admissão e pedidos de fechamento são fixtures do host. A prova não entra pelo chat, não executa comando terminal pelo agente, não fornece resultado a uma tarefa Rust e não faz app.quit/shutdown completo. Não há UI renderizada, escolha OS de beforeunload, persistência terminal, modelo real ou pacote instalado atestados.

## Integração obrigatória restante

Ligar preparação e observação terminal a operação/capacidade Rust/SDK com revisão e pending action reais, validação de reply antes de ACK/eventos e consumo único. Integrar serviço físico, coordenador normal/privado de janela e proteção limitada da reconciliação antes da drenagem/shutdown. Registrar operação/efeito e avaliar a entrega original sem página inventada; objetivo restante precisa de suspensão/retomada honesta. Provar negativa, cancelamento/quit em voo, beforeunload OS e erro de persistência. Journal completo normal e privado em memória mantêm7.3–7.5. Mantidos18/55,37 abertas,10/40/13 e aceite not-attested.
