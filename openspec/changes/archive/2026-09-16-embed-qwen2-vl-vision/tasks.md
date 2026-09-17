## 1. Embedded Multimodal Foundation

- [x] 1.1 Atualizar tipagens e definições em `EmbeddedModelConfig` para suportar modelos multimodais de arquivo duplo (`modelPath` + `mmprojPath`), adicionando metadados de download para ambos os artefatos.
- [x] 1.2 Registrar `Qwen2-VL-2B-Instruct` no catálogo `DEFAULT_EMBEDDED_MODELS` com URLs do HuggingFace para o GGUF base (Q4_K_M) e projetor (`mmproj`).
- [x] 1.3 Implementar suporte a download coordenado de arquivos múltiplos em `EmbeddedModelManager`, com agregação de progresso e persistência em cache.

## 2. Inferência de Visão (Multimodal Engine)

- [x] 2.1 Implementar `analyzeImage(imageBuffer, prompt)` em `EmbeddedModelManager` utilizando a API multimodal correspondente para carregar imagem e contexto.
- [x] 2.2 Criar método utilitário `inspectScreen(screenshotBuffer, query)` com system prompt especializado para extração de bounding boxes e mapeamento de coordenadas normalizadas para pixels reais do viewport.
- [x] 2.3 Adicionar testes unitários/mock para `inspectScreen` e `analyzeImage` cobrindo parsing de bounding boxes e tratamento de erros de inferência.

## 3. Integração com o Agente e Grounding

- [x] 3.1 Registrar a ferramenta `inspect_screen` no runtime de ferramentas do agente (`agent_tools.ts`), permitindo que qualquer modelo de raciocínio solicite inspeção visual do viewport atual.
- [x] 3.2 Conectar a saída do scout visual ao resolvedor de ações e grounding do agente, permitindo aterrissar cliques via coordenadas detectadas visualmente.
- [x] 3.3 Garantir fallback gracioso caso o modelo de visão embutido não esteja baixado, orientando o usuário na UI ou caindo para árvore de acessibilidade/DOM.

## 4. Interface e Configurações

- [x] 4.1 Adicionar seção de gerenciamento do modelo de visão no `SettingsPanel.tsx`, exibindo status do Qwen2-VL (Não baixado / Baixando com progresso / Pronto para uso) e botão de ação.
- [x] 4.2 Executar suite de testes e build do projeto (`npm run test`, `npm run typecheck`, `npm run build`) para validar a integridade da aplicação.
