# Inspeção de CSS antes da exportação bruta

Incremento parcial de 2.6/8.2/9.2. Mantidos 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova e `not-attested`. Não altera a decisão pendente sobre expectativa tipada ou os modelos aprovados.

O leitor inspecionava `outerHTML`, texto, campos e metadados, mas folhas carregadas e CSSOM podem acrescentar conteúdo de impressão sem aparecer nessa representação. Um processo Chromium anterior produziu quatro PDFs com credencial sintética presente apenas em CSS: folha externa da mesma origem, `insertRule`, `@import` e folha de outra origem. Nenhum desses valores aparecia no texto ou markup inspecionado. Um quinto caso público também exportava normalmente.

O leitor agora percorre `document.styleSheets`, folhas adotadas e imports acessíveis, sem buscar recursos. A serialização CSS permanece no pacote reservado transitório do host, junto ao markup. O orçamento combinado é 480.000 unidades UTF16; no máximo 4.096 regras de nível de folha são percorridas, contando folhas importadas. Regras de agrupamento incluem seus filhos em `cssText`; o limite de regras não limita toda alocação interna da CSSOM. Folhas pendentes, inacessíveis, exceções ou excesso de orçamento deixam a inspeção incompleta. Nesse caso, PDF e página bruta são recusados; copiar ou compartilhar somente URL continua sujeito à política própria.

O host exige declaração booleana e texto de CSS dentro do orçamento. Pacotes antigos sem esses campos não autorizam exportação. Credenciais rotuladas encontradas no CSS entram na minimização volátil existente antes de projetar evidência; CSS bruto é removido antes de contexto, prompts e logs. O veredicto privado existente não é substituído por uma declaração mutável do planner.

Três processos Chromium atuais repetiram os cinco casos. Bloquearam doze capturas privadas e preservaram três PDFs públicos. Os arquivos anteriores são contraprovas públicas sintéticas; nenhuma conta ou dado privado do usuário é utilizado. O instrumento executa o leitor isolado, política de produção e `printToPDF` reais, sem chat, modelo, picker OS ou envio externo. Os descendentes observados encerraram antes da remoção de cada perfil temporário.

Dez testes novos cobrem serializações CSS privadas, cobertura ilegível/ausente/malformada, capacidade individual/combinada, valor privado ecoado na URL e controle público. Nove reprovaram antes da mudança. A primeira suíte dirigida passou, mas a checagem do script isolado encontrou um escape de newline incorreto introduzido na implementação. Essa falha foi preservada e corrigida antes dos ensaios nativos atuais; a suíte completa final verifica o código corrigido.

A proteção cobre a leitura observada, não toda transformação CSS, conteúdo codificado arbitrariamente, bytes de imagens/fontes/vídeos, recursos posteriores ou mutações CSS após a inspeção. O MutationObserver de DOM não prova imutabilidade de CSSOM entre leitura e captura. Esses limites permanecem no escopo aberto de privacidade/exportação; não há promoção de tarefa ou critério original. Somente dois JS mudaram entre os 88 sujeitos compilados; Rust e os outros 86 permanecem iguais. Provas instaladas/modelos de épocas anteriores permanecem qualificadas pelos seus hashes.

Evidência: `docs/evidence/complete-agent-architecture/stylesheet-export-inspection`.
