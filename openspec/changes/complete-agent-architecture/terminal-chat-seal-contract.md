# Selagem privada e preparação terminal no host de chat — 8.2/2.6 parciais

## Selagem da tarefa/view

`AgentPrivateInputs.sealForTerminalClose` exige tarefa/perfil/aba e o alvo físico original ainda vivos e vinculados. Uma entrada revogada, escopo errado ou view diferente não pode adquirir essa dispensa. A operação retira a assinatura de destruição desta tarefa, revoga referências executáveis, elimina entries e origem de execução e conserva somente um conjunto limitado a512 strings para redação em memória. Esse conjunto inclui valores conhecidos e referências aposentadas; não é serializado, persistido, exportado ou convertido em autorização. A identidade física usada para conferir repetição exata é uma WeakRef, sem reter a view.

A redação continua após a destruição original, mas prepare/bind/transferência/resolução de referências e nova observação de página/marks não recuperam autoridade. Só a repetição exata da selagem é aceita. Outros donos da mesma superfície continuam inscritos e são revogados normalmente. A limpeza final apaga a redação e a identidade da selagem; uma tentativa posterior não reabre o store. O método não é classificador universal de segredos: protege os valores conhecidos pelas fronteiras atuais, cujo fechamento geral continua em2.6.

## Hook do host e proteção limitada

O chat oferece `onTerminalWindowPrepared` ao runtime. O hook exige ACK preparado Rust correlacionado, schema/digest/etapa/estado Executing, tarefa/perfil/aba/janela atuais e contexto físico ativo. O store deve ser o da mesma tarefa. Cancelamento ou orientação ainda não incorporada impedem a selagem. O SDK e o futuro executor continuam responsáveis por conferir a autoridade atual; o host não inventa uma assinatura criptográfica do recibo.

Após validar, o hook concede a proteção interna de shutdown com prazo30s e sela o store sincronamente antes da destruição. Falha na selagem libera a proteção. Repetição exata retorna o mesmo sinal, sem renovar prazo; recibo distinto ou proteção aposentada são recusados. Retira checkpoint antigo pertencente ao mesmo store, evitando reter uma tarefa selada em uma aba destruída. O executor ainda precisa conectar esse sinal ao despacho/cancelamento e respeitar seu prazo: a presença do hook não implementa essa rota.

## Aposentadoria de emissores

Após a selagem, conteúdo/progresso/logs genéricos da tarefa são aposentados. Um evento tardio não cria checkpoint ou ajuda na aba desaparecida, nem tenta redigir segredo depois que o store foi limpo. Orientação recebida nessa fase é recusada sem enfileirar em um store selado. Envios normais conferem janela e WebContents vivos e capturam a corrida de destruição; callbacks de tarefa já em limpeza também não emitem conteúdo.

A limpeza mantém posse/busy até a desconexão e libera a lease. Pode enviar apenas idle para o renderer original sobrevivente se perfil/partição ainda forem os mesmos; não envia resultado ou sucesso por esse caminho e não reativa referências. Isso evita deixar a interface presa em busy após efeito parcial. A entrega terminal visível e a continuação com contexto novo ainda precisam de uma rota própria validada.

## Prova e limites

Testes do store cobrem selagem, redação após destruição, referências aposentadas, quatro correlações inválidas, repetição exata, sibling owners e recusa após cancelamento/destruição. O smoke `smoke_terminal_chat_seal.cjs` entra em handleChatInput e executa os hooks reais do chat/store, com janela/view Electron, SDK/Rust e coordenadores físicos reais. Seus três casos são fechamento normal, privado e janela preservada após falha de persistência. Confere redação após fonte destruída, emissores aposentados antes da destruição, referências sem autoridade, recusa de orientação tardia, descarte de checkpoint pertencente ao store, limpeza final e sinal aposentado. O caso parcial confere idle no renderer sobrevivente. Chamadas genéricas depois da limpeza não escrevem log nem emitem UI.

O runtime de tarefa é substituído por driver controlado que chama o hook explicitamente e injeta eventos de lifecycle. Planejador, aprovação, avaliações e persistência também são fixtures. Portanto, esta prova NÃO demonstra roteamento terminal no runtime/executor de produção, inferência real, app.shutdown, recibo durável, renderer visual ou escolha OS. A comprovação de componente do coletor/coordenadores e da barreira tem relatórios próprios; não é aceita como substituto dessa integração.

## Trabalho obrigatório restante

Conectar descoberta/execução/registro terminal à rota de produção, chamar o hook após ACK aceito, encaminhar seu sinal e avaliar efeito/entrega por evidência atual sem página inventada. Completar emissão/entrega terminal segura, recibo sanitizado normal e privado em memória, app.shutdown/quit/cancelamento e continuação de pedido pendente com contexto novo sem replay. Manter close-window fora da descoberta até provar as guardas e a integração. Journal7.3–7.5, todas as37 tarefas abertas e gates de modelos/qualidade/distribuição mantêm o escopo integral.18/55,10/40/13,not-attested.
