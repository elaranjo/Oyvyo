# Criação física e transferência pelo chat — 8.2/2.6 parciais

## Serviço compartilhado e privacidade anterior à navegação

`createTabForTask` recebe o recibo de admissão Rust exato do comando tab_create, mantém bloqueios manuais e usa os serviços existentes createTab, navigateTab e switchToTab. Confere origem ativa, perfil/partição, janela/proprietário/lifecycle e inventário físico completo, com espaço para uma nova aba dentro do teto de128. URL HTTP(S) válida, sem userinfo, autenticação protegida ou marcadores privados/redigidos é obrigatória. O runtime recusa também URL que sua sanitização altera ou que contém referência privada; a UI recebe origem e finalidade de navegação, sem query no metadado de destino.

Uma aba nova nasce em about:blank, em background. O callback host prepara a redação privada nessa view antes de iniciar a URL solicitada. A espera é limitada a três segundos e cancelável. Antes da navegação e da ativação, o serviço revalida a origem, a identidade física criada, o inventário anterior e a ausência de fechamento/decisão sensível ou navegação inesperada no destino. Recriar o mesmo ID não substitui a view autorizada. O limite de descoberta não invalida uma criação própria que acaba de ocupar a última vaga.

O recibo físico é consumido uma vez por view de origem, com conjunto limitado de2048 identidades; saturação recusa novas concessões. Falha antes de criar não concede efeito. Depois de criar, falha de preparação/cancelamento/substituição/mudança de contexto conserva resultado unknown e não repete nem apaga silenciosamente a aba. O serviço nunca navega para o destino solicitado quando a preparação não foi concluída e revalidada. Não há journal durável por esse conjunto volátil.

## Inventário independente e mesma tarefa

O dispatcher conserva o inventário anterior com identidades físicas e a view criada. A leitura após ativação exige os mesmos registros anteriores mais exatamente um ID novo ativo e produz o estado fechado tab_creation do contrato anterior. Não deriva entrega do ID retornado por createTab ou do sucesso de loadURL.

A descoberta de execução exige opt-in de criação além de callbacks de escopo e capacidades negociadas. A entrada real de chat/runtime fornece preparação do destino, execução compartilhada, resultado operacional único, inventário, transferência Rust/SDK e nova conexão/observação CDP. O binding de readback no destino conserva a correlação da ação na origem e o testemunho canônico da criação; consulta a inventários atuais antes/depois da coleta e recusa alteração ou falta de proveniência. Referências DOM/pixels/entradas executáveis da origem não viram autoridade no destino.

A mesma tarefa mantém orçamento/histórico, conversa, atividade e cancelamento pelo mecanismo já integrado. Avaliações de efeito e entrega continuam independentes. Cancelamento ou perda de CDP depois do efeito impede replay. Recusa/cancelamento comprovadamente anterior ao efeito permanece distinta de resultado pós-despacho desconhecido. Fechar a origem depois de transferir continua sendo fechamento de outra aba, não self-close.

## Prova e limites

`smoke_native_tab_creation_chat.cjs` entra pelo chat de produção e usa Electron, serviços compartilhados, CDP e autoridade Rust/SDK reais. Dez variantes cobrem aprovação, negativa, falha de preparação, cancelamento antes de navegar, alteração do documento em branco, substituição física com o mesmo ID, navegação pública posterior, perda de CDP, cancelamento após transferência e fechamento da origem. O receiver local verifica redação herdada antes de servir o eco privado e o harness confere ausência desse eco nos prompts e na tarefa seguinte. Replay físico do recibo não cria outra aba. A substituição e a mudança do documento são intervenções de fixture explícitas.

Planejador, avaliadores e consentimento são fixtures. Valores privados são sintéticos e semeados pelo host, sem digitação nesse harness. Recusa ou interrupção não é sucesso. A prova não atesta UI renderizada, qualidade de modelo, self-close, observação/recuperação nativa geral, arquivo/PDF/clipboard/share, diálogos OS, checkpoint ou pacote instalado/assinado. O serviço de compartilhamento continua indisponível.

Relatório próprio: `docs/evidence/complete-agent-architecture/native-tab-creation-chat/validation.json`. O incremento não fecha8.2 ou2.6:18/55 tarefas,37 abertas,10/40/13 origens e124 cenários/63 origens preservados; aceite `not-attested`. Relatórios anteriores conservam seus candidatos e limites históricos.
