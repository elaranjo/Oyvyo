## Why

O agente pode não perceber que uma ação falhou, repetir uma estratégia sem avanço e desistir sem pedir ajuda. Ele também pode perder a oportunidade de aprender quando o usuário intervém. O objetivo é transformar resultados, falhas e intervenções em evidências que orientam a próxima decisão, em qualquer interface web.

## What Changes

- O agente estabelece o resultado esperado de cada etapa e compara essa expectativa com novas observações após as ações.
- A recuperação diagnostica falta de progresso, reconsidera a estratégia e escala para um modelo externo maior quando o modelo local não consegue avançar.
- A memória registra experiências verificadas — inclusive tentativas frustradas e intervenções humanas — e as recupera pela semelhança entre situação, objetivo e resultado.
- O agente detecta intervenções do usuário na aba da tarefa, cede a execução, incorpora a demonstração e retoma automaticamente a tarefa quando confirmar que a etapa foi resolvida.
- Quando modelos disponíveis não resolvem a dificuldade, o agente pede ajuda objetiva antes de encerrar a tarefa.
- A lógica do runtime permanece agnóstica a sites, widgets, padrões semânticos e sequências específicas. Sinais ARIA e outros padrões reconhecidos ajudam a interpretar a página, mas não são pré-requisitos para entendê-la.

## Capabilities

### New Capabilities

- `agent-adaptive-recovery`: Avaliação de progresso, diagnóstico, estratégias alternativas, escalonamento de modelo e memória de experiências verificadas.
- `agent-user-collaboration`: Detecção de intervenção humana, cessão de controle, pedido de ajuda, aprendizado por demonstração e retomada da tarefa.

### Modified Capabilities

Nenhuma. Os novos contratos são agrupados nas capacidades acima.

## Impact

- Loop de agente no sidecar Rust, contrato de observação/resultado do adaptador Electron e seleção de modelos.
- Memória de sessão e recuperação de experiências entre tarefas.
- Fluxo de chat e estados de execução visíveis ao usuário.
- Eventos de progresso e logs de sessão para acompanhar o estado e os resultados da recuperação.
