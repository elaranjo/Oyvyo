## Context

O fluxo atual concentra extração textual, percepção visual e contexto de planejamento em `LocalModels`, enquanto `VisualPerceptionLayer` mantém apenas marcas do viewport. O agente já executa ações por CDP, mas referências visuais e atributos de página não formam um contrato único. A proposta e as especificações desta mudança definem os comportamentos esperados; este documento define a arquitetura para implementá-los.

As páginas-alvo podem usar HTML semântico, ARIA, componentes compostos por `div`, Shadow DOM, iframes, conteúdo virtualizado e seletores regenerados. Portanto, nenhum `id`, `class`, `name`, URL, texto de botão ou convenção de um site pode ser a identidade exclusiva de um elemento.

## Goals / Non-Goals

**Goals:**

- Produzir uma visão textual e estrutural completa da página sem depender do viewport.
- Unificar DOM, accessibility tree, atributos, layout, estilo, texto, estado e percepção visual como evidências.
- Representar regiões funcionais e elementos interativos com confiança, relações e estado.
- Entregar referências efêmeras que possam ser validadas antes da ação e invalidadas após mudanças.
- Integrar o snapshot ao contexto inicial e às continuações do agent loop.
- Permitir reanálise incremental após navegação, scroll relevante, mutação ou abertura de componente.

**Non-Goals:**

- Bypassar CAPTCHA, fingerprinting, autenticação ou mecanismos anti-automação.
- Prometer identificação perfeita de papéis em interfaces visualmente ambíguas.
- Criar seletores persistentes ou um scraper específico para sites conhecidos.
- Substituir o modelo de planejamento por regras determinísticas de intenção.
- Fazer o modelo visual consumir o documento inteiro como imagem.

## Decisions

### 1. Serviço separado para entendimento

Criar um `PageUnderstandingService` como orquestrador de coleta e normalização. Ele receberá um `BrowserManager` e uma instância compartilhada de percepção visual, e retornará `PageUnderstandingSnapshot` versionado.

O serviço não executará ações. Essa separação impede que a camada de análise “corrija” a decisão do modelo e mantém `ActionAgent` responsável somente por validar e executar comandos.

Alternativa descartada: ampliar indefinidamente `LocalModels.analyzePageContent`. Isso manteria extração, inferência e chamada de modelo acopladas e dificultaria atualizar o contexto sem screenshot ou sem chamar o modelo visual.

### 2. Pipeline de evidências em camadas

Cada snapshot será construído por coletores independentes:

1. texto renderizado e ordem de leitura;
2. elementos semânticos e landmarks HTML/ARIA;
3. accessibility tree via CDP quando disponível;
4. atributos (`id`, `class`, `name`, `data-*`, `aria-*`, `tabindex`), estilos e sinais de interação;
5. geometria, agrupamento, posição e relação espacial;
6. estado dinâmico, foco e conteúdo associado;
7. screenshot/Set-of-Marks como evidência visual complementar.

Cada inferência guardará `signals`, `confidence` e `source`. Atributos sugestivos como `class="menu-item"` serão evidência fraca; não serão convertidos diretamente em uma verdade.

### 3. Extração de conteúdo separada da percepção visual

O coletor textual deverá ler o documento renderizado inteiro usando `innerText`/text nodes normalizados, headings e regiões, com limites por bloco e orçamento total configuráveis. O resultado completo será mantido no snapshot e compactado somente na montagem do prompt.

Para conteúdo virtualizado, o coletor registrará que a leitura é parcial, identificará contêineres de rolagem e sugerirá exploração. Scroll será estratégia de descoberta, não requisito geral para resumir texto já presente no DOM.

### 4. Inferência de regiões e papéis sem hardcode de site

O classificador estrutural combinará landmarks explícitos, hierarquia DOM, acessibilidade, layout, densidade de links/controles, posição, texto e convenções de atributos. A saída poderá ser `unknown` e terá confiança. O modelo de planejamento receberá as evidências e decidirá a intenção.

Para componentes `div`, a evidência poderá incluir `cursor: pointer`, `onclick`, listeners observáveis, `tabindex`, classes, texto, elementos descendentes e mudanças de estado após interação. Nenhum desses sinais isoladamente será suficiente para forçar uma ação.

### 5. Referências por geração de observação

Cada snapshot terá `observationId` e cada elemento interativo terá `elementRef` com `observationId`, `visualId`, fingerprint observacional e geometria. A referência não persistirá entre navegações ou remarcações. O `ActionAgent` validará a geração e o estado antes de mover/clicar/digitar.

Quando a validação falhar, o comando retornará um erro estruturado e o loop solicitará snapshot novo. Não haverá fallback para “primeiro input”, seletor antigo, ID parecido ou coordenada recalculada sem nova observação.

### 6. Atualização incremental

Após comandos potencialmente mutáveis, o runtime aguardará estabilidade limitada e chamará o serviço novamente. A atualização poderá reutilizar texto/estrutura quando a geração do DOM não mudou, mas deverá gerar nova geração de referência sempre que geometria, visibilidade, estado ou árvore de elementos tiverem mudado.

### 7. Contexto do modelo

O contexto enviado ao controlador terá seções distintas: objetivo do usuário, conteúdo textual, regiões, elementos interativos, estados, evidências/confiança, referências atuais e resultado da última ação. Screenshot será anexado apenas quando houver suporte e valor para a decisão visual.

O prompt deverá dizer ao modelo para analisar as evidências e escolher a ação; não deverá conter regras específicas de Google, busca ou seletores persistentes.

### 8. Compatibilidade e rollout

O serviço será introduzido atrás de uma interface compatível com o contexto atual. Durante a migração, `LocalModels` poderá adaptar o snapshot ao formato legado, mas a nova execução deverá consumir o snapshot rico. Logs registrarão `observationId`, fontes e confiança sem incluir conteúdo sensível além do necessário para diagnóstico.

## Risks / Trade-offs

- **[DOM muito grande]** → limitar profundidade e tamanho por bloco, preservar o texto completo em chunks e compactar somente no prompt.
- **[Páginas virtualizadas]** → marcar parcialidade, detectar contêineres roláveis e solicitar exploração quando necessário.
- **[Inferência errada em divs]** → expor sinais e confiança, permitir `unknown` e exigir confirmação por estado/observação.
- **[Mutações frequentes]** → usar debounce/estabilidade curta e invalidar referências por geração.
- **[Accessibility tree indisponível]** → continuar com DOM, layout, estilo e screenshot, reduzindo confiança.
- **[Cross-origin iframe]** → registrar frame inacessível e não inventar conteúdo ou alvos internos.
- **[Custo de reanálise]** → separar extração determinística de inferência por modelo e reutilizar snapshot quando seguro.
- **[Dados sensíveis no texto]** → aplicar limites, redaction configurável em logs e não persistir snapshot bruto por padrão.

## Migration Plan

1. Implementar tipos e coletores atrás de testes unitários e fixtures de páginas semânticas e baseadas em `div`.
2. Integrar o serviço ao contexto do chat e ao ciclo de continuação sem alterar inicialmente o executor.
3. Migrar `VisualPerceptionLayer` para registrar referências na geração do snapshot.
4. Ativar validação estrita no `ActionAgent` e remover fallbacks silenciosos.
5. Rodar harness com navegação, SPA, menu dinâmico, conteúdo longo e seletores regenerados.
6. Manter flag de compatibilidade apenas para rollback operacional; rollback consiste em desativar o consumo do snapshot rico, sem restaurar execução por seletores arbitrários.

## Open Questions

- Qual limite padrão de caracteres por chunk deve ser calibrado para cada modelo controlador disponível.
- Quais provedores suportam melhor a Accessibility tree diretamente e quais precisarão do formato textual normalizado.
