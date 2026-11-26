# Valores de campos sensíveis após desaparecimento — 2.6 parcial

AgentPrivateInputs conserva valores reconhecidos por isSensitiveAgentField nas observações e marcas atuais, antes de exportá-las. Inclui campo type=text com metadados de email/token/CPF e normalização de espaços. A retenção serve somente para redação: não cria entradas executáveis, referências privadas, consentimento ou autoridade de preenchimento. A mesma proteção alcança ecos em leituras seguintes, diagnósticos minimizados e URLs codificadas.

Na view física, o registro fraco existente permanece após encerrar a tarefa; destruição limpa valores e revoga assinantes. Outra view não herda os valores. Sem view anexada, a retenção fica no registro local da tarefa e clear a remove. O teto é128 valores próprios por superfície ou registro local sem view,4096bytes UTF8 por valor, com normalização podendo ocupar outro slot. Excesso bloqueia novas observações; não é truncado silenciosamente. Superfície bloqueada impede novo proprietário. O bloqueio conservador de imagem permanece enquanto existir proteção na superfície. Valores herdados por transição continuam sob os limites preexistentes, sem criar execução.

## Prova

Dez testes novos: nove falham antes;190 testes direcionados passam depois. Cobrem campo não password que desaparece, tarefa seguinte na mesma view, view independente, marca sensível, espaços normalizados, URL codificada, ausência de autoridade, teto/oversize e leitura repetida da fonte sanitizada. A suíte completa e verificadores constam em validation.json.

verify_observed_field_retention.cjs adquire observação pelo BrowserManager/AgentWorld em Chromium real. Fixture prepara email/apiToken/CPF em type=text e controle público search; remove o campo e deixa eco genérico, troca de tarefa na mesma view, depois coloca o valor em URL. No compilado anterior isolado, os três privados voltavam a aparecer e os gates de URLcopy/pageexport admitiam a fonte. A classe antiga é carregada com imports relativos ao caminho original, sem substituir a aplicação inteira; hash do snapshot vinculado ao seal anterior. Três processos atuais*quatro casos mantêm o controle público e bloqueiam os três privados em todas as leituras/gates. Nenhum provider, clipboard OS, PDF ou arquivo exportado real: o sink do modelo é JSON em memória e os gates são funções de admissão, não prova de entrega OS.

A regressão main/chat/Chromium/SDK/Rust usa planner/reviewer/orientação/consentimento controlados e flags de fixture oculta disable-backgrounding-occluded-windows,disable-renderer-backgrounding,disable-background-timer-throttling. Não prova qualidade de modelo nem UI padrão renderizada. Rust/binário permanecem iguais ao incremento native-destination-placeholders; seus545 testes/8ignorados são herdados somente nesse escopo, não reexecutados.

## Pendências

Não é detector universal de dados privados nem interceptador de toda rede ou transformação/cifra; campos sem sinal reconhecível, finalidade/destino de todas as ferramentas e o gate host simétrico de navigate ainda exigem revisão. Sem promoção de2.6 ou origem:30/55,25abertas;18implementadas/32parciais/13sem prova;124cenários/63origens;not-attested. SomenteQwen0.5B. Inventário atualizado não renova evidência histórica.
