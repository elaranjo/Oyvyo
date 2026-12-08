## 1. Consentimento e continuidade da tarefa

- [x] 1.1 Propagar o motivo tipado do resultado pelo gerenciador de permissões, IPC, runtime e sidecar onde aplicável. Verificar aprovação, recusa, expiração, falha de apresentação, invalidação e cancelamento em testes de contrato, incluindo resolução concorrente.
- [x] 1.2 Confirmar a apresentação do pedido pela interface proprietária. Testar canal ausente, painel indisponível e ausência de confirmação de entrega, verificando no histórico o motivo correto e zero despachos.
- [x] 1.3 Integrar expiração e falha de apresentação à suspensão e retomada existentes. Verificar identidade da tarefa, orçamento, nova observação e novo identificador de consentimento, inclusive quando a gravação do checkpoint falhar.
- [x] 1.4 Encaminhar pedidos de contribuição humana com pergunta, motivo e etapa bloqueada. Testar a ausência de um dado exclusivamente humano e a alternativa em que a própria página fornece esse dado.
- [x] 1.5 Encaminhar escolha, orientação escrita e consulta de progresso durante uma tarefa. Testar que perguntar pelo estado mantém o objetivo, corrigir um critério revê a ação pendente e duplicatas ou respostas antigas não alteram a tarefa.

## 2. Histórico e comunicação no painel

- [x] 2.1 Separar as entradas de conversa do progresso transitório, correlacionando cada pergunta e resposta com a tarefa. Verificar no painel a sequência de descoberta, pergunta, resposta e retomada após fechar e reabrir o painel.
- [x] 2.2 Mostrar espera automática, necessidade de ação na página, escolha e autorização com texto específico. Verificar o próximo responsável e o próximo passo visíveis em cada situação e a agregação de atualizações repetidas.
- [x] 2.3 Reconciliar histórico anterior, mensagens atuais e estado recuperado. Testar mensagens antigas, retomada permitida no perfil original, isolamento entre conversas e ausência de persistência de tarefas privadas.

## 3. A2UI 1.0 e catálogo do Oyvyo

- [x] 3.1 Integrar e fixar uma versão compatível do renderer React e dos esquemas oficiais. Verificar pela carga local do painel Electron a criação de uma superfície sem texto visível, atualização de componentes e dados, evento de retorno e remoção.
- [x] 3.2 Implementar a composição de superfícies pelo agente e a validação do catálogo e do escopo no host. Testar mensagem inválida, versão ou componente desconhecido, função não habilitada e evento de outra tarefa. Confirmar a leitura por texto e ausência de execução indevida.
- [x] 3.3 Implementar comparação com referências a fontes e perguntas sobre a seleção. Verificar a identidade dos itens ao reordenar resultados, a abertura da evidência correspondente e a indicação de dado desconhecido.
- [x] 3.4 Integrar escolhas e revisão editável com o compositor e o consentimento nativo. Verificar nomes acessíveis, operação por teclado, resposta livre, proteção de campos privados e invalidação do pedido anterior ao corrigir um valor.
- [x] 3.5 Distinguir preparação, despacho e efeito verificado no histórico. Simular ausência de confirmação do site e conferir que a interface apresenta a incerteza, mantém o resumo e evita repetir o envio.

## 4. Aceitação pelo chat do Oyvyo

- [x] 4.1 Executar no navegador com três páginas locais de cursos o pedido de comparação para até seis horas semanais. Abrir uma fonte, selecionar duas opções, consultar progresso e orientar por texto uma investigação adicional. Conferir no painel que os itens, a fonte e o limite de horas continuam corretos.
- [x] 4.2 No mesmo percurso, escolher e corrigir a turma, deixar expirar a autorização, reabrir o painel e verificar que pergunta, resposta, correção e motivo da espera continuam legíveis. Retomar, conferir o novo pedido, aprovar e verificar no site um único envio da turma corrigida. Registrar a sequência visível e a evidência do efeito.
- [x] 4.3 Exercitar separadamente pedido que não chegou ao painel, recusa explícita, cancelamento e mudança de página antes da resposta. Conferir a mensagem, a disponibilidade de retomada prevista em cada caso e a ausência de despacho pela autorização obsoleta.
- [x] 4.4 Repetir uma pergunta e uma autorização com o renderer A2UI indisponível. Verificar a resposta por texto, o controle nativo, a leitura do histórico anterior e a distinção entre indisponibilidade da apresentação e decisão do usuário.
