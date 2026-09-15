## Why

O agente atualmente depende demais de screenshot, viewport, HTML semântico e seletores estáveis para decidir como interagir. Isso falha em aplicações compostas por `div`, em páginas com conteúdo fora da janela visível e em sites que regeneram `id`, `class` e `name`; o modelo acaba rolando para ler texto, confundindo controles ou reutilizando referências obsoletas.

Precisamos de uma camada independente que leia o conteúdo renderizado, reconstrua a estrutura funcional da página e forneça evidências para o modelo decidir a ação. A compreensão deve continuar funcionando quando a semântica HTML estiver ausente ou quando os identificadores mudarem a cada carregamento.

## What Changes

- Criar um serviço de entendimento de página que produza um snapshot estruturado do documento atual.
- Extrair texto completo, títulos, artigos, listas, tabelas, formulários e regiões funcionais sem depender de scroll.
- Detectar regiões como `header`, navegação, conteúdo principal, aside, seções e footer combinando HTML, accessibility tree, atributos, layout, texto e relações entre elementos.
- Inferir papéis de interfaces baseadas em `div` usando sinais graduados e confiança, preservando `unknown` quando a evidência for insuficiente.
- Incorporar elementos interativos, estados, relações, comportamento observável e referências efêmeras ligadas à observação atual.
- Integrar o snapshot ao contexto do modelo de planejamento e ao ciclo de reobservação após cada ação relevante.
- Invalidar referências quando a página ou o DOM mudar e exigir nova análise antes da execução.
- Remover a dependência de heurísticas específicas de site, URL, mecanismo de busca ou seletores persistentes.
- Permitir que screenshot seja evidência complementar, sem ser o mecanismo principal de leitura textual.
- Adicionar testes para HTML semântico, layouts baseados em `div`, conteúdo fora do viewport, estado dinâmico e identificadores instáveis.

## Capabilities

### New Capabilities

- `page-understanding`: Extração textual, estrutura funcional, regiões, estado e evidências da página renderizada.
- `ephemeral-element-grounding`: Referências temporárias de elementos, validação de observação e regrounding após mudanças.

### Modified Capabilities

- `agent-loop-runtime`: O loop passa a consumir o snapshot estruturado e a reobservar a página quando a referência ou o estado ficam obsoletos.
- `action-execution`: A execução valida referências efêmeras e não substitui silenciosamente a escolha feita pelo modelo.

## Impact

- Novos módulos em `src/ai/` para extração, normalização, inferência e tipos do snapshot.
- Alterações em `LocalModels`, `VisualPerceptionLayer`, `assistant_response`, `main/chat` e `ActionAgent`.
- Possível uso das APIs CDP DOM, Accessibility, Runtime e, quando disponível, informação de layout e hit testing.
- Nenhuma dependência de serviço externo adicional é necessária para a primeira implementação.
- O contrato de contexto enviado ao modelo será ampliado; comandos que usem IDs antigos passarão a falhar explicitamente e solicitarão nova observação.
