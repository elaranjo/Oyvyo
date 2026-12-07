## 1. Seleção e preparo local

- [x] 1.1 Estender os tipos de UI, preload e IPC para texto com referências opcionais e manter o envio legado. Verificar ambos pelo handler real, incluindo referência inválida e remetente fora do chrome autorizado.
- [x] 1.2 Implementar o seletor múltiplo e o registro volátil vinculado ao dono da conversa. Testar seleção cancelada, dois arquivos homônimos, alteração no disco após seleção, retirada e tentativa de reutilização em outra janela ou perfil.
- [x] 1.3 Validar e documentar limites por arquivo, conjunto, tempo, páginas e pixels. Testar UTF-8, PNG e JPEG válidos, formato divergente e casos imediatamente abaixo e acima dos limites.
- [x] 1.4 Adaptar o leitor isolado de PDF para extrair texto e renderizar páginas identificáveis. Verificar origens e cobertura em PDF textual de várias páginas, misto, digitalizado, protegido, corrompido e parcialmente processado.

## 2. Capacidade do modelo e autorização de entrega

- [x] 2.1 Estender o contrato TS/Rust de capacidades, com evidência textual independente, visão e PDF nativo quando implementado pelo adaptador. Testar com material sintético as decisões para modelo textual, visual, modalidade desconhecida e modos nativos declarados, incluindo um PDF cujo dado aparece apenas na imagem.
- [x] 2.2 Resolver a rota por arquivo, pergunta, limites e configuração de provedor. Exercitar os adaptadores OpenAI, Gemini, Anthropic e Ollama com transportes controlados e inspecionar as partes efetivamente enviadas para cada modalidade habilitada.
- [x] 2.3 Vincular autorização de anexos a dono, arquivos, representação, finalidade e destino. Testar ausência de transferência antes da autorização, permissão exclusiva para screenshots, recusa, expiração e Ollama loopback com processamento incerto.
- [x] 2.4 Revalidar capacidade e autorização a cada chamada. Simular timeout, autenticação inválida, troca de modelo, alteração de endpoint e revogação durante o preparo. Verificar o estado mostrado e a ausência de chamadas com a configuração obsoleta.

## 3. Compositor, respostas e continuidade

- [x] 3.1 Exibir no compositor acessível seleção, remoção, estado e modo de leitura por item com o modelo atual, destino e alternativas. Validar pelo teclado um lote misto com item incompatível e troca explícita do modelo.
- [x] 3.2 Integrar anexos ao roteamento de intenção e à resposta direta com seleção de trechos, páginas e pixels sob orçamento. Testar perguntas sobre TXT, segunda página de PDF, gráfico PNG, leitura integral parcial e pergunta de continuidade.
- [x] 3.3 Propagar a proteção dos derivados para histórico, resumos e recuperação. Cancelar uso pendente e liberar cópias na retirada ou encerramento. Testar reinício, modo privado e logs/checkpoints com marcadores sintéticos, incluindo respostas tardias.

## 4. Tarefas do navegador

- [x] 4.1 Levar fatos com origem ao contrato de tarefa e integrar valores privados à política de exposição e ao executor existente. Validar em formulário sintético campos preenchidos, leitura do efeito na página e ausência de submissão para o pedido “preencha”.
- [x] 4.2 Tratar dados ausentes e fontes divergentes e manter instruções embutidas como conteúdo citado. Testar que o agente pergunta sobre o campo ambíguo e ignora um pedido de navegação escrito no arquivo.
- [x] 4.3 Verificar o uso genérico da fonte em tarefa de consulta. Buscar em um catálogo de teste o código presente apenas em um TXT e conferir o item exibido, inclusive com uma reformulação natural do pedido.

## 5. Aceite integrado

- [x] 5.1 No Oyvyo em execução, anexar arquivos sintéticos pelo compositor e registrar a resposta com página de origem, a interpretação do gráfico e um preenchimento observado de ponta a ponta. Registrar versão, modelo, modo de leitura e resultado por caso, distinguindo adaptador simulado de modelo real autorizado.
- [x] 5.2 Repetir com o modelo textual diante de um PDF digitalizado e de um PDF com texto extraível. Conferir a limitação visual no primeiro, a resposta fundamentada no segundo e o comportamento após trocar o modelo. Executar as regressões de chat sem anexos, privacidade e autorização de ações.
