# Intervenção pela superfície nativa — 7.1/8.3/9.3 parciais

## Prova nova

O harness canônico inclui cua-intervention: bootstrap real do checkout/main/chat/preload/React/SDK/Rust/SQLite, perfil temporário isolado e provider fixture loopback com o primeiro planejamento retido. Uma barreira de teste sinaliza readiness; nenhuma ação do agente é devolvida. A entrada real acontece pela ferramenta Cua sobre a janela Electron e sua WebContentsView composta, sem sendInputEvent, CDP Input ou chamada DOM click no passo humano.

Foi observado o painel em planejamento, com Open panel e Awaiting action visíveis na página nativa. Um clique de coordenadas no botão, escolhido pela captura atual, chegou ao servidor como pointerdown/click confiáveis. O host registrou atividade human; o stream de planejamento fechou, a mesma tarefa aguardou/reobservou e reconheceu o recibo entregue. Houve um planejamento, um efeito físico e zero ações no orçamento Rust. A entrega recebeu ACK durável, busy voltou a false e a tarefa não reapareceu no catálogo de recuperação.

A captura composta e a árvore AX após a entrega mostram PUBLIC_ACTIVITY_RECEIPT na página e na mensagem do assistente, ausência de Stop e foco mantido no botão clicado. O histórico registra human_intervention/changed/source human, sem atribuir a operação ao agente. O controlador só encerra a janela depois da observação externa; shutdown limpo e ausência do sidecar proprietário são verificados.

## Proveniência e limites

`docs/evidence/complete-agent-architecture/native-user-interaction/cua-initial` conserva probe congelado, relato independente do Cua, screenshots nativas antes/depois, journal, prompts fixture e diagnóstico. Native computer use é input automatizado pelo controle do computador, não um operador humano manual. Modelos/avaliações/consentimento/página/foco/flags contra oclusão continuam fixtures. Não comprova qualidade real, configuração padrão de foco, pacote instalado ou três plataformas.

O caso demonstra que o estado busy do agente não encobre esta superfície nativa e que uma contribuição que resolve o objetivo é reconciliada sem ação automatizada extra. Não comprova todas as ferramentas manuais, todos os modais/overlays nem toda liberação da UI. A revisão do código confirmou updateOverlayState(busy) como no-op; visibilidade nativa segue os overlays de modais. Não foi alterado bloqueio global de concorrência nem preferência/configuração do usuário real.

Este incremento altera somente harness e documentação/inventário, sem fonte TypeScript de produto/teste ou compilado alterado. A suíte3474/205 e as regressões do selo tab-attention são históricas para o mesmo produto; a auditoria e validações documentais são repetidas após o inventário. Não renovar prova antiga por atualizar hashes.

7.1/8.3/9.3 continuam abertas por atividade contínua, teclas/botões mantidos, foco do aplicativo/diálogos, demais mutações/ferramentas e matriz visual integral.26/55,29 abertas,14/36/13,124cenários/63origens e not-attested preservados. Nenhum checkbox/spec/modelo/flag de produto/conta/download/commit/publicação alterado.
