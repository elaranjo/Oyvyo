# Parâmetros repetidos e nomes privados de query — 2.6 parcial

`redactAgentUrl` iterava os nomes da query, mas usava get(name), que devolvia sempre o primeiro valor. Uma URL com q=public seguido de q=valor-privado podia manter o segundo valor e ser qualificada como URL pública copiável. Um valor privado conhecido usado como nome de parâmetro também não era sanitizado. Quando o primeiro valor era privado, set(name,...) eliminava outras ocorrências, em vez de inspecioná-las individualmente.

A sanitização passa a percorrer pares nome/valor. Cada ocorrência é sanitizada e acrescentada a uma query separada, preservando ordem, multiplicidade e valores públicos. Nomes que contêm valores privados conhecidos também são redigidos. A query só é substituída quando há mudança de privacidade; uma URL pública permanece byte a byte igual. A classificação existente de parâmetros credenciais é preservada. Não há navegação nem cópia silenciosa de uma URL modificada: o gate de URL do agente recusa a fonte cuja URL precisou de redação.

## Evidência

O novo grupo de oito testes cobre segredo em segunda/terceira ocorrência, segredo antes de valores públicos, várias ocorrências privadas, nomes privados, credenciais duplicadas e URL pública exata. Sete reprovavam no código anterior. A primeira fixture parametrizada passava cada item da linha como argumento separado; foi corrigida antes da medição negativa comportamental. Esse log inicial fica preservado e não é prova do defeito.

`verify_duplicate_query_privacy.cjs` lê uma página real por Chromium/BrowserManager/TASK_OBSERVATION, com campo sensível type=text e URL do próprio servidor loopback. Nenhum dado de usuário participa. O harness aplica o sanitizador e os gates reais de fonte; os destinos de modelo e clipboard são simulados em memória, sem provider real ou alteração do clipboard OS. Só booleanos e hashes são registrados, sem URL/segredo/payload brutos.

A reprodução anterior carrega explicitamente o compilado preservado do sanitizador. Os demais componentes não são retrocedidos; é uma comparação isolada desse produtor, identificada em effectivePrivacyCompiledPath. Nos dois negativos, a URL continuava privada, o payload sanitizado continha o valor e o destino simulado de clipboard recebia a URL privada. O controle público permanecia copiável e inalterado. Nas três execuções finais, ambos os negativos devem perder essa elegibilidade e nenhum valor privado deve chegar aos destinos; o controle público continua funcionando. O gate de exportação integral da página conserva a recusa pelo campo privado em todos os casos.

## Escopo restante

Isso corrige enumeração de ocorrências/nomes; não comprova detecção de qualquer transformação arbitrária, codificação em múltiplas camadas, exfiltração por handlers/network, todas as fontes de dados ou toda a matriz de navegação/formulário/arquivo/share. As guardas de destino/finalidade e os demais critérios integrais de2.6 continuam obrigatórios. A regressão de chat usa provider/reviews/consentimento controlados e flags de agendamento da fixture oculta; não atesta raciocínio real ou UI padrão.

Sem promoção de tarefa/origem:30/55,25 abertas;18 implementadas/32 parciais/13 sem prova;aceite `not-attested`. Somente Qwen0.5B; nenhum peso alternativo, conta, cloud, publicação ou mudança no fechamento físico padrão.
