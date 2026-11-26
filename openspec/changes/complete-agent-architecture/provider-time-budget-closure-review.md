# Fechamento do critério de origem 5.6: chamada multimodal limitada

Esta revisão fecha somente `unify-agent-verification-and-recovery:5.6`. O critério exige prazo por chamada, uma repetição de falha transitória, nenhuma repetição automática de autenticação/capacidade, contadores distintos, cancelamento e descarte de gerações antigas. A classificação passa a 21 origens implementadas/29 parciais/13 sem prova. As 55 tarefas consolidadas mantêm 33 concluídas/22 abertas, com aceite `not-attested`: os demais critérios de 4.7 e de qualidade/entrega não são promovidos.

## Correções e contraprovas

`guardedImageRequest` dependia do callback de timer para fechar o prazo. Se a validação de proveniência ou o retorno ocupassem o event loop, o timer podia não executar antes da admissão/aceitação. A guarda agora conserva deadline monotônico e confere o relógio antes/depois de cada validação, recusando budgets inválidos antes de qualquer chamada. O timer continua cancelando espera/transportes; ele não é a única barreira de aceitação.

O reparo visual de efeito também calculava tempo restante com `Date.now()`. Um salto de +60 s podia impedir o único reparo permitido, e um salto de -60 s podia renovar seu budget. A contagem passa a `performance.now()`, arredondando para inteiro o tempo restante aceito pelo SDK. O reparo reutiliza os mesmos frames/proveniência e não reinicia o limite da avaliação visual. Isso não redefine os limites separados de planejamento, captura, fallback ou toda a tarefa.

Dezesseis testes novos: nove negativos de guarda (três fronteiras com relógio vencido e seis budgets inválidos), um controle dentro do prazo e seis casos de reparo (três providers × dois ajustes do relógio civil). Quinze reprovaram antes e todos passaram depois. O primeiro teste usava um limite esperado de 10 s, mas a configuração padrão era 30 s; o log foi preservado e a comparação final usa o limite real.

Um processo Node anterior ocupa de verdade o event loop por pelo menos 25 ms com budget de 10 ms nas três fronteiras e ainda aceita as respostas. Três processos atuais repetem os casos: nove resultados vencidos recusados, nenhuma admissão após validação vencida e três controles públicos aceitos. Esses processos não usam rede, browser ou modelo; complementam os testes de relógio controlado.

## Matriz do critério completo

| Obrigação original | Prova atual inspecionada |
| --- | --- |
| Prazo por chamada e budget restante | `rust_sidecar_client.test.ts`: sete variantes por provider sobre preparação/descoberta/RPC/retorno, com timer atrasado e causa de abort fechada; novo helper monotônico e três processos com event loop bloqueado. SDK e nativo mantêm cancelamento/settlement, sem prometer preempção de syscall. |
| Uma repetição transitória, sem repetição de auth/capacidade | `providers::tests::retries_one_transient_vision_failure_but_classifies_auth_and_capability_errors_as_final` verifica Ollama/503→sucesso e classifica falhas finais; o protocolo nativo específico de Anthropic/Gemini mede sucesso=1,503=2,401/404/HTTP JSON inválido=1, cancelamento=1. A matriz wire compartilhada executa os três adaptadores e seus erros. |
| Contadores distintos de transporte e parsing | Loop nativo de até duas tentativas por chamada, separado do único `OUTPUT REPAIR` do runtime. Os casos de reparo/malformação repetida dos três providers conferem número de RPCs, imagem idêntica, citações e ausência de confirmação por contrato inválido. O reparo tem apenas o restante do budget; não se contabiliza parse inválido como execução física ou sucesso. |
| Capacidade/autenticação antes de enviar frame | SDK recusa modelo apenas textual/grounding, capacidade incompatível e consentimento ausente. Os bridges fixos atuais recebem um 401 de sonda, sem retry/frame do caller/cache negativo; recuperação ocorre por uma chamada explícita posterior. Não se apresenta isso como autenticação real de conta. |
| Cancelamento e recuperação da mesma conexão | Três rodadas por provider: expiração em descoberta/avaliação, abort explícito, HTTP encerrado após drain/ping, nova chamada válida e shutdown normal. Ollama executa o release; Anthropic/Gemini usam o serviço JSONL completo no binário de teste, com destino/chave substituídos somente na fixture. |
| Resposta antiga não vira avaliação atual | SDK valida identidade, modelo, prova, revisão, geração, ação e par de frames; runtime exercita mudança de configuração, revogação e origem nos três providers, inclusive resposta que ignora AbortSignal. Não há evidência parcial promovida a ação/conclusão. |

A suíte Rust atual passou com 598 testes/9 ignorados, incluindo a matriz nativa de protocolo dos providers fixos e os testes compartilhados. O bridge ignorado foi executado explicitamente pelos produtores, não contado como modelo real ou transformado em aprovação dos outros testes ignorados. A composição das provas fecha o contrato de chamada do critério5.6; não é uma matriz de julgamento semântico de páginas ou licença para fechar 5.2/9.4/9.5.

## Correção necessária na fixture nativa

A primeira série passou nos quatro processos de relógio e três de Ollama, mas Anthropic falhou com timeout antes do 401 esperado. O contexto thread-local do redirecionamento de teste estava instalado na thread chamadora; o serviço JSONL agora processa requisições num ator separado. A falha não é uma prova atual de autenticação ou de destino exclusivamente local; fica preservada em `before-actor-fixture-fix` e excluída da matriz positiva. Foram usados somente payloads públicos sintéticos e chaves canário, sem credenciais de conta do usuário.

O snapshot de configuração da fixture passa explicitamente para o ator sob `cfg(test)` e instala um Guard próprio naquela thread. O Guard original continua não Send e cada escopo é removido na thread proprietária. Quando o marcador do bridge está presente e o escopo falta, credenciais ficam vazias e a rota é recusada antes de I/O; não há fallback silencioso para o destino de produção. Dois testes novos verificam transferência/limpeza e recusa sem escopo, sem alterar ambiente global. O release foi recompilado e manteve exatamente o SHA256 `3c0c2fde3ecf2a599744a7cc1cf3c70b0ab7e0844c47caccdb0fbd006f46c376`.

A série final tem nove processos SDK/nativo, três por provider, todos com exit0, streams drenados e descendentes observados encerrados antes da remoção dos diretórios próprios. Os seis fixos comprovam recepção no servidor local com a chave compilada, distinta da canário de ambiente. Não há teste de conta, TLS remoto real, modelo multimodal, interface do browser, assinatura ou instalação.

## Integridade e pendências preservadas

O inventário anterior congelava 88 sujeitos e não incluía o helper de guarda. Esta rodada acrescenta o 89º com hash anterior obtido da cópia preservada antes das edições e hash atual; não reescreve selos anteriores como se já cobrissem esse arquivo. Dois JS mudaram (runtime/helper); os outros 87 sujeitos, incluindo o release Rust recompilado, mantêm seus bytes. O binário de teste mudou pela fixture e tem hash próprio, separado do release. A preparação que detectou o inventário incompleto está preservada e não iniciou processo de prova.

As tasks4.7/5/7.1/8.2/9/10/11 conservam os critérios restantes. Prazo de toda a tarefa, memória/recursos globais, captura/exportação integral, qualidade causal/semântica, provider multimodal real, Windows/Linux, assinatura/instalação e pipeline completo continuam sem aceite. Qwen0.5B e a decisão de expectativa tipada permanecem inalterados; sem modelo novo, download, conta, commit ou publicação.

Evidência: `docs/evidence/complete-agent-architecture/provider-time-budget-closure`.
