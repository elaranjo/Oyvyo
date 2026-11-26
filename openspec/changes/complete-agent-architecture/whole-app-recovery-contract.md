# Crash do App e fallback de impacto histórico — 7.4/9.3 parcial

## Fronteira reproduzida

O ensaio anterior de SIGKILL mantinha o Electron aberto. `smoke_whole_app_recovery.cjs` inicia `dist/electron-main.js`, usa a entrada real de chat/preload/runtime e o journal Rust, mata o processo principal e seu sidecar observado, e reabre o mesmo diretório temporário de usuário. Não usa tarefa semeada externamente ou hook de resposta do controlador. O servidor da página conserva um contador externo ao App e só aceita efeito de evento trusted.

Três pontos: planejamento sem despacho; operação física/reportada antes da avaliação de efeito; efeito avaliado antes da resposta de conclusão. O catálogo e o painel precisam preservar revisão/hash/orçamento sem reivindicar a tarefa ou chamar modelos. A retomada exige o botão real da UI, numa aba nova do mesmo perfil. A observação nova deve ter geração maior. No primeiro ponto há uma ação nova e orçamento aumentado; nos outros, o contador físico continua em um e o orçamento fica exatamente igual. Limites não são alterados. Checkpoint completed, catálogo sem tarefa e host desbloqueado comprovam ACK durável do renderer; shutdown posterior deve encerrar main e sidecar.

## Defeito encontrado e correção

O ensaio após operação reportada reproduziu recusa de retomada antes de avaliar o objetivo. Observação de exceções no processo principal identificou `EmbeddedModels: Models not initialized` na avaliação de impacto histórico: esse caminho chamava apenas o reasoning local, embora as avaliações normais já possuíssem fallback para o provider configurado.

O runtime agora valida o contrato local e, se indisponível/inválido, usa o provider/modelo configurados com o mesmo prompt sanitizado e schema. O prazo é compartilhado: o fallback só recebe o tempo restante. Cancelamento e destino obsoleto impedem o envio; a chamada permanece rastreada até assentar antes de retirar ownership. Falha ou saída inválida do provider preservam a tarefa sem conclusão. A avaliação registra assessor externo e mantém **effect=uncertain**: observar o recibo atual não reconstrói o conteúdo anterior nem confirma causalidade histórica.

Seis testes novos cobrem local indisponível/inválido, falha/contrato inválido do provider, cancelamento e mudança de destino. Os resultados congelados registram as execuções e seus hashes. Relatórios negativos anteriores permanecem preservados, sem reatribuição ao candidato corrigido.

## Condições e limites da prova

Planner, avaliações independentes e consentimento de clique são fixtures loopback; não há inferência real. O ensaio usa foco nativo explícito via inspector e flags que desabilitam background/occlusion throttling. Sem esse controle, o ambiente manteve `document.visibilityState=hidden` apesar de views visíveis e bounds válidos no Electron: a entrada física não chegou ao botão. Fechar configuração/focar apenas o WebContents não resolveu; a hipótese inicial de modal foi refutada. As tentativas negativas estão nos relatórios. Nenhuma dessas flags altera a configuração do produto ou comprova desempenho, ativação/foco em ambiente padrão ou pacote instalado.

O inspector de foco não altera estados, callbacks ou retornos do agente. O modo opcional de pausa em exceções é diagnóstico e não integra as execuções finais. O SIGKILL do sidecar filho é explícito após observar PID/caminho; o ensaio não alega encerramento automático de órfãos pelo OS. Não simula falha de energia ou corrupção de filesystem.

Não fecha 7.4/8.3/9.3: restam a matriz integral de crash/intervenção/concorrência, permissões e destinos alterados, renderer/quit, configurações padrão e qualidade real. Permanecem 25/55 tarefas concluídas, 30 abertas, 124 cenários/63 origens, 14 implementadas/36 parciais/13 sem prova e aceite not-attested. Modelos, specs, descrições/checkmarks, limites e terminalWindowCloseEnabled=false são preservados. Sem commit, publicação ou uso de conta externa.
