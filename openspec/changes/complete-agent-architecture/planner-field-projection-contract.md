# Projeção de campos até o planejador Rust — tarefa3.2 parcial

## Defeitos no caminho ativo

A seleção contextual do incremento anterior corrigiu a lista de campos e o resumo do avaliador. O envelope de observação ainda usava slice(0,64) no valor enviado ao SDK, perdendo o trecho tardio que acabara de ser selecionado. A regressão integrada, ampliada para inspecionar o envelope real da chamada observeTask, falha antes da correção: recebe apenas Unrelated public context, sem o valor público solicitado.

O host agora usa contextualExcerpt com o objetivo para o valor de até64bytes e para o nome de até32bytes. Os limites passam a ser de UTF8 válido, sem cortar par substituto. O limite pequeno de nome continua podendo resultar em prefixo; o metadado o declara. Cada campo inclui projection com namePartial/valuePartial/valueRedacted; a redação permanece anterior à seleção e não expõe comprimento do segredo. Os objetos não viram comandos nem referências de ação.

No Rust, compact_action_fields colocava metadados opcionais antes de nome/valor e interrompia toda a lista se uma linha excedesse o orçamento. Agora preserva a ordem priorizada do produtor, coloca nome/valor antes das dicas opcionais, declara received/included/omitted/partial e marca linhas parciais. A conta de orçamento inclui escape JSON externo, evitando que uma seção candidata de280bytes seja novamente cortada só por suas aspas. Campos que não cabem não impedem conferir outros campos menores. O envelope global continua podendo reduzir seções em favor do objetivo integral; a mensagem existente declara esse segundo limite. A cobertura dessa seção é do candidato recebido pelo compactador, não do DOM inteiro nem promessa de completude após qualquer redução global.

A nova projection é dado consultivo no array JSON de fields já suportado pelo protocolo; não altera autoridade, escopo, autorização, capability ou critério de conclusão. O Rust não toma flags do produtor como prova de entrega. Não há aumento do orçamento de prompt7000, campos280, host20, nome32 ou valor64. A regra de ranking continua no host; produtores alternativos do SDK não ganham ranking por esta mudança.

## Verificação

O teste TypeScript integrado falha com o prefixo anterior e passa com o trecho contextual e metadados. O teste Rust novo falha pela ausência da declaração de parcialidade na versão anterior e passa depois; verifica preservação do valor público após aspas externas, ausência de quebra para campo inválido seguido de válido e limites0..280. A suíte Rust completa passa532testes:418sidecar+114core,8ignorados. Os ignorados não são aceites satisfeitos.

verify_planner_field_projection.cjs executa BrowserWindow/Chromium/BrowserManager reais em partição temporária, runtime compilado, SDK e binário Rust de release. A página pública sintética tem30campos, apiToken sintético na posição28 e textarea com fato público tardio na29. O runtime observa20campos, o avaliador simulado recebe12, e o servidor loopback recebe o fato preservado em FIELDS, junto a received=20/included=2/omitted=18/partial=true. Nenhum pedido inclui o segredo. O modelo simulado propõe wait; a fixture cancela após o retorno nativo da proposta, antes de qualquer execução. Três processos finais independentes native-final-2/3/4 passam, uma chamada de planner por processo, zero ações e capturas; encerram superfícies/sidecar/servidor e removem dados temporários.

São provas de transporte/seleção com Chromium e Rust reais, não modelo real, autonomia, chat/main/UI renderizada, intervenção humana, arquivo ou pacote instalado/assinado. Janela oculta e opções de background são fixtures explícitas. O deadline da fixture é60s; não equivale a driver efetivamente travado. O modelo do produto, pesos e configurações permanecem inalterados. A reprovação semântica de Qwen0.5B permanece negativa.

## Intermediários preservados

native-1 e native-diagnostic falham porque o agente omitiu visualPerception nas dependências da fixture. native-with-perception/native-observed/native-final-1 chegam ao transporte, mas a fixture de avaliação usa primeiro a mensagem de autoridade em vez do conjunto e/ou omite answer:null exigido pela capacidade negociada; isso provoca fallback e segunda chamada, não uma série final válida. Foram corrigidas as dependências e o contrato da resposta simulada, mantendo exatamente uma chamada e parada antes de ação como critérios finais. As cópias diagnostic-*.cjs preservam o código de cada freeze intermediário; os erros e resultados anteriores não são removidos nem classificados como regressão de produto. native-final-1 continua sendo negativo, apesar do nome; somente2/3/4 são a série aceita desta fixture.

## Estado e prova do candidato

26/55tarefas,29abertas;14origens implementadas/36parciais/13sem prova;124cenários/63origens;not-attested. Nenhum checkbox/classificação muda. TypeScript/Rust/binário/compilado mudam; proofs anteriores permanecem históricas, não aprovam automaticamente o candidato novo. A validação deste incremento registra as fontes/hashes e os resultados atuais. Não fecha contexto integral, todos os casos adversariais/virtualização/citações de3.2, qualidade real9.4 ou distribuição10. Não há download, troca de modelo, conta, commit/publicação ou ativação de fechamento físico.
