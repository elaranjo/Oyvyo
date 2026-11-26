# Continuação terminal explícita Rust/SDK — 7.1/7.4/8.2 parciais

## Escopo e autoridade

A capacidade `agent.terminal-task-continuation.v1` acrescenta uma variante fechada à operação existente `agent_resume`; permanecem 22 operações. A variante recebe `additional_steps: 0` e `terminal` com schema v1, escopo histórico, ação/comando/digest do resultado observado e destino explícito de perfil/janela/aba. Não transporta objetivo substituto, aprovação, ação a repetir ou extensão de orçamento. A retomada comum continua exigindo o escopo original e extensão positiva; não serve para fechar a reserva terminal.

Rust exige resultado terminal correlacionado com entrega pending/uncertain, tarefa suspensa por native_scope_reconciliation e nenhuma ação pendente. Complete, contexto adulterado, outro perfil, destino ocupado e IDs de janela/aba destruídas são recusados. Retry exato antes da observação é idempotente; outro destino é recusado. A autoridade física do destino ainda deve ser estabelecida pelo host na integração restante; receber IDs no protocolo não prova uma janela existente nem uma intenção humana.

O vínculo muda a tarefa para Planning e conserva orçamento de ações, contador/limite global de planejamento, sequência de ações, ledger e falhas. Retira DOM/URL atuais, permissões, autoridade/readback nativos, expectativas e propostas antigas. A reconciliação histórica mantém o requisito de entrega ausente. A observação antiga conserva apenas o piso histórico de geração/fingerprint já sanitizado; não é uma página atual utilizável.

## Barreira de observação

Enquanto aguarda a observação, a reserva terminal continua bloqueando operações ordinárias. A primeira observação aceita precisa corresponder ao perfil/aba de destino e superar a geração anterior. Readback nativo da ação aposentada é recusado. Só essa aceitação retira a reserva e o vínculo transitório; não executa ação nem restaura consentimento. Cancelamento impede vincular ou consumir a observação da continuação inativa. O planejamento também confere a barreira no método de serviço, além do dispatcher.

O SDK exige capacidade negociada, ACK de operação e contexto/contadores correlacionados antes de enviar. Valida schema fechado e destino/digest/contadores do recibo antes de promover ACK, recovery context ou eventos. Orçamento de ações deve coincidir com o capturado; contadores de planejamento são inteiros u32 limitados e sua preservação é provada pelo produtor Rust, não inferida de campos ausentes no cache anterior do SDK. A fase awaiting_observation bloqueia planejamento, orientação e retomada comum. Observação válida encerra essa fase; referências visuais/nativas anteriores são retiradas no vínculo. ACK ordinário não aceita um terminal_binding inesperado.

## Provas e limites

Os testes Rust exercitam complete/pending/uncertain com fechamento confirmado ou inconclusivo, correlação adulterada, destino ocupado, IDs aposentados, retry, preservação dos contadores/ledger e rejeição de observação antiga/readback. Os testes SDK conferem capacidade ausente, orçamento/recibo/ACK adulterados, resposta inválida sem promoção de caches e barreira de nova observação. O round-trip nativo usa Rust e SDK reais, com planner e recibos sintéticos; confirma a variante nas mesmas 22 operações. Não executa fechamento físico nem continuação pelo host/UI.

Relatórios deste incremento ficam em `docs/evidence/complete-agent-architecture/terminal-task-continuation/`. O audit anterior é preservado e conferido contra terminal-result-delivery antes da atualização. Evidências históricas não são atribuídas ao candidato recompilado.

Restam seleção e autorização do destino no host, reconexão CDP, observação real, objetivo sanitizado completo e continuação pelo runtime/UI, inclusive cancelamento e renderer ausente. O main ainda não oferece deliverTerminalResult nem liga o preflight de capacidade à preparação; close-window padrão permanece bloqueado. Esta variante não restaura AgentTask após crash e não fecha journal operacional/isolamento privado integral, app.shutdown/quit/OS, qualidade real, distribuição ou desempenho. Mantidos 18/55, 37 abertas, 124 cenários, 63 origens, 10/40/13 e aceite not-attested. Nenhuma tarefa/origem promovida. A revisão de planejamento continua separada e sem aplicação.
