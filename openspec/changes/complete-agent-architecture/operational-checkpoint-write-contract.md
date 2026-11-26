# Gravação operacional sanitizada pelo host — 7.3–7.5 parciais

## Caminho instalado

A operação negociada `agent_checkpoint`/`agent.checkpoint-write.v1` liga o produtor nativo ao journal tipado por `AgentService.operational_checkpoints`, instalado no bootstrap do sidecar. São23 operações com ACK; protocolo v2 preservado. Não há operação/capacidade nova de restauração nem chamada automática pelo runtime nesta etapa.

Prepare valida proprietário/perfil/escopo e produz um hash do envelope Rust, destino e textos originais ordenados. Retorna ao host somente metadados e os textos que precisam ser minimizados; não abre diretório, arquivo ou banco. Referências privadas aposentadas são retiradas da projeção e declaradas como informação perdida. O hash inclui também os textos originais, portanto trocar a identidade de uma referência não passa despercebido mesmo que ambas virem a mesma marca redigida.

Commit aceita somente a mesma vinculação, hash/revisão e vetor fechado de textos sanitizados. Rust refaz a projeção atual, confere o hash, recoloca os textos via produtor tipado e conserva orçamento, estágio, ledger, escopo e histórico próprios. O host não fornece um estado de execução, comandos, aprovação, alvo ou orçamento substitutos. Quantidade/tamanho/versão/campos extras/referências velhas são validados antes de abrir o journal. O minimizador é código confiável do host, nunca uma chamada de modelo para reescrever o objetivo.

O modo é explícito: normal aponta para o arquivo fixo `profiles/<profileId>/agent-operational.sqlite3` de um diretório de perfil já criado pelo host; privado usa somente SQLite em memória, por perfil/partição `private:<sessionId>`. O writer não cria nem recria perfis. O primeiro prepare fixa o destino daquela tarefa e rejeita mudança normal↔privado ou de partição. Até32 vínculos/journals, sem expulsar pendências. Arquivos/links não pertencentes ao escopo são recusados.

Depois do CAS, o writer rele o registro e confere revisão/conteúdo/hash antes de responder. Uma repetição exata após perda do ACK retorna a mesma revisão: é retry de metadados, sem repetir ação. Texto diferente, revisão antiga ou fonte alterada são recusados. A preparação normal após reinício não reconstitui tarefa nem assume identidade de um checkpoint antigo.

Cancelamento de pedido é registrado pelo reader e conferido antes de processamento/escrita e após commit. Cancelar apenas a chamada pode deixar commit confirmado em disco mas sem recibo aceito; o caller deve reconciliar metadados. Cancelamento da tarefa antes do commit invalida a fonte; mudança do flag durante escrita é detectada e tenta selar uma cópia Cancelled, sem responder sucesso ao caller antigo. Falha dessa gravação continua erro, nunca aceite ou autorização para replay. A selagem da corrida é exercitada por hook de teste, não por shutdown completo do produto.

## SDK e privacidade

`writeTaskCheckpoint` exige minimizador síncrono e guarda de proprietário que retorne exatamente true. Copia o destino antes de awaits, confere tarefa/revisão/geração/fingerprint e cancelamento antes/depois de cada etapa, minimiza todos os textos e retira referências opacas. Não há minimizador identity padrão. Retorna somente recibo sanitizado; textos de preparação não entram em caches/diagnóstico/eventos.

A família da resposta, fase, escopo, destino, hash e revisão são conferidos antes de promover ACK, recuperação ou eventos anexos. Expectativas pendentes guardam apenas correlação, sem os textos. Chamada sem capacidade/proprietário, minimizador falho, orientação/revisão/partição alteradas e resposta tardia não publicam recibo aceito. Uma guarda do host é precondição; ela ainda precisa ser ligada às referências físicas e ao registro privado reais no caminho do chat.

## Prova atual

Nove testes Rust do broker cobrem preparação sem arquivo, somente textos minimizados em disco, nonce alterado, fonte/escopo obsoletos, troca de modo, CAS/retry, privado com root de disco inacessível, fonte cancelada, cancelamento durante escrita, contrato/ACK e perfil removido sem recriação. A suíte de projeção/journal anterior permanece.

Testes SDK conferem minimização, capacidade, guarda síncrona, cancelamento/revisão/posse entre etapas, cópia de argumentos e negativa de respostas adulteradas antes de ACK/eventos. O probe `verify_agent_checkpoint_write.cjs` usa SDK/binário/SQLite reais e leitura Python independente: digest igual ao payload em disco, valor sintético e referência ausentes, retry exato, fonte alterada recusada, banco normal preservado após restart e journal operacional privado descartado. Após restart, o probe cria uma tarefa nova no modo privado; não é restauração do AgentTask. O roundtrip geral inclui snapshot inicial, WaitingApproval e Executing, preservando ação/consentimento/orçamento com planejador/recibos sintéticos e sem ação de browser.

## Integração restante obrigatória

O runtime/chat ainda não chama esta API nas transições de execução. Faltam vincular modo à criação/admissão da tarefa, fornecer o minimizador do `AgentPrivateInputs` vivo e a guarda física real, persistir antes/depois dos dispatches/avaliações, e tratar erro/prazo/retry como veto seguro à próxima ação. A reserva de despacho de ações de página ainda não é durável. Não habilitar esses hooks parcialmente em um fluxo que já possa executar sem a gravação necessária.

Também faltam listagem/decisão explícita/IPC/UI de recuperação, instalação atômica do AgentTask/cancelamento/posse, nova observação acima do piso e reconciliação de resultado incerto. A API de escrita não anuncia essas capacidades.

O isolamento privado deste incremento cobre somente o journal operacional. A criação atual de tarefa ainda abre memória L2/sessão pelo caminho normal sem um modo de recuperação vinculado no agent_start. Resolver esse caminho e o descarte durante encerramento privado antes de alegar execução privada inteiramente em memória. Não usar a prova de reinício do writer como prova de lifecycle privado completo.

Exclusão de perfil, encerramento privado, drenagem, retenção/descarte de vínculos e shutdown ainda precisam dos hooks do host e da revogação de writers. Não recriar diretório resolve uma corrida, não toda essa integração. Após escrita em andamento, revogação da guarda impede publicar sucesso, mas pode haver metadados já duráveis; teardown deve aguardar/reconciliar antes de remover contexto. O limite de vínculos não substitui política de retenção.

Manter fechamento físico padrão desativado no main. Todas as37 tarefas abertas preservam os critérios, incluindo modelos reais, E2E de crash/OS, distribuição e desempenho. Relatório em `docs/evidence/complete-agent-architecture/operational-checkpoint-write/`;18/55,124 cenários/63 origens,10 implementadas/40 parciais/13 sem prova e aceite `not-attested`. Revisão de proposal/design/tasks continua separada, sem aplicação deste incremento.
