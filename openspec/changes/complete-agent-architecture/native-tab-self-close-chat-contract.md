# Self-close físico com sobrevivente — 8.2/2.6/7.1 parciais

## Destino definido antes de consentir

A descoberta só inclui a própria aba como alvo de tab_close quando o host oferece os callbacks de preparação/transferência, as capacidades são negociadas e existe uma sobrevivente elegível da mesma janela/perfil/partição. A seleção segue a ordem manual de fechamento, procurando a próxima elegível e depois a anterior. Aba de origem fixada, fechando, protegida ou aguardando decisão não recebe essa disponibilidade. Sem sobrevivente, a própria aba continua indisponível neste incremento; a última aba precisa de implementação própria conforme sua política existente, sem dispensa do critério.

O dispatcher captura antes do planejamento as views/URLs/revisões de navegação da origem e sobrevivente e o inventário da janela. Mudança ou substituição invalida a concessão. O rótulo local de consentimento identifica origem → sobrevivente, sem enviar seus títulos ao planejador. A operação mantém proposta, floor ask, consentimento e admissão única Rust, sem forjar remetente nem liberar bloqueios manuais.

## Ordem física sob a mesma ação

selfCloseTabForTask prepara redação privada na sobrevivente, com espera limitada a três segundos, antes de ativá-la. Revalida contexto/inventário/identidades, consome uma vez o recibo por view de origem e ativa pelo serviço compartilhado. O conjunto volátil tem teto de2048 identidades; saturação recusa novas concessões.

O callback do runtime solicita agent_transition_tab com tab_close_handover enquanto a ação original continua pendente. Depois do recibo Rust/SDK aceito, o chat move assinatura privada, conversa, atividade e cancelamento; o runtime conecta CDP à sobrevivente e obtém seu testemunho atual. Somente então uma concessão interna de uso único permite fechar a origem pelo serviço compartilhado closeTabAndWait. A concessão é vinculada à sobrevivente ativa e à origem física, não serializável para renderer/modelo. Antes de fechar, origem/sobrevivente/contexto/atividade são conferidos novamente. beforeunload não é ignorado, não se força fechamento e não se aplica política de última aba nesse caso com sobrevivente existente.

Falha anterior à ativação recusa efeito. Depois da ativação, ACK/CDP/cancelamento/contexto incompatível conserva resultado incerto e não repete o fechamento. O recibo operacional só é registrado após a tentativa física, mantendo action ID/geração/ledger da origem e a mesma tarefa/orçamento. Timeout exato de metadados pode recuperar o mesmo compromisso uma vez; não reexecuta ativação ou fechamento.

## Readback independente, privacidade e orientação

O readback é registrado na sobrevivente com referência física à origem antes de destruí-la. O estado tab_self_close exige inventário atual consistente antes/depois da leitura e concordância com destruição/remoção da view original. Origem movida/recriada ou discordância entre registro físico e inventário retorna unavailable; origem ainda presente não confirma fechamento. O look-up entre abas só vale para esse binding explícito. Efeito e entrega continuam avaliações distintas e o Rust recusa sucesso sem o inventário apropriado.

Referências privadas da origem não viram autoridade de execução na sobrevivente. Redação é preparada antes da ativação e a assinatura de destruição muda antes de fechar; fechar a origem não revoga a tarefa transferida. Valores conhecidos continuam protegidos na tarefa seguinte, sem journal ou persistência de entradas privadas.

Orientação recebida durante a última conferência impede fechamento e é preservada para reconciliação na mesma tarefa após o resultado incerto, antes de outra decisão. O buffer não registra seu conteúdo em diagnósticos. Suspensão aceita pelo IPC não é conclusão: a prova confere o resultado estruturado da tarefa, não somente o booleano de aceite da chamada.

O fechamento compartilhado também conserva a referência a WebContents durante close(): Electron pode liberar o getter da view sincronamente. Essa condição não causa dereferência de undefined nem fabrica ausência da aba; destruição/remoção continuam necessárias.

## Prova e limites

smoke_native_tab_self_close_chat.cjs usa chat/runtime, serviços compartilhados, coordenador CDP, views registradas e Rust/SDK reais. Nove variantes: aprovação, negativa, destino navegado depois do consentimento, sobrevivente pinned, repetição de metadados, CDP indisponível, cancelamento após transferência, cancelamento antes de fechar e orientação antes de fechar. Três variantes destroem a origem sob uma única ação self-close e duas avaliações independentes; nas demais a origem permanece. Conversa anterior, tarefa, redação privada e busy liberado são conferidos. Replay físico é recusado.

Planejador, avaliadores, consentimento e flag pinned são fixtures. A repetição de metadados injeta timeout antes do pedido, não simula perda real do ACK físico; o contrato anterior cobre respostas perdidas/tardias de forma sintética. Valores privados são sintéticos e semeados pelo host, sem digitação nesse harness. Mensagens de orientação verificam transporte/reconciliação, não qualidade semântica de um modelo real.

Última aba, escolha OS real de beforeunload, observação/recuperação nativa geral, arquivo/PDF/clipboard/share, journal, UI renderizada, modelos reais e distribuição continuam pendentes. Não há fechamento de8.2/2.6/7.1 por esse incremento:18/55 tarefas,37 abertas,10/40/13 e124 cenários/63 origens preservados; aceite not-attested. Relatório próprio: docs/evidence/complete-agent-architecture/native-tab-self-close-chat/validation.json. Relatórios anteriores mantêm seus candidatos e limites.
