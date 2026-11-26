# Laya instalado residente nas transições de painel — 4.7 parcial

Este incremento verifica o subcritério de residência real do Laya; nenhuma fonte de produto/modelo/compilado/binário foi alterada. verify_laya_panel_residency.cjs usa Electron/preload/IPC/registry/model manager/sidecar reais, Qwen0.5B real e RustLayaDecisionClient ligado à sessão ONNX instalada. Shell e wiring das extensões são controlados, sem alegar UI principal ou produto instalado. As notificações de painel chegam ao cliente real, em lugar do observador usado pelo smoke histórico.

## Prova atual

Antes de iniciar cada processo, o produtor verifica tamanho/hash dos cinco artefatos Laya contra pins da revisão68f27dfe5a27a54fb2b1fefc432f43f972e90868 e a biblioteca ONNX contra o manifesto staged1.30.0. Ao final confere novamente os hashes. Proxy de rejeição impede downloads/egress pelo transporte HTTP configurado; zero requisições ao proxy e zero model_download no protocolo são exigidos. Não houve instalação/troca de modelo nem alteração dos pesos existentes.

Três processos independentes passaram, cada qual com quatro chamadas ONNX nativas ao mesmo sidecar vivo:

1. Laya pronto antes de qualquer painel.
2. Painel normal fechado enquanto o privado permanece; Qwen responde sem reload.
3. Renderer privado encerrado por crash e último proprietário físico destruído.
4. Proprietários aposentados no registry, EmbeddedModels.unload(true) e Laya.unload(true) invocados; Laya continua ready e responde.

A mesma sequência confere callers inválidos, navegação, close reversível/veto, perda/reativação/inativação de perfil no registry e encerramento do sidecar. O source Rust conserva a sessão no worker permanente; setChatOpen/unload do cliente Laya não a descarregam. As chamadas demonstram disponibilidade após essas transições, não inspeção direta de um ponteiro interno ONNX. Conteúdo é uma golden fixture pública já conhecida; as escolhas esperadas e latências diagnósticas não aprovam qualidade/holdout/calibração ou baseline de recursos.

O ensaio inicial sem o campo obrigatório gate na requisição host passou no validador atual, mas foi preservado com seu produtor e excluído das três rodadas finais. A versão final declara o gate de fixture; isso não concede ação, consentimento ou autoridade ao Laya. Janelas, sidecar e diretórios temporários próprios são encerrados; caches recriados pelo Electron são removidos somente após ausência de processo proprietário.

## O que ainda impede fechar4.7

A residência instalada nas transições acima está comprovada neste host. Os demais critérios continuam obrigatórios:

- LayaService.decide em crates/oyvyo-agent-sidecar/src/main.rs usa response.recv() sem prazo; o canal de comandos é mpsc::channel sem capacidade explícita. Não há neste incremento prova de retomada/cancelamento se a chamada ONNX fica retida. Deve-se limitar espera/admissão e invalidar resposta tardia preservando a sessão instalada e os papéis existentes.
- Matriz completa de buffers transitórios/filas/workers, desconexão/força, sessão prolongada e recursos ainda exige conferência. WorkerProcess possui contenção Unix; fallback Windows somente Child direto não comprova processo descendente encerrado.
- ShowUI/descrição textual continuam auxiliares; nenhum ensaio aqui confirma pixels ou efeito/entrega por Laya/Qwen. A política de visão existente não foi alterada.

Sem promoção de tarefa/origem:30/55,25abertas;18implementadas/32parciais/13sem prova;124cenários/63origens;not-attested. Produção TS/Rust/compilados/binário idênticos ao seal export-readback-nonblocking. Os resultados completos4147TS e545Rust/8ignorados são herdados nesse escopo, com testes direcionados/verificadores atuais separados no validation.json. Gates de plataforma/assinatura/pacote/desempenho permanecem nas tarefas9/10/11. SomenteQwen0.5B; rehash de inventário não renova provas históricas.
