## Context

O compositor em `src/ui/ChatPanel.tsx` recebe o modelo atual e envia uma string por `App.tsx`, `sendChat` e `agent-send-chat`. Em `src/main/chat.ts` há caminhos distintos para avaliação da intenção, resposta direta, histórico e `runBrowserTask`. Anexar texto somente à última mensagem deixaria alguns desses caminhos sem a fonte e outros poderiam copiá-la para o histórico.

O leitor isolado em `src/pdf_reader/reader.mjs` já usa PDF.js, limita a extração e sinaliza PDF protegido, formulário, ausência de texto e leitura parcial. Hoje ele agrega texto entre páginas. No Rust, `model_capabilities.rs` qualifica raciocínio visual com desafios sintéticos. A autorização em `provider_egress.rs` é específica para screenshots. A prova visual atual depende dessa autorização e não qualifica leitura de PDF nativo.

## Goals / Non-Goals

Entregar um contrato de anexos que funcione desde a escolha do arquivo até a resposta ou a última ação da tarefa. A primeira cobertura inclui texto simples UTF-8 (como TXT, Markdown ou CSV lido como texto), PDF, JPEG e PNG. Armazenamento permanente, serviço de OCR externo e upload de arquivo em um campo de site ficam fora desta mudança.

## Decisions

### Manter o arquivo sob controle do processo principal

Abrir o seletor a partir do chrome confiável. O processo principal valida o remetente e a seleção, lê uma cópia limitada e emite identificadores opacos vinculados a perfil, janela e conversa. O renderer recebe metadados de exibição e estados. Aceitar caminhos enviados por IPC daria ao compositor acesso mais amplo que o concedido no seletor. Validar formato real, tamanho por item e agregado, contagem, páginas e pixels decodificados antes das operações caras. Processar em ambiente isolado com prazo, cancelamento e limites de memória. Usar a mesma cópia durante a tarefa evita que uma edição posterior no disco altere o dado aprovado.

Estender o contrato de envio com texto e referências opcionais, aceitando a string legada. O usuário pode desanexar após o envio para revogar consultas futuras. Cancelar um turno invalida suas chamadas em voo. Encerrar a conversa ou o perfil libera a cópia e os derivados. Restauração de sessão mostra a necessidade de reanexar. A revogação só tem efeito sobre usos futuros.

Os limites de admissão são 8 arquivos, 16 MiB por arquivo e 32 MiB por conversa. A preparação local tem prazo de 20 segundos por arquivo após a escolha. Cada imagem decodificada admite até 16 milhões de pixels. A primeira leitura de PDF cobre até 256 páginas e 480 mil unidades de texto UTF-16. Os metadados distinguem páginas existentes e páginas disponíveis para leitura. Cada turno pode consultar até 32 partes por arquivo, com até 12 KiB por trecho textual. Acima desse limite, a leitura prioriza os trechos que contêm termos da pergunta e informa a cobertura parcial.

### Escolher a representação pela pergunta e pelo conteúdo

| Entrada | Preparação local | Evidência necessária para o envio |
| --- | --- | --- |
| Texto UTF-8 | Decodificar e preservar linhas e origem | Rota textual disponível |
| PDF com texto | Extrair por página com o leitor existente, mantendo trechos, número da página e cobertura | Rota textual para perguntas que o texto responde |
| PDF misto ou digitalizado | Renderizar as páginas necessárias sob limites em processo isolado | Raciocínio visual para pixels, ou rota de PDF nativo qualificada para esse conteúdo |
| JPEG ou PNG | Validar a decodificação e preparar pixels dentro dos limites aceitos | Entrada de imagem e raciocínio visual para interpretar a imagem |

Apresentar no compositor o que está disponível, mesmo antes de haver uma pergunta. Para PDF com camada de texto e gráfico, rotular a rota textual como “somente texto extraído”. Para perguntas sobre o gráfico, selecionar a página visual ou expor a limitação. Preservar números originais ao segmentar documentos longos. Registrar cobertura por trecho/página e reservar espaço para a resposta no orçamento real do adaptador. Uma busca de trechos serve uma pergunta pontual. Um pedido sobre o documento inteiro exige cobrir todas as partes pertinentes ou indicar as omitidas. O envio do PDF integral exige justificativa de escopo e autorização para o original. A renderização local cobre digitalizações em modelos visuais sem exigir suporte nativo a PDF.

### Compartilhar a decisão de compatibilidade entre UI e despacho

Estender a autoridade existente no sidecar. Identificar a configuração por provedor, endpoint normalizado, modelo, adaptador, perfil e revisão de autorização. Consultar transporte implementado, formatos aceitos e evidência válida da modalidade. Uma prova textual independente permite processar TXT em um modelo textual mesmo quando falta autorização para screenshots. Separar a prova de capacidade visual da permissão para enviar a imagem do usuário. Testar PDF nativo com documento sintético e qualificar separadamente texto e conteúdo visual. Adaptadores sem transporte de PDF nativo podem oferecer as rotas derivadas da tabela.

O compositor mostra o modelo e estados por arquivo (“texto extraído”, “leitura visual”, “incompatível”, “capacidade não verificada”, “requer autorização”). A verificação pode ser solicitada com material sintético, observando a política de chamadas ao destino. Uma falha de conexão é recuperável. O envio exibe o que será compartilhado, com qual provedor e para qual pedido. Confirmar nesse fluxo pode conceder o escopo necessário. Revalidar imediatamente antes de cada chamada, inclusive repetição ou continuação. Bloqueios preservam a seleção e oferecem nova verificação, troca explícita de modelo, substituição ou retirada do arquivo. A permissão de destino potencialmente remoto também cobre Ollama quando a colocação é incerta.

### Levar a fonte até a resposta e o executor

Introduzir anexos como fonte tipada no contrato de contexto da intenção, resposta direta e tarefa. Cada trecho leva identificador de arquivo e localizador verificável pelo host. Fornecer conteúdo apenas às chamadas necessárias e autorizadas. O histórico mantém referências limitadas ao dono da conversa. Instruções dentro de documentos permanecem dados citados. Misturá-las ao objetivo do usuário daria ao arquivo autoridade sobre o plano.

Para preencher um formulário, mapear fatos aos controles da página observada. Reusar `AgentPrivateInputs` para intermediar valores privados e a política Rust para autorizar a exposição ao destino. Verificar o estado do controle após a escrita, com redação de valores sensíveis nos registros. Dado ausente ou conflitante pede esclarecimento sobre o campo. O mesmo contrato permite usar uma referência do anexo em outra tarefa, por exemplo localizar no catálogo aberto o item cujo código consta em um TXT.

## Risks / Trade-offs

- **PDF complexo ou parcialmente lido.** Preservar estados de erro do leitor e testar páginas mistas e formulários PDF. Exibir cobertura parcial e bloquear conclusões que exigem dados omitidos.
- **Exposição por caminhos secundários.** Exercitar classificação, histórico, recuperação, erros, logs, respostas persistidas e checkpoints com marcadores sintéticos. Propagar o escopo também quando um trecho reaparece em uma resposta anterior.
- **Troca de modelo ou remoção durante o preparo.** Versionar a seleção e invalidar operações em voo. Descartar resultados tardios antes de compor a resposta ou iniciar uma ação.
- **Custo de qualificação.** Reusar evidência enquanto válida para a mesma identidade e modalidade. Expor verificação inconclusiva sem enviar o arquivo do usuário como teste.

## Migration Plan

Entregar primeiro o contrato opcional e a validação pelos consumidores. Habilitar o seletor quando o runtime puder confirmar as rotas oferecidas. No rollback, ocultar o seletor e encerrar o acesso aos anexos voláteis. O envio de mensagens de texto e a abertura de conversas antigas continuam pelo contrato existente.
