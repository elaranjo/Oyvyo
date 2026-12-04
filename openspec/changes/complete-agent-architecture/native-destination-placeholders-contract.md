# Destinos privados na autoridade nativa — 2.6 parcial

A política Rust examina o URI original e até oito camadas de percent-decoding somente para classificação. A visão decodificada nunca substitui o destino da ação. Navegação contendo `[redacted]` é recusada; clique/envio com destino redigido exige consentimento específico, mesmo com allow genérico da origem. Referência `[private-input:…]` em qualquer destino URI é recusada: resolução de entrada privada continua restrita ao propósito/campo autorizado existente. Encoding ainda opaco ao teto é recusado por indisponibilidade de classificação, sem afirmar presença de segredo. Destinos públicos continuam admitidos e deny explícito prevalece.

## Evidência e causalidade

Quatro testes Rust novos: três reprovavam antes da correção (11 passavam); após a correção,14 testes direcionados passaram. A suíte Rust atual passou545 testes, com8 ignorados, e o sidecar release foi reconstruído. Este incremento muda o binário: evidência do candidato anterior não prova o candidato atual.

A fixture `src/scripts/verify_native_destination_placeholders.cjs` usa SDK compilado e autoridade Rust reais, com planejador HTTP loopback controlado e observação tipada sintética. Não abre navegador nem executa destinos: `browserActions:0`. O binário anterior, vinculado pelo hash ao seal encoded-url-privacy e à cópia destination-before.rs, admitiu seis propostas indevidas: três marcadores codificados, um URI opaco e dois links. Três rodadas atuais de nove casos passam: dois controles públicos allow, cinco recusas novas Failed/zero passos, link redigido WaitingApproval/ask e controle literal já suspenso pela recuperação anterior. Este último comprova ausência de despacho, não o novo motivo de política. Contagem de passo de planejamento não significa ação física.

As tentativas native-before-initial/context/bounds são falhas da fixture (tarefa não aposentada, contexto incompleto e bounds ausentes), preservadas com snapshots e excluídas da prova positiva. Somente native-before com observação completa sustenta as seis admissões anteriores. A variável de snapshot seleciona metadados da fonte antiga, não modifica o executável.

A regressão main/chat/Chromium/SDK/Rust executa replaceText e clickId com planner/reviewer/orientação/consentimento controlados. Flags da fixture oculta: disable-backgrounding-occluded-windows, disable-renderer-backgrounding, disable-background-timer-throttling. Não prova qualidade de modelo real ou UI padrão renderizada.

## Limites e pendências

2.6 continua aberta: classificação não cobre toda transformação/cifra, rede arbitrária ou valores privados que não foram reconhecidos. A retenção de valores observados através do desaparecimento do campo e de ecos genéricos foi implementada depois, com limites de 128 valores, 4.096 bytes por valor e falha fechada ao exceder capacidade; ela não prova detecção universal nem intercepta rede arbitrária. Referências privadas no corpo/campo autorizado não recebem nova autoridade de URL.

## Revisão posterior do gate host

No runtime atual, o destino é extraído de `navigate` e de `nativeTool/tab_create` e validado antes do despacho. A regressão em `src/tests/browser_task_runtime.test.ts` agora exercita a proposta nativa com destino contendo um valor privado observado e exige descarte antes de consentimento e execução; `src/tests/agent_private_input.test.ts` também cobre ambos os tipos de comando no contrato de resolução. Essa evidência fecha a pendência histórica de simetria do gate host, mas não amplia a classificação para codificações arbitrárias nem conclui os demais fluxos de clipboard, arquivo, compartilhamento, prompts, logs e artefatos exigidos por 2.6.

Sem promoção de tarefas/origens:30/55 concluídas,25 abertas;18 implementadas/32 parciais/13 sem prova;124 cenários/63 critérios de origem; aceite not-attested. Somente Qwen0.5B; comparação1.5B recusada, nenhum peso baixado. Atualizar inventário não renova evidências históricas. Ver validation.json deste incremento para hashes, checks e relatórios congelados.
