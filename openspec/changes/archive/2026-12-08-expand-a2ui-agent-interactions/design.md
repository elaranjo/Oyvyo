## Context

O catálogo de `src/ui/a2ui/ChatSurfaceView.tsx` registra cinco componentes. Em `src/agents/chat_surface.ts`, a composição de perguntas aceita texto, colunas e botões com alternativas presentes na pergunta. `src/main/chat.ts` monta comparações a partir das leituras e gera a revisão de campos a partir da proposta de envio. O runtime já trata assistência, suspensão e invalidação de consentimento. A proposta amplia esses caminhos e preserva a leitura dos turnos existentes.

## Goals / Non-Goals

O objetivo técnico é compartilhar a identidade da interação entre perguntas, respostas, evidências e continuidade da tarefa. O catálogo permanece local ao Oyvyo. Um editor genérico de interfaces, integração com agentes de terceiros e mudanças na política de login ou de consentimento têm escopo próprio.

## Decisions

### 1. Compor perguntas sem perder o contrato da resposta

Ampliar o esquema de composição com os equivalentes A2UI 1.0 de `TextField`, `CheckBox`, `ChoicePicker`, `DateTimeInput` e `Slider`. Um campo numérico digitável acompanha o controle de faixa. O agente descreve rótulo, opções, obrigatoriedade e limites pertinentes à tarefa. O host valida a composição, atribui identidades estáveis e registra o tipo esperado de cada resposta. Aplicar os componentes e tokens do navegador, inclusive borda em repouso, foco, estados inválido e desabilitado, rótulos e unidade de medida.

Manter um rascunho local por interação. Enviar os valores por um evento único no envelope A2UI e validar novamente no processo principal tipos, opções, cardinalidade, limites e propriedade da interação. Preservar datas de calendário e horários locais informados; pedir o fuso quando ele alterar a ação. Tratar texto livre pelo mesmo contrato sem exigir sintaxe especial do usuário. Processar a resposta de maneira atômica e deduplicada; um erro de campo preserva o rascunho. A vinculação bidirecional irrestrita enviaria rascunhos a cada edição. A entrega explícita evita isso. [Catálogo básico A2UI](https://a2ui.org/specification/v1.0-basic-catalog-implementation-guide/)

### 2. Vincular as opções de ajuda às transições disponíveis

O runtime determina a elegibilidade de assistência e os caminhos aplicáveis ao objetivo atual. O modelo pode formular a explicação; o host associa cada opção à tarefa, conversa, revisão e interação vigentes. Reobservar, continuar por fontes públicas e pular uma fonte têm consequências distinguíveis no histórico. Se uma fonte for indispensável e nenhuma alternativa for viável, explicar a dependência e manter a espera apropriada. Executar texto livre e eventos estruturados pela mesma transição, rechecando a validade no momento do consumo. Prosseguir após login exige observação atual da página. O usuário realiza a autenticação na própria aba.

### 3. Projetar progresso e organizar resultados em uma superfície estável

Reutilizar os eventos de leitura, as referências de evidência e a seleção por identidade já existentes. Calcular totais, conclusões e pendências no host. Compor `Row`, `List`, `Card` e `Tabs` para resumo, diferenças e fontes a partir do mesmo conjunto de resultados. Atualizações incrementais preservam a aba escolhida, o foco e as seleções por ID. Manter no histórico a síntese textual dos eventos significativos. Isso permite orientar uma busca em andamento e evita que uma reformulação do modelo reposicione o usuário a cada atualização.

### 4. Resolver a mídia no escopo da fonte

Expor `Image`, `AudioPlayer` e `Video` por referências de evidência emitidas pelo host. O processo principal verifica a origem, perfil, conversa, acesso vigente e tipo do recurso, inclusive após redirecionamento. Um recorte precisa estar ligado à captura de origem, respeitar as restrições existentes para conteúdo privado e usar descrição baseada no que foi observado. O painel resolve somente referências autorizadas. Carregar áudio e vídeo sob demanda; interromper e liberar recursos ao fechar a superfície ou perder autorização. Mídia inacessível conserva a descrição pública disponível. URLs livres fornecidas pelo modelo tornariam a procedência e o isolamento difíceis de verificar.

### 5. Calcular a diferença a partir das propostas reais de envio

Comparar as revisões públicas da mesma ação lógica usando a identidade dos campos e a evidência do destino, inclusive quando a lista muda de ordem. Mostrar alterações, inclusões e remoções. Na primeira revisão, apresentar a proposta atual; quando o destino mudar, identificá-lo e invalidar o pedido anterior. Mascarar os campos privados antes da comparação exibida ou armazenada. Encaminhar aprovar e recusar ao controle nativo já vinculado ao identificador de consentimento.

## Risks / Trade-offs

- Respostas concorrentes pelo compositor e pelo formulário → consumir uma única resposta por interação e conservar uma confirmação legível.
- Progresso anuncia cada atualização para leitores de tela → agrupar eventos repetidos e anunciar mudanças de etapa, resultado ou responsável.
- Tabelas largas no painel estreito → usar cartões em coluna e abas navegáveis por teclado, mantendo rótulos e vínculos com a fonte.
- Formulários, mídia ou textos do modelo contêm dados privados → aplicar sanitização e limites existentes do perfil também aos valores anteriores, descrições, histórico e alternativas textuais.

## Migration Plan

Entregar em sequência os formulários e a retomada, a exploração dos resultados, a mídia e a revisão de diferenças. Manter compatibilidade com as cinco implementações atuais e com mensagens antigas. Negociar novas respostas entre host e sidecar quando o contrato mudar. Com renderer indisponível ou capacidade ausente, representar perguntas e resultados pelo texto e continuar pelo compositor e pelo consentimento nativo existentes. Validar os incrementos no Electron antes de habilitá-los como caminho padrão.
