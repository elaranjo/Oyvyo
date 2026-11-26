# Última aba com substituta — 8.2 parcial

## Comportamento e autoridade

A política existente `new-tab` permite fechar a última aba da janela criando a substituta interna `oyvyo://newtab`. O agente usa uma única ação `tab_close` autorizada pelo Rust; a substituta é consequência dessa política fixa, não uma URL fornecida pelo modelo. O serviço compartilha criação, navegação, ativação e fechamento com o navegador. A descoberta exige opt-in de substituição, callbacks de preparação/transferência, capacidades negociadas, única aba atual elegível e preferência `new-tab`. Não oferece esse caminho para `close-window`.

O plano conserva revisão da janela e testemunho físico/navegação da origem antes do consentimento. A UI de permissão identifica origem → nova aba interna. Negativa ou alteração de política antes da admissão não cria substituta. Após a admissão, o recibo é consumido uma vez por view física antes de criar; limpeza posterior não reautoriza o mesmo recibo.

A substituta nasce em branco no mesmo perfil/janela. O carregamento em branco termina dentro de prazo antes da navegação seguinte, evitando promessas concorrentes de loadURL e URL transitória. Proteção privada é preparada antes de navegar para a página interna. O serviço revalida referências físicas, inventário, política, cancelamento e contexto; navegação inesperada invalida a operação. A transferência Rust/SDK, conversa, cancelamento, atividade e CDP ocorrem antes de destruir a origem, pelo handover self-close já existente. Preparação/handover não comprovam fechamento: readback da view original e inventário posteriores sustentam avaliações separadas de efeito e entrega.

Falha depois de criar conserva resultado incerto e a substituta parcial; não fecha a origem nem apaga efeitos para fingir ausência de execução. Cancelamento, indisponibilidade CDP ou mudança de política não autorizam repetição automática. A política do usuário não é alterada pelo executor.

## Prova física controlada

`src/scripts/smoke_native_last_tab_replacement.cjs` entra pelo chat/runtime de produção, com abas criadas pelos serviços reais, esquema/página interna reais, CDP isolado e sidecar Rust. Oito variantes: aprovação, negativa, preparação falha, cancelamento antes de navegar, mudança de política durante preparação, mudança após aprovação, CDP indisponível e cancelamento após transferência.

Somente aprovação destrói a origem: uma admissão, mesma tarefa transferida e duas avaliações independentes de fixture. Nos demais casos a origem permanece; caminhos parciais preservam a substituta e não anunciam sucesso. Replay do recibo depois da limpeza é recusado contra a mesma view de origem. Dezesseis tentativas manuais/permits JSON são bloqueadas. O resultado estruturado da tarefa distingue conclusão de aceite IPC de uma suspensão. Não há escrita clipboard, exportação, PDF ou diálogo salvo nessa prova.

## Limites e trabalho obrigatório restante

Planejador, avaliadores e consentimento são fixtures. Valores privados são semeados pelo host e o eco na página interna é injetado como fixture DOM, sem digitação real. A página interna é carregada, mas NewTabData IPC, painel renderizado, inferência real, diálogo OS e pacote instalado não são atestados.

`close-window` continua obrigatório em8.2: exige resultado terminal observável e integração com shutdown sem encerrar o sidecar antes da reconciliação. Não substituir essa preferência por criar aba, fabricar observação de página fechada ou chamar recibo de prova do efeito. Journal normal/retomada e privado em memória mantêm7.3–7.5; beforeunload OS real, observação/recuperação geral e arquivo/PDF/clipboard/share permanecem pendentes. Mantidos18/55,37 tarefas abertas, origens10/40/13 e aceite `not-attested`.

Relatório e fontes correspondentes ficam em `docs/evidence/complete-agent-architecture/native-last-tab-replacement/`. Relatórios históricos são preservados e não reatribuídos ao candidato novo.
