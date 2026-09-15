## 1. Contratos e modelo de snapshot

- [x] 1.1 Definir os tipos públicos de snapshot, regiões, blocos de conteúdo, evidências, confiança, estado e referências efêmeras; verificar com `npm run typecheck`.
- [x] 1.2 Definir `observationId`, geração, origem da coleta e regras de invalidação; verificar que uma referência nunca pode ser confundida com outra geração em testes unitários.
- [x] 1.3 Definir limites configuráveis de texto, profundidade, quantidade de elementos e tamanho de contexto; verificar tratamento de páginas vazias, enormes e com conteúdo ausente.

## 2. Extração determinística da página

- [x] 2.1 Implementar coletor de texto completo usando DOM renderizado e normalização de whitespace, mantendo ordem de leitura e indicação de conteúdo parcial; verificar com fixture de página longa e lista virtualizada.
- [x] 2.2 Implementar coletor de headings, parágrafos, listas, tabelas, artigos, formulários, imagens e widgets; verificar blocos, hierarquia e texto sem duplicação.
- [x] 2.3 Implementar coleta de landmarks HTML/ARIA e relações entre labels, controles, descrições e painéis; verificar header, nav, main, aside e footer semânticos.
- [x] 2.4 Integrar leitura da accessibility tree via CDP quando disponível; verificar fallback funcional quando a API não existir ou falhar.
- [x] 2.5 Coletar atributos, estilos e sinais de interação de elementos nativos e de `div` (`role`, tabindex, aria, onclick, cursor, classes, data attributes e descendentes); verificar que sinais são preservados sem virar classificação obrigatória.
- [x] 2.6 Coletar geometria, visibilidade, z-index efetivo, agrupamentos e relações espaciais; verificar cálculo em viewport, containers roláveis, Shadow DOM e iframes acessíveis.
- [x] 2.7 Capturar estado de foco, expandido, selecionado, marcado, disabled, valor e conteúdo associado; verificar mudanças sem alteração de URL.

## 3. Inferência estrutural e evidências

- [x] 3.1 Implementar classificador de regiões que combine landmarks, layout, agrupamento, densidade de links/controles e texto; verificar páginas semânticas e layouts compostos por div.
- [x] 3.2 Implementar inferência de papéis interativos para controles não semânticos, com lista de sinais, origem e confiança; verificar `div` botão, menu, item de menu, campo e link.
- [x] 3.3 Preservar `unknown` e confiança baixa quando evidências forem conflitantes; verificar que o serviço não inventa papel ou intenção.
- [x] 3.4 Criar serialização/compactação do snapshot para o contexto do modelo, separando texto, regiões, elementos, estado, evidências e referências; verificar orçamento e preservação das informações prioritárias.

## 4. Serviço e ciclo de observação

- [x] 4.1 Criar `PageUnderstandingService` com coleta determinística, integração opcional de visão e retorno de snapshot versionado; verificar execução isolada sem chamar o modelo de planejamento.
- [x] 4.2 Integrar o serviço ao contexto inicial de `main/chat` e substituir o limite de 500 caracteres por texto em chunks/limites configuráveis; verificar que resumo recebe conteúdo fora do viewport.
- [x] 4.3 Integrar o snapshot às continuações do `assistant_response`; verificar que o próximo passo recebe regiões, conteúdo, estados e elementos atuais.
- [x] 4.4 Reobservar após navegação, scroll relevante, mutação estrutural e ações que alterem componente; verificar SPA sem troca de URL.
- [x] 4.5 Reutilizar snapshot somente quando geração, geometria e estado permanecerem compatíveis; verificar que qualquer mudança relevante gera nova geração de referências.

## 5. Grounding e execução segura

- [x] 5.1 Alterar Set-of-Marks para emitir referências vinculadas ao `observationId` e fingerprint observacional, mantendo compatibilidade de apresentação com `visualId`; verificar IDs distintos entre gerações.
- [x] 5.2 Implementar validação de referência antes de clique, hover, seleção e texto, incluindo existência, visibilidade, posição, disabled e papel compatível; verificar falha explícita para alvo inválido.
- [x] 5.3 Remover fallbacks de primeiro elemento, seletor antigo, heurística de site e coordenada recalculada sem observação; verificar que o executor nunca troca silenciosamente o alvo.
- [x] 5.4 Integrar erros de alvo obsoleto/incompatível ao retry do agent loop, incluindo snapshot novo no prompt; verificar recuperação com página que regenera ids/classes/names.
- [x] 5.5 Invalidar todas as referências após navegação e referências afetadas após mutação ou mudança de layout; verificar que referências antigas não executam ações.
- [x] 5.6 Garantir que autorização ocorra antes da execução e que falhas/inconclusividades não avancem o plano; verificar resultados estruturados e evidências.

## 6. Conteúdo dinâmico e compatibilidade

- [x] 6.1 Detectar virtualização, lazy loading e containers roláveis e expor parcialidade no snapshot; verificar decisão de explorar somente quando o conteúdo não estiver disponível.
- [x] 6.2 Tratar Shadow DOM e iframes same-origin; verificar referências e regiões internas com offsets corretos.
- [x] 6.3 Registrar iframes cross-origin inacessíveis sem inventar conteúdo interno; verificar erro/estado observável no snapshot.
- [x] 6.4 Adicionar adaptação temporária do formato legado para providers existentes; verificar compatibilidade com Ollama, Anthropic, Gemini e modelos embutidos.
- [x] 6.5 Aplicar redaction e limites a logs, evitando persistência do snapshot bruto por padrão; verificar que diagnóstico não expõe valores sensíveis desnecessários.

## 7. Testes e validação integrada

- [x] 7.1 Criar fixtures de página semântica, página baseada em div, menu dinâmico, formulário customizado, conteúdo longo e seletores regenerados; verificar que todas são carregáveis pelo browser harness.
- [x] 7.2 Adicionar testes unitários dos coletores, normalizadores, inferências, confiança e serialização; verificar casos vazios, duplicados, ambíguos e limites.
- [x] 7.3 Adicionar testes de grounding para referência válida, obsoleta, desaparecida, desabilitada e incompatível; verificar ausência de ação substituta.
- [x] 7.4 Adicionar teste de resumo sem scroll quando o texto completo estiver no DOM; verificar que o viewport permanece inalterado.
- [x] 7.5 Adicionar teste de mudança de estado SPA sem URL; verificar novo snapshot, nova geração e avanço somente com evidência.
- [x] 7.6 Adicionar teste de seletor regenerado após reload; verificar reidentificação por observação e não por id/class/name antigo.
- [x] 7.7 Executar `npm run typecheck`, `npm test`, `npm run build` e `openspec validate --changes add-page-understanding-service --strict`; registrar resultados.

## 8. Rollout e calibração

- [x] 8.1 Introduzir flag operacional para ativar o snapshot rico e registrar métricas de tamanho, custo, confiança e reobservações; verificar logs sem conteúdo sensível.
- [x] 8.2 Calibrar limites de chunks e contexto por modelo controlador disponível; verificar taxa de truncamento e qualidade em fixtures representativas.
- [x] 8.3 Comparar decisões com e sem screenshot, mantendo screenshot como evidência complementar; verificar que leitura textual não dispara scroll desnecessário.
- [x] 8.4 Executar o fluxo completo em páginas semânticas, div-heavy, SPA e com seletores instáveis; verificar interação, resumo, recuperação e encerramento.
- [x] 8.5 Documentar ativação, diagnóstico, rollback e limitações conhecidas; verificar links e exemplos no troubleshooting do projeto.
