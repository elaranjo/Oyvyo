# Motivo e fronteira de invalidação de avaliação — 7.1 parcial

A avaliação obsoleta era rejeitada, mas o erro do owner conservava apenas
“context changed”. O retorno stale pós-resposta reunia mudanças de página,
objetivo, aba, atividade, escopo e readback na mesma explicação. Os diagnósticos
sanitizados não permitiam distinguir essas fronteiras. Isso impede atribuir uma
causa ao contraexemplo histórico de três avaliações obsoletas antes do planner.

O owner conserva agora o primeiro motivo controlado e a fronteira em que foi
detectado: antes da admissão, durante a chamada, antes de uma chamada protegida (incluindo fallback) ou após a
resposta. Parent abort, aba/atividade/revisão/geração/escopo/recovery e falha do
getter têm códigos fechados. Getters que falham não exportam a mensagem; dados
truthy fora do contrato falham fechados. Uma vez invalidado, o primeiro motivo
não é substituído por condições posteriores. A promessa continua aguardando o
settlement real do pedido/cancelamento; não há abandono do recibo SDK.

A comparação pós-resposta continua usando a assinatura existente. Quando ela
detecta mudança, o diagnóstico distingue diferença de viewport, documento/grafo,
URL/título, conteúdo, campos ou estado restante, nessa ordem. É uma diferença
detectada, não causa exclusiva, diagnóstico de animação ou prova de origem humana.
Erro ao detalhar uma mudança já detectada conserva a invalidação genérica.
Readback nativo, estrutura, revisão e escopo conservam os guardas anteriores.

`completion-assessment-invalidated` é emitido uma vez na saída de cada avaliação
obsoleta. O primeiro teste encontrou emissão duplicada pelo retorno stale e pelo
owner: foi corrigida antes da prova final. O teste preserva as três avaliações
reais e exige exatamente três registros, sem aumentar/resetar budget, autorizar
fallback ou confirmar entrega. Efeito interrompido conserva os mesmos códigos
no evento existente. Os contadores/limites, assinatura, modelo, prompts e
políticas de autorização permanecem os anteriores para callbacks válidos.

Os códigos/estágios vêm de uma lista única de metadados públicos. O sink conserva
somente essas constantes; detalhes desconhecidos continuam opacos. Não entram
nomes/valores de campos, conteúdo de página, texto de exceção, tokens privados
ou hashes de igualdade como nova telemetria. Diagnóstico não é autorização ou
transição de tarefa.

## Provas e limites

Seis testes novos cobrem primeiro motivo, fronteiras, parent/getter, dados
untyped/privados e classificação de viewport. O runtime sintético reobserva a
mesma tarefa após mudança de viewport e só aceita a conclusão fresca, sem ação,
ajuda ou nova tarefa. A regressão existente preserva suspensão após três
avaliações obsoletas e zero planejamento/execução, agora com motivo de escopo
legível. O primeiro teste de emissão duplicada e um erro de import de teste
foram preservados; a versão final passa.

Três processos SDK/Rust reais, com provider HTTP loopback controlado e sem modelo,
executam quatro fronteiras cada. Recusa pré-admissão não chega ao provider;
atividade durante stream cancela o pedido e aguarda settlement SDK/fechamento do
stream; mudança antes de fallback impede a chamada seguinte; alteração após
resposta impede publicação. Os processos encerram com exit0. Esse probe não
executa browser, tarefa real de chat, Qwen, input de OS ou avaliação semântica.

O CUA verificou nesta sessão que o Mac estava bloqueado; desbloqueio manual foi
solicitado e o ensaio de input real aguarda resposta. Nenhuma interação nativa
foi simulada como substituto desse gate. O contraexemplo CUA histórico e a causa
da suspensão pré-planner continuam abertos: os novos códigos permitem investigar
uma nova execução, não reconstruir causas ausentes dos logs antigos.

O Rust/binário permanece o mesmo. Três módulos JS mudaram e um módulo de códigos
foi acrescentado; o bundle anterior mantém seu hash/escopo histórico e não é
apresentado como pacote revalidado deste código. Input nativo/main/UI/empacotamento
ainda exigem seus ensaios atuais. Os resultados de qualidade conhecidos também
não foram renovados para esses novos bytes. Não foi aplicado protótipo de
prompt/rascunho nem alterado Qwen0.5B/ShowUI/Laya.

Resultados: `docs/evidence/complete-agent-architecture/assessment-invalidation-reasons/validation.json`.
32/55 tarefas,23 abertas;18/32/13,124cenários/63origens e not-attested preservados.
7.1/8.3/9.3, qualidade, recursos, distribuição nativa Windows/Linux, multimodal,
assinatura e instalação permanecem nos critérios integrais. Sem conta/cloud,
modelo novo, commit, publicação ou habilitação de fechamento físico.
