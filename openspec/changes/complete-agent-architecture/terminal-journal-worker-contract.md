# Journal terminal fora do main — 7.3–7.5/8.2 parciais

## Fronteira de dados e execução

`AsyncTerminalTaskJournal` executa o backend transacional normal em um worker Node dedicado. A entrada compilada é `dist/main/terminal_task_journal_worker.js`, dependência de compilação do serviço; o smoke usa esse caminho padrão no Electron real. O backend síncrono continua a fornecer atomicidade/fsync/backup. A mudança de thread permite que o loop principal responda enquanto o worker aguarda disco; não torna fsync cancelável nem atesta latência real do dispositivo.

Antes do postMessage, preparação/resultado recebem validação fechada e projeção de metadados. A preparação não transmite active_url, last_action, error_message ou nome de perfil. O worker revalida pela implementação do journal e só aceita persist:. Respostas correlacionam ID/operação; erro não reflete caminhos ou texto livre de filesystem. Falha/saída inesperada invalida a instância e rejeita pedidos pendentes com resultado possivelmente desconhecido, sem iniciar outro worker ou repetir escritas automaticamente.

Privado usa o backend em memória no host, antes de criar o worker. Não envia mensagem privada nem cria diretório. Limpeza exata continua permitida após falha do writer normal, e close descarta as partições privadas rastreadas. O serviço não concede autoridade Rust nem reconstrói AgentTask.

## Fila, exclusão e drenagem

Há um writer por instância, FIFO e até64 pedidos pendentes. O host deve compartilhar a instância normal por raiz; múltiplos escritores concorrentes sobre os mesmos arquivos não são suportados. Cada pedido possui cópia de contexto/recibo; mutação posterior do caller não modifica a transação.

retireProfile exige contexto normal verificado, instala uma revogação por ID antes de qualquer await, remove as partições privadas desse perfil, aguarda pedidos anteriores e apaga os arquivos de recibo pelo mesmo writer. Novos pedidos daquele perfil são recusados. Preparação/finalização que recebem ACK depois da revogação não concedem sucesso ao caller. O coordenador deve aguardar esse método antes de remover o diretório físico; a ligação ao coordenador real ainda é obrigatória. Revogação persiste pela vida da instância, inclusive após falha de exclusão; retry explícito de retireProfile é permitido, sem restaurar uso normal ou criar diretório ausente.

close bloqueia novos pedidos imediatamente, limpa memória privada, aguarda pedidos já admitidos e encerra o worker. Uma exclusão suspensa no await não pode publicar outro pedido depois de close. Falha de worker reprova a drenagem, mesmo com recibo legível. A drenagem não tem timeout que alegue cancelamento: disco bloqueado pode manter a espera; a integração de shutdown deve conservar veto/prazo e não declarar teardown autorizado por uma Promise incompleta. Não se instala essa integração implicitamente neste componente.

## Provas e limites

11 testes do serviço usam worker real empacotado temporariamente a partir da fonte, além dos19 testes do backend. Cobrem FIFO, projeção/cópia, privado sem worker/disco, revogação e exclusão, responsividade sob atraso controlado de fsync, limite64, queda antes/depois do commit, falha de versão, limpeza privada após queda e corrida close/exclusão. Queda após commit deixa prepared legível mas rejeita ACK; não produz replay. Atrasos/quedas são injetados, sem qualidade de modelo ou performance real atestadas.

`smoke_terminal_journal_worker.cjs` comprova o módulo compilado no runtime Worker do Electron, armazenamento normal, memória privada, fila, projeção, responsividade controlada e exclusão. Não passa pela entrada de chat. O smoke de journal terminal continua separadamente com chat/runtime/CDP/Rust/coordenadores reais e journal síncrono em fixture de montagem; não atribuir essa prova à instalação do worker no main. Ambas possuem relatórios próprios no candidato deste incremento.

## Trabalho restante

O main ainda não instala serviço/finalizador. Compartilhar uma instância e ligá-la a exclusão de perfil, encerramento privado e shutdown; provar escrita lenta/falha, renderer ausente, resultado seguro, veto/retry de teardown e continuação com contexto novo sem replay. Completar journal operacional com objetivo sanitizado, expectativa, ledger, revisão, orçamento e migração; recuperar AgentTask após crash por decisão explícita sem aprovação antiga. Não liberar close-window antes dessas integrações.

Todos os55 IDs,124 cenários e63 origens permanecem;18/55 concluídas,37 abertas, classificações10/40/13 e aceite not-attested. Este componente não encerra7.3–7.5,8.2,UI/OS, modelos reais, distribuição ou desempenho, nem aplica o diff de revisão de planejamento pendente.


## Atualização posterior — instalação de lifecycle parcial

O incremento posterior `terminal-journal-lifecycle-contract.md` instala a instância compartilhada no main para preparação/chat, exclusão de perfil, limpeza privada e gate de shutdown. As observações acima de serviço não instalado descrevem a fronteira anterior. O finalizador terminal continua ausente; descoberta close-window permanece bloqueada. A prova posterior é de componentes Electron/Worker/perfis/sessão Chromium com recibos e teardown controlados; bootstrap e shutdown reais do aplicativo ainda não foram exercitados.
