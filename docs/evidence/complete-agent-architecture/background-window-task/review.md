# Ensaio Electron: tarefa em outra janela

Data: 2026-11-09  
Modo: `background-window-task`  
Resultado do harness: passou; aceitação: `not-attested`.

## O que foi exercitado

O app Electron foi iniciado isoladamente com duas `BrowserWindow` nativas sob o mesmo perfil. A tarefa permaneceu vinculada à primeira janela e sua aba; uma aba sem relação foi transferida para a segunda janela. Enquanto a resposta do planejador local fixture estava pendente, o harness trouxe a segunda janela ao primeiro plano e injetou teclado no `WebContents` dessa outra aba.

O ensaio observou que:

- `BrowserWindow.getFocusedWindow()` identificou a segunda janela antes e depois da ação do agente;
- o input elevou a sequência de atividade da aba da segunda janela, sem alterar a sequência da aba vinculada à tarefa;
- a seleção permaneceu na aba da outra janela e a espera `task_tab_inactive` não ocorreu;
- a ação foi despachada para a página original da tarefa; a página da segunda janela permaneceu sem o recibo;
- a mesma identidade de tarefa e os limites de orçamento foram preservados, sem marcar a atividade da outra janela como assistência humana à tarefa.

## Limites

O harness usou Electron, renderer, Chromium, sidecar Rust e persistência SQLite do checkout atual, mas o provider, o planejador, o consentimento e os avaliadores eram fixtures locais. O input foi injetado com `WebContents.sendInputEvent`, não veio de teclado físico/Computer Use. A execução confirmou o efeito da ação, mas terminou `suspended` com entrega `pending` na reconciliação posterior; não comprova que o agente concluiu a tarefa do usuário. Portanto, este resultado cobre a independência de janela/foco dentro do app e a atribuição de atividade entre abas, mas não conclui a tarefa 7.1 nem o aceite 0.7.

Arquivos brutos: `results.json`, `app-diagnostics.json`, `app.log`, `fixture-prompts.json` e `result.png`.
