# Apresentação computada na origem do grounding — 3.4 parcial

O vetor numérico de estado de entrada não cobria todas as propriedades CSS capazes de trocar o receptor mantendo o mesmo retângulo. Cinco variantes nativas de clip-path, incluindo CSSOM, Shadow aberto, iframe acessível e getComputedStyle falsificado no mundo principal, ainda clicavam no botão de fundo. O resultado negativo e as fontes anteriores estão preservados em `docs/evidence/complete-agent-architecture/grounding-style-state`.

`nodePresentationRevision` compara a apresentação computada dentro do mundo isolado admitido. Enumera as propriedades que o navegador fornece, sem uma lista fixa por widget ou propriedade; inclui ::before/::after quando geram conteúdo. Strings CSS transitórias ficam somente em um cache WeakMap privado do documento. O host recebe uma revisão numérica monotônica por elemento, junto da identidade, geometria e estado de entrada já existentes, e retém somente o digest no lease. Nenhum CSS, texto, valor ou imagem é exportado nesse grafo, enviado ao modelo, journal ou diagnóstico.

Uma mudança de apresentação gera revisão nova. Voltar a uma apresentação anteriormente lida também gera revisão nova; limpar o cache não recicla revisões. A guarda prévia e a posterior à aquisição do receptor continuam usando o mesmo grafo. A guarda tardia de hit/documento/escopo antes da pressão permanece necessária.

O cache possui teto conservador de 4.194.304 unidades UTF16 (até 8 MiB de conteúdo, além do overhead do motor), até 131.072 unidades por elemento e 1.024 propriedades por declaração. Há também os limites existentes de nós e retângulos. Excesso, erro ou revisão inválida recusa a leitura. Ao exceder o teto agregado, o cache é retirado e essa leitura falha; a próxima aquisição pode reconstruí-lo sem reutilizar revisões. A contabilização é conservadora após coleta de chaves fracas. Estes são tetos de disponibilidade, não uma baseline medida de memória total, latência ou liberação imediata do heap. O cache pertence ao contexto do documento; destruição desse contexto encerra sua vida. O gate integral de recursos4.7/10 permanece aberto.

## Provas e limites

Três processos nativos executam os dezoito casos de entrada: dezesseis negativos sem pressões/cliques e dois positivos no alvo original. Três regressões Chromium/runtime/SDK/Rust/HTTP preservam grounding válido e transporte dos frames originais com respostas semânticas controladas. Os testes cobrem monotonicidade, propriedades computadas arbitrárias, pseudo-elementos, dados malformados e tetos por elemento/cache, sem transformar fixture em qualidade real de modelo.

A primeira fixture do teto global produzia um estilo menor que o anterior e, portanto, não excedia o teto; foi corrigida para aumentar o conteúdo. Esse teste inicial reprovado é preservado. Não houve alteração do limite de produto para satisfazê-lo.

Esse vínculo não comprova igualdade de pixels internos de canvas, imagens/vídeo, handlers no mesmo nó ou semântica pretendida pelo modelo. Shadow fechado e frames inacessíveis continuam indisponíveis. Tampouco há atomicidade entre a última consulta e Input.dispatch. Alterações contínuas de apresentação podem invalidar uma referência mesmo quando o alvo pretendido continuaria utilizável; isso exige reobservação, não autorização para trocar o receptor. Ainda falta conferir a matriz integral de ações/AX/texto/teclado, unicidade, geração, compatibilidade e escopo da tarefa3.4.

Nenhuma tarefa ou origem é promovida:29/55,26 abertas;18 implementadas/32 parciais/13 sem prova;aceite `not-attested`. Somente Qwen0.5B, sem comparação alternativa, publicação ou habilitação do fechamento físico padrão.
