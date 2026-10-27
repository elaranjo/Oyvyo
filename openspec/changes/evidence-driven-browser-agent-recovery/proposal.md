## Why

O agente ainda confunde tentativa com progresso: pode preencher um campo sem executar a ação que produz a entrega, interpretar qualquer mudança de página como sucesso, repetir uma estratégia que não funciona ou pedir ajuda antes de investigar. A change integra verificação, recuperação, escalonamento e retomada em um único fluxo para que o agente use evidências para continuar a tarefa sem depender de regras específicas de sites ou widgets.

## What Changes

- Tornar o runtime a autoridade única para acompanhar o objetivo original, cada ação, seu efeito esperado, resultado operacional, observação posterior e decisão de progresso.
- Exigir avaliação da página após mudanças relevantes e classificar se o efeito esperado ocorreu, se a mudança é irrelevante, se há erro ou se a evidência continua inconclusiva; mudança de URL, DOM, foco ou tela, por si só, nunca prova sucesso.
- Fazer o agente diagnosticar tentativas sem progresso, incorporar o erro e a evidência ao raciocínio seguinte e propor uma observação ou estratégia fundamentada antes de repetir uma ação equivalente.
- Usar Laya para triagem, modelos locais para raciocínio inicial e, quando não houver próximo passo fundamentado, escalar para um modelo maior configurado. Imagens só podem ser julgadas por modelo com capacidade efetiva de visão e raciocínio; ShowUI pode apoiar grounding, mas não substitui essa avaliação.
- Monitorar intervenções humanas, interromper ações concorrentes, reconciliar o estado atual e retomar automaticamente a mesma tarefa quando a intervenção terminar.
- Centralizar pedidos de ajuda como último recurso elegível: incerteza, tentativas parciais ou limites suaves não bastam se ainda existir uma investigação, ação segura ou escalonamento disponível.
- Manter o código e os contratos agnósticos a sites e widgets. Padrões web podem ajudar na interpretação; exemplos como autocomplete e busca servem apenas como cenários de aceitação.
- Integrar requisitos de recuperação/verificação e conclusão proativa em um contrato único, auditando as changes abertas relacionadas para reutilizar trabalho concluído e evitar dois proprietários do mesmo fluxo.

## Capabilities

### New Capabilities

- `agent-effect-verification`: expectativas por ação, avaliação de efeito e impacto, evidência e reconciliação de mudanças observadas.

### Modified Capabilities

- `agent-loop-runtime`: progresso do objetivo, diagnóstico, recuperação, escalonamento, intervenção humana, retomada e elegibilidade de ajuda sob autoridade única do runtime.
- `model-backends`: capacidade visual efetiva e roteamento de evidência para modelos de raciocínio locais ou externos, com falhas explícitas.

## Impact

- Sidecar/runtime Rust e contratos compartilhados de tarefa, observação, resultado, verificação e recuperação.
- Integração Electron entre execução de ações, captura de página, modelos locais/externos, Laya, intervenção do usuário e interface.
- Memória e telemetria de recuperação, limitadas a dados sanitizados e resultados verificados.
- Testes de transição, fixtures de navegador e avaliações locais/externas que distinguem execução de ferramenta, efeito esperado e objetivo concluído.
- Changes OpenSpec ativas `unify-agent-verification-and-recovery` e `agent-proactive-task-completion`; durante a aplicação, mapear trabalho existente para este contrato integrado e remover sobreposição de propriedade antes de implementar comportamento duplicado.
