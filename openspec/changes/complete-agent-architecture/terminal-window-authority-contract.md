# Registro terminal Rust/SDK — 8.2 parcial

## Operação negociada

`agent_record_window_close`,21ª operação reconhecida, exige `agent.terminal-window-close.v1` e ACK de operação. O envelope fechado recebe `TerminalWindowCloseEvidence`, sem URL/texto/imagem de página posterior. Rust aceita preparação apenas para a ação própria tab_close pendente em Executing, já autorizada e admitida para despacho, com tarefa/perfil/janela/aba/revisão/geração/fingerprint/ação/digest e expectativa atuais. Negativa, autorização sem admissão e observação antes de preparação são recusadas.

A preparação reserva a transação. A observação posterior é registrada uma vez; só sua repetição exata recupera o mesmo recibo. Preparação repetida antes do resultado é idempotente; depois do resultado não retorna um estado anterior. Contexto, digest, ação ou fatos diferentes são recusados. Cancelamento explícito continua permitido e impede reutilização do recibo. Deadline/abort do pedido são registrados pelo mecanismo existente de request cancellation.

`AgentWindowCloseRecorded` vincula schema, escopo anterior, ação/digest, digest canônico da evidência, etapa, fato físico closed e estado. O SDK confere família, campos, escopo, hashes, etapa, closed e fase antes de promover ACK/cache/recovery/eventos, e novamente na API pública. Expectativas retêm somente metadados limitados. Cópias defensivas impedem mutação posterior dos objetos de entrada/saída.

## Distinção entre fato físico e conclusão

O registro **não consome o pending action**, não altera orçamento/ledger, não confirma efeito por raciocínio nem conclui o objetivo. O estado permanece Executing e a expectativa original é histórica. `closed:false` não significa autorização para repetir fechamento; o resultado registrado é imutável. A confirmação física `closed:true` exige os fatos correlacionados do contrato terminal, nunca uma página vazia ou despacho bem-sucedido.

Enquanto a transação está reservada, o dispatcher Rust recusa operações comuns de página, estratégia, revisão, intervenção, retomada, aprovação, descarte, planejamento e resultado operacional genérico. Somente registro terminal exato, consulta de estado e cancelamento explícito são permitidos. Consultar estado não promove a página anterior a documento atual. Uma futura reconciliação terminal deve consumir a ação uma vez e avaliar a entrega original por evidência nativa, antes de liberar a drenagem/shutdown. A reserva atual não é uma dispensa de cancelamento no host.

## Provas e limites

Testes Rust conferem autorização/admissão, preparação anterior ao resultado, oito correlações adulteradas, resultados fechado/não fechado, retries exatos, consumo/budget/ledger preservados e recusa após cancelamento. Os testes SDK adulteram26 combinações de etapa/recibo/família/fase/ACK/capacidade/contexto antes da promoção.

O round-trip real SDK/sidecar exercita21 operações, dois resultados terminais sintéticos e bloqueio das rotas comuns. Não é execução de browser nem prova de perda real de ACK.

`smoke_terminal_window_authority.cjs` combina tarefa/admissão Rust reais, preparação/readback do coletor de produção e ciclo físico Electron. Uma variante destrói a janela/view e outra as mantém vivas; Rust registra os fatos corretos sem receber página posterior e preserva a barreira de ação. Planejador, aprovação e pedido físico de fechamento são fixtures do host. O smoke não entra pelo chat/executor e não executa app.quit, coordenadores completos, efeito/entrega terminal ou persistência.

## Integração obrigatória restante

Completar consumo do resultado operacional, avaliação de efeito e reconciliação da entrega sem observação de página inventada. Ligar o caminho ao executor/chat e aos coordenadores de janela normal/privada, com proteção limitada antes da drenagem/shutdown, cancelamento/quit concorrente, beforeunload OS real, persistência terminal sanitizada normal e privado em memória. O resultado físico sozinho não fecha7.3–7.5 nem8.2. Não liberar close-window na descoberta por este incremento. Mantidos18/55,37 abertas,10/40/13 e aceite not-attested.
