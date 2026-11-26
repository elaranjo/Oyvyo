# Rota terminal opt-in no runtime — 8.2/5 parciais

## Descoberta e despacho

O runtime só oferece close-window da única aba quando dispõe dos contratos/capacidades Rust terminais, do hook de preparação do host, do método terminal do dispatcher e de um finalizador explícito. O chat de produção ainda não fornece esse finalizador: sua descoberta padrão continua bloqueada. Uma função de fixture não constitui prova de durabilidade ou prontidão do finalizador real.

A descoberta captura política/revisão, identidade física e navegação da aba antes de planejar. O comando próprio terminal não entra no executor genérico nem no caminho de transferência para sobrevivente. O dispatcher exige contexto/allowlist e recibo de admissão Rust, revalida a proposta e chama o serviço físico/coordenadores existentes. Só após ACK preparado aceito o runtime invoca a selagem do chat e encaminha o sinal da proteção para a execução/avaliações. A checagem física suporta lifecycle closing sem transformar esse estado em uma isenção global.

Até preparar, a atualidade exige página/escopo/atividade compatíveis. Depois da selagem não se consulta outra página: o coletor e o permit vigiam a view original; a revisão/geração e cancelamento continuam conferidos. Negativa anterior à preparação pode descartar a ação. Preparação incerta, testemunho perdido ou falha depois do despacho não retornam ao loop para repetir fechamento. Uma falha não é atribuída automaticamente a queda de sidecar.

## Registro e avaliações independentes

`reconcileTerminalWindow` registra a evidência nativa observada e executa pedidos separados de efeito e objetivo original. O modelo recebe objetivo/expectativa sanitizados, resumo histórico parcial limitado e testemunho nativo atual. Não existe after-page, geração inventada, screenshot ou DOM posterior. A fonte anterior é explicitamente histórica e parcial; uma operação fechada não representa resposta, síntese ou arquivo entregue.

Os pedidos local/externo levam schema JSON fechado. Objetivo/expectativa truncados são declarados e impedem conclusão completa; o recorte histórico é sempre declarado parcial. As respostas JSON têm campos fechados; o runtime carimba assessor/etapa e confere o contrato antes de enviar ao Rust. Falha/invalidação/tempo excedido conserva uncertain. Um avaliador externo textual configurado pode ser consultado quando o local falha ou permanece incerto; uma resposta local incerta válida é preservada se o externo falhar. Não há envio de imagem nesse caminho. Cada chamada tem limite e o sinal do host invalida respostas tardias; isso não atesta interrupção física de toda inferência subjacente ou os gates gerais de recursos4.7.

Rust aceita o efeito consumindo a ação uma vez; a entrega é uma avaliação posterior independente. Complete exige efeito confirmado e fechamento físico. Se um avaliador tenta concluir após efeito incerto, o host envia uncertain compatível com o contrato, sem promover conclusão inválida. Pending conserva o requisito seguinte no core e suspende; não o executa sem contexto novo. A etapa do fechamento registra seu próprio efeito, independentemente da entrega pendente/incerta. O retorno público distingue completed de suspended e não executa finish artificial.

## Finalização e fronteira de aceite

O finalizador recebe somente metadados tipados: escopo/ação/digests, fato closed, resultado operacional, efeito/impacto, objetivo, estado terminal e orçamento usado. Não recebe página, URL, instrução original, referências privadas ou texto livre do requisito seguinte. Sua cópia não permite alterar o recibo retornado. O runtime só retorna o recibo finalizado depois que esse callback termina; falha/timeout não produz retorno de sucesso da integração.

O callback real ainda precisa integrar persistência/recuperação normal, memória privada, saída terminal segura e política de teardown quando a escrita falha. A existência da callback e o estado Completed do core, isoladamente, NÃO comprovam durabilidade ou entrega visível. O main não o instala nesta etapa; não habilitar a descoberta padrão por essa prova. App.shutdown/quit, falhas de finalização e continuação devem ser comprovados antes dessa liberação. Journal7.3–7.5 mantém seu escopo próprio.

## Provas

Dez testes de reconciliação conferem efeito/objetivo separados, requisito pendente, fallback textual, rejeição de campos de autoridade, janela viva não confirmada, cancelamento/resposta tardia, invalidação, deadline e falha do finalizador. Os testes de dispatcher existentes continuam com descoberta padrão compatível.

`smoke_terminal_window_runtime.cjs` entra em handleChatInput e delega ao runBrowserTask real, injetando apenas o finalizador de fixture. Usa BrowserManager/CDP, observação isolada, percepção/estrutura, SDK/Rust, selagem/proteção de chat e coordenadores reais. Planejador, avaliadores e aprovação são fixtures; os metadados finais ficam em memória. Oito casos: normal, privado, síntese pendente, JSON malformado, efeito/objetivo incertos, fallback externo, recusa e cancelamento durante avaliação. Resultados:3 Completed,3 Suspended,1 Failed por recusa,1 Cancelled. O caso pendente não entrega síntese inventada. Todos mantêm zero TASK_OBSERVATION e zero agent_observe após a destruição; limpeza visual não é contada como observação de documento. Mutação manual e permit forjado permanecem bloqueados.

Não há runtime de tarefa substituído, mas os modelos e o finalizador são fixtures. A prova não atesta qualidade real, interface renderizada, pacote instalado, persistência ou continuação. Manter18/55,37 abertas,10/40/13 e aceite not-attested até cumprir todos os critérios obrigatórios.
