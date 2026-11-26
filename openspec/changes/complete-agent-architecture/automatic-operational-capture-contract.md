# Captura operacional automática no chat/runtime — 7.3–7.5 parciais

## Caminho de produção

O main instala `operationalCheckpointsEnabled: true` no host interno do chat. Não é preferência do renderer. Chat fornece modo de armazenamento e guarda física de tarefa/perfil/partição/view/janela/lifecycle. Operação em backend sem os contratos negociados é recusada antes de criar trabalho executável; não há fallback de produção que execute sem as gravações exigidas. Fixtures internas podem omitir o modo automático para verificar a compatibilidade das APIs de componente.

`automatic_operational_capture.ts` é a fachada do cliente daquela execução. Métodos que alteram observação, planejamento, estratégia/objetivo, intervenção/pausa, permissão, resultado, efeito/entrega e serviços nativos só devolvem controle após captura sanitizada. Respostas rejeitadas também passam pela captura dos contadores/estado disponíveis. O produtor, a autorização e as transições continuam Rust; a fachada não reconstrói estado a partir de resposta de modelo. SDK bruto executa a gravação para evitar interceptação recursiva.

Admissão/retomada são capturadas explicitamente depois de confirmar a posse e vincular o registro privado. Transferência de aba é capturada depois do callback real do host atualizar view/registro/tab, conservando a tarefa. Antes de cada comando executável ou espera, o runtime aguarda reserva durável da ação; comandos de página revalidam documento/destino após essa espera. O executor nativo mantém seu permit próprio de uso único. Conclusão só é publicada após capturar a avaliação aceita.

O callback de minimização consulta AgentPrivateInputs vivo. Depois da selagem terminal, a guarda física aceita apenas o escopo histórico exato sob a lease limitada; não observa a view destruída nem concede outro despacho. Capturas comuns podem registrar estado de uma aba já inativa durante uma transferência admitida; despacho exige a aba ativa atual. View substituída, perfil/partição/janela/lifecycle incompatíveis, cancelamento, emissor aposentado e tarefa estrangeira invalidam o caller.

O hash de estado material ignora somente o bit `privacy.imageBlocked`, que pode mudar ao resolver uma entrada privada antes de qualquer efeito. Essa mudança de política não é uma mutação DOM. O token HMAC, campos/documento e os gates de imagem permanecem; valores privados alterados continuam detectáveis sem expor seus bytes.

## Falha, suspensão e cancelamento

Falha de captura bloqueia a fachada e os próximos pontos de avanço. Um catch de recuperação de modelo não pode ignorar a falha e chegar ao executor. Fila de gravação é limitada; callbacks são aposentados no finally. Isso não é uma declaração de drenagem nativa: o runtime aguarda a confirmação de suspensão/cancelamento pelo sidecar.

`agent_pause` aceita `operational_failure: true` somente pelo contrato negociado `agent.operational-capture.v1`, preservando23 operações. A resposta é `agent_suspended`, ResourceUnavailable, validada antes de ACK/eventos/cache. Pausa comum conserva Paused e rejeita essa família. O core mantém identidade/limites/uso/histórico, retira fila/alvos/último comando e fecha o gate de recuperação. A aprovação pendente é revogada; o pending action pode permanecer como histórico não executável. Retomada comum não amplia orçamento nem remove a barreira; falta a admissão explícita de recuperação do produto.

Quando já há journal, a suspensão tenta gravar um snapshot de emergência dos contadores/ledger atuais. Não consulta um registro privado possivelmente revogado: redige textos, declara informação perdida e preserva o objetivo já sanitizado quando sua revisão continua a mesma. Gravação/readback ainda indisponíveis deixam a suspensão apenas em memória e não são anunciados como persistência confirmada. Nunca sobrepor checkpoint terminal/corrupção recuperada para inventar um estado válido.

Cancelamento explícito conserva sua semântica. Rust encerra o registro sanitizado já existente como Cancelled e relê antes de confirmar; não abre journal novo nem projeta novos textos de tarefa. É idempotente. Cancelar não é a resposta automática a falha de armazenamento: essa falha deve conservar recuperação. Uma retomada rejeitada não toma posse nem cancela outra tarefa; checkpoint suspenso do escopo conhecido permanece na UI da sessão até reconciliação.

## Evidências

Testes de fachada/runtime verificam espera pela escrita, barreira antes de execução, falha persistente mesmo após catch, registro vivo, scopes e callbacks aposentados. Teste do handler real de chat verifica view/tarefa/perfil e retirada da guarda após cleanup. SDK cobre negociação, famílias/reason/status e recusa antes de promover eventos/ACK. Rust prova preservação de orçamento/gate, snapshot de emergência sem novo texto privado e cancelamento de metadados existentes.

Com `OYVYO_AUTO_CAPTURE_FIXTURE=1`, os smokes de entradas privadas, abas e finalizador exercitam a captura instalada. Página usa Chromium/CDP/Rust e registro vivo com guarda lógica de fixture. Ativação/criação/self-close/substituição da última aba entram pelo chat e usam serviços/guardas do host. Quatro variantes terminais — normal, privada, pending, uncertain — entram pelo chat real; leitura Python independente confere normal sanitizado e ausência de arquivo operacional privado. Modelos/consentimento/sink continuam fixtures.

`smoke_automatic_capture_failures.cjs` injeta falha de diretório na admissão e conflitos CAS por outro processo SQLite antes do despacho e depois de operação/efeito/objetivo. Confere zero ações nas duas primeiras fronteiras e uma nas posteriores, sem replay/falso sucesso, tarefa Suspended e snapshot recuperável quando houve journal anterior. É runtime/CDP/Rust/SQLite real com planejador/avaliadores/guarda física de fixture; não é UI de restauração do produto ou crash real.

## Trabalho ainda obrigatório

A captura automática está instalada; não repetir sua primeira ligação como ausente. Permanecem listagem/decisão/admissão/IPC/UI de recuperação, piso de observação nova, tratamento de informação removida e reconciliação de resultado incerto. A suspensão após erro não é prova de que o produto já consegue retomar essa tarefa; a barreira continua fechada.

Também permanecem retenção/descarte dos até32 registros e vínculos, exclusão/revogação de perfil, encerramento privado e limpeza de journals/experiências, drenagem completa dos writers e dados legados. O journal privado é RAM; isso não prova que todos os objetos já sejam retirados ao fechar sua sessão. Perfil removido exige invalidação também dos handles abertos. Crash enquanto a chamada de planejamento ainda está em voo exige reserva/reconciliação do seu orçamento; capturar antes/depois da resposta não prova esse caso. Não promover7.3–7.5 por esta integração.

Main mantém fechamento físico padrão false. Modelos reais/holdout, OS/crash completos, assinatura/instalação e desempenho nos três alvos conservam seus critérios.18/55,37 abertas,124 cenários/63 origens,10/40/13; aceite not-attested. Revisão pendente de proposal/design/tasks não aplicada; sem commit ou publicação.
