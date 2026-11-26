# Reentrada pelo chat, preload e formulário — 7.4/7.5/8.3 parcial

O shell oferece reenterOperationalRecoveryTask por um canal separado do resume antigo. A seleção exige taskId/revision/recordSha256 atuais, um valor por slot [redacted] e o destino mostrado no formulário (perfil/janela/aba/origem). Profile IPC deriva a autoridade do remetente principal registrado, nunca do payload. Recarrega catálogo, recusa owner ativo, privado, capacidade ausente, seleção obsoleta, cardinalidade incompatível e destino divergente. A origem precisa ser HTTP(S) canônica sem credenciais; até32 valores,4096 bytes por valor e2048 bytes de origem. Dados/campos extras não ampliam autoridade.

O inspector confere o destino físico atual; main reclama novamente sua lease e o chat compara o destino com essa lease antes de preparar os valores. A guarda física existente continua cobrindo geração/navegação/interação/lifecycle e é reconferida antes da preparação. Os valores entram somente em AgentPrivateInputs; o histórico recebe a mensagem pública de retomada. O runtime recebe a lease privada interna do incremento anterior, mantendo ID/revisão/orçamentos, nova observação, avaliações/consentimento atuais e nenhum replay histórico.

Cópias de transporte são descartadas assim que deixam de ser necessárias: payload IPC após cópia validada; argumento de main após sua cópia; valores do contexto de chat imediatamente após registro privado; finally cobre falhas e retornos anteriores. Limpar referências/arrays não é promessa de apagar criptograficamente strings da memória. O registro privado vivo conserva a propriedade/limpeza normal de tarefas suspensas; falha sem checkpoint retido o limpa no finally. Nenhum valor entra no retorno IPC ou texto de erro.

## Interface

O catálogo anuncia disponibilidade somente quando as capacidades de restauração/entrada privada/retirada estão negociadas. A tarefa com slots suportados abre campos não controlados, fora do estado React, com máscara visual e suporte a múltiplas linhas. Os marcadores exibidos são numerados e correspondem à ordem dos campos; o objetivo normativo/CAS não é reescrito. A origem de uso aparece antes do botão explícito de confirmação.

Envio limpa os campos antes de aguardar IPC; cancelamento, desmontagem por busy, perfil, registro ou destino incompatível também os limpa. Falha não restaura valores anteriores. O limite considera UTF-8, não só caracteres. Estado de owner ativo tem mensagem própria. O formulário não retoma em effects nem interpreta resposta de requisição como tarefa concluída. O caminho antigo sem dados permanece compatível; privado/about:blank, capacidades ausentes, zero slots e formatos não suportados ficam indisponíveis.

## Provas e limites

26 testes TS novos no IPC/chat: seleção/destino/escopo/capacidade, shape/limites, cópia antes de await, limpeza de trânsito, informação no registro real e fora de mensagens/logs, falha após preparação e recusas antes de criar conversa. O callback de runtime nesses testes é simulado: não atesta sozinho a retomada completa.

verify_recovery_input_ui.cjs executa componente React de fonte congelada, preload sandboxed real e Profile IPC real no Electron. Oito cenários: cancelamento com máscara/multilinha, excesso UTF-8 bloqueado antes de IPC, envio/recusa com campos limpos, checkpoint alterado, busy, perfil, destino forjado e remetente com preload sem janela registrada. Catálogo/inspector/controlador são fixtures; Rust/modelos/chat principal não executam nesse harness. O bundle de fixture e os hashes de fonte/preload/IPC são preservados. A imagem foi conferida após dois frames: não é screenshot do App/ChatPanel instalado. Os ensaios iniciais pararam por pressupor botão onde o formulário vazio já reabria, e por seletor do novo teste UTF-8 malformado; logs/scripts intermediários são preservados sem renovação como prova final.

A revisão react-best-practices conferiu hooks/listeners, fronteiras assíncronas, estado derivado, valores transitórios fora do React state, labels/teclado/foco e ausência de dependência nova. Regras de SSR/Next/Vercel não se aplicam ao shell Electron. Não houve migração de UI/framework nem novo provider.

A composição chat/IPC/formulário está implementada; ainda falta comprovar o fluxo completo pela entrada renderizada até main/runtime/Rust/browser/persistência com seu lifecycle integral, modelo real, falhas/restart/renderer e entrega visível. Informação indispensável fora dos slots do objetivo ou mudança do objetivo continua exigindo tratamento próprio. Não atesta todas as garantias de privado/perfis nem apaga os gates de9.x/10.x.7.4/7.5/8.3 continuam abertas.

24/55 concluídas,31 abertas;124 cenários/63 origens;13 implementadas/37 parciais/13 sem prova;not-attested. Descrições/checkmarks/specs, modelos, flags de fechamento terminal e orçamentos preservados. Sem conta, download, commit ou publicação.
