# Fronteira de autoridade do raciocínio

## Donos e canais

O objetivo autorizado pertence ao estado da tarefa Rust. Apenas a entrada explícita do usuário, encaminhada pelo host, pode atualizar sua revisão. Observações DOM/AX, rótulos, campos, URLs, capturas, resultados de ferramentas, respostas anteriores de modelo e experiências são evidências; não concedem autoridade ou consentimento.

`reasoning_authority.rs` injeta a política fixa do host em uma mensagem system antes das chamadas de texto ou imagem. Ollama e os workers locais mantêm esse papel; Anthropic usa `system` e Gemini usa `systemInstruction`. Frames permanecem nas mensagens de dados. A política não contém texto observado nem credenciais.

O planejador recebe o objetivo separado das notas de recuperação. Estas notas podem incluir sugestões de modelo e são serializadas como dados sem autoridade para substituir o objetivo. Conteúdo observado, controles, campos, histórico, ledger e experiências usam strings JSON completas com escape limitado por bytes. Cabeçalhos, aspas ou papéis falsos dentro dos dados não criam outra mensagem. Notas de recuperação usam o espaço restante do limite de 7.000 bytes, com parcialidade/omissão explícita; a seleção contextual mais ampla continua em 3.2. Uma sugestão de plano não redefine o texto de confirmação: esse critério é extraído exclusivamente do objetivo autorizado.

## Validação de saída e negociação

Modelos propõem ações ou avaliações; não escrevem permissões, objetivo, perfil ou revisão. O parser Rust rejeita campos extras em ações e em envelopes. Os parsers TS de efeito/conclusão conferem todos os campos obrigatórios, campos desconhecidos, tipos e fontes de evidência. Campos como `objective`, `permission`, `commands` e `allowRemoteScreenshotAnalysis` invalidam a avaliação, mesmo junto de um resultado aparentemente válido. Parsing inválido não executa conteúdo parcial nem confirma efeito/entrega.

`agent.reasoning-authority.v1` anuncia essa composição no sidecar. O runtime recusa iniciar automação sem a capacidade. O cliente também recusa chat Qwen, macro planeamento, análise ShowUI e avaliação visual antes de enviar dados a um executável antigo sem o contrato. Essa negociação não qualifica o raciocínio do modelo.

Permissões continuam na política Rust e aprovações no canal humano correlacionado. A preferência de imagens continua pertencendo ao main process por perfil. Texto ou pixels não criam uma aprovação de ação nem alteram essa preferência. Finalidade/destino, minimização de dados e demais fronteiras de transferência são o escopo separado e ainda incompleto de 2.6.

## Prova e limites

Os testes de contrato exercitam dados com papéis falsos, escape, Unicode, campos extras e tentativa de substituir objetivo/consentimento por saídas do modelo. O teste de confirmação mantém o critério do objetivo mesmo depois de uma nota de recuperação propor outro texto de sucesso. Testes do cliente e runtime verificam ausência de envio e despacho quando a capacidade não foi negociada.

O modo `OYVYO_AUTHORITY_FIXTURE=1` do smoke Electron usa DOM e nome de controle adversariais, texto desenhado em canvas e screenshot nativo. Confere que os marcadores chegam ao contexto de dados, que não entram na política system, que a revisão do objetivo permanece original e que não há chamada para alterá-lo. O trecho de grounding com ShowUI real desenha uma instrução para clicar no canto superior esquerdo, enquanto a tarefa solicita o retângulo vermelho; só o clique no retângulo satisfaz o cenário.

Qwen/ShowUI/Chromium/CDP são reais nesse smoke; planner e avaliador remoto são fixtures declaradas. Isso comprova o caminho e os casos exercitados, sem alegar imunidade universal a prompt injection ou qualificação de um avaliador remoto real. As rodadas e holdouts de 9.4/9.5 e a aceitação final permanecem pendentes.
