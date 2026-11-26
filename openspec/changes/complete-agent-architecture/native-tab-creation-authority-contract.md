# Autoridade de criação de aba — 8.2 parcial

## Identidade nova, não somente ativação

`agent.native-tab-creation.v1` estende a operação existente `agent_transition_tab`, sem criar outro controlador ou aumentar as20 operações do protocolo. O estado nativo fechado `tab_creation` contém `previous_tab_ids`, `tab_ids`, `active_tab_id` e `created_tab_id`. Não contém URL, título, instrução ou valor de página. As listas são completas para a janela/perfil, não projeções do allowlist limitado do planner.

O consumidor exige IDs únicos/válidos, até128 abas posteriores, origem presente no inventário anterior, exatamente um ID novo, igualdade entre conjunto posterior e anterior mais ID criado, e o ID criado como ativo. ID já existente, origem ausente, duplicata, alteração adicional ou aba criada sem estar ativa não autoriza transferência. O host ainda precisa produzir e vincular esses inventários a uma criação física; um pacote sintético não comprova esse efeito.

## Mesma autoridade e barreira de efeito

Somente a pending_action Rust `tab_create` autorizada/admitida, com digest exato e recibo operacional dispatched/succeeded, pode usar esse pacote. `tab_activate` não aceita `tab_creation`; `tab_create` não aceita um pacote simples de ativação. Perfil/janela/revisão, geração/fingerprint, action ID e expectativa continuam correlacionados antes de mudar o vínculo da tarefa. Destino com outra tarefa ativa é recusado.

A transição mantém tarefa, histórico, orçamento e proveniência da origem. Nova observação do destino e avaliação de efeito são obrigatórias; observação da origem é rejeitada. O testemunho canônico da criação é preservado: alteração posterior de inventário anterior ou posterior não renova ACK nem confirma o efeito. Um pedido idêntico pode recuperar o recibo antes de nova observação sem executar criação. Falta de observabilidade continua incerta e não confirma entrega.

No SDK, criação exige a capacidade específica; pacote, comando, digest e resposta/ACK são conferidos antes de promover estado. A exceção de aba só é aceita com recibo correlacionado da mesma tarefa. Resposta perdida/tardia não restaura escopo antigo. O resumo de raciocínio expõe ID criado, contagens e presença relevante, mantendo as listas completas fora do prompt limitado.

## Prova e continuidade

Vetores compartilhados conferem validação, serialização canônica e digest Rust/TypeScript. Testes negativos cobrem inventário incompleto, ID reutilizado, origem ausente, duplicatas, aba fora de foco, alteração após commit, campos extras e capacidade ausente. O serviço Rust percorre proposta HTTP de fixture → autorização → admissão → recibo → transferência → observação → avaliação → conclusão tanto para ativação quanto para criação. A URL de criação pertence ao objetivo explícito; não enfraquecer a guarda de recuperação que recusa destino sem base no objetivo/evidência.

O round-trip do SDK compilado/binário release percorre as20 operações e o ciclo de criação com inventário/recibos sintéticos. Não cria uma aba de navegador. Regressões físicas de ativação/fechamento são provas separadas e não devem ser atribuídas à criação.

Continuar8.2 pelo serviço físico de criação compartilhado e sua preparação privada antes de navegação/transferência, inventários reais anteriores/posteriores, descoberta negociada, callbacks do chat/runtime, CDP/readback do destino, cancelamento e resultado incerto sem replay. A descoberta atual continua sem `tab_create`; o novo contrato não habilita execução física, self-close, observação/recuperação geral, OS/arquivo/PDF/clipboard/share ou journal. Nenhuma tarefa/origem é promovida:18/55,10/40/13;124 cenários/63 origens preservados; aceite `not-attested`.
