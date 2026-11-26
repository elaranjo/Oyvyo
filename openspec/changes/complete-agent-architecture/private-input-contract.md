# Entradas privadas por referência — incremento de 2.6

O host extrai atribuições explícitas de credenciais/PII e formatos reconhecíveis de credenciais antes do roteamento de intenção. O texto de raciocínio recebe referências opacas `[private-input:v1:<32 hex>]`; o histórico/UI recebe rótulos de tipo e ordinal. Valores ficam em campos privados de um objeto volátil, cuja serialização é omitida. Não há download, gerenciador de senhas, inferência de detector ou garantia universal de reconhecimento de segredos.

Limites de entrada: texto de até64KiB,32 valores distintos e4096 bytes UTF-8 por valor. Valores com espaços exigem aspas; aspas incompletas/escapadas ambíguas são recusadas antes do transporte. Bearer, formatos reconhecidos de chave/JWT/PEM e atribuições password/senha/token/email/telefone/endereço/documentos são protegidos. Userinfo de URL é removido, sem virar autorização de navegação autenticada. Dado arbitrário sem indicação reconhecível permanece uma lacuna de2.6.

`agent.private-input.v1` é uma capacidade adicional de protocol.v2, sem nova operação. O runtime recusa tarefa privada antes de iniciar se ela estiver ausente. A política contextual Rust só aceita referência exata em type/select, impõe Sensitive/Ask mesmo com allow genérico e preserva deny explícito. Referência embutida, versão desconhecida ou propósito diferente é negado. O host também exige a capacidade e a decisão Sensitive/Ask.

Após aprovação correlacionada e os checks existentes de observação/alvo/destino/escopo, apenas o executor recebe uma cópia do comando com valor resolvido. A proposta original, inclusive seu valor opaco, permanece no recibo nativo estrito. A resolução exige tarefa/perfil/aba correspondentes, alvo positivo e origem HTTP(S) inicial igual à origem atual, do campo e do formulário/destino. Transferência privada entre origens é recusada neste incremento; não constitui suporte ao consentimento geral de transferência entre origens.

As fronteiras de observação/marks/estrutura redigem também os valores conhecidos em controles sem semântica sensível e ecos. Preservam testemunhos privados de interação e a identidade da observação sanitizada. Progress, resultados, erros e logs são minimizados; apenas o comando privilegiado de execução transporta o valor bruto. Históricos usados por conversa direta também passam pela redação.

Depois de tentativa de entrega privada, a view física fica marcada por WeakSet para bloquear imagens, inclusive após limpar o campo ou iniciar outra tarefa: a página pode manter o valor em canvas/pixels. A marca só desaparece com descarte/GC da view, não com nova tarefa ou navegação na mesma view. Esta restrição conservadora não afirma inspeção dos pixels nem remoção do valor da página. Contextos fornecidos pelo main vigiam destruição; contextos isolados sem view física só mantêm a marca local.

Cancelamento revoga a resolução imediatamente, mantendo os valores transitoriamente para redigir resultados tardios. A finalização limpa o contexto e seu listener. Suspensão na mesma sessão retém o contexto em memória; destruição da aba o revoga. Isso não implementa journal/restore, migração de checkpoints antigos ou reutilização da aprovação após reinício.

## Prova e limites

Testes de unidade/runtime/chat verificam referências, serialização, escopos, recusa, capacidade ausente, valores refletidos, parser, limpeza de listener e bloqueio da view. O teste Rust confere prioridade de deny, ask sobre allow e rejeição de propósito/formato.

`src/scripts/smoke_private_input.cjs` usa Chromium/CDP reais, host TypeScript de fonte e release Rust explícito em perfil temporário. A fixture loopback e avaliações textuais são sintéticas. Ela confere uma inserção CDP com evento trusted, ask nativo mesmo sob allow, recusa sem despacho, destino de outra origem sem despacho/requisição, recibo com referência original e ausência do marcador nos canais inspecionados. Um canvas conserva pixels após limpar o campo, e outro contexto na mesma view continua bloqueando imagens. Não exercita o registro de perfis do main nem um modelo real; o handler de chat é provado separadamente por teste simulado.

O incremento não fecha2.6: reconhecimento geral/entradas ambíguas, todas as fronteiras de navegação/formulário/clipboard/arquivo/compartilhamento, canais e exportações restantes, logs/dados legados e dados necessários após restart continuam exigindo prova própria. Também não fecha7.x,9.x ou aceite/distribuição. Mantidos17/55 e classificações10/40/13.
