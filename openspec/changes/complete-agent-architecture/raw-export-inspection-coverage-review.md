# Cobertura de leitura para exportação bruta

Correção parcial de 2.6/8.2/9.2. Mantidos 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova e `not-attested`. O contrato tipado de expectativa permanece aguardando decisão.

## Contraexemplo real

A ausência de redação em uma projeção da página era usada para liberar PDF e página salva, mesmo quando o leitor não representava parte do conteúdo que a captura nativa incluiria. No Chromium real, uma página pública com um segredo sintético em iframe de outra origem, iframe da mesma origem ou Shadow DOM gerou este resultado:

- `TASK_OBSERVATION` no mundo isolado não retornou o valor no contexto.
- Os contadores registraram frame inacessível, raiz adicional ou texto shadow não representado.
- A política antiga liberou PDF e página salva.
- `printToPDF` e `pdftotext` reais comprovaram o valor sintético nos três PDFs.

Os PDFs de contraexemplo contêm apenas dados públicos sintéticos produzidos pelo instrumento, sem dados de usuários. Uma execução inicial confirmou o caso com limpeza após saída do tool, mas sem amostrar descendentes; está identificada em `initial-counterexample`. A série supervisionada completa posterior tem um processo com política antiga injetada e três processos atuais, com parent acompanhando descendentes antes de remover perfis.

## Correção

A sanitização registra um booleano privado em WeakMap sobre a elegibilidade da leitura original para exportação bruta. O leitor atual precisa declarar contagem de texto compatível com o texto efetivamente lido, zero frames inacessíveis, zero shadow roots, ausência de virtualização possível e exatamente a raiz do documento principal. Metadados ausentes, malformados ou cobertura parcial não qualificam a fonte. A ausência de redação continua obrigatória; um veredicto anterior de fonte privada ou não inspecionada não pode ser promovido alterando metadados públicos ou acrescentando contadores depois.

O vínculo é capturado **antes** da seleção de trechos/campos do planner e sobrevive à retirada dos contadores transitórios. Portanto, `selection_limit`/`fields_limit` do contexto reduzido não são confundidos com perda de inspeção da fonte que o host já examinou. O WeakMap guarda só o booleano, não novos valores privados, texto ou HTML.

PDF/página salva consultam esse veredicto junto das guardas existentes. URL copy/share continuam com sua política de URL/origem sanitizada: não exportam o corpo e não recebem uma proibição derivada só de conteúdo não representado. Não há nova autoridade concedida a página/modelo, alteração de consentimento ou bypass do dispatcher. O comando manual de exportação e o diálogo OS não foram modificados.

## Verificação

Onze falhas de contrato foram reproduzidas antes da correção. São 21 testes novos: doze de política e nove no runtime, incluindo descoberta negada e nenhum despacho para PDF/página salva com cobertura insuficiente, além de clipboard URL ainda elegível. Os fixtures positivos agora declaram os contadores de inspeção que pretendem simular; não são marcados como leitura de browser real. O conjunto dirigido passou 483 casos.

O produtor `verify_raw_export_coverage.cjs` usa Chromium real, o script de observação do produto em mundo isolado, sanitização/seleção atuais e PDF/extração de texto reais. A política antiga é injetada isoladamente para reproduzir os três artefatos com conteúdo não observado. Nas três rodadas atuais, os nove casos de cobertura insuficiente não liberaram captura bruta; as três páginas simples continuaram produzindo PDF. URL copy/share qualificaram as doze URLs públicas. O instrumento não executa chat, modelo, picker OS ou envio a destinatários.

Somente `dist/security/agent_context_privacy.js` mudou entre os 88 sujeitos acompanhados. Rust, runtime de tarefas e demais 87 sujeitos compilados permaneceram iguais. Fontes/JS antigos e diff do incremento estão em `docs/evidence/complete-agent-architecture/raw-export-inspection-coverage/`; evidências anteriores mantêm seus bytes e escopo histórico.

## Limites e trabalho restante

A mudança impede os falsos positivos de cobertura demonstrados. Ela não certifica a ausência de todo dado privado em HTML oculto, scripts/metadados/recursos serializados, CSS de impressão, roots fechadas não detectadas ou alterações depois do snapshot. Essas superfícies e os demais critérios de 2.6 continuam abertos; não se rebatiza projeção de texto como inspeção universal de arquivo bruto.

A política retira a disponibilidade da ferramenta agêntica quando o leitor atual não sustenta a decisão de exportar; não implementa um leitor completo de frames/Shadow DOM nem presume que todo frame seja privado. Modelos/planejamento/entrega reais, capacidades visuais, plataformas e distribuição continuam com seus gates. Nenhuma tarefa inteira foi concluída por estes casos.
