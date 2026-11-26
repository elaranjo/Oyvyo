# Correlação de ACKs de avaliação

Incremento parcial de 1.2. Não implementa ainda o próximo requisito estruturado de reconciliação.

## Fronteira

O sidecar anuncia `agent.assessment-correlation.v1`. Os ACKs de efeito e conclusão incluem correlation com task_id, objective_revision, action_id, before_generation, generation e observation_fingerprint. Para efeito, generation/fingerprint são a observação posterior efetivamente validada pelo Rust; para conclusão, são a observação corrente. Campos nulos de ação/geração anterior são explícitos na conclusão proativa. A confirmação deriva do estado validado do serviço, não de metadados devolvidos pelo modelo.

Rust serializa o contrato tipado; a estrutura recusa campos de autoridade desconhecidos ao desserializar. TypeScript exige todas as chaves da correlação, sem extras, e compara todos os valores com o pedido. Também recusa estado de outra tarefa, estado incompatível com efeito/conclusão, status contraditório com completed ou com a avaliação solicitada e campos inesperados do ACK na capacidade negociada. Uma resposta JSON válida e request_id correlacionado não basta para aceitar outra revisão/observação.

O runtime browser exige a capacidade antes de iniciar a tarefa ou qualquer ação. O cliente de protocolo preserva a API antiga para um servidor que não anuncia a capacidade, mantendo as verificações básicas de tarefa/estado. Isso não é fallback do loop ativo: essa configuração é recusada pela negociação da automação. O protocolo permanece v2 com extensão aditiva da resposta; clientes antigos que extraem os campos existentes continuam compatíveis.

## Prova e limites

Testes Rust do serviço conferem a correlação serializada de efeito e conclusão proativa; o teste de tipo cobre round-trip e campo de permissão forjado. Testes do cliente trocam tarefa, revisão, ação, gerações, fingerprint, estado e decisão e removem/adicionam campos em ambos os ACKs. Outro teste exercita API legada sem a capacidade; o runtime recusa essa ausência antes de startTask/despacho. O smoke integrado com binário release atualizado prova o caminho real Rust→Node, preservando os limites de modelos/providers declarados.

A correlação confirma qual avaliação Rust aceitou. Ela não qualifica o julgamento de um provider real, não transforma sucesso operacional em entrega e não elimina mudanças posteriores do documento. Próximo requisito/ação de pending, investigação de uncertain, reconciliação/recuperação completas e contratos de todos os demais ACKs ainda são trabalho pendente de 1.2/5.3/6.x. A tarefa 1.2 permanece aberta.
