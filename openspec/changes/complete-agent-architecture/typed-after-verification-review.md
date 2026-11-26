# Verificação tipada posterior — tarefa 5.1 parcial

O caminho interno do ator agora verifica o predicado nativo antes de aceitar a avaliação independente de efeito. O bloqueio temporário typed_verification_pending foi substituído pela checagem correlacionada; não foi removido em favor do texto livre. O caller público continua legado e a capacidade permanece desabilitada.

## Identidade e correlação

PendingTypedExpectation conserva o BoundExpectation nativo e, para sujeito controle, o node_id obtido da observação admitida antes da ação. Não tem Clone/Deserialize nem construtor a partir do receipt do SDK. A captura revalida contexto e proposta sem alocar outro ID. O receipt continua somente projeção de transporte; não expõe o testemunho privado de identidade.

Antes e depois compartilham uma projeção observacional de texto, propriedade ou URL. A admissão mantém os requisitos de Planning/nenhuma tentativa pendente e política de destino; a leitura posterior não concede permissão nem reaplica política de navegação a um fato já observado. Compara tarefa/perfil/aba/janela/revisão/ação, geração inicial e nova, fingerprints citados e a aquisição atual. Cancelamento e correlação obsoleta recusam consumo.

IDs numéricos não são identidade: o mesmo node_id pode aparecer com target_id novo e ainda ser o sujeito. O mesmo target_id apontando para outro nó não o substitui. Mudança de documento altera o identificador do controle e não é resolvida por label, role, coordenada ou seletor. Document predicates acompanham o documento atual da mesma aba/tarefa; navegação inesperada/impacto continuam sujeitos à avaliação independente.

## Evidência e decisão

Texto presente pode ser evidência mesmo em seleção incompleta. Ausência só refuta com cobertura completa e sem limitações. Booleano false explícito difere de propriedade ausente. Falta de aquisição rica/coerente, propriedade ou identidade observável mantém Unobservable; com escopo e citações atuais, permite avaliação Uncertain para investigação independente, sem impor espera infinita por uma captura estável. Falta da observação atual ou mudança de escopo continua erro de correlação, inclusive para Uncertain.

Confirmed só é aceito com predicado Satisfied; NotConfirmed só com Unsatisfied. Unobservable exige Uncertain. Um predicado satisfeito não transforma o julgamento independente Uncertain em Confirmed, não determina impacto e não conclui o objetivo. O assessor, evidências atuais e guardas existentes continuam obrigatórios. Divergência recusa a avaliação sem apagar a tentativa ou autorizar outra ação.

Uma avaliação aceita segue o consumo e contadores existentes, limpa os dois slots pendentes e impede replay. Incerteza/refutação preservam requires_independent_recovery. O teste positivo mantém a tarefa Planning depois de confirmar o efeito; não a marca Completed.

## Validação e limites

Dez testes novos e a atualização do teste do bloqueio temporário exercitam ator/provedor HTTP local com saídas de fixture, resultado operacional declarado e novas observações admitidas pelo serviço: consumo único, confirmação/refutação, evidência incompleta, ausência de aquisição, renumeração, substituição de controle, propriedade ausente/false, destino já observado, cancelamento, escopo e fingerprints. A falha inicial era a expectativa antiga de bloqueio permanente; foi preservada e atualizada para testar o novo consumo, sem alterar o critério de evidência.

Não é interação de browser, inferência real, SDK/JSONL positivo do caminho tipado, verificação de pixels ou aceite instalado. Visibilidade segue o fato CSS coletado, sem prova de oclusão. Referências privadas, recursos nativos e testemunho de minimização de contextos mistos continuam pendentes; a recusa temporária dessas famílias não é suporte completo. O registro é volátil; persistência sanitizada do predicado e prova nativa, integração à repetição e recuperação ainda faltam.

O resultado real anterior do Qwen0.5B permanece reprovado; não foi substituído por testes de fixture. A seleção de fatos dentro do orçamento, investigação do reviewer, negociação IPC/SDK/runtime e ensaios ponta a ponta também permanecem antes da ativação. Não encerrar5.1 com este incremento.

Resultados finais e hashes: docs/evidence/complete-agent-architecture/typed-after-verification/validation.json. Estado33/55 tarefas,22 abertas;21 critérios implementados,29 parciais,13 sem prova;129 cenários/63 origens;not-attested. Nenhum clipboard, novo modelo/download, cloud, assinatura, instalação, publicação ou commit.

## Contexto tipado para avaliação independente

O runtime preserva o predicado do recibo tipado como proposta correlacionada à ação e o inclui no pedido de avaliação independente, explicitamente sem atribuir autoridade ou tratá-lo como evidência. Referências privadas e IDs de recursos são omitidos; a sanitização por valores privados conhecidos continua aplicada ao pedido inteiro. O texto explicativo anterior permanece disponível. As duas rotas de criação de avaliação pendente propagam o predicado. Dois casos exercitam o fluxo do runtime com sidecar/avaliador simulados, cobrindo literal público e referência privada omitida; 471 testes de runtime e contrato passaram. Verificação TypeScript passou com `--ignoreDeprecations 6.0`; tentativa inicial sem a opção foi rejeitada pelo aviso TS5107.

Isto não avalia a qualidade semântica do modelo, não fornece testemunha para recursos nativos/referências protegidas e não habilita a capability tipada. O predicado continua exigindo evidência e avaliação independente, e a tarefa 5.2 permanece aberta.

Três processos Electron independentes confirmaram em página loopback que o predicado completo do recibo chega ao avaliador após clique, pelo runtime/SDK/JSONL/Rust, com avaliação de efeito e objetivo aceitas. O sidecar candidato foi compilado em cópia temporária com gate tipado e roteamento ao planejador de fixture habilitados apenas nessa cópia; planejador, avaliador e aprovação foram simulados. Sem chat/main, modelo real, referência privada, recurso nativo ou aceite de release. Os recibos e hashes estão em docs/evidence/complete-agent-architecture/typed-assessment-browser.

## Triagem e seleção de evidência tipada

Termos públicos do predicado entram na consulta de seleção dos resumos antes/depois e da triagem; uma referência protegida não produz termos de busca. O pedido de triagem recebe o predicado com referências/IDs privados omitidos e passa pela sanitização vigente. Um teste seleciona um resultado relevante no final de uma página longa, e fixtures do runtime conferem o pedido de triagem e a omissão da referência. Passaram 47 testes de projeção/contrato, 435 de runtime e dois testes focados de triagem; typecheck passou após corrigir tipo na fixture. Isso não prova raciocínio de Laya/modelo real, dados sensíveis não identificados ou capacidade pública. As rodadas Electron anteriores correspondem à versão anterior desta alteração.

## Estado de controle na avaliação independente

Fatos de controle aceitos pela observação ficam em memória local associados ao objeto da captura; o runtime projeta somente a propriedade booleana pedida, antes e depois, após validar janelas e correlacionar a identidade nativa. A identidade não vai à triagem ou ao avaliador; captura omitida, controle não observado e valor ausente não são prova de ausência ou estado inalterado. Observações ou fatos protegidos não produzem essa projeção. O caminho continua consultivo e a confirmação depende dos gates nativo e independente.

Fixtures cobrem renumeração do mesmo controle, identidade diferente, propriedade ausente/protegida e passagem pelo runtime/triagem. A suíte de runtime, projeção e contrato passou com 484 testes; o teste de fluxo foi repetido após explicitar o significado de estado desconhecido. Typecheck passou. Naquele incremento, somente booleanos eram projetados; recursos nativos ainda requerem integração própria. Sem modelo ou browser reais para este incremento, nem habilitação da capability.

## Comparação de texto e valor de controle

A avaliação recebe apenas o resultado da igualdade com o texto público proposto, não o texto real encontrado. A comparação exige o mesmo controle nativo; texto e valor completos são comparados localmente, enquanto parcial, ausente, protegido ou sem nó válido resulta desconhecido. Referências protegidas não são resolvidas por esse caminho. Testes cobrem ambos os tipos, texto anterior não exposto, parcial, protegido e fluxo de runtime com avaliador simulado. Typecheck passou após corrigir o tipo da fonte dos nós; este incremento não comprova modelo real, browser integrado ou recursos nativos.

Três processos Electron independentes validaram a projeção booleana de um checkbox real em página loopback: cada um executou um clique e o avaliador recebeu checked=false antes e checked=true depois, com mesmo controle e sem identidade nativa no prompt. A capacidade e o roteamento ao planejador de fixture foram alterados somente em cópia isolada; planejador, avaliador e aprovação são simulados. Não cobre modelo real, privacidade em página real, valores textuais no browser, chat/main ou release. Provas e hashes em docs/evidence/complete-agent-architecture/typed-control-browser.
