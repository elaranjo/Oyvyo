## Why

Em uma consulta simples, o agente preencheu o campo e pediu ajuda sem submeter a busca; só depois de receber “se vira” ele executou a submissão e continuou. O problema é recuperação prematura e verificação insuficiente do passo pendente: comando enviado, mudança de página e cumprimento do objetivo acabam misturados, enquanto a verificação visual e o escalonamento multimodal não estão conectados de ponta a ponta.

## What Changes

- Unificar no runtime Rust o ciclo observar, planejar, executar, verificar, investigar, recuperar e escalar, preservando objetivo, histórico e identidade da tarefa.
- Separar resultado operacional, mudança observada, confirmação do efeito esperado e impacto sobre o trabalho. Verificar também ausência de mudança, navegação e alterações externas.
- Usar Laya para triagem textual/estruturada; entregar screenshots a modelos com capacidade efetiva de visão e raciocínio, locais ou LLMs externos multimodais. Evidência auxiliar de percepção não substitui a avaliação do frame pelo modelo de raciocínio.
- Vincular avaliações às observações e expectativas exatas; tratar baixa confiança, contradições e evidência incompleta como motivos para investigar ou escalar, nunca como sucesso ou pedido imediato de ajuda.
- Centralizar a elegibilidade de pedidos de ajuda. Esgotamento de planejamento local, conclusão inválida e repetição passam por recuperação e escalonamento antes da assistência, salvo dependência humana demonstrada.
- Preservar intervenção humana, retomada automática, memória de experiências verificadas e interpretação do objetivo: abrir resultados pode satisfazer uma busca; uma pesquisa que solicita resposta exige entregar a resposta sustentada nas fontes.
- Adicionar diagnóstico observável, testes integrados e avaliações com modelos reais. Casos de busca e autocomplete são exemplos de teste; nenhum site, widget ou padrão semântico vira condição da implementação.

## Capabilities

### New Capabilities

- `agent-effect-verification`: Expectativa por ação, avaliação independente de efeito e impacto, evidência multimodal e reconciliação de alterações da página.

### Modified Capabilities

- `agent-loop-runtime`: Autoridade única sobre progresso, recuperação, escalonamento, limites, assistência e retomada da mesma tarefa.
- `model-backends`: Contrato multimodal de verificação, seleção por capacidade do modelo e falhas explícitas encaminhadas à recuperação.

## Impact

- Runtime e protocolo Rust em `crates/oyvyo-agent-sidecar`, estado e memória em `crates/oyvyo-core`.
- Adaptador Electron `src/core/browser_task_runtime.ts`, cliente do sidecar, ligação em `src/main/chat.ts`, eventos e interface de chat.
- Laya/DecisionGate, visão local, clientes externos e verificadores em `src/ai`; substituir decisões concorrentes no caminho ativo por avaliações entregues ao runtime.
- Evolução aditiva do protocolo interno com capacidade negociada; sem migração destrutiva de memória ou alteração das permissões de ações.
- Esta change complementa `adaptive-agent-recovery-and-collaboration`, já implementada mas ainda não arquivada, e deve coexistir com a migração Rust em andamento. Seus artefatos permanecem como contexto; esta change detalha a integração e corrige as condições de assistência e progresso.
