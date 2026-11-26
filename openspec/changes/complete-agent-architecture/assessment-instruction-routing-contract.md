# Instruções por contrato de avaliação — 3.2 e 5 parciais

## Problema e correção

O prompt de efeito incluía a instrução de preencher next_requirement conforme status complete/pending/uncertain e solicitar read={reference,start_utf16,max_utf16}. Esses campos pertencem à avaliação de conclusão; o schema de efeito aceita somente effect, impact, evidence e uncertainty. O prompt de conclusão, onde a consulta estrutural pode efetivamente ser admitida, não continha aquela orientação.

A instrução de requisito seguinte e leitura foi movida para a avaliação de conclusão. Ela preserva null para complete, próximo requisito fundamentado para pending e somente observação ou null para uncertain. Referências continuam apenas de evidência e nunca alvos ou autorização. A avaliação de efeito agora pede explicitamente seus quatro campos e distingue efeito/impacto de conclusão e próxima ação.

Os caminhos local, externo, visual e reparo reutilizam seus respectivos prompts. Schemas, parsing estrito, revisão, ACK, orçamento de leitura e autoridade Rust não mudam. O modelo não recebe um novo canal ou campo de execução. Incerteza por evidência insuficiente e a separação operação/efeito/entrega permanecem obrigatórias. A correção elimina instruções contraditórias; não comprova melhoria de qualidade semântica do Qwen0.5B.

## Provas atuais

Dois testes de runtime capturam os pedidos efetivamente entregues ao modelo: ambos falham no candidato anterior, por instrução incompatível no efeito e ausência no prompt de conclusão. Depois da correção passam, juntamente com quatro variantes de citação estrutural atual/sem capacidade/escopo restaurado/epoch alterado. Os resultados completos finais constam do selo validation.json.

Três processos compilados de smoke_diagnostic_recovery_chain.cjs verificam as instruções em duas avaliações de efeito e três de conclusão por sessão, além da cadeia física preencher → ajuda prematura redirecionada → orientação → submissão única → efeito → complete. São reais chat/main, Chromium/CDP, executor, SDK, Rust e arquivo sanitizado. Planejador/revisores/consentimento/orientação são fixtures; sem inferência real, painel renderizado ou release.

O harness de leitura ampliada tinha uma suposição histórica: esperava um resultado wait aceito antes da primeira avaliação de conclusão. O runtime atual inicia reconciliação na primeira observação e pode pedir a leitura diretamente. O primeiro relatório native-structure-read marcou sucesso final, mas seu log contém fixtureError de histórico0 versus1 antes da recuperação: ele é preservado como intermediário e não aceito como prova limpa.

O harness agora verifica histórico vazio antes de qualquer operação e permite o pedido de leitura já nessa observação inicial. Exige zero chamadas ao planejador e registra qualquer erro interno de fixture, reprovando o processo ao final se houver algum. Isso conserva a checagem de falta de história inventada, sem substituir a prova de um resultado aceito do contrato accepted-effect-context; tal prova continua nos testes de runtime e relatórios próprios.

native-structure-final passa o caso estável. native-structure-regression passa dez variantes: citação com epoch alterado, escopo restaurado, estável, troca/restauração de escopo, documento mutado, shadow aberto, iframe acessível, fonte ainda cortada, limite configurado e leitura além do teto do texto geral. Todas conferem pedido/recibo aceitos no mesmo SDK/Rust, texto público sanitizado, consulta sem input/screenshot e zero chamada ao planejador. Casos com proveniência alterada não concluem; os casos de limite/indisponibilidade preservam resultado indisponível sem texto antigo. O objetivo completo e a orientação de leitura chegam ao avaliador simulado. Não se toma iframe acessível por prova de iframe inacessível ou virtualização.

## Estado e limites

27/55 tarefas concluídas,28 abertas;16 origens implementadas/34 parciais/13 sem prova;124 cenários/63 origens,not-attested. Nenhum checkbox/classificação é promovido.3.2 continua com auditoria integral de contexto, virtualização/inacessibilidade e critérios restantes;5 e os gates de qualidade real/distribuição mantêm todo seu escopo.

O binário e as fontes Rust permanecem iguais ao predecessor;534 testes Rust anteriores são evidência histórica do mesmo binário, não uma execução renovada. Fontes/compilado do runtime e harnesses mudam; provas anteriores não são renovadas por rehash. Somente Qwen0.5B, sem modelo alternativo, download, conta, commit, publicação ou habilitação de fechamento físico padrão.
