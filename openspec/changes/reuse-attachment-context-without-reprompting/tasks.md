## 1. Campo de mensagem

- [x] 1.1 Corrigir a medição do campo vazio durante a abertura do painel. Reproduzir no Electron antes de anexar, registrar largura e altura durante e após a animação e verificar visualmente que o campo tem uma linha com o texto de orientação atual nos idiomas suportados.
- [x] 1.2 Recalcular a altura para texto digitado e mudanças de largura. Testar colagem multilinha, Shift+Enter, rolagem no teto, redimensionamento, exclusão do texto, envio e inclusão ou retirada de arquivo. Conferir que o rascunho se mantém ao redimensionar e a altura volta a uma linha quando vazio.

## 2. Envio e autorização

- [x] 2.1 Separar anexos pendentes das fontes já incorporadas no compositor e no IPC. Testar primeiro envio, mensagens seguintes, falha antes do aceite, retry duplicado e arquivo acrescentado durante o envio. Conferir os IDs novos por mensagem e a possibilidade de retirar cada fonte vinculada.
- [x] 2.2 Substituir os diálogos de compartilhamento do documento pela autorização decorrente do envio. Verificar zero diálogos ao selecionar, enviar, mudar de leitor dentro do mesmo provedor e retomar. Testar que cancelar antes do envio, retirar a fonte ou bloquear o destino impede a entrega e que a autorização de upload ou submissão no site continua independente.
- [x] 2.3 Validar destino, finalidade e revisão na entrega de cada representação e de cada derivado. Simular troca de provedor ou endpoint durante inferência e confirmar o descarte do resultado obsoleto, zero envio ao novo destino por iniciativa do agente e uso do novo destino quando o usuário voltar a pedir o documento.

## 3. Contexto reutilizável

- [x] 3.1 Registrar fatos e trechos com versão da fonte, localização e cobertura. Testar duas fichas de mesmo nome, conflito, leitura parcial e informação visual ausente de uma página com texto. Verificar que o agente conserva citações e solicita apenas a evidência ainda necessária.
- [x] 3.2 Integrar a consulta aos fatos e a leitura incremental à conversa e às tarefas ativas. Com provedor controlado, testar paráfrase, pergunta independente, página inédita, pedido visual e adição de outro arquivo durante uma ação. Conferir chamadas do leitor, payload do Controller e ausência de repetição da ação já confirmada.
- [x] 3.3 Versionar a persistência protegida e a limpeza dos derivados. Testar compactação, duas execuções do aplicativo com o original movido, manifesto antigo sem fatos, cota esgotada, retirada durante leitura, exclusão e sessão privada encerrada. Verificar ausência de transmissão ao reabrir e impossibilidade de reutilizar dados revogados.
- [x] 3.4 Deduplicar operações de leitura pendentes e publicar resultados somente após conferir o vínculo vigente. Testar mensagens simultâneas, cancelamento, timeout e nova tentativa com contagem de transmissões e atribuição correta de cada resposta.

## 4. Aceite integrado

- [x] 4.1 No Oyvyo com perfil descartável, registrar o campo vazio antes de anexar e executar a sequência com um PDF sintético. Perguntar por uma data, pedir outra formatação, mudar de assunto, pedir um gráfico e retomar após reinício. Registrar por turno diálogos de documento, modelo efetivo, partes de fonte recebidas, bytes ou pixels e citação final. Exigir zero diálogos e zero retransmissões do documento nos turnos já cobertos ou independentes. Repetir o caso de continuidade em modo privado para verificar o encerramento do vínculo.
