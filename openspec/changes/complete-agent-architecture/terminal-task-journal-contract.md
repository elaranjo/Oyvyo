# Recibos terminais duráveis — 8.2 e 7.3–7.5 parciais

## Registro mínimo e autoridade

`TerminalTaskJournal` guarda metadados de ACKs aceitos no Rust. Não é o journal operacional completo, não reconstrói AgentTask e não concede autorização de execução. A preparação registra escopo/ação/digests/stepCount; o resultado registra somente os códigos da reconciliação terminal. Não armazena instrução, página, URL, valores, imagem, referências privadas, aprovação reutilizável ou texto livre de próximo requisito. IDs são opacos/limitados e o perfil deve vir do contexto verificado pelo host.

O journal exige preparação correspondente antes de finalizar. Escopo/comando/contador incompatíveis e campos extras de resultado são recusados. Resultado aceito é imutável; repetição exata é idempotente e preparação não volta por cima de resultado. Um registro prepared após falha/reinício significa resultado possivelmente desconhecido: não autoriza replay, conclusão nem inferência de que nada ocorreu.

## Isolamento e transação

Contextos persist: usam o diretório do perfil validado sob uma raiz normal já criada pelo host. Contextos private: usam somente Map em memória, antes de qualquer método do filesystem; partições privadas distintas não compartilham dados, mesmo com o mesmo profileId. Partição não classificada e perfil inativo não abrem armazenamento. Limpeza privada admite perfil em exclusão, retira somente a transação dona e não apaga outra tarefa.

O envelope v1 tem checksum, perfil, sequência, registros com schemas fechados e limite2MiB/128 registros por snapshot. Preparações e objetivos pending/uncertain não expiram nem são evictados silenciosamente. Somente resultados completos entram na retenção de30 dias/evicção; a geração de backup também recebe essa retenção. Lotação por resultados ainda não resolvidos recusa nova preparação. Exclusão explícita remove primary/backup e temporários próprios; a resolução/seleção por tarefa e sua UI ainda pertencem à integração restante.

A escrita usa temporário exclusivo0600, fsync de arquivo, substituição e sincronização dos diretórios geridos; diretório novo recebe0700. Primary anterior válido vira backup por substituição separada. Corrupção usa somente backup validado do mesmo perfil, sinalizando recuperação. Ao reparar uma primary corrompida, ela não sobrescreve o backup válido. Versão futura é recusada sem downgrade para backup antigo. Não há versão legada operacional a migrar neste formato inicial; migração geral de checkpoint permanece em7.3.

Retentativa exata também reconfirma durabilidade. Arquivo legível após falha de sincronização não é ACK de persistência: a mesma gravação continua falhando até que o armazenamento possa confirmar a transação. Symlinks de perfil/journal são recusados. O checksum detecta corrupção, não é assinatura/autorização. Windows não tem fsync de diretório exposto por este backend Node; durabilidade nativa dessa plataforma não é atestada.

## Hook do chat e vida privada

O hook onTerminalWindowPrepared é assíncrono. Confere ACK/escopo, exige o serviço, aguarda prepare e confere novamente cancelamento, orientação e dono físico antes de selar os inputs e conceder proteção. Falha de preparação impede o pedido físico. O runtime aguarda o hook; nenhum await substitui a validação de contexto.

O fechamento privado não elimina o registro antes da avaliação/finalização da tarefa. A limpeza do chat o retira quando seu dono já foi destruído; se o dono sobreviver, um listener de closed retira apenas aquela transação após a limpeza. Um callback antigo não apaga outra transação. Não há dados privados novos persistidos pelo journal. Isso não comprova toda a política privada do core, experiências, restauração ou demais canais de7.5.

## Provas e limites

19 testes cobrem reload, schemas, correlações, ausência de payloads, permissões, repetição, privacidade sem filesystem, exclusão, backup/corrupção, versão futura, symlink, falhas de rename/fsync, confirmação de retentativa e retenção/capacidade sem perder objetivos pendentes.

`smoke_terminal_task_journal.cjs` entra no chat/runtime/CDP/Rust/coordenadores reais, fornece o journal real e monta o finalizador para chamá-lo. Planejador, avaliadores, aprovação e montagem do finalizador são fixtures.12 casos incluem os oito anteriores, journal ausente, falhas de gravação de preparação/finalização e preparação privada tardia após cancelamento e destruição forçada do dono pela fixture. Esse último caso verifica descarte tardio; não representa fechamento admitido nem valida todo o lifecycle privado. O serviço físico confere o prepared antes de fechar a view; um processo separado lê os registros normais. Isso é prova de leitura de disco por outro processo, não de retomada do aplicativo ou de AgentTask após restart.

Preparação ausente/falha não fecha a janela. Falha final deixa prepared durável e retorno de integração sem sucesso; a prova repete só a finalização após reparar a falha, sem repetir ação de browser. O core pode já estar Completed: esse fato não substitui persistência final, entrega visível ou aceite. Privado não cria arquivo; seu registro em memória existe durante a finalização e é retirado pela limpeza dona. Observação de página após destruição continua zero.

## Integração restante obrigatória

O main ainda não instala serviço/finalizador: descoberta padrão segue bloqueada. Antes de instalá-los, executar este backend fora do thread principal (o backend transacional atual é síncrono), provar responsividade/limites e integrar veto/retry de teardown em falha, saída terminal segura e continuação com contexto novo. Timeout de Promise não torna fsync síncrono cancelável; os testes de falha rápida não provam latência de disco.

Expandir o journal operacional com objetivo sanitizado/informação a solicitar novamente, expectativa, ledger, orçamentos completos, estágio de despacho/avaliação e migração/recuperação transacionais. Implementar bootstrap/decisão explícita após crash sem replay/aprovação antiga e isolamento privado integral. Este recibo mínimo não fecha7.3–7.5 nem8.2, app.shutdown/quit, UI, OS, modelos reais, distribuição ou desempenho. Mantidos18/55,37 abertas,10/40/13 e aceite not-attested.


## Writer terminal assíncrono — integração de lifecycle ainda necessária

`terminal-journal-worker-contract.md` registra o serviço que executa a transação normal no Worker Node, com projeção de metadados antes do transporte, fila limitada e revogação/drenagem antes da exclusão de recibos. Privado não cria worker nem arquivo; limpeza permanece possível após falha do writer normal. Queda depois do commit e antes do ACK deixa resultado desconhecido sem replay. Close recusa novos pedidos e não permite exclusão tardia publicar trabalho após a drenagem.

A prova de componente usa11 testes do serviço e smoke no Electron com entrada compilada padrão. O chat/runtime terminal tem regressão própria com journal real e montagem controlada, não instalação do worker no main. Relatórios ficam em `docs/evidence/complete-agent-architecture/terminal-journal-worker/`. O backend continua síncrono internamente, agora com serviço para isolá-lo do main; ausência de instalação/lifecycle mantém a descoberta padrão bloqueada. Retomar pela instância compartilhada, exclusão real de perfil, encerramento privado/shutdown, finalizador/delivery/teardown/continuação e journal operacional completo. Mantidos18/55 e37 abertas; nenhuma origem promovida.


## Atualização posterior — instalação de lifecycle parcial

O incremento posterior `terminal-journal-lifecycle-contract.md` instala a instância compartilhada no main para preparação/chat, exclusão de perfil, limpeza privada e gate de shutdown. As observações acima de serviço não instalado descrevem a fronteira anterior. O finalizador terminal continua ausente; descoberta close-window permanece bloqueada. A prova posterior é de componentes Electron/Worker/perfis/sessão Chromium com recibos e teardown controlados; bootstrap e shutdown reais do aplicativo ainda não foram exercitados.
