# Ativação física compartilhada e entradas privadas — 8.2/2.6 parciais

## Serviço de ativação

`activateTabForTask` reutiliza `switchToTab`, sem forjar remetente IPC ou desligar bloqueios manuais. A entrada confere recibo de admissão Rust, ação/digest/escopo exatos, origem ativa, perfil/partição/janela/lifecycle de ambas as views e alvo ainda elegível. O callback é reavaliado depois da espera. Aba de autenticação protegida, fechando ou com decisão sensível/beforeunload pendente fica excluída. Fixação não impede ativação. Recibos já utilizados ficam em um conjunto limitado por view de origem; repetição é recusada mesmo depois de voltar à origem. Saturação recusa novas concessões, sem diário durável.

O dispatcher guarda o testemunho físico/navegação/URL antes de planejar e o confere antes/depois da admissão e imediatamente antes do efeito. Mudança de alvo, contexto, orientação ou cancelamento impede o efeito quando detectada nessas fronteiras. O serviço informa dispatched; não transfere sozinho a tarefa nem confirma seu objetivo.

A ativação é opt-in interno em `prepareTaskToolContext`/`getTaskToolExecutionCapabilities`. Esse argumento informa prontidão da integração host, não é aprovação nem campo enviado pelo modelo. O caminho atual de chat usa o padrão desativado e continua sem oferecer tab_activate. Toda execução opt-in ainda exige proposta, consentimento e admissão Rust atuais. Não habilitar o planejamento do chat antes de completar os callbacks correspondentes.

## Inventário após o efeito e transferência

`observeTaskTabTransition` aceita somente a identidade da ativação admitida registrada na view de origem. A leitura posterior usa o registro real da janela, propriedade/lifecycle consistentes, identidade física do alvo e estado ativo atual. Registro ausente, alvo substituído/movido/inelegível ou outra aba ativa retorna unavailable. O pacote não contém título, URL, texto ou valor privado.

Mudança de documento antes do efeito invalida o testemunho. Depois da ativação legítima, uma navegação pública da mesma view pode produzir documento atual diferente: isso não inventa alvo novo nem impede constatar qual aba está ativa. A transferência Rust continua exigindo o inventário exato; o destino precisa ser novamente observado por CDP e avaliado, sem transportar referências DOM ou pixels antigos. Navegação para autenticação protegida continua inelegível.

O componente de prova percorre serviço físico → inventário → recibo operacional → transição Rust da mesma tarefa → conexão CDP de destino → nova observação → efeito → conclusão. Usa o contrato20-op existente. A prova não liga os callbacks da entrada chat nem adiciona criação/fechamento da própria aba.

## Referências privadas não mudam de autoridade

Cada entrada privada passa a guardar seu perfil, aba e origem de criação. `bindOrigin` só completa origens inicialmente ausentes no contexto correspondente. `resolveCommand` exige tanto o escopo físico atual quanto o escopo daquela referência. Uma referência da origem não libera seu valor na aba de destino, mesmo na mesma origem web e com consentimento genérico. Novo fornecimento explícito do mesmo valor no destino cria outra referência, priorizada no texto preparado; não reaproveita a autoridade anterior.

`rebindAfterTabTransition` é uma entrada host usada depois do recibo Rust aceito e da conferência externa do registro físico. Ela mantém a mesma tarefa/perfil, troca a assinatura de destruição para a nova view e conserva redação das entradas e superfícies anteriores. Fechar a view antiga não revoga a tarefa transferida; destruir a atual revoga. A superfície antiga continua protegida para tarefas subsequentes. Valores herdados usados somente para redação ficam limitados a256; exceder esse teto recusa a troca antes de perder a assinatura atual. Clear/revogação e serialização continuam sem exportar o conteúdo privado. A retenção é volátil, não checkpoint.

A proteção de imagem permanece conservadora após exposição anterior. O helper não concede autorização Rust, não escreve no browser e não infere informação removida. Sua ligação aos callbacks de chat ainda é necessária.

## Prova e continuidade

`smoke_native_tab_activation.cjs` usa abas criadas pelo serviço de produção, Electron, BrowserManager/CDP isolado, SDK compilado e binário Rust release. Há11 casos: três ativações (normal, flag pinned de fixture, navegação pública posterior) e oito negativas/cancelamentos, incluindo mudanças de origem/alvo e cancelamento antes e depois da admissão. Três casos admitidos são barrados antes do efeito físico. Replay físico é recusado após voltar à origem.

Planejador, consentimento e avaliações são fixtures. A flag pinned é configurada pelo harness; a UI de fixação não é atestada. As verificações de referência privada no componente não digitam dados; os smokes de entradas privadas separados exercitam digitação/submissão reais. Painel renderizado, inferência de modelo, diálogos OS e pacote instalado não são comprovados por esse componente.

Continuar8.2 ligando o serviço ao ciclo de produção: descoberta com capacidade negociada; escopo runtime mutável após ACK; callbacks de chat/atividade/cancelamento; assinatura privada do destino; CDP e readback correlacionados; conversa/eventos/UI; preservação de orçamento e incerteza em falha da transferência. Validar essa entrada completa antes de oferecer ativação. Criação, própria aba, observação geral/recuperação e arquivo/PDF/clipboard/share mantêm seus critérios. Nenhuma tarefa ou origem fecha por este incremento:18/55 e10/40/13; aceite not-attested.
