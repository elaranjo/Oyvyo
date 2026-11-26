# Decisão beforeunload nativa e prazos de confirmação — 8.2/9.3 parciais

## Falha reproduzida e correção

A prova interativa encontrou duas esperas que contavam o tempo passado no diálogo síncrono do macOS. closeTabAndWait mantinha o prazo de10s da destruição da aba; closeLastWindowForTask mantinha o prazo de5s da confirmação física da janela. Ao retornar uma escolha humana tardia, os timers já vencidos podiam rodar antes dos eventos de destruição. A tarefa conservava incerteza, mas um fechamento confirmado pelo usuário era interrompido ou não reconciliado como fechado.

Os waiters da aba pausam somente sua espera de destruição enquanto showMessageBoxSync está ativo. Após a resposta, rearmam a mesma duração limitada. Ficar resolve false, conserva a página e tira closing. Fechar ignora o veto por esse evento e aguarda o destroyed real; não há segunda chamada forçada a close. Falha ao apresentar a decisão conserva a página e resolve a recusa, sem refletir erro bruto. Um conteúdo que não termina de fechar continua sujeito ao prazo finito após a decisão. Troca de identidade não reaproveita o waiter para outra aba.

A espera física da janela usa observador interno vinculado ao WebContents original, registrado apenas para essa operação. O observador pausa/rearma seus5s durante o mesmo diálogo. Timeout/cancelamento revogam a operação; finish tardio não rearma depois de revogação/limpeza. O observador é retirado no finally e não concede capacidade de fechamento, novo comando, consentimento ou repetição.

Nenhum prazo de tarefa, permissão, cancelamento ou proteção de shutdown foi estendido. A lease terminal de30s e seus guardas continuam próprios. Pausar uma confirmação física durante o diálogo não é uma extensão de orçamento nem uma aprovação válida após revogação. Os demais limites de preparação e de callback de contexto também permanecem próprios.

## Prova do diálogo real no macOS

smoke_terminal_beforeunload_os.cjs habilita o modo interativo do harness existente. O atalho OYVYO_BROWSER_SMOKE_BEFOREUNLOAD_CHOICES é retirado e conferido vazio. Não há substituição de dialog.showMessageBoxSync ou decisão automática. Página, janela, chat/runtime/CDP, serviço/coordenador físico, Rust, journal/worker e finalizador são reais; planejador, avaliadores, aprovação agêntica e destino final são controlados.

O operador desta execução foi o agente via mcp__cua_repl, sobre a sheet real do Electron/macOS. AX mostrou o texto Esta página pediu confirmação antes de fechar e os botões Fechar aba/Ficar na página; a captura nativa também foi observada na conversa. Na primeira janela, clicou Ficar na página. Na segunda, esperou deliberadamente12s e clicou Fechar aba. A execução final registrou cerca de13,0s e18,8s no diálogo, acima dos prazos originais. As durações são tempo da decisão humana/automação, não benchmark de modelo ou latência de inferência.

Ficar preservou os objetos físicos, a aba registrada e a janela, liberou busy e resultou em core Suspended com entrega uncertain e operacional unknown. Fechar destruiu a aba e a janela originais e resultou em core Completed com efeito/entrega confirmados pelos avaliadores de fixture. Houve um evento nativo e uma proposta do planejador por cenário, sem replay. A preparação estava persistida antes do pedido físico e o recibo foi relido em processo separado. Após as verificações, o harness cancelou tarefas/removia apenas suas próprias janelas/dados sintéticos. A janela auxiliar padrão aberta pelo seletor de aplicativos também foi encerrada; Electron deixou de estar em execução.

A captura nativa do diálogo foi observada no canal da ferramenta, sem arquivo de screenshot nativa neste diretório. native-ui-observation.json registra essa limitação e as ações observadas. Não se substitui essa captura por screenshot da App ou frame de página.

## Regressões e limites

Quatro casos com relógio controlado cobrem decisão mais demorada que o timeout configurado, Ficar, Fechar, destruição que não chega e erro de apresentação. O teste de Fechar aguarda destroyed; o caso sem destruição continua expirando. As regressões nativas compartilhadas e o probe do main/App/manual-shutdown têm relatórios próprios no candidato, sem alegar que executaram o diálogo interativo.

O relatório de OS cobre macOS arm64 de checkout. Não é prova de Windows/Linux, pacote instalado/assinado, inferência real, clique vindo da React App de produção ou ação terminal durante main.shutdown/quit. Main conserva terminalWindowCloseEnabled:false até completar restauração operacional e aceitação integral. Journal de recibos não restaura AgentTask. Modelos/consentimento/sink de fixture não atestam qualidade real. Ainda faltam demais ferramentas/fronteiras de8.2, journal/restore7.3–7.5, isolamento privado integral, UI/trilha/E2E e os gates de qualidade/distribuição/desempenho.

Evidências em docs/evidence/complete-agent-architecture/terminal-beforeunload-os/ preservam o audit anterior contra terminal-result-publication/validation.json. Mantidos18/55,37 abertas,124 cenários,63 origens,10/40/13 e aceite not-attested. Nenhuma tarefa/origem promovida; revisão de proposal/design/tasks continua sem aplicação.
