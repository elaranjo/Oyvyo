# Revisão de escopo das marcas DOM — 3.4 parcial

Cada coleção de VisualPerceptionLayer passa a conservar a revisão de escopo do BrowserManager que a originou. Uma saída e volta de perfil/aba não restitui essa revisão. A coleção verifica a revisão antes de instalar/publicar marcas e depois de restaurar o cursor. Leituras de alvo, lista, proximidade, contexto de interação, foco de texto e actionability recusam marcas de outra revisão; consultas assíncronas também conferem a revisão após a resposta. Invalidar a observação retira o vínculo. Uma observação nova cria referências utilizáveis na revisão atual.

O runtime já encaminha a revisão viva do manager pelo adaptador de chat. O coletor real recebe BrowserManager com contador monotônico; revisão ausente, negativa, fracionária ou não finita de um getter existente é recusada. A ausência completa do getter é compatibilidade para os doubles existentes dos testes isolados, não uma rota do adaptador de produção.

## Evidências

O harness `verify_observed_scope_lineage.cjs` usa Chromium, BrowserManager, VisualPerceptionLayer, ActionAgent, HumanInteraction e input CDP reais. Os oito casos cobrem comandos enfileirados clickId/replaceText/selectOption/keyPress após detour de perfil, clique após trocar e voltar de aba, consulta tardia de actionability, contexto tardio e coleção tardia. Cada negativo exige ausência de eventos e referências antigas indisponíveis; cada caso faz depois uma observação nova e exige entrada aceita no alvo original e decoy intacto. Modelos, Rust, chat e UI não participam desse harness.

O código anterior executou os cinco comandos enfileirados e aceitou as três respostas tardias. Fontes, compilado e resultado negativo são preservados em `docs/evidence/complete-agent-architecture/observed-scope-lineage`. Três processos finais passam nos oito casos, incluindo recuperação por observação nova. Os smokes existentes de texto, select e teclado repetem suas matrizes nativas sem substituir a entrada por mocks.

Os testes de contrato conferem os leitores públicos, rejeição antes de qualquer CDP novo para referência antiga, mudança durante leitura/foco/contexto, mudança durante limpeza/coleta/restauração do cursor e revisões inválidas. A fixture de coleção com cursor usa identidades válidas e exige que a restauração tenha sido chamada, evitando aprovação pela rejeição anterior de metadata.

## Limites e continuidade

O vínculo retira a autorização implícita do alvo antigo; não afirma que o perfil de destino recebeu uma ação. O resultado negativo atingia o documento original depois da volta. A nova revisão não autoriza ação nem substitui aprovação contextual Rust. Continua necessário observar novamente, planejar/autorizar e verificar efeito no fluxo completo.

Não há atomicidade entre a última consulta e o evento nativo. Ação já despachada pode ter efeito parcial e exige reconciliação; este incremento não faz replay nem desfaz o efeito. A revisão do host não mede pixels internos de canvas/imagens/vídeo ou mudanças de handlers no mesmo nó. A matriz integral3.4, intervenção7.1, qualidade real, recursos e distribuição permanecem abertas.29/55,26 abertas;18 implementadas/32 parciais/13 sem prova;aceite `not-attested`. Somente Qwen0.5B.


Na regressão pela entrada real de chat, três tentativas sem flags da fixture oculta reprovaram porque o campo não manteve foco. A coleta diagnóstica observou revisão inicial/atual/das marcas igual a4 e markScopeKnown=true: essa reprovação não demonstrou troca de revisão. Os ensaios positivos usam explicitamente disable-backgrounding-occluded-windows, disable-renderer-backgrounding e disable-background-timer-throttling, conservando todos os asserts de entrada, efeito, orientação, consentimento e submissão. Essa configuração limita a prova ao harness; não atesta o comportamento visual padrão. Os erros e os dois snapshots do harness anterior à coleta diagnóstica são preservados. Os novos campos diagnósticos só pertencem ao harness com página e dados sintéticos; nenhum log de produto foi ampliado.


O smoke amplo de mundo isolado também tinha um injetor de falha obsoleto: substituir client.Input não interceptava a segunda movimentação feita por captureInputSession. O assert de rejeição reprovou, revelando que a falha não fora injetada. O harness passou a interceptar o debugger nativo, exigir as duas movimentações e nenhuma pressão/release; navegação durante o recibo também pode ser recusada pela sessão de input capturada. Os demais asserts de alvo/AX/foco permanecem. A execução atual passa e inclui o hash da fonte VisualPerception. O smoke anterior reprovado é preservado e não sustenta fechamento.
