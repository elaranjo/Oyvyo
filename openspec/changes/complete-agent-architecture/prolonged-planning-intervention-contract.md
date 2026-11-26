# Espera prolongada e admissão de planejamento — 7.1 parcial

## Investigação do contraexemplo anterior

A primeira tentativa CUA do incremento human-intervention-stage-matrix falhou em concluir dentro da observação de15s após um clique que produziu o recibo. Antes disso houve bloqueio do Mac, ausência inicial de eventos de H, desbloqueio manual e timeouts de provider/profile/session/Laya. O intervalo entre os dois primeiros pedidos do planejador foi de aproximadamente85s, igual ao PROVIDER_TIMEOUT configurado no Rust. A causa não foi estabelecida e o resultado continua preservado.

O produtor canônico acrescenta prolonged-planning: mantém todas as chamadas do planejador pendentes em um servidor HTTP de fixture, aguarda90ou140s, injeta H por mais de1,25s, aguarda a retomada e resolve o botão público com sendInputEvent. A variante140s espera mais12s entre a nova chamada e o clique. Não muda o timeout do produto nem envia dados de navegação do usuário. Mede cada stream separadamente com sequence/requestedAt/closedAt; um closed antigo não comprova cancelamento do pedido atual.

Os controles anteriores à correção passaram:90s com clique depois da retomada;140s com intervalo adicional12s. O primeiro stream terminou no timeout85s; o segundo foi cancelado após H e o terceiro após o clique. Houve um efeito HTTP nativo/trusted, zero ações automatizadas, observação nova, mesma tarefa/limites e ACK durável de entrega. Esses resultados mostram que a espera/timeout reproduzidos não bastaram para reproduzir a falha anterior. Não provam a causa daquela falha nem a eliminam.

O ensaio usa input/foco/oclusão e modelos/avaliações/consentimento de fixture. Não controla ou mede se o Mac está bloqueado e não usa CUA/operador nesses novos casos. Não deve ser apresentado como reprodução do bloqueio/desbloqueio do OS, teste manual ou avaliação semântica real.

## Lacuna distinta encontrada e corrigida

Antes da chamada nextTaskAction, o runtime publicava/preparava contexto e só depois instalava o monitor de50ms. A chamada cancelled() na fronteira conferia cancelamento, não a sequência de atividade ou a aba ativa. Uma mudança durante a preparação podia, portanto, iniciar um pedido obsoleto antes da reação do monitor, embora a resposta fosse posteriormente descartada.

planningContextIsCurrent confere sincronicamente aba, sequência, hold e escopo antes de admitir o SDK, além de ser usada pelo monitor. Getter que falha invalida o contexto. Sinal já abortado ou contexto incompatível volta ao ciclo de reconciliação sem chamar o SDK. O finally ainda retira monitor/listeners/frames. Não há autoridade nova, alteração de tarefa, reset de orçamento, mudança de timeout ou liberação antecipada do recibo Rust de uma requisição já iniciada.

Três testes reproduziram a chamada indevida anterior: atividade human, unknown ou retirada da aba durante a preparação. Depois da correção nenhum chama nextTaskAction/executor/ferramenta; a observação nova conclui a mesma tarefa, sem ajuda. O teste não substitui retorno de função do produto: o callback de descoberta é a fronteira controlada.

O modo planning-admission acrescenta a prova pelo main real. Um breakpoint condicional, sem pausa, injeta apenas H nativo antes da construção do controlador de planejamento e lê o checkpoint. A primeira chamada recebida no provider só pode ocorrer com geração de observação posterior à registrada nessa fronteira. O orçamento antes do SDK é0 e nenhuma proposta obsoleta é admitida; a tarefa depois usa uma única proposta atual e um efeito físico.

A primeira versão desse produtor exigia planning_used>0 na fronteira, uma asserção herdada dos casos que já estavam dentro do SDK. A falha foi preservada como erro do ensaio; a variante de admissão exige explicitamente0. Não se afrouxa teto, identidade, efeito ou orçamento do produto.

Esta guarda não é apresentada como correção causal da falha CUA anterior, que ocorreu depois de chamadas já admitidas. É uma lacuna independente, reproduzida e corrigida no critério de contexto atual.

## Prova final e limites

A configuração final congela três processos por cada um dos seis modos: planning-admission, planning, execution, assessment-effect, assessment-completion e prolonged-planning. O último usa140000ms antes da intervenção e12000ms depois da retomada. Critérios, hashes e parâmetros estão em matrix-frozen-before-run.json; resultados e términos em matrix-receipts.json. O pai exige saída0, encerramento limpo, bytes de fonte/compilados inalterados e ausência de handles antes de retirar apenas caches próprios. O validation.json confere os resultados antes de selar a evidência.

Os testes de admissão e a suíte completa distinguem fixtures de modelos reais. O Rust/binário não mudou;571passagens/9ignorados anteriores são herdados, não reexecutados. Nenhuma das rodadas atesta provider real, qualidade Qwen, Windows/Linux, assinatura, instalação, recursos ou toda a UI.

7.1 continua parcial: o contraexemplo CUA de espera longa/bloqueio e falhas concorrentes ainda precisa de diagnóstico. Também não se presume cobertura de toda alteração DOM sem input/navegação apenas com estes casos.8.3/9.3/9.4 conservam seus critérios. Mantidos30/55tarefas,18/32/13origens,124cenários/63critérios e not-attested;somenteQwen0.5B. Sem novo modelo/download/conta/publicação/commit; atualização do inventário não renova provas históricas.

Resultado final:18processos/6modos*3 passaram e encerraram com0, incluindo os três controles140s+12s no runtime corrigido;4179testes TS/222arquivos,3dirigidos,build/typecheck e lint sem erros/avisos. Falha CUA original não reproduzida pelos controles, mas permanece sem causa confirmada; nenhum checkbox ou classificação de origem foi promovido.
