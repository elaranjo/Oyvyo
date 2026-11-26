# Correções visuais pendentes

Lista de problemas visuais observados durante a validação da change `complete-agent-architecture`. Estes registros não alteram a ordem da fila OpenSpec nem contam como correções implementadas.

## WebContentsView cobre elementos da interface do navegador

- **Estado:** aberto; correção ainda não implementada.
- **Observado em:** 2026-11-09, Oyvyo Browser no macOS.
- **Problema:** o `WebContentsView` cobre parte da interface do navegador. Na captura, a área web aparece como um retângulo escuro sobre o chrome e também sobre o diálogo de permissão de notificações do Google Meet, impedindo a leitura e interação desses elementos.
- **Evidência:** [captura do problema](./webcontentsview-occludes-browser-chrome.png).
- **Critério de correção:** respeitar os bounds e a ordem de empilhamento da view em todas as mudanças de layout, overlay e diálogo nativo; confirmar visualmente que chrome, painéis e prompts do navegador permanecem visíveis e interativos, inclusive após redimensionar ou trocar de aba.
- **Relação com a fila:** registrar para tratar em tarefa própria de layout/lifecycle; não marcar 0.7 nem outro item agêntico como concluído por esta observação.
