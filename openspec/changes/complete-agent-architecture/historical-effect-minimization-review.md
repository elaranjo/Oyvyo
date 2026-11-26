# Minimização atual de evidência histórica

Correção parcial de 2.6/9.2, sem promoção de tarefa ou critério original. Mantidos 33/55 tarefas, 22 abertas, 20 critérios implementados/30 parciais/13 sem prova e aceite `not-attested`. O contrato tipado de expectativa continua aguardando decisão.

## Contraexemplos

Uma observação anterior podia conter um valor ainda não classificado como privado. Depois da ação, um campo sensível ou metadado oculto ensinava esse valor ao armazenamento privado. A página atual era redigida, mas a avaliação de efeito reutilizava o resumo anterior e seu frame, construídos antes da classificação. Seis testes reproduziram o valor nos pedidos locais, no fallback textual externo ou no pedido visual controlado.

Outro caminho mantinha uma expectativa aceita antes da classificação no histórico consultivo de efeitos. Na ação seguinte, a página anterior já não continha o valor, mas o histórico ainda o carregava para a triagem e a avaliação de conclusão. Dois testes reproduziram esse caminho, local e com fallback externo, mesmo depois da correção inicial da avaliação de efeito. As duas séries reprovadas e a fonte anterior permanecem preservadas.

## Comportamento atual

A avaliação minimiza novamente o conteúdo histórico anterior usando os valores privados conhecidos no momento. Se essa projeção perde informação, retira as referências de imagem/fingerprint anteriores, não consulta triagem opcional como se a fonte estivesse íntegra e informa ao raciocínio que o conteúdo removido não demonstra ausência. A observação original e sua identidade causal não são reescritas para simular uma nova captura.

Prompts completos de efeito e conclusão passam pela minimização atual, incluindo o histórico consultivo. As duas requisições de triagem também passam pela sanitização, antes da chamada ao serviço. Nenhuma expectativa, aprovação ou capacidade nova é concedida por esse processo. O fallback textual usa o mesmo prompt minimizado. Controles públicos e a política existente para evidência visual não afetada continuam cobertos pela suíte de runtime.

A primeira versão usava o sanitizador de texto final nos prompts completos. A suíte encontrou a remoção indevida de uma referência privada válida da retomada: 415 casos passaram e um falhou. Essa versão e o log foram preservados. A versão final usa o sanitizador que mantém referências já pertencentes ao registro vivo; não cria referências nem recupera valores. Os oito casos novos e a regressão original de retomada passaram juntos, sem alterar a expectativa desse teste.

## Verificação e alcance

São oito regressões novas no runtime real, com sidecar, modelos, capturas, triagem e execução operacional simulados. Os seis primeiros casos introduzem a classificação após a ação e exigem ausência do valor nos pedidos de efeito, aviso de privacidade, triagem omitida e nenhuma requisição visual que carregue o frame histórico afetado. A captura anterior é exercitada nos modos visuais, mas o PNG é uma fixture: não é prova de pixels privados reais. Os dois casos adicionais executam duas ações e verificam os pedidos locais/externos e de triagem posteriores à classificação, incluindo histórico aceito e conclusão.

Não há inferência real, transporte HTTP de provider, input OS ou ensaio nativo novo neste incremento. Os testes verificam os argumentos na fronteira de chamada do runtime. Não comprovam zeroização, coleta de todas as cópias de imagem, segurança universal de histórico ou ausência de segredos ainda não reconhecidos. A retirada das referências anteriores não recupera dados transmitidos antes da classificação. Classificação nova durante uma chamada em voo e os demais caminhos de recuperação/transporte permanecem sujeitos aos gates próprios; esta revisão não os promove por associação.

Somente o JS do runtime muda entre os 88 sujeitos compilados acompanhados. Rust e os demais 87 permanecem iguais; provas nativas e de pacote anteriores são históricas, não renovadas para esse JS. As verificações e os hashes estão em `docs/evidence/complete-agent-architecture/historical-effect-minimization`.
