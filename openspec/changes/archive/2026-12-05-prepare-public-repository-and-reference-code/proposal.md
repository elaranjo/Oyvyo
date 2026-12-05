## Why

Quem clona o Oyvyo já consegue compilar o navegador, mas encontra instruções incompatíveis com o pacote, perfis de execução no Git e verificações com resultados diferentes entre o commit e a árvore local. Depois de resolver esses obstáculos, o fluxo que verifica o efeito de uma ação é o melhor ponto para ensinar a arquitetura do projeto por meio de código executável.

## What Changes

- **Marco A · Antes de abrir o GitHub.** Preparar um candidato local com histórico revisado, evidências selecionadas, instruções de contribuição e segurança, sandbox das superfícies remotas protegida e verificações reproduzíveis sobre o mesmo commit.
- **Marco B · Código de referência.** Isolar a avaliação de efeitos e o ciclo de vida das capturas, encapsular o registro de abas, extrair uma responsabilidade delimitada do sidecar e substituir verificações frágeis por testes de comportamento. Aplicar lint aos scripts que decidem a aceitação do pacote e da release.
- Entregar o marco A de forma independente. A mudança termina em código, documentação e evidências locais ou de CI identificado. A decisão de tornar o repositório público cabe ao mantenedor.

## Capabilities

### New Capabilities

- `public-repository-readiness` — critérios observáveis para selecionar o conteúdo público, orientar um colaborador e qualificar um commit de abertura.

### Modified Capabilities

Nenhuma. O isolamento remoto já é obrigatório em `browser-security-hardening`. As refatorações do marco B preservam os contratos existentes de `agent-effect-verification`, `tab-management` e `rust-agent-sidecar-runtime`.

## Impact

Afeta a seleção de arquivos e referências Git, documentação pública, CI, configuração de conteúdo Electron, testes Vitest, runtime TypeScript e sidecar Rust. Reaproveita as mudanças de estabilização e isolamento em andamento. Aceite do código-fonte e distribuição de binários assinados têm processos próprios. A implementação preserva wire protocol, dados persistidos, preferências de usuário e comportamento público do agente.
