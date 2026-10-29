## Context

Ver `proposal.md`. O caminho ativo é `main/chat.ts` → `browser_task_runtime.ts` → sidecar Rust, com execução Electron/CDP. O legado é alcançado principalmente por testes antigos e por um exemplo WebSocket. `better-sqlite3` continua necessário ao histórico do navegador; CDP e RobotJS também têm consumidores legítimos e não são removidos por associação com a migração do agente.

## Goals / Non-Goals

**Goals:** reduzir o grafo de produção, explicitar contratos e preservar os resultados de execução/verificação do caminho ativo.

**Non-Goals:** trocar modelos, reescrever a política de recuperação, implementar instalação condicional do Laya ou ampliar as proteções adicionais apontadas na auditoria.

## Decisions

1. Inventariar imports/exports, scripts, testes e documentação antes de remover. Clientes consumidos somente pelo loop aposentado ou por testes exclusivos desse cliente são removíveis; persistência de histórico e outras capacidades do navegador permanecem. Não manter wrappers vazios que perpetuem a API antiga.
2. Extrair contratos para módulo sem estado, executor/verificação operacional para módulo dedicado e somente helpers de parsing com consumidores necessários. Remover `runAssistantInteraction`, seu prompt, checklist e demais helpers usados exclusivamente por ele. Migrar testes úteis de execução/parsing; aposentar testes cujo único objeto seja a orquestração removida, sem excluir regressões do runtime ativo.
3. Remover a ponte WebSocket inteira quando não houver consumidor de produto além do bootstrap opcional e do exemplo antigo. IPC permanece como entrada do chat. Remover também `attachWebSocket` do executor e adaptações de tipos/logs que só servem à ponte.
4. Renomear o roteador para `HeuristicIntentRouter`. Retirar estruturas sem consumidores que alegam memória semântica; manter memória de trabalho e experiências verificadas Rust. Não introduzir banco vetorial.
5. Preservar teste sintético de ranking/gating e retirar limites temporais com mocks como critério de desempenho real. O benchmark deve afirmar a correção dos resultados, não latência de inferência que não executa.
6. Documentar os consumidores retidos e resultados de validação na própria change. Atualizar instruções ativas que ainda apontam para módulos removidos; preservar registros históricos como históricos.

## Risks / Trade-offs

- Extração pode alterar comportamento → mover helpers conservando sua lógica, migrar testes comportamentais e executar a suíte completa.
- Remoção de dependência usada por outra capacidade → confirmar imports de produção e scripts; manter `better-sqlite3` enquanto usado pelo histórico.
- Consumidor externo de WebSocket não visível no repositório → remoção explicitamente breaking e registrada, autorizada sob a condição de ausência de necessidade comprovada no inventário.
- Smoke pode depender de runtime gráfico/modelos locais → executar o harness e relatar a evidência observada; não considerar testes com mocks como substituto.

## Migration Plan

Gerar inventário, extrair módulos ativos, remover legado e ponte, atualizar nomes/dependências/docs e executar verificações. Reverter a change como unidade em caso de regressão; não reintroduzir caminho de execução direta como fallback.
