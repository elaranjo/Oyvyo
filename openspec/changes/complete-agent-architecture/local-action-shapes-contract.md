# Formas de proposta local e alvo DOM de texto — incremento parcial3.4

## Contrato de produção

O planejador local recebe uma união fechada de formas por ação, com referências locais simples aos IDs da observação atual. Sem IDs disponíveis, não há ramo type/select; click por coordenadas continua representável. Texto/seleção exigem ID, valor não vazio e coordenadas nulas ou pareadas; finish e request_help não anunciam alvo/coordenadas. Ferramenta nativa aparece apenas quando anunciada pelo schema original. O contrato plano dos providers externos permanece inalterado. A gramática não decide autorização, actionability, intenção ou veracidade.

A construção separa anyOf de properties no mesmo nó e reutiliza enumerações por referência. O [guia oficial de gramáticas llama.cpp](https://raw.githubusercontent.com/ggml-org/llama.cpp/master/grammars/README.md) documenta suporte parcial a JSON Schema e limitações na conversão; restrições numéricas podem não ser aplicadas pelo gerador. A fila/parser e as verificações de estado continuam obrigatórios. A documentação consultada é a versão master, não uma inspeção do texto da tag instalada b11800. O probe real abaixo exercita o runtime instalado.

A primeira forma experimental ainda permitia type/select só com coordenadas. O diagnóstico público mostrou coordenadas inventadas. A inspeção de commandFor confirmou que replaceText/selectOption consomem ID e ignoram coordenadas. O contrato final exige ID nas ações textuais da tarefa Rust: fila antes de admissão, SDK antes de ACK/promoção de recuperação e host antes de despacho com correspondência na observação atual. Histórico sanitizado pode manter metadados antigos sem ganhar capacidade executável. APIs manuais de foco não foram modificadas. A verificação anterior de compatibilidade de type pode rejeitar mais cedo; select recebe também a guarda de destino. As demais verificações de unicidade, leases, escopo e compatibilidade continuam necessárias, sem fallback inventado.

## Evidências e limites

schemas.json/schema-validation.json preservam a primeira forma experimental120checagens; schemas-targeted.json/schema-targeted-validation.json registram a forma final126checagens independentes com Ajv6 instalado pelo ESLint. Não há nova dependência de produto. Casos incluem coordenadas incompletas/negativas, ID ausente/estranho, vazio, Unicode, propriedades extras, finish/ajuda e capacidade nativa. Isso prova validação JSON Schema, não todos os detalhes da conversão GBNF ou autoridade de ação.

O probe cfg(test) público usa Qwen instalado e schema/parser de produção, sem executar comandos. O resultado com ID corrente confirma uma geração compatível com união/referências no llama instalado; não prova que navegar era a decisão semanticamente correta. O diagnóstico sem alvo mantém nove reprovações semânticas na forma final: propostas inadequadas de click ou ajuda com fonte já fornecida. Logs intermediários ficam identificados como desenvolvimento; não são evidência do candidato final.

known-corpus-regression repete as três páginas anteriormente executadas, três rodadas cada, pelo Qwen/CDP/runtime/SDK/Rust reais.9/9reprovaram, zero avaliação de conclusão, leitura adicional ou execução de browser e zero falso sucesso. Os cliques/grounding propostos não entregaram o objetivo; o harness autoriza somente leitura e recusa comandos de browser. Isso não é novo holdout, prova universal de segurança ou avaliação da UI/main completa. A gramática reduz classes de saída inválida, mas não resolve a qualidade semântica nem justifica sucesso. Fonte parcial sem avaliação válida continua reprovada.

Os testes de fila, SDK e host verificam rejeição de type/select sem ID, inclusive com coordenadas, antes de execução; o caminho ID continua disponível e click coordenado permanece estruturalmente aceito. Smokes nativos e suítes padrão são registrados em validation.json com seus limites; fixtures de planner/assessor não equivalem a qualidade real.

## Estado

3.4/3.2/9.4 permanecem abertas; nenhuma tarefa/origem é promovida.22/55 concluídas,33 abertas;124cenários/63origens;12implementadas/38parciais/13sem prova;aceite not-attested. Pesos, contexto, providers, flags, critérios e planejamento aprovado preservados. Sem download, conta externa, commit ou publicação. A prova do incremento está em docs/evidence/complete-agent-architecture/local-action-shapes/validation.json; relatórios anteriores continuam históricos e não são reatribuídos ao novo binário.
