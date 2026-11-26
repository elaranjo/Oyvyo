# Guarda final do compartilhamento nativo

Incremento parcial de2.6/8.2/9.2. Mantidos33/55 tarefas,22 abertas;21 origens implementadas/29 parciais/13 sem prova,124 cenários/63 origens e not-attested. Não libera compartilhamento pelo agente: sua capacidade continua indisponível porque o macOS não confirma destino e entrega.

## Defeito e correção

O serviço aguardava lease.current() e abria o menu sem reconferir sincronamente o lease, cancelamento e origem física na mesma continuação. Uma microtask podia invalidar a operação após a leitura positiva e antes do construtor/popup. O mesmo intervalo existia na publicação do resultado de fechamento. As guardas finais de exportação e clipboard não cobriam o serviço de share.

Agora o serviço confere assertCurrent, signal e o witness síncrono fornecido pelo dispatcher antes de construir o menu, antes de popup e antes de publicar o resultado. O dispatcher captura a identidade física atual com os helpers existentes de origem manual/tarefa; mudança de documento, janela, perfil ou cancelamento recusa o efeito. Não há await entre essa última guarda e o despacho. Não é uma promessa de atomicidade do SO: o construtor/adaptador e o próprio sistema ainda executam o trabalho nativo. Callback de fechamento conserva propriedade do menu e nunca vira confirmação de envio.

## Provas

Seis novos casos Vitest: três fases com variantes de lease aposentado/sinal abortado/origem alterada, controle público e duas integrações no dispatcher com troca de geração entre resolução e continuação. Quatro casos novos do componente falhavam antes (três negativos e o controle da presença da guarda).81 casos direcionados passaram; typecheck e lint passaram. A suíte integral consta do selo.

Um processo Electron com apenas o módulo antigo de share carregado reproduziu duas aberturas obsoletas, após cancelamento e alteração do witness de origem, e preservou um controle público. Três processos atuais repetiram os três casos: seis aberturas obsoletas recusadas e três controles com menu real aberto/fechado. Construtor/popup/close/callback do ShareMenu são reais; lease/origem e invalidação são instrumentação controlada. Não é um app antigo completo, entrada de chat, inferência ou troca física de aba. As duas integrações TypeScript conferem separadamente o witness físico do dispatcher.

Os menus foram dispensados programaticamente; nenhum destino foi escolhido, URL externa carregada ou dado transmitido. Não há confirmação visual do menu renderizado ou prova de entrega. Os quatro processos terminaram com código zero; pais conferiram ausência de handles antes de remover os perfis temporários.89 sujeitos compilados foram conferidos; somente native_page_share.js e page_tools_dispatcher.js mudaram, Rust permaneceu idêntico.

Falhas iniciais do instrumento (colisão do nome before com arquivo congelado e sintaxe do probe) foram preservadas. O processo de erro de carregamento foi terminado por PID específico antes de corrigir o instrumento; o parse falhou antes de criar perfil ou executar o ensaio. Os relatórios finais usam processo novo e bytes congelados atuais. Primeiro typecheck apontou import dinâmico de teste sem extensão e foi corrigido para import estático. Esses problemas de preparação não são falhas do produto nem provas nativas.

Evidência: docs/evidence/complete-agent-architecture/native-share-dispatch-guard/validation.json. Gates de qualidade, integração integral8.2, exfiltração2.6, recursos e distribuição permanecem abertos. Expectativa tipada continua pendente; modelos aprovados preservados, sem conta, publicação ou commit.
