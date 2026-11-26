# Redação privada entre tarefas na mesma view — incremento de2.6

## Falha corrigida

O incremento private-input apagava os valores do contexto ao finalizar a tarefa e conservava apenas um booleano de bloqueio de imagens por view. Uma tarefa seguinte não herdava os valores usados para redigir observações: um campo genérico preenchido ou seu eco textual podia voltar ao contexto do modelo sem redação. A prova anterior de imagem bloqueada depois de limpar o campo não cobria esse caso. Esta revisão substitui o WeakSet descrito no contrato anterior por uma proteção privada vinculada à vida da view.

## Propriedade e ciclo de vida

Um WeakMap host-only associa cada objeto físico WebContents à proteção de redação, com perfil/aba fixos. Valores efetivamente resolvidos para despacho são retidos nessa proteção, nunca suas referências executáveis ou aprovação. A próxima tarefa herda somente conhecimento para redigir texto/campos/marks/estrutura/feedback e para bloquear imagens; hasValues continua falso e uma referência antiga não resolve. Reutilizar um valor para execução exige nova atribuição explícita, referência da tarefa atual e consentimento/escopo vigentes.

O main associa o contexto à view antes de preparar a instrução, cobrindo também ecos conhecidos em uma nova mensagem. O armazenamento executável da tarefa continua sendo limpo no final. Os valores da proteção permanecem apenas em memória até a destruição da view; navegação e término da tarefa não os apagam, pois a página pode preservar ecos/pixels. Não é memória de experiências, journal, persistência nem um cache global por URL.

A proteção limita-se a128 valores distintos de até4096 bytes por view (até512KiB de conteúdo UTF-8, além do overhead). Atingir o teto recusa a próxima resolução privada antes de entregar o comando, sem evictar silenciosamente os valores necessários à redação. Valores duplicados não consomem outra posição. O limite de32 valores por tarefa permanece. Isso mantém a memória limitada sem liberar um segredo anterior como texto público.

Um único listener de destruição por view revoga os donos ativos e apaga os valores. Encerrar uma tarefa remove apenas seu callback; a proteção continua ativa para a próxima. Falha de um callback não impede revogação dos demais. Views destruídas ou reatribuídas a outro perfil/aba são recusadas. Nova view física não herda dados mesmo com os mesmos IDs lógicos. Estado privado não é enumerável/serializável e é elegível a GC com seu objeto físico.

## Evidência

Quatro testes novos verificam: campos e ecos retidos entre tarefas sem herdar execução; destruição com múltiplos donos e erro de callback; recusa de reatribuição física de perfil/aba; teto entre128 tarefas sem acumular listeners. O teste existente de imagens confere a permanência do listener até destruir a view. Dois casos adicionais verificam segredo igual a uma referência e segredo que contém referência com prefixo/sufixo: spans privados completos ou truncados são redigidos antes de separar referências, preservando apenas os tokens executáveis da tarefa atual. Um teste adicional do handler de chat confirma a associação antes do roteamento: uma nova mensagem e uma resposta refletindo o marcador anterior são redigidas sem criar referência executável.

O smoke private-input estendido insere um marcador por CDP/Rust aprovado, o mantém no campo e num eco de texto/canvas, encerra o contexto executável e inicia outra tarefa real de leitura. A segunda tarefa conclui pelo recibo público sem preencher ou enviar dados; observações/pedidos ao planner/retornos inspecionados não contêm o marcador. Limpar o campo ainda não libera imagens. Permanecem as provas de recusa/destino incompatível sem despacho. O mesmo percurso nativo foi repetido com um segredo sintético contendo a sintaxe reservada com prefixo/sufixo, sem vazar o valor em feedback ou instruções. Planner e avaliações são sintéticos, host TypeScript é de fonte e o registro de perfis do main é substituído pela fixture; não é avaliação real de modelo nem app instalado.

## Escopo restante

Esta correção fecha a lacuna entre tarefas descrita acima, não a tarefa2.6 inteira. Reconhecimento geral/inputs ambíguos, outras fronteiras de navegação/formulário/clipboard/arquivo/compartilhamento, exports e dados legados ainda precisam de seus critérios e provas. Journal/restore privado, qualidade real e distribuição também continuam pendentes. Sem promover checkboxes/origens:17/55,10 implementados/40 parciais/13 sem prova; aceite not-attested.
