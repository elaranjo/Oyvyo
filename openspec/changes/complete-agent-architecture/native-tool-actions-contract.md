# Proposta nativa na fila única — contrato de 8.1

## Negociação e contexto do host

`agent.native-tool-actions.v1` estende agent_next_action com `native_tools` opcional e fechado: escopo completo, ferramentas disponíveis e abas do host. Protocol.v2 e18 operações permanecem. O SDK só envia o campo quando capacidade de ação nativa, ACK e recibo v2 foram negociados e o escopo coincide com seu ACK atual. Rust confere tarefa/perfil/janela/aba/revisão/geração/fingerprint contra seu estado, antes da inferência. IDs, duplicatas, tamanhos e campos extras são recusados. Contexto grande demais para o orçamento do prompt recebe rejeição explícita; não é truncado silenciosamente.

A lista é afirmação dos serviços do host, não uma concessão do modelo. A descoberta atual resolve perfil/janela/partition/lifecycle reais; o uso dessa descoberta no chat e sua revalidação imediatamente antes de cada efeito são trabalho de8.2. Share continua indisponível no serviço atual. Nenhuma lista do modelo substitui o manifesto do host.

## Ação, política e recibo comuns

O modelo pode propor `action_type:native_tool`, target_id/x/y nulos e `value` contendo o JSON de um dos13 comandos fechados. Não pode fornecer caminho, JavaScript, remetente IPC, aprovação ou destino/conteúdo de share. O produtor valida e normaliza o JSON antes de atribuir a identidade da ação. Chaves/whitespace/representação numérica equivalentes não reiniciam a identidade de repetição. O objetivo e a observação atuais fundamentam recuperação; nova aba precisa de destino no objetivo ou observado quando usada como alternativa.

A proposta passa pelos mesmos gates de cancelamento, orçamento, repetição, expectativa e fila de AgentRuntimeCore. Rust usa a mesma pending_action, WaitingApproval/Executing, consentimento e descarte existentes. O piso impede allow genérico de liberar abas/exportação/copy/share. Regras deny prevalecem; em ferramenta cujo piso permite allow, regras explícitas seguem deny → allow → ask, inclusive host e porta. A consulta read-only de revisão continua `execution_authorized:false`, compartilhando o classificador, sem virar autorização.

Somente a proposta concreta passa a ser autorizável. A autorização se vincula a action ID/geração e ao estado da tarefa; resultado precisa usar a versão2 e reproduzir toda a ação autorizada. Recibo legado, payload diferente, identidade/geração erradas ou repetição são recusados sem consumir a proposta válida. Um recibo aceito não confirma efeito: a expectativa pendente impede o próximo planejamento dependente até avaliação correlacionada.

O SDK valida comando/allowlist/aba/piso e contexto da resposta antes de promover ACK/eventos. Ask pode elevar uma ferramenta read/reversible; allow não pode baixar piso ask. Uma ação executável sempre precisa do comando completo. O histórico sanitizado, em contraste, exige value/thought nulos na ação nativa; ele jamais é reutilizado como envelope executável. Isso preserva a minimização que o produtor já aplicava, sem reter consultas no estado público.

## Provas e próxima integração

`verify_native_tool_actions.cjs` usa SDK compilado/binário release e provider local determinístico, com13 manifestos/abas de fixture. Demonstra todas as propostas, pisos apesar de allow genérico, janela errada recusada antes de inferência, consentimento, payload exato, recusa de recibo legado/replay e barreira de efeito. Os recibos são sintéticos: nenhuma ferramenta, arquivo, clipboard, diálogo ou aba é executada por esse harness. Rust testa negativa, descarte, prioridade de regras, escopos divergentes antes de inferência, repetição equivalente e nenhuma mutação de fila por manifesto inválido. Testes SDK adulteram respostas, retiram contexto/capacidade e conferem histórico redigido separado do comando executável.

A descoberta Electron/registro real, os vetores Rust/TS compartilhados, as simulações de métodos dos três alvos e a repetição das18 operações complementam a prova de contrato. Não são qualidade do planejador real, chat E2E, disponibilidade nativa em Windows/Linux ou distribuição instalada/assinada.

Em8.2, ligar a descoberta ao chat/runtime, despachar as propostas autorizadas pelos serviços compartilhados e reconferir contexto/capacidade/lifecycle após consentimento e no ponto do efeito, mantendo agentBusy e sem remetente falso. Completar mudança/fechamento de aba, cancelamento de diálogo, destino/dados de2.6, resultado nativo observável e evidência adequada a arquivo/clipboard/share; a mera observação DOM não comprova essas entregas. Contratos de8.1 não autorizam inventar um backend de share disponível nem anunciar entrega por recibo simulado.
