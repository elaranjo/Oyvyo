# Autoridade de transferência antes de self-close — 8.2 parcial

## Transferir antes de destruir, sem fabricar resultado

`agent.native-tab-self-close.v1` estende a operação existente agent_transition_tab. A ação tab_close da própria aba continua sujeita a proposta, consentimento e admissão única Rust; o novo contrato não executa nem expõe fechamento físico. Seu propósito é permitir que a autoridade e, depois, os callbacks host sejam movidos para uma sobrevivente viva antes da destruição da origem, sem perder a assinatura privada ou a conversa.

O pacote fechado tab_close_handover contém inventário completo, aba ativa sobrevivente e closing_tab_id igual à aba de origem. Origem e sobrevivente precisam estar presentes e distintas. Não contém título, URL, imagem ou campo de autorização. O resumo para raciocínio declara close_confirmed:false e a presença da origem; esse pacote não é evidência de fechamento nem pode substituir a observação posterior.

A transferência só ocorre no estado Executing, com a ação exata ainda pendente, autorização e admissão atuais, geração/fingerprint/revisão/expectativa correlacionados e nenhum resultado operacional registrado. Somente tab_close da própria origem pode usar esse caminho. Destino de outra tarefa ativa, contexto adulterado, pedido anterior ao consentimento/admissão ou pacote posterior de resultado não transfere a tarefa.

O Rust preserva ação pendente, orçamento, histórico, expectativa e atribuição da origem no ledger; move apenas o vínculo de aba e invalida referências DOM/URL antigas. Não passa a Planning nem declara execução, efeito ou entrega. Outro pedido executável permanece bloqueado até o recibo operacional da ação original e sua avaliação. Um ACK perdido pode recuperar o mesmo testemunho canônico enquanto a ação permanece pendente; pacote alterado, resultado já registrado ou observação nova não renova o compromisso. Essa consulta não autoriza repetir ativação/fechamento.

## Observação posterior tipada e recusa de falso sucesso

O estado fechado tab_self_close mantém closing_tab_id original e lê inventário/aba ativa após a tentativa, permitindo que a origem esteja presente ou ausente. Ele é distinto de tab_close_handover e do inventário genérico de ativação. Sua validação não concede autoridade: o serviço exige a transferência já comprometida da ação exata e uma observação do destino com geração maior, depois de receber o resultado operacional original.

Confirmação de efeito exige a sobrevivente vinculada ativa e a origem ausente; recusa de beforeunload, fechamento cancelado ou origem ainda presente não confirma efeito ou entrega, mesmo que o avaliador tente anunciar sucesso. O host físico ainda terá de comprovar destruição/remoção da view original e inventário atual, sem inferir fechamento somente de texto/pixels ou da escolha de sobrevivente. Observação da origem e o pacote de preparação como observação do destino são recusados. Pixels não compensam inventário incompatível.

O SDK exige a capacidade específica, comando fechando a própria origem, digest e pacote válidos antes do pedido; resposta/ACK são conferidos antes de promover escopo. A exceção de aba vale somente para esse recibo, com cópia defensiva e descarte de resposta antiga. O recibo de resultado conserva o action ID/geração original e o ledger continua atribuído à origem, apesar da nova aba da tarefa.

## Prova e trabalho restante

Vetores compartilhados Rust/TypeScript conferem serialização canônica, bounds, tipos distintos, presença da origem na preparação e possibilidade de ausência somente na observação posterior. Testes de serviço cobrem fechamento controlado e recusa, oito corrupções de identidade, destino ocupado, fase correta, ação pendente/budget preservados e impossibilidade de confirmar a origem ainda presente. Testes SDK cobrem capacidade ausente, resposta/ACK adulterados, contexto concorrente, cópia defensiva e ACK perdido/tardio para ativação/criação/self-close.

O round-trip SDK compilado/binário release percorre20 operações e o ciclo de self-close com recibos/inventários sintéticos. A transferência precede o resultado operacional e as barreiras de ação/efeito são preservadas. Nenhuma aba de navegador é fechada por essa prova de self-close. Criação, ativação e fechamento de outra aba têm regressões físicas separadas, sem atribuí-las a self-close.

Continuar8.2 pelo destino físico anterior ao planejamento/consentimento, preparação privada, ativação da sobrevivente, transferência e callbacks chat/CDP antes da destruição, concessão interna de fechamento e readback independente da origem. Recusa/cancelamento/falha em cada fase não autoriza replay ou sucesso. Completar também a última aba conforme a política manual existente, com término/retomada observáveis; não ocultar esse caso como indisponibilidade permanente ou mudar sua política silenciosamente. Observação/recuperação geral e OS/arquivo/PDF/clipboard/share continuam abertas.

A descoberta atual não oferece a própria aba para tab_close. Não há prova de self-close físico, UI renderizada, escolha OS, journal, modelos reais ou pacote instalado/assinado. Relatório próprio: `docs/evidence/complete-agent-architecture/native-tab-self-close-authority/validation.json`. Nenhuma tarefa/origem é promovida:18/55,37 abertas,10/40/13 e124 cenários/63 origens preservados; aceite `not-attested`.
