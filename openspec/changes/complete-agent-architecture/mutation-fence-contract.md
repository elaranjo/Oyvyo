# Guarda de comandos da ação — 7.1 parcial

## Contrato

A ação guarda também a atividade/revisão/geração/escopo com que o runtime decidiu executá-la. Antes de entrar no host, a preparação de despacho precisa continuar atual; o callback fornecido a `beginAgentAction` conserva essa condição durante a execução. O chat combina a condição com seu token/cancelamento/renderer/orientação e com a identidade de aba/documento já conferida por `beginAgentTabAction`. Assim, uma atividade nova não é adotada silenciosamente como baseline no início da ação.

Durante uma ação inválida, `DebuggerAdapter.sendCommand` rejeita os comandos CDP antes do transporte, inclusive Runtime.evaluate/callFunctionOn, foco DOM, navegação/histórico/reload/stopLoading e leituras preparatórias. Leituras retomam pelo fluxo normal após o proprietário encerrar a ação e reobservar; não há fallback para executar scripts em outro contexto. Runtime.releaseObject/Runtime.releaseObjectGroup só liberam referências remotas e permanecem disponíveis. Input conserva sua regra mais estreita de liberação única de entrada própria confirmada.

A guarda não autoriza comandos. Escopos aninhados não restauram o contexto externo inválido. Sem ação ativa, os usos normais de CDP continuam sujeitos às proteções existentes. Este incremento bloqueia despachos futuros; não desfaz comandos já enviados, não interrompe por si só script DOM/event handler já em execução e não comprova toda ferramenta nativa/OS ou disputa de foco.

## Evidências

Oito casos parametrizados do adaptador verificam comando válido, intervenção, nenhuma chamada ao backend, escopo aninhado e liberação da ação; um caso verifica cleanup de referências. Um caso do runtime injeta atividade na entrada da ação e confere callback inválido, falha operacional sem mutação, reobservação e segunda tentativa atual na mesma tarefa.

O harness canônico adiciona, às três variantes de escopo nativo, tentativa de script que alteraria dataset/foco e navegação de fragmento depois da intervenção. A inspeção independente por WebContents distingue bloqueio de script e ausência de mutação; nenhuma navegação é enviada. No compilado anterior, o script foi despachado e o dataset realmente alterado (`old-compiled/results.json`), com fontes de trabalho separadas dos hashes compilados históricos. A versão original do probe permanece preservada.

Fixtures de escopo/input/modelo/consentimento/foco/oclusão e timing são declaradas. Os casos pelo chat e regressões de crash/entrega são repetidos no candidato; não demonstram inferência real, operador físico, configuração padrão, pacote instalado ou três plataformas. Falhas intermediárias de teste (contagem incluindo comandos de attach e assessor fixture que considerava qualquer texto entregue) foram corrigidas nos testes, com logs preservados.

7.1 continua aberta por scripts/mutações já iniciados, ferramentas nativas/OS, atividade contínua, gestos/ambiguidade de origem e foco.26/55,29 abertas,14/36/13 e not-attested permanecem; nenhum checkbox, spec, modelo ou flag de produção alterado.
