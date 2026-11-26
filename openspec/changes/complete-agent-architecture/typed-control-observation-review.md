# Observação tipada de controles — incremento parcial da tarefa 5.1

A decisão do usuário adota a expectativa observável tipada na mesma change e preserva Qwen0.5B. Este incremento fornece fatos de controles ao Host Rust a partir da aquisição nativa; não conclui a migração do planejador, despacho, SDK de expectativas ou verificação posterior da ação. A capacidade `agent.typed-effect-expectation.v1` continua sem anúncio. A nova capacidade `agent.typed-control-observation.v1` negocia somente observação, sem conceder execução.

## Contrato e proveniência

`agent_control_facts.ts` projeta marcas já minimizadas. Documento, época de captura, identidade nativa do nó e janela consistente devem coincidir. SDK e Rust rejeitam identidade divergente, duplicatas, campos desconhecidos, null explícito, tipos inválidos e limites excedidos. Há até 120 controles e 49.152 bytes; texto completo tem até 80 unidades UTF-16. Observação sem capacidade conserva o contrato anterior. Um controle observado sem nó acionável não cria alvo de ação.

O coletor registra booleanos explícitos de visibilidade CSS, enabled, expanded, checked e selected. Estado desconhecido fica ausente; false não se transforma em ausência. Enabled combina estado nativo e aria-disabled. Texto DOM completo é separado do nome acessível. Valor vazio é explicitamente observável; valor aparado/truncado é parcial e não sustenta igualdade. A expectativa de propriedade aceita texto vazio e multiline limitado; text_appears documental continua exigindo conteúdo não vazio. Não há payload adicional de valor bruto.

A visibilidade usa `checkVisibility` com opções de opacidade, visibility e content-visibility, além dos limites existentes. Isso verifica condições CSS, sem prova de oclusão ou de pixels vistos pelo usuário. Sem API, o fato fica desconhecido. Referência do comportamento da API: [CSSOM View](https://drafts.csswg.org/cssom-view/#dom-element-checkvisibility).

Texto/valor protegido, senha e contexto minimizado permanecem protegidos, sem literal enviado. Proteção em fatos também protege a observação Rust mesmo quando a indicação externa está ausente. Registro privado e witness de minimização para novas expectativas continuam pendentes. Nenhuma escrita em clipboard ou chamada de modelo é realizada neste ensaio.

## Rejeição e validação

Os vetores compartilhados revelaram que serde aceitava arrays posicionais para structs apesar de deny_unknown_fields. Os logs `rust-before-object-shape-fix.log` e `rust-vectors-before-object-shape-fix.log` preservam as duas reprovações. As fronteiras Proposal e ControlFacts agora exigem objetos; cada controle também deve ser objeto. O corpus comum inclui as formas posicionais negativas, sem relaxar o contrato TypeScript.

Os testes cobrem transporte negociado, identidade, estados falsos, DOM versus nome acessível, vazio versus parcial, proteção e ausência de autoridade de execução. Os resultados finais e hashes estão no selo `docs/evidence/complete-agent-architecture/typed-control-observation/validation.json`; logs anteriores não substituem os finais.

## Ensaio nativo e limites

Três processos Electron independentes usam BrowserWindow/WebContentsView, o coletor e minimizador reais, SDK compilado e sidecar release. Cada processo faz duas aquisições de fixture local com alteração de estado entre elas, observa os ACKs e mantém zero ações. Inclui senha sintética/eco minimizados, checked/expanded, texto distinto do nome, valor vazio/parcial, ARIA inválido, native/ARIA disabled e ancestral transparente. Não é prova de chat, planejamento, modelo, intervenção humana ou execução ponta a ponta. A assinatura de aquisição da fixture é delimitada pelo instrumento; não equivale à assinatura do fluxo completo de chat.

Falhas do instrumento (clearCache inexistente e stepCount em vez de step_count) e as rodadas anteriores ao refinamento de visibilidade são preservadas em diretórios próprios. A rodada anterior à correção de objetos também é preservada. Somente os três processos finais vinculados ao candidato final contam neste incremento. Perfis temporários são removidos após término e verificação de ausência de handles abertos.

O inventário passa de 89 a 91 compilados: inclui o helper novo e agent_page_content.js, que já era consumidor, mas não estava congelado no inventário imediatamente anterior. Seus bytes anteriores não foram capturados; o fonte anterior está preservado e coincide com fonte historicamente vinculado. Não se afirma prova retroativa do binário anterior desse helper. O candidato atual vincula explicitamente os 91 arquivos. Quatro sujeitos anteriormente vinculados mudam, 85 permanecem iguais.

## Registro das verificações

A suíte Rust final executada serialmente passou com 500 testes sidecar e 138 core, com nove ignorados. A execução paralela anterior teve uma falha de arquivo temporário inexistente em runtime_bundle; o log está preservado em rust-fixture-collision.log. A causa não foi comprovada; a execução serial não demonstra ausência de corrida nessa fixture.

Uma chamada cargo fmt --all também formatou 33 fontes já existentes fora dos arquivos funcionais deste incremento. incidental-formatting.json registra os hashes anteriores conhecidos e os atuais; não há cópia dos bytes anteriores desses 33 fontes neste incremento. As evidências históricas permanecem imutáveis, e os hashes/âncoras atuais foram reconciliados sem promover critérios. Não se afirma restauração byte a byte desses fontes. As alterações de formatação não são entregas funcionais.

## Estado mantido

33/55 tarefas, 22 abertas; 21 critérios implementados, 29 parciais, 13 sem prova; 129 cenários e 63 critérios de origem; `not-attested`. A tarefa 5.1 permanece aberta: ainda faltam integração do contrato tipado ao planejamento/dispatch, vínculo antes/depois no fluxo real, histórico privado e recursos nativos, além dos ensaios aplicáveis com modelos reais. Windows, Linux, avaliador multimodal autorizado e gates de distribuição continuam sem aceite. Este incremento não troca modelo, instala pesos, assina, publica ou faz commit.
