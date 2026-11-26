# Justificativa fundamentada de repetição — incremento de 6.1/6.2

## Proposta, avaliação e decisão Rust

Uma ação equivalente sobre evidência material inalterada continua bloqueada antes de nova avaliação. Havendo histórico da operação e evidência material diferente, o serviço agora exige uma chamada separada de avaliação de justificativa antes de aceitar a proposta. Diferença de fingerprint, relógio, URL, animação, expectativa ou confiança não autoriza por si uma repetição.

A avaliação usa o papel de raciocínio já selecionado: local no caminho local, ou o modelo efetivo configurado no caminho externo. É outra chamada, não outra conta/modelo nem garantia de independência estatística. Recebe objetivo, operação/alvo, identidade dos parâmetros iguais, expectativa, requisito pendente e trechos anteriores/atuais, todos delimitados como dados. Valores privados dos parâmetros não são reintroduzidos para explicar a operação. A versão textual v1 não recebe imagens; mudança somente visual sem testemunho textual utilizável permanece inconclusiva nesse ramo. A versão visual v2 está definida em `visual-retry-review-contract.md`.

O contrato fechado de resposta contém schema_version, prior_action_id, objective_revision, generation, observation_fingerprint, verdict, before_quote, after_quote e explanation. As duas citações são nullable obrigatórias; justified exige ambas. O Rust verifica correlação, geração posterior, fingerprint distinto, limites, citação exata nos trechos efetivamente apresentados, ausência da citação nova no contexto anterior retido, não uso de redação/scaffolding como evidência e explicação não vazia/limitada. Campos de ação/permissão são proibidos. Um booleano favorável sem essas condições não admite a tentativa.

O julgamento causal/relevância é do avaliador; existência de citações não o torna infalível. O prompt pede a ligação entre nova informação, expectativa e entrega pendente e rejeita mudanças irrelevantes. O formato e os fatos citados são conferidos pelo runtime; qualidade desse raciocínio continua sujeita à avaliação real/holdout de 9.x.

## Escopo, retenção e orçamento

O histórico mantém somente oito contextos recentes de justificativa, separados do ledger serializado. Cada contexto contém geração/fingerprint e texto selecionado/campos já minimizados pelo host, limitados a 16.000/8.000 bytes. A retenção é volátil por tarefa; não inclui HTML completo, arquivos ou pixels e não entra no checkpoint. Revisar o objetivo remove os contextos anteriores, preservando as identidades históricas e orçamentos. Contexto necessário indisponível ou cortado não é inventado para liberar replay.

O prompt tem orçamento dentro dos 7.000 bytes existentes, contando escape JSON; somente os trechos apresentados ao avaliador podem sustentar suas citações. Truncamento é declarado. A citação nova também é confrontada com todo o contexto anterior retido, para não chamar de nova uma informação omitida apenas no prompt curto.

Cada chamada adicional conta como inferência local/externa. Cancelamento é conferido depois da avaliação e antes de aceitar proposta. Indisponibilidade, resposta inválida, negativa, incerteza, citação fabricada ou correlação obsoleta seguem a política comum; não abrem assistência diretamente nem consomem passo de ação. Uma investigação diferente ainda passa pelas guardas usuais.

Propostas aceitas guardam Proof tipado no ledger: correlação anterior/atual, identidade da operação, hashes das citações/explicação/expectativa/requisito e assessor. Não guardam o texto das citações ou da explicação. O contexto de planejamento recebe um resumo estático da avaliação justificada. A prova não é autorização de risco, execução, efeito ou entrega e não dispensa as respectivas barreiras. A extensão de imagem anterior é opcional e negociada, descrita no contrato visual v2.

O atalho automático de finish é abandonado quando a mesma operação já tem histórico; a proposta deve voltar ao planejamento/gate para não escapar da avaliação por esse caminho.

## Prova e critérios abertos

O serviço com planner HTTP sintético testa os seis tipos de controle existentes: estado inalterado bloqueia antes da avaliação; nova informação exige resposta de avaliação separada e sua prova aparece somente na proposta aceita. Casos adicionais cobrem mudança só de relógio com negativa, citação inventada, geração obsoleta e cache anterior indisponível; todos mantêm a alternativa investigativa sem consumir o passo bloqueado. Testes de contrato cobrem autoridade extra, correlação, evidência já observada, redação, fonte parcial e prompt adversarial dentro do orçamento. Cache limitado/limpeza não apagam as identidades antigas do gate.

O teste anterior de ciclo externo reutilizava wait depois de efeito incerto. Sua segunda proposta agora é uma investigação diferente com scroll numérico válido; as assertivas de atribuição, orçamento e ausência de falsa falha local permanecem. Isso não serve como prova de justificativa para repetir wait. O smoke declara uncertain se seu avaliador sintético receber essa nova pergunta, sem fingir julgamento semântico real.

O mecanismo de 6.1 passa a incluir justificativa visual v2 com fontes nativas correlacionadas, além da justificativa textual v1. A prova do mecanismo não atesta a qualidade real das justificativas, coberta pelos gates 9.x. 6.2 permanece aberta para diagnóstico/ledger completos e toda a matriz de estratégias; oito contextos voláteis não são journal durável. Cancelamento em todas as fases, privacidade integral, recursos e distribuição conservam seus gates originais. Os 124 ground truths permanecem inalterados.
