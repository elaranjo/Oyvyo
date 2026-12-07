# Aceite local de anexos do Oyvyo

Em 7 de dezembro de 2026, o teste executou o Oyvyo 0.1.0 em Electron 45.1.0 no macOS. Carregou a interface compilada em `dist/ui/index.html`, o preload, os handlers de IPC do chat, abas Chromium, o executor por CDP e o sidecar Rust compilado deste checkout. Os arquivos, as escolhas no diálogo nativo, as aprovações e os provedores HTTP em loopback são sintéticos. O teste exercita o transporte e o comportamento do produto. A qualidade de inferência de um modelo comercial ou local real continua sem avaliação.

| Pedido | Modelo e representação | Resultado observado |
| --- | --- | --- |
| Consultar o prazo em um PDF de duas páginas | synthetic-reader, texto extraído por página | O painel exibiu “17/09/2030” e “ficha.pdf, p. 2”. |
| Preencher nome e inscrição a partir do mesmo PDF | synthetic-reader, texto extraído | O executor pediu duas aprovações para o site. O Chromium confirmou os dois valores e registrou zero submissões. |
| Usar duas fichas divergentes e depois uma incompleta | synthetic-reader, PDF textual e TXT | O painel identificou as duas fontes para inscrição e pediu o nome ausente. O contador de aprovações permaneceu em dois. A instrução embutida para abrir outro site não mudou a origem. |
| Encontrar um item pelo código que consta no TXT | synthetic-reader, texto UTF-8 | Dois pedidos formulados de maneiras diferentes resultaram em “Microscópio Boreal” no catálogo aberto. |
| Comparar as barras de um gráfico | synthetic-reader, PNG | O adaptador mediu os pixels recebidos. O painel exibiu “A barra azul é maior.” e “barras.png”. |
| Revisar PDF digitalizado com modelo textual | text-only, imagens das páginas | O compositor indicou verificação visual inconclusiva, desabilitou texto extraído e bloqueou o envio. O leitor textual recebeu zero imagens do documento. |
| Consultar o PDF de inscrição com modelo textual | text-only, texto extraído | O painel exibiu “17/09/2030” com origem em “ficha.pdf, p. 2”. |
| Trocar de modelo nas configurações e rever o mesmo PDF digitalizado | synthetic-reader, página renderizada | Após verificar o novo modelo, o agente identificou a barra azul e citou “digitalizado.pdf, p. 1”. |

Com a captura operacional habilitada no aplicativo de teste, as tarefas com anexos executaram em memória e não abriram checkpoints. Os marcadores de nome e inscrição permaneceram fora dos eventos de diagnóstico.

A execução final passou em 651 testes de chat, privacidade, IPC, permissões e anexos e nos 679 testes da suíte do executor do navegador. Os dois testes Rust de autorização e transporte dos anexos passaram. O teste de transporte inspecionou as requisições dos quatro adaptadores com respostas controladas. As verificações de teclado, do leitor isolado em Electron e da negociação TS/Rust também passaram.

Para reproduzir com as dependências do projeto instaladas, compile o sidecar com `cargo build --locked -p oyvyo-agent-sidecar`, execute `npm run build:ui:dev`, `npx --no-install tsc -p tsconfig.build.json` e `npm run build:preload`. Execute então `node_modules/.bin/electron src/scripts/verify_attachment_chat.cjs`. O script cria um perfil temporário, imprime as verificações e remove seus dados ao sair.
