# Comparação de duas fontes reabertas no mesmo chat

Em 27/11/2026, no Oyvyo para macOS arm64, usamos o provedor OpenAI com `gpt-5-mini`. Na aba `tab-1795785917706-mzntsyy8o`, abrimos dois documentos do W3C em sequência. Para cada um, pedimos somente o título. Depois navegamos para `https://example.org/` na mesma aba.

> Reabra as duas fontes que lemos neste chat e compare em português as conclusões delas sobre a escolha de endereços na Web. Explique em que elas concordam e o que cada uma acrescenta. Identifique as duas fontes.

A partir desse envio, um observador independente registrou as navegações do quadro principal. O agente reabriu as duas URLs, nesta ordem, por meio do executor do Oyvyo.

1. [Hypertext Style — Cool URIs don't change](https://www.w3.org/Provider/Style/URI)
2. [Choose URIs wisely — Quality Web Tips](https://www.w3.org/QA/Tips/uri-choose)

A tarefa `task-1795785961426-x7en7y` entregou no mesmo chat uma comparação em português. A resposta explicou que os dois textos recomendam endereços duradouros. Atribuiu ao primeiro a justificativa para separar o identificador da implementação, e ao segundo critérios práticos de publicação e legibilidade, como a possibilidade de ditar o endereço por telefone. Conferimos esses pontos nos respectivos documentos. Os dois títulos e URLs aparecem na resposta. Conferimos o selo **Task completed** no elemento do painel associado ao texto integral dessa mensagem.

![Resposta do agente no chat](./chat-comparacao-duas-fontes-20261127.png)

O texto também afirmou que o segundo documento recomenda preferir endereços perto da raiz. Nessa passagem, o documento pede ao leitor que avalie se a raiz é o melhor local. A releitura e as citações por fonte comprovam o acesso a ambas. A comparação incluiu essa generalização indevida.

## Implementação e verificações

O modelo seleciona as fontes a consultar e pode indicar a próxima fonte durante a execução. O navegador associa essa escolha a uma URL do histórico e à observação vigente. Para confirmar a leitura, o agente precisa de conteúdo observado nessa tarefa e de um trecho correspondente a cada fonte selecionada. A quantidade de etapas do plano independe dessa verificação. O catálogo de sessão considera até 32 fontes por contexto.

Numa rodada intermediária, o agente identificou a segunda fonte, mas clicou em um link interno da primeira. Na build acima, o identificador da próxima fonte acompanhou a avaliação até a proposta de navegação. O registro da aba mostra duas visitas e nenhum destino intermediário após o envio do pedido.

Passaram 1.646 testes TypeScript em oito suítes, 606 testes do sidecar Rust e 156 do núcleo Rust. O sidecar tem 14 testes ignorados nessa execução. A compilação de produção e a verificação dos recursos empacotados passaram. A checagem global de tipos ainda apresenta os mesmos dez diagnósticos em testes identificados antes da mudança.

SHA-256 de `app.asar` da build testada: `a84eedbe0909ce03a2f1d637ef244e6c645684439934a9e362357e578b6cb709`.
