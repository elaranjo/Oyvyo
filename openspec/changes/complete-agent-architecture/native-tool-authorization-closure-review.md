# Revisão de fechamento de 8.1

## Critério e propriedade

8.1 exige contratos autorizados de tarefa para APIs existentes de abas/find/zoom/salvar página/PDF/copiar URL/share, com schemas/allowlist/risco/escopo/capacidade por plataforma e sem remetente IPC forjado. Integração aos serviços/planner do chat, efeito real, concorrência, diálogo/destino e arquivo entregue pertencem a8.2 e2.6. Não mover esses critérios para fora da fila nem atribuí-los a esta revisão de contrato.

| Parte de8.1 | Evidência direta | Limite |
| --- | --- | --- |
|13 schemas e allowlist fechados | browser_tools.rs/browser_task_contracts.ts, vetores compartilhados e testes adversariais | Sem paths/comandos/autoridade arbitrários |
|Escopo vivo | Janela imutável no início, revisão/observação/ACK atuais; testes Rust/SDK e recusas nativas | Host deve reconferir o registro antes do efeito em8.2 |
|Autorização de proposta concreta | native_tool na fila/pending_action existentes; WaitingApproval/Executing, negativa/descarte, action ID/geração, recibo v2 exato e consumo único | Consulta de revisão não concede execução; sem segundo controlador |
|Risco e precedência | Classificador comum, piso não rebaixado por allow, deny prioritário e porta explícita, ask adicional para leitura | OS/destino/dados continuam exigidos na integração |
|Capacidade por plataforma | Consulta de métodos e contexto reais em macOS arm64; vetores de métodos darwin-arm64/win32-x64/linux-x64, ausência/recurso/escopo recusados | Windows/Linux são simulações de contrato; execução nativa está nos gates10.x |
|Sem remetente falso | Consulta tipada de serviços/WindowContextRegistry e transporte próprio de tarefa | Bloqueio manual agentBusy preservado; nenhum IPC privilegiado fabricado |
|Produtor e consumidor |13 propostas no binário release/SDK compilado,18 operações repetidas, respostas incompatíveis recusadas antes de ACK/eventos | Provider, capacidades e recibos do harness de ações são fixtures |

## Decisão de fechamento

O incremento native-tool-actions completa o contrato de autorização antes ausente; a prova de13 comandos confirma o caminho compartilhado com os gates de tarefa. Com as verificações registradas em `docs/evidence/complete-agent-architecture/native-tool-actions/validation.json`,8.1 pode ser marcada concluída. A implementação efetiva e a prova de entrega continuam em8.2;2.6, qualidade real, journal e distribuição mantêm seus critérios próprios. Nenhum critério de origem é promovido apenas por esta tarefa adicional. O aceite geral permanece not-attested.

## Retomada

Retomar em8.2 pela ligação da descoberta ao contexto enviado pelo chat/runtime e por um executor de tarefa sobre serviços compartilhados. Conferir escopo depois de consentimento e antes do efeito, cancelamento, entrega observada e evidência de ferramenta sem converter recibo em sucesso do objetivo. Share não tem backend disponível. Não reimplementar os schemas, a revisão read-only ou a fila/pending_action já comprovados.
