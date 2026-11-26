# Continuar5.1 sem redefinir o escopo

A expectativa tipada está aprovada, na mesma change e com Qwen0.5B. Não perguntar novamente. Não repetir o produtor de clipboard reprovado. Não modificar evidências seladas.

Este incremento implementa Host para AgentTask. O planejamento ainda não chama esse Host, e a capacidade tipada não é anunciada. Integração ator/SDK/runtime continua obrigatória. Não atribuir validade física do browser à última observação aceita pelo ator: o dispatcher ainda deve conferir escopo físico antes do efeito.

A próxima etapa deve transportar fatos tipados públicos de controles com vínculo à janela observada: os DOMNodePayload atuais só permitem Value abaixo128UTF16; nome/actionability/description não provam textContent nem booleanos. Preservar IDs efêmeros/uniqueness e minimização do host. Registrar recursos nativos observáveis antes da admissão, sem confundir ausência de recibo com estado do clipboard/arquivo; resolver referências privadas efêmeras com escopo e reentrada quando ausentes. O atual Host recusa esses casos; isso não é suporte completo ou política final para páginas mistas.

Depois conectar Proposal ao parser/ação/expectativa/binding nativos e SDK privado negociado, manter consumo único/repetição/orçamento, recuperar histórico sem converter thought antigo em predicado. Revalidar contexto antes de alocar/confirmar action_sequence. Caso use bind(&task,...), não mutar task por dentro do closure imutavelmente emprestado: gerar ID após validar e confirmar o contador de forma atômica no ator, sem awaits até a admissão. Não habilitar rollout parcial que trate recusas temporárias como contrato completo.

Logs válidos: rust-full-final.log (493sidecar+135core=628,9ignorados),audit-tests.log (8),audit.log,matrix.log,openspec.log. rust-targeted.log/rust-before-rule-fixture-fix.log são a tentativa inicial reprovada de fixture; rust-before-import-fix.log é erro de importação. Não contabilizar nenhum deles como prova final. TypeScript4746/235 é herdado do selo typed-expectation-contract;nenhum TS mudou.89compilados/release permanecem iguais e não foram reconstruídos por este incremento.

Status33/55,21/29/13,129cenários/63origens,not-attested.5.1 e todos os gates originais continuam abertos no escopo correspondente.
