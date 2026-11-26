# Aceitação de efeito e conclusão antes de promover metadados — incremento de 1.2

O pedido pendente guarda apenas os primitivos de correlação e a decisão esperada: tarefa, revisão, ação, gerações, fingerprint, completed e status. Não retém outro exemplar de texto, citação ou imagem. A expectativa é extraída do mesmo payload serializado pelo método público.

Na recepção, depois de conferir a família da operação e a forma básica do estado, o SDK valida efeito/conclusão antes de adotar ACK, recuperação ou eventos. Efeito exige estado Planning; conclusão exige completed idêntico ao pedido e estado Completed ou Planning correspondente. A versão v2 exige status conhecido e idêntico ao pedido. Quando negociada, a correlação tem campos fechados e valores exatos. A validação pública reutiliza a mesma função; o contrato legado sem correlação/v2 mantém as regras opcionais existentes e não habilita o runtime ativo por si só.

Uma resposta inválida rejeita o pedido e não altera o contexto aceito nem aplica lifecycle anexado. O SDK não presume que o produtor fez rollback nem autoriza replay da ação; o host preserva seu tratamento de erro/reconciliação/cancelamento.

Prova sintética: 26 variantes adulteram a resposta somente depois da construção de ACK/recuperação válidos. Conferem rejeição e manutenção do contexto anterior/estado ready, cobrindo IDs, revisão, gerações, fingerprint, ausência/campos extras, estado, completed e status. Desativar apenas a validação antecipada, preservando a conferência pública, faz 22 falharem por promoção indevida; quatro já são barradas por validações genéricas anteriores. A mutação é restaurada antes das verificações finais. Isso demonstra a diferença entre rejeitar o retorno e aceitar seus metadados antes de rejeitá-lo.

1.2 permanece aberta: revisar as demais fases/decisões (pausa, ajuda, retomada, autorização, descarte, resultado e cancelamento), observação e negociação/round-trip integral. Nenhum cenário congelado, modelo escolhido, gate de qualidade real, persistência ou distribuição foi alterado.
