# Fechamento físico admitido pelos coordenadores — 8.2 parcial

## Escopo e autoridade

`closeLastWindowForTask` fecha a janela da tarefa quando ela contém sua única aba e a política é close-window; não exige que seja a última janela global do aplicativo. O serviço recebe escopo/recibo da ação admitida e callbacks internos de atualidade/preparação. Confere recibo, política, inventário, identidade física, perfil/partição, aba ativa e revisão. Rejeita alvo fixado, autenticação protegida, confirmação sensível ou beforeunload já pendente. A checagem de atualidade é limitada e interrompível.

Antes de qualquer pedido físico, reserva a identidade da ação e exige um ACK de preparação Rust correlacionado: schema, escopo, ação, comando, digest da preparação, etapa prepared, closed:false e tarefa Executing. ACK ausente/adulterado, falha, prazo ou cancelamento não concedem o fechamento. A reserva impede replay mesmo se o ACK tiver resultado incerto. O chamador ainda deve usar o SDK negociado e conferir a atualidade da autoridade Rust; formato de recibo não constitui prova criptográfica.

A autorização de aba usa símbolo privado e WeakMap no processo principal. Não é opção serializável ou dispensa global de busy. A permissão é consumida uma vez apenas pela aba original. O coordenador não força pinned, sensitive, beforeunload ou fechamento de conteúdo cujo dono já sumiu. Outros comandos manuais continuam bloqueados durante a tarefa.

## Coordenadores existentes

O coordenador normal compartilhado conserva o snapshot anterior ao fechamento. Fecha as abas pelo serviço existente, salva o snapshot e confere novamente a transação antes de fechar a janela. O wrapper main mantém o mesmo estado usado pelos outros fluxos de lifecycle/perfil. Erro de persistência mantém a janela aberta. A prova usa um hook de persistência controlado; não atesta a escrita real da sessão ou um recibo durável do agente.

O coordenador privado recebe a mesma capacidade interna, preserva sua gestão de downloads/sessão e usa o fechamento admitido em lugar dos overrides de limpeza manual. Confere a transação depois de fechar as abas e novamente após esperar uma decisão de downloads. A escolha de continuar downloads só marca transient host após a conferência final, evitando deixar uma janela sobrevivente nesse estado quando a tarefa for revogada. O fluxo manual continua usando suas opções anteriores; o teste de regressão confirma nova tentativa manual após a revogação.

Cancelamento, timeout ou perda de contexto revogam o objeto capturado mesmo após sua retirada do registro. Um coordenador ainda aguardando disco/decisão não pode confirmar o fechamento atrasado. Os checks de contexto têm limite3s, preparação5s e espera física5s; o timeout conserva incerteza e não contorna uma decisão OS. Não há force destroy ou criação substituta para cumprir close-window.

## Fatos físicos e prova

O serviço retorna leitura do coletor original, quando válida, sem fabricar página posterior. A operação física não decide efeito/entrega. A destruição da aba sem janela destruída permanece unknown. Falha após preparação pode produzir unknown sem testemunho válido; o executor deve suspender/reconciliar, não substituir isso por sucesso ou replay.

`smoke_terminal_window_coordinators.cjs` combina serviço e coordenadores de produção, janelas/views Electron reais, admissão/registro/avaliações Rust e o SDK real. São12 variantes: normal, privado, aborto anterior, aborto durante check, aborto durante preparação, ACK adulterado, navegação, política, inventário, aborto durante persistência, falha de persistência e aborto durante decisão privada de downloads. Os dois aprovados fecham os objetos originais; os demais não fecham a janela. Leitura válida é registrada e avaliada independentemente por veredictos de fixture; ausência de leitura não vira documento inventado. Comandos manuais busy e reutilização indevida são recusados. Uma regressão manual usa duas abas reais, incluindo uma fixada, e confere snapshot anterior à destruição/persistência anterior ao fechamento da janela.

Planejador, aprovação, avaliadores, hook de persistência e contagem/escolha de downloads são fixtures. O teste não entra pelo chat/executor terminal nem executa app.shutdown, selagem de entradas privadas, gravação de recibo terminal, escolha OS real de beforeunload, UI renderizada, inferência real ou pacote instalado. O incremento de proteção limitada tem prova própria; esta operação física não concede automaticamente essa lease.

## Integração restante

Ligar esta operação ao executor/chat, selar referências e emissores privados antes da destruição, conceder a proteção limitada após preparação válida e avaliar efeito/entrega com objetivo/evidência atuais. Coordenar cancelamento/quit, renderer ausente, recibo sanitizado normal/privado em memória e continuação com contexto novo sem replay. Manter close-window indisponível à descoberta até comprovar essas integrações. Journal7.3–7.5, demais37 tarefas e todos os gates reais/distribuição permanecem obrigatórios. Mantidos18/55,10/40/13 e aceite not-attested.
