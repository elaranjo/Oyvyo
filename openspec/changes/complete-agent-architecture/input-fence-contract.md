# Interrupção de entrada dentro da ação — 7.1 parcial

## Contrato implementado

`beginAgentTabAction` vincula a ação ao WebContents, identidade da aba, perfil, partição, janela, documento, aba ativa e sequência de atividade. O callback do chat também exige token de execução atual, ausência de cancelamento/encerramento/retirada do renderer e ausência de orientação pendente. A guarda só revoga entrada; não concede consentimento nem substitui autoridade Rust.

`DebuggerAdapter` confere a guarda antes de cada `Input.*`, inclusive eventos de sequência já iniciada. O transporte capturado conserva os tokens originais da ação. Nova captura ou escopo aninhado não restaura ação interrompida. Transporte aposentado não volta a valer numa ação posterior; transporte obtido fora da ação e fallback direto não permitem contorná-la. Checks existentes de sessão/documento continuam independentes.

Uma tecla/botão confirmado pelo ACK pode ser liberado uma vez no mesmo transporte e escopo ainda vivo, mesmo após intervenção. A liberação exige identidade exata da tecla ou botão/coordenadas originais; consome a propriedade antes do envio, sem repetir cleanup de resultado incerto. Down não confirmado não cria propriedade. Retirada da ação, documento ou sessão impede até esse cleanup. Liberação pode finalizar uma operação já iniciada e disparar handlers: não prova ausência de efeito. A observação posterior continua obrigatória.

## Provas e limitações

Onze casos novos do módulo, um do adaptador e dois do host cobrem revogação por atividade/documento/callback, escopos aninhados, capturas antigas/novas/diretas e cleanup confirmado de consumo único. Limites de escopos e teclas retidas são finitos; callbacks falhos interrompem. O harness canônico `smoke_human_activity_main.cjs` exercita seis variantes: teclado/ponteiro nativos em escopos sintéticos, botão confirmado retido, planejamento pelo chat com teclado/ponteiro e intervenção antes do press da ação real.

Na variante execution, um breakpoint condicional injeta apenas input nativo e lê o checkpoint na fronteira de despacho; não altera resultado nem callbacks do agente. O press antigo não chega ao servidor independente, a tarefa reobserva e executa outra ação, sem reset de orçamento, com ACK durável de entrega. Nas variantes de escopo, teclado/ponteiro CDP próprios não contam como intervenção; input extra revoga transportes antigos, novos e diretos, e só a liberação própria única é permitida. Relatórios em `docs/evidence/complete-agent-architecture/input-fence` distinguem teste negativo com compilado anterior, ensaios intermediários e validação final.

Fixtures de input/modelos/avaliações/consentimento/foco/flags contra oclusão e controle de timing são declaradas. Não equivalem a operador físico, inferência real, foco padrão do sistema ou pacote instalado. Matching de ponteiro conserva a limitação de coincidência de campos do contrato anterior.

7.1 permanece aberta: esta guarda cobre `Input.*`, não toda execução de script DOM/foco/navegação ou ferramenta nativa; interferência durante avaliação, continuidade de atividade, gestos e disputa de foco ainda exigem implementação/prova integral. Retirar uma sequência não desfaz efeito já iniciado. Mantidos 26/55, 29 abertas, 14/36/13 e aceite not-attested; nenhuma spec ou checkbox promovida.
