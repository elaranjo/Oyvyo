# Proteção limitada da reconciliação terminal e posse da limpeza

Propriedade:8.2 parcial, interfaces7.1/4.7/2.6. Mantidos18/55,37 abertas,10/40/13; aceite not-attested.

## Capacidade interna e prazo

A lease de limpeza já registrada pela tarefa no processo principal pode conceder uma proteção terminal com sinal de interrupção e prazo positivo de até30 segundos. Não há renovação da proteção ativa nem concessão durante a drenagem. Não contém objetivo, valores, recibos ou escopo serializável. Sua existência não autoriza um fechamento: o futuro executor deve concedê-la apenas após conferir autorização/admissão/preparação e escopo correntes.

A drenagem cancela as tarefas comuns; a tarefa protegida recebe apenas o tempo restante já concedido e o prazo ordinário de limpeza. Expiração, cancelamento explícito e liberação durante a drenagem interrompem sua tarefa uma única vez. Ainda é obrigatório terminar a limpeza: no timeout o teardown é recusado. Não se para o sidecar forçadamente enquanto a tarefa não assentar. Finalizar a lease aborta o sinal e remove o timer sem cancelar uma tarefa já concluída. Handles antigos não interferem na proteção de outra tarefa.

## Posse no chat

O token do chat retém sua lease. Cancelamento confere a identidade do token capturado, sem atingir um chat posterior. A fase de limpeza mantém busy e posse até a retirada de marcas/desconexão terminar; uma nova conversa não entra nem recebe orientação destinada à anterior. A lease é liberada no finally, inclusive em erro da limpeza/UI. Esta serialização não comprova todos os cenários de intervenção, todos os emissores sem renderer ou recursos de modelos.

## Prova e limites

O smoke `smoke_terminal_shutdown_protection.cjs` usa janela/view Electron reais, admissão/registro/avaliações Rust e o coletor físico de produção. Depois da preparação aceita, concede proteção interna. O evento nativo window-all-closed dispara a barreira: uma segunda tarefa Rust de escopo controlado sem mutação de browser é cancelada; a tarefa terminal permanece viva até seu efeito e entrega aceitos, termina sua lease e só então ocorre client.stop real. Asserções conferem uma parada, um cancelamento comum, nenhum cancelamento protegido e nenhum documento posterior inventado.

Planejador, aprovação, pedido físico de fechamento e veredictos são fixtures. O callback de teardown do harness não é o shutdown da aplicação nem seus coordenadores. O smoke não exercita o executor/chat de fechamento terminal, avaliações reais, beforeunload OS, persistência, UI renderizada ou pacote instalado. Testes unitários conferem expiração, recusa de teardown sem limpeza, cancelamento/liberação e isolamento de handles; testes do chat conferem posse e aborto.

## Trabalho obrigatório restante

Ligar a proteção ao executor admitido e às avaliações independentes com objetivo/evidência atuais. Integrar os coordenadores normal/privado, selagem de entradas privadas, renderer ausente e quit/cancelamento concorrentes. Gravar recibo terminal sanitizado normal antes de parar o sidecar; privado apenas em memória. Completar continuação com novo contexto quando a entrega estiver pendente, sem replay incerto. Manter close-window indisponível na descoberta até comprovar essa integração. Journal7.3–7.5, demais37 tarefas e gates de qualidade/distribuição mantêm o escopo integral.
