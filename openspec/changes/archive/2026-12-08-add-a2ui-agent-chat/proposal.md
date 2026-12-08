## Why

Quando o Oyvyo precisa de uma escolha ou de consentimento, o usuário pode perder a pergunta no histórico ou receber uma mensagem de recusa mesmo sem ter visto o pedido. O chat precisa mostrar o que já foi descoberto, de quem é o próximo passo e como continuar a mesma tarefa.

## What Changes

- Integrar superfícies A2UI 1.0 às respostas do agente para comparar resultados com fontes, selecionar alternativas e revisar dados antes de uma ação. Manter a conversa por texto em todos esses momentos.
- Registrar descobertas, perguntas, respostas, revisões e decisões em ordem. Atualizar o progresso transitório junto à tarefa e explicar o que mudou em termos do objetivo.
- Transformar uma dependência humana identificada durante a execução em uma pergunta específica ou em um pedido de autorização. Aceitar orientações durante o trabalho, preservar os critérios já fornecidos e indicar como a intervenção afetou a tarefa.
- Distinguir recusa explícita, expiração, indisponibilidade da interface, invalidação do pedido e cancelamento da tarefa. Permitir a retomada de pendências recuperáveis com nova observação e, se necessário, novo pedido de consentimento.
- Verificar pelo chat do navegador o percurso de comparação de três cursos, escolha de turma, revisão, expiração e retomada até o resultado observado da inscrição.

## Capabilities

### New Capabilities

- `agent-interactive-chat` — superfícies A2UI 1.0, comunicação contextual, histórico e interação por controles ou texto.

### Modified Capabilities

- `agent-loop-runtime` — continuidade da mesma tarefa ao pedir um dado, receber orientação ou aguardar uma decisão recuperável.
- `agent-permissions` — resultado discriminado do pedido até o chat, com revalidação da ação e tratamento distinto de silêncio e recusa.

## Impact

Afeta o runtime do agente e sua fronteira com o sidecar Rust, o gerenciador de permissões, o histórico por conversa, o IPC Electron e o painel React. Introduz o protocolo A2UI 1.0 e um catálogo local do Oyvyo. A mudança complementa `complete-agent-architecture` e reutiliza os mecanismos de assistência, recuperação, entrega e autorização dessa arquitetura.
