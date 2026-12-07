## Why

O checkout de desenvolvimento contém o recibo do Marco B, mas ainda expõe a coleção de abas e concentra decisões do agente no runtime. Para contribuir com segurança, um desenvolvedor precisa conseguir reproduzir as mudanças validadas, localizar a regra que pretende alterar e descobrir no PR quando atravessou uma fronteira indevida.

## What Changes

- Reconciliar os lotes do candidato filtrado com a árvore de desenvolvimento e emitir um recibo da revisão integrada.
- Separar responsabilidades no runtime, no registro de abas e no executável Rust. Começar pelo ciclo de imports observado entre abas e ferramentas de página.
- Concluir a revisão do caminho renderer → preload → IPC → janela/perfil, cobrindo perda de autoridade durante operações assíncronas.
- Exercitar pelo chat o ciclo ação → observação → avaliação → recuperação ou conclusão usando os contratos existentes do sidecar.
- Oferecer uma verificação local de dependências, também obrigatória no CI, com mensagem que identifique a importação proibida.

## Capabilities

### New Capabilities

- `architecture-boundary-checks` — o colaborador consegue reproduzir localmente o controle de dependências aplicado no PR e identificar a origem de uma regressão.

### Modified Capabilities

Nenhuma. As garantias funcionais de isolamento e avaliação continuam definidas nas specs vigentes e nas changes responsáveis por elas.

## Impact

Envolve TypeScript no processo principal e no preload, ferramentas de página, comunicação com o sidecar Rust, testes, scripts npm e CI. Preservar o protocolo, canais IPC públicos, dados em disco e fluxo de contribuição via development. A mudança pode ser entregue em lotes locais independentes de um build oficial.
