# Matriz de intervenção em sessão e retirada da view — 7.1 parcial

## Correção entregue

O ensaio de encerramento de uma página focada encontrou outro acesso tardio a view.webContents.id no callback blur. Durante a destruição, esse getter podia já estar ausente. O resultado era uma exceção de main process e um diálogo nativo, embora o teste tivesse chegado à captura final. O relatório inicial só passou depois de dispensar o diálogo via CUA; ele fica explicitamente excluído das rodadas positivas, mesmo contendo passed/cleanShutdown.

Os callbacks de teclado/mouse/blur passam a usar inputContents e inputSourceId capturados enquanto a view está viva. A referência usada pelo marcador próprio permanece a do mesmo WebContents. Não se altera política de consentimento, input, tarefa ou foco. Um teste novo retira o getter da view antes de emitir blur e exige ausência de exceção, invalidação unknown e conservação do hold até release. A limpeza por renderer continua usando o identificador capturado.

## Produtor e ground truth

O produtor canônico smoke_human_activity_main.cjs foi atualizado para comparar identidade de atividade separadamente da duração idleForMs, que cresce sem atividade nova. O ensaio anterior reproduz a falha da asserção antiga: sequência/origem/lastAt iguais, apenas elapsed diferente. A comparação nova ainda exige todos esses metadados e holds idênticos; duração presente deve ser finita e não diminuir. Não se torna permissiva a sequência ou uma intervenção nova.

O produtor acrescenta planning-unknown e as variantes chrome-planning, chrome-execution, chrome-assessment-effect e chrome-assessment-completion. Os contratos comuns e os julgamentos de fixture continuam os mesmos. O observer de foco só lê eventos, o breakpoint de execução injeta input nativo no limite antes do press, e o handler de exceção do probe encerra com87/falha em vez de deixar um modal aguardando operador. Esses controles pertencem ao ensaio, não ao produto.

Na primeira variante chrome, a página não adquiriu foco mas o shell também não declarou foco OS. A asserção inicial que exigia shellFocused=true falhou. A prova final exige ausência de foco adquirido pela página durante o hold e registra separadamente se foco OS do shell foi estabelecido. Não converte ausência de foco em prova de retenção de foco do OS. Os casos CUA abaixo verificam input nativo com a página efetivamente focada; nenhuma dessas provas cobre todo diálogo/plataforma.

## Matriz atual

Configuração e critérios foram congelados antes da execução. Dezessete modos são repetidos em três processos independentes,51processos main/Chromium/React/preload/SDK/Rust/SQLite, todos com saída0 e sem cleanup emergencial. Doze processos usam escopos de ação sintéticos para teclado/ponteiro/release/scroll;39 percorrem uma tarefa real de chat com modelos/avaliações/consentimento controlados. Cada processo confere seus hashes antes/depois. Os17modos e resultados individuais constam de matrix-frozen-before-run.json e matrix-receipts.json.

| Parte do critério7.1 | Prova exercitada |
| --- | --- |
| Intervenção humana e unknown durante planejamento | planning, pointer-planning, planning-unknown; stream antigo encerrado, reobservação e nova proposta na mesma tarefa |
| Intervenção no limite da ação | execution e chrome-execution; press antigo não chega ao servidor independente; só confirm é enviado depois de reobservar |
| Avaliação interrompida | efeito/conclusão, origem humana/unknown; avaliação antiga não confirma entrega; uma única ação física, estado/geração atuais |
| Pausa de comandos/mutações | quatro modos de escopo; transportes antigos/novos/diretos bloqueados, script/foco/navegação não enviados, cleanup de botão próprio permitido uma vez, scroll não continua depois de retornar |
| Interface principal | três variantes com H mantido por mais de1,25s; sem nova proposta, efeito extra, reinício de orçamento ou foco adquirido pela página durante o hold; release reinicia quietude |
| Aba da tarefa inativa | tab-switch-planning; sem planejamento/mutação na outra aba, UI de espera/Stop disponível e retomada apenas ao retornar à aba |
| Identidade, histórico e limites | checkpoints SQLite, geração nova, taskId/revisão/limites preservados, counters não zerados e ACK durável de entrega |

Os modelos são fixtures HTTP locais. As51rodadas não provam inferência real, operador humano manual, distribuição ou a qualidade semântica de9.4–9.5. O nome mostrado pela UI de configurações não atesta qual modelo executou: payloads e produtor identificam o provider de fixture. A UI completa8.3 permanece aberta.

## Interação nativa CUA

Três processos novos cua-fresh-1/2/3 usam CUA para pressionar H e clicar no botão público, sem sendInputEvent nesse modo. Os holds observados foram1734/1754/1798ms. O produtor exige nenhuma proposta durante o hold ou antes dos800ms após release. O clique nativo produz exatamente um efeito HTTP independente; a tarefa reobserva e confirma o recibo com zero ações automatizadas, sem reset de orçamento ou frase de continuação. As três entregas foram conferidas na árvore AX: recibo na página, resposta no chat, Stop retirado e campo de instrução restaurado. Todos encerraram normalmente. CUA é input automatizado do computador, não um operador humano manual ou um modelo real.

Na primeira rodada fresca houve apenas um observer extra de before-mouse-event e leitura do snapshot via inspector para diagnóstico. O arquivo after-user-click-native-input.json mostra mouseDown/mouseUp reais, sequência nova e release sem hold. O observer não muda retornos, autoria, decisões ou o resultado. Rodadas2/3 não usam esse observer.

## Falha ainda aberta, sem causalidade presumida

A primeira tentativa cua-1 ficou esperando enquanto o Mac estava bloqueado. O envio inicial de H não gerou eventos; o CUA recusou input e exigiu desbloqueio manual. Após o usuário confirmar o desbloqueio, o mesmo processo recebeu H por1805ms e respeitou hold/quietude. O clique produziu o recibo, mas o checkpoint não completou dentro dos15s de observação. O log também contém timeouts de provider/profile/session/Laya e a primeira chamada de planejamento permaneceu pendente por aproximadamente85s antes de outra chamada.

Esse resultado NÃO foi apagado, promovido nem tratado como simples erro de setup. O checkpoint ficou suspenso/planning com orçamento acumulado, sem falso sucesso ou ação automatizada duplicada. O produtor registrou falha e encerrou seus processos pelo cleanup de erro. Não há diagnóstico causal suficiente para atribuir a falha ao bloqueio do Mac, ao cancelamento, à conexão ou ao provider; é o próximo caso a isolar. As três rodadas novas aprovadas não anulam esse contraexemplo. Por isso7.1/9.3 e as origens relacionadas continuam parciais.

## Validação e estado

4176testes TS em222arquivos,44casos dirigidos de input, build/typecheck sem erros e lint0erros/8avisos herdados de diretivas. Rust/binário são idênticos ao predecessor, com571passagens/9ignorados herdados e não reexecutados aqui. A auditoria, matriz e OpenSpec estrita são conferidos no selo. O pai remove apenas diretórios próprios depois de processos terminais e ausência de handles; recibos separados preservam falhas e rodadas positivas.

30/55tarefas,25abertas;18/32/13origens,124cenários/63critérios;not-attested. Qwen0.5B mantido. Sem downloads, outro modelo, contas, publicação ou commit. Esta revisão atualiza a evidência da tarefa7.1, não reduz seu critério nem renova provas históricas ao atualizar o inventário.
