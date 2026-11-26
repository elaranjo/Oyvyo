# Drenagem por escopo e teardown privado no App — 7.3–7.5 parciais

## Cancelamento antes da fila serial

`ScopeCancellationRegistry` é compartilhado entre AgentService e leitor IPC. Registra somente identidade de tarefa/perfil, modo/partição explícitos e flag atômica. Admissão registra o escopo e checkpoint legado explícito vincula sua partição. Não infere privacidade pelo nome. Prune e liberação removem entradas vivas. Limites32 tarefas/4096 intenções são recusados sem expulsar proteção anterior.

Ao ler `operational_storage_release`, o leitor registra intenção monotônica e cancela as flags das tarefas e pedidos em voo daquele escopo. Normal afeta todos os modos do perfil; privada somente o perfil/partição exatos. Registro/admissão ou vínculo tardios observam a intenção e já ficam cancelados. Outros escopos não são cancelados. O registry não apaga dados, não autoriza execução nem responde ACK.

A liberação continua na fila serial: o transporte cancelável encerra a inferência sem aceitar proposta tardia; só depois o broker retira tarefas/cores/L2/bindings/journals, aplica os tombstones e confirma `operational_storage_released`. Host ainda aguarda essa confirmação. Timeout mantém veto de teardown, sem afirmar cancelamento de I/O nem reiniciar automaticamente o processo. A capacidade `profile.operational-release-cancellation.v1` identifica o incremento; a operação administrativa não entra nas23 operações de tarefa nem nas ferramentas do modelo.

Tombstones/intenção de escopo retêm somente identidades mínimas limitadas na vida do processo, para impedir recriação tardia; nenhum objetivo, prompt, valor privado, imagem ou registro de execução é mantido por esse registry.

## Evidência nativa e App

Quatro testes Rust adicionais verificam escopo exato, flags de pedidos distintos, fronteira leitor→ACK serial, corridas com admissão/vínculo e limites sem expulsão. `verify_scoped_storage_drain.cjs` usa SDK/Rust/HTTP local reais. O servidor de fixture recebe o pedido e retém a resposta; liberação cancela o stream, impede proposta, recebe ACK serial e retira a tarefa. São três variantes: privada, normal e legada com checkpoint privado. Outra tarefa é preservada. O prazo5s é limite do teste, não benchmark de inferência/desempenho. Não há saída de modelo ou ação no browser.

`smoke_private_storage_main.cjs` inicia main/preload/React reais do checkout macOS. Abre/fecha/reabre janelas privadas por IPC, confirma partições distintas, ausência do valor localStorage anterior e conclusão de clearStorageData. O mesmo sidecar permanece vivo nas duas liberações, o perfil normal conserva sua partição e o fechamento manual final encerra o sidecar. Após shutdown, varredura do userData isolado não encontra o valor conhecido de fixture. Essa varredura não comprova ausência universal de qualquer dado sensível. O smoke não executa tarefa agêntica ativa dentro do main.

As provas de inferência em voo e janela privada são separadas. Falta uni-las pela entrada real do chat, incluindo callbacks/PrivateInputs, lease/finalizador terminal, falha/timeout de cleanup e shutdown com tarefa ativa. Recuperação admitida pelo produto, planejamento em voo durável, recursos/legacy, avaliações reais e distribuição permanecem com todos os critérios. Não marcar7.3–7.5 ou8.2 concluídas por composição indireta dessas provas.

Preservar18/55 tarefas,37 abertas,124 cenários/63 origens,10/40/13 e aceite not-attested. Main físico false e diff de planejamento pendente permanecem intactos.
