## 1. Leitura e compatibilidade automáticas

- [x] 1.1 Modelar decisões por arquivo, pergunta e página. Testar TXT, PDF pesquisável, PDF misto com gráfico, digitalização, PNG e JPEG, verificando origem, cobertura e representação escolhida.
- [x] 1.2 Implementar descoberta limitada ao provedor e endpoint atuais, preferência pelo modelo configurado, cache e prova sintética. Cobrir leitor alternativo no mesmo provedor, prova expirada, sondagens concorrentes, indisponibilidade, autenticação e ausência de capacidade com contagem de chamadas e destino observado.
- [x] 1.3 Integrar o plano por arquivo ao contrato TS/Rust de leitura e retorno dos fatos ao Controller. Verificar que bytes e derivados só alcançam destinos autorizados, inclusive após recusa, revogação ou troca de configuração durante a chamada, e que Controller e Action mantêm as escolhas globais.

## 2. Fontes vinculadas ao trabalho

- [x] 2.1 Criar vínculo versionado entre fonte, perfil, conversa e tarefa com origem por arquivo e página. Testar duas tarefas com arquivos de mesmo nome e compactação de contexto seguida de consulta a um detalhe ainda não usado.
- [x] 2.2 Aceitar anexos como atualização da tarefa ativa no IPC e no ciclo do agente. Testar entrega duplicada, chegada durante uma ação já despachada e corrida com término ou cancelamento. Conferir a confirmação exibida e a sequência de efeitos.
- [x] 2.3 Integrar os vínculos aos fluxos de esclarecimento, suspensão e retomada. Validar dados conflitantes, instrução embutida no arquivo, mudança de página e retomada de formulário sem repetição nem submissão indevida.

## 3. Continuidade em perfis normais

- [x] 3.1 Implementar armazenamento local protegido da cópia enviada, manifesto versionado e limites de espaço. Testar falha de chave, disco cheio e encerramento entre as escritas. Inspecionar os artefatos persistidos com marcadores sintéticos para detectar conteúdo privado em claro.
- [x] 3.2 Restaurar tarefa, progresso e fontes a partir de referências opacas. Testar reabertura após mover ou apagar o original, arquivo persistido corrompido e migração de tarefa antiga com indicador de reanexo. Confirmar que a inicialização sozinha não dispara chamadas ao provedor.
- [x] 3.3 Vincular retirada e exclusão ao cancelamento das leituras e à limpeza das cópias e derivados. Testar remoção durante chamada e após reinício, exclusão do perfil e isolamento entre perfil normal e privado. Verificar ausência de vestígios de conteúdo privado no disco da sessão privada, nos logs e nos checkpoints.

## 4. Compositor e aceite integrado

- [x] 4.1 Remover verificação, escolha de modelo e modo de PDF como passos do compositor. Exibir progresso, destino para consentimento, duração do vínculo, retirada e erros por item. Testar envio por teclado de lote misto e orientação para buscar modelo com a capacidade específica, distinguindo falha de credencial, senha e timeout.
- [x] 4.2 Executar o Oyvyo com arquivos sintéticos e provedor controlado. Partindo de capacidade desconhecida e Controller textual, perguntar pela página 2 e por um gráfico. Conferir respostas, páginas, destino real das chamadas e ausência de cliques para verificar ou escolher modelo. Repetir sem leitor visual e verificar a orientação e a preservação da tarefa.
- [x] 4.3 Em dois processos sucessivos do Oyvyo, iniciar um formulário, anexar durante a execução, pausar, fechar, mover o original e reabrir o mesmo perfil. Confirmar progresso, dado de uma página ainda não consultada, valores no site e zero submissões. Repetir a verificação de isolamento em modo privado e registrar separadamente evidências de UI, provedor simulado e eventual provedor real autorizado.
