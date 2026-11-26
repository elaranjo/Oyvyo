# Comparação numérica de recursos ShowUI

Incremento parcial de 10.8/11.2, preservando 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova, 124 cenários/63 origens e aceite `not-attested`. O contrato de expectativa continua aguardando decisão. O gate de release permanece responsável pela cobertura completa; nenhum limite global de produto é inferido deste componente.

## Problema e implementação

O gate de candidato existente confere integridade, proveniência e presença dos relatórios obrigatórios; a verdade dos produtores continua sendo pré-requisito. Faltava uma comparação numérica reproduzível para a baseline local ShowUI.

`src/scripts/showui_resource_gate.cjs` fornece CLI e funções para carregar datasets selados, derivar limites e comparar três rodadas. O caller precisa fornecer os digests dos selos; o loader confere os hashes dos resultados, ambiente e identidade dos artefatos, além de conferir o mapa compilado declarado pelo selo em cada rodada. Isso verifica integridade e consistência, não substitui proveniência assinada de produtor ou revisão da verdade das medições.

São dez dimensões obrigatórias: latência completa, pico RSS observado agregado, pico RSS observado do worker e status RPC nas fases worker ausente/reutilizado; CPU por endpoints somente com worker reutilizado; e tempo de retirada do worker. Compara p50, p95 e máximo, calculados novamente dos resultados por rodada/probe. Métrica ausente ou inválida, menos de três rodadas, fase faltante, worker reaproveitado entre rodadas, dado não finito, ausência de liberação, erro de inferência ou cobertura de CPU incompatível reprova a comparação.

Host (CPU, cores, RAM, Node, sistema/arquitetura), versão/build do OS, produtor, helper, PNG, modelos/metadados e runtimes precisam coincidir. Identidade do candidato é o digest explícito do seu dataset selado; a comparação não autoriza reconstruir evidência de outro binário. Revisão do desenho ou otimização futura ainda exige renovar as medições pertinentes do novo candidato.

## Política fixada antes da nova série

`policy.json` referencia por hash a baseline `macos-showui-resource-baseline` e fixa os números antes de iniciar a série candidata. Para cada quantil, o limite é:

`valor da baseline + max(20% desse valor, 3 × desvio padrão populacional, piso instrumental)`.

A margem relativa protege contra variações pequenas; a dispersão observada amplia limites quando a amostra oscilou mais. Para controle/status e retirada, o piso conservador é um período de amostragem configurado (200 ms), para não tratar variações menores que esse período de observação como regressão estável neste instrumento. Isso é tolerância explícita do gate local, **não** precisão de relógio ou latência aceitável de UI. As demais dimensões não recebem esse piso. A política é provisória e restrita ao mesmo componente/host, com n=3 frio e n=6 quente; não é SLA, budget de release ou evidência suficiente dos demais alvos.

O conjunto fixo de dimensões não pode ser reduzido ou ter limites relaxados pelo candidato: o gate recompõe a política a partir da baseline e exige igualdade exata. CPU fria permanece excluída porque o novo worker não tem endpoint inicial; os demais critérios de 10.8 continuam necessários para fechar a tarefa. Não se usa esse conjunto reduzido para aceitar a cobertura completa.

## Verificação

Os testes declaram dados sintéticos e provocam regressão em cada dimensão; também cobrem cobertura, ambiente/protocolo, política alterada, valores inválidos, integridade de selo e CLI. O teste de `agent_candidate_gate` confirma que o comprovante local `within-baseline` não serve como comprovante do gate completo de desempenho do release. Esses testes entram no Vitest já executado pelo CI, sem criar execução cloud ou publicação nesta sessão.

O replay da baseline real é explicitamente `replayOnly:true`; uma latência multiplicada por dez nesse dataset foi reprovada como **mutação sintética**, não candidato real. A série candidata independente usa o mesmo produtor/88 sujeitos compilados e três novos hosts/perfis com ShowUI/Laya reais; `policy-before-candidate.json` registra o digest dos limites antes do primeiro spawn. O resultado dessa comparação está em `candidate-comparison.json`, sem autorizar release ou publicação.

Uma primeira série foi interrompida como prova válida porque o preparador desta etapa acrescentou ao manifesto de entrada o hash de um teste durante a segunda rodada. A primeira rodada havia passado antes da alteração; a segunda detectou `frozenInputsUnchanged:false` e reprovou, embora as inferências e a saída normal tenham terminado. Ambos os recibos, os bytes originais/revisados do manifesto e o runner foram preservados em `before-manifest-update`. A série final foi repetida com o manifesto estável e a mesma política numérica. Não se restaurou o manifesto durante a medição para ocultar a mudança.

## Limites restantes

Os dados são do host Node/SDK/EmbeddedModels/sidecar/ShowUI/Laya no Mac, com PNG/pergunta públicos idênticos e OS/cache/aplicativos de fundo não controlados. Amostragem `ps` tem custo, soma RSS compartilhada e pode perder picos/processos transitórios; quantis curtos não generalizam para carga variada. Status é controle do SDK, não UI. Nenhum resultado confirma pixels, qualidade, memória nativa integral ou ausência de leak prolongado.

Permanecem os budgets de todos os cenários/alvos, carga visual integrada no app, controle de fila/cancelamento completo, sessão prolongada, evidências nativas Windows/Linux, assinatura, instalação e avaliador real autorizado. `releaseAcceptance:false` e `publicationAuthorized:false` são invariantes dos resultados locais. O gate é um produtor/comparador adicional para a fila existente, sem ampliar seu resultado para completar 10.8 ou 11.2.

## Resultado da série final

Três novos processos, nove inferências reais, mesma política: `within-baseline`, zero regressões, `replayOnly:false`. Laya respondeu ao golden restrito antes/depois e os workers/sidecars encerraram normalmente; perfis foram removidos após saída dos descendentes nativos. Limites não foram alterados após a série diagnóstica nem após a série final.

| Dimensão | Limite p95 local | p95 candidato |
| --- | --- | --- |
| cold-worker.elapsedMs | 18250.657 | 13286.369 |
| cold-worker.observedRssPeakMiB | 3614.850 | 3445.969 |
| cold-worker.observedWorkerRssPeakMiB | 3345.319 | 2826.094 |
| cold-worker.statusMs | 200.256 | 0.252 |
| warm-worker.elapsedMs | 179.410 | 149.080 |
| warm-worker.observedRssPeakMiB | 3406.238 | 3050.969 |
| warm-worker.observedWorkerRssPeakMiB | 3338.850 | 2829.500 |
| warm-worker.statusMs | 223.413 | 0.448 |
| warm-worker.cpuPercent | 72.762 | 64.669 |
| release.elapsedMs | 234.757 | 35.012 |

Também foram comparados p50 e máximo, todos dentro dos respectivos limites. Tempos em ms, RSS em MiB e CPU em percentual de um core; as unidades correspondem aos nomes das dimensões. Esse resultado mantém `releaseAcceptance:false` e `publicationAuthorized:false`.

## Portabilidade e validação final do loader

Uma cópia byte a byte da baseline com o mesmo nome de diretório inicialmente falhou porque o loader exigia a raiz absoluta do Mac. O caso negativo está em `relocation-before.json`; código/teste e logs anteriores estão preservados. O loader final aceita mudança de raiz mantendo nome do dataset e caminho relativo exato, exige uma única referência e conserva o digest de cada arquivo. Testes copiam os dados para outra raiz e comprovam que alteração de bytes, referência duplicada/ambígua e symlink continuam recusados. O nome do diretório do dataset deve ser preservado ao transportar a evidência. Nenhum selo histórico foi editado. A tipagem do caso parametrizado foi corrigida; o `tsc` final passou. A comparação real foi repetida com esse loader e retornou resultado idêntico em `candidate-comparison-final.json`, sem nova inferência ou ajuste de limites.
