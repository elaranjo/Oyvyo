## 1. Inventário

- [x] 1.1 Inventariar consumidores de módulos, exports, dependências e ponte WebSocket; registrar remoções e consumidores retidos em `implementation-report.md`, verificando imports, scripts, exemplos e testes.

## 2. Consolidação TypeScript

- [x] 2.1 Extrair contratos e executor ainda usados de `assistant_response.ts`, migrar consumidores e testes comportamentais e remover a orquestração/checklist antiga; verificar testes do executor, watcher e runtime ativo, sem reexportar o loop aposentado.
- [x] 2.2 Remover `AgenticCore`, `LlmGateway`, clientes e memória Node sem consumidores necessários; verificar ausência de imports residuais e preservar memória/experiências e histórico ativos.
- [x] 2.3 Remover a ponte WebSocket e suas entradas diretas, se o inventário confirmar ausência de consumidor necessário, atualizando bootstrap, exemplos e testes; verificar que configurações antigas não abrem a ponte e que o chat IPC continua ligado ao runtime.

## 3. Nomes, dependências e evidências

- [x] 3.1 Renomear o roteador heurístico e retirar estruturas/promessas de memória semântica não utilizadas; verificar testes Rust e ausência de nomes enganosos em código ativo.
- [x] 3.2 Remover dependências substituídas do manifesto e lockfile, preservando dependências com consumidores necessários; verificar resolução com npm, typecheck e build.
- [x] 3.3 Reclassificar o benchmark com mocks como sintético e preservar suas asserções de comportamento; verificar execução sem alegação de latência de modelo real.
- [x] 3.4 Atualizar documentação ativa e tarefas relacionadas com o estado final e referências aos módulos usados; verificar referências residuais e registrar compatibilidade/removidos no relatório.

## 4. Verificação integrada

- [x] 4.1 Executar testes TypeScript completos, testes Rust, typecheck e lint; registrar resultados e resolver regressões da consolidação.
- [x] 4.2 Executar build e smoke do navegador com runtime real, registrando resultado e limitações concretas sem substituir por mocks.
- [x] 4.3 Validar estritamente a change, revisar diff e completar o relatório de implementação com evidência por tarefa; verificar ausência de mudanças fora do escopo aprovado.
