# Contratos de ferramentas nativas — incremento de8.1/2.6

## Comandos fechados

Rust browser_tools.rs e TypeScript browser_task_contracts.ts definem13 propostas: criar/ativar/fechar aba, iniciar/avançar/encerrar find, consultar/definir/resetar zoom, salvar página/PDF, copiar URL e compartilhar página. O discriminante tool e seus campos são fechados, sem comandos arbitrários, JavaScript, sender_id, aprovação embutida, caminho de arquivo ou conteúdo/destino de share fornecidos pelo modelo. Exportar/copiar/compartilhar se refere à página vinculada; destino de arquivo depende do diálogo humano da integração futura.

O envelope schema_version1 inclui tarefa, perfil, janela, aba, revisão, geração e fingerprint. IDs têm1..128 bytes UTF-8, revisão/geração inteiros positivos seguros em JS, hash64 hex minúsculo. URL de nova aba aceita somente HTTP(S), sem userinfo, controles ou mais de8192 bytes. Find aceita até4096 bytes UTF-8; zoom finito fica em0.25..5.0. Tipos/valores extras, booleanos textuais e destinos externos em share são recusados. Host também recusa Unicode malformado antes do wire.

Rust e TS validam admissão por igualdade de todos os campos do escopo corrente, allowlist de ferramentas e conjunto de abas do contexto. A função compara o contexto recebido pelo chamador: ainda não é uma ligação com o estado vivo de AgentService. Validação não é autorização nem lease de execução. O piso de risco define read/allow para find/leitura de zoom, reversible/allow para zoom e mutating/ask para abas; salvar/copiar/share têm sensitive/ask. Políticas de destino/dados, deny e consentimento do controlador/OS continuam obrigatórios na futura ligação; este piso não é uma segunda autoridade.

## Descoberta no serviço existente

PageToolsDispatcher.getTaskToolContractCapabilities resolve aba, WebContents, janela e ProfileContext reais, sem simular remetente IPC. Confere perfil/partition da aba e da janela, ciclo de vida ativo e IDs; contexto estranho, ausente, destruído ou em fechamento recebe zero disponibilidade. A resposta explicita executionReady:false. available significa apenas presença dos métodos do serviço, nunca permissão ou prontidão para executar uma tarefa.

A descoberta usa os métodos efetivos, não só o nome do sistema, nos alvos darwin-arm64,win32-x64,linux-x64. Arquivo exige método de captura/escrita e diálogo; URL exige leitor e writer de clipboard; share exige backend explicitamente disponível. O serviço atual de share retorna indisponibilidade e não é anunciado como disponível. Descobrir capacidades não chama esses métodos nem afrouxa o bloqueio de mutações durante controle do agente.

O adaptador de proposta traduz payloads validados para IDs/opções dos serviços de página existentes, sem executar IPC nem aceitar paths/URLs/texto de compartilhamento extras. Operações de abas ficam para seu adaptador de escopo próprio. Cancelamento, entrega de arquivo e resultado de share ainda não são produzidos por este incremento.

## Provas

O fixture browser_native_tools.v1.json é consumido pelos testes Rust e TS:13 comandos válidos idênticos, round-trip, allowlist completa e casos adversariais. Outros testes verificam prioridade do piso sensível, capacidades ausentes, abas externas, revisão/perfil/janela/aba/fingerprint divergentes, limites UTF-8/Unicode/zoom e cópia defensiva. Testes do dispatcher comprovam a consulta sem disparos e manutenção do bloqueio manual.

smoke_native_tool_contracts.cjs usa BrowserWindow/WebContentsView e WindowContextRegistry reais em userData temporário. A entrada no mapa de abas e o escopo de tarefa são fixtures. Confere descoberta, janela fechando/escopos estrangeiros, share ausente, zero diálogos/clipboard writes e texto/zoom/abas intactos. Não executa contratos no Rust, não invoca ferramentas pelo agente nem atesta instalação/assinatura/outros SO. Os testes dos outros alvos são simulações de métodos, não prova nativa de disponibilidade.

## Próxima aplicação e fechamento

8.1 permanece aberta: falta ligar proposta/capacidades ao estado autorizado da tarefa Rust, negociar o contrato, revisar/recusar respostas antes de promover ACK/contexto e provar escopo/risco por troca nativa. 8.2 deve então integrar propostas ao planejamento/fila única e executar nos serviços compartilhados com lease de ação válido, preservando concorrência/consentimento, mudança de aba, cancelamento e entrega verificada. Não chamar getTaskToolContractCapabilities como se fosse autorização, nem passar remetente falso ou desativar agentBusy.

2.6 também permanece aberta: a exclusão de paths/conteúdo arbitrário é uma fronteira de schema, não prova completa de arquivo/share/clipboard. Nenhuma tarefa/origem foi promovida;17/55 e10/40/13 preservados, aceite not-attested. Não há exposição nova de ferramentas ao modelo ou execução de efeitos nativos neste incremento.
