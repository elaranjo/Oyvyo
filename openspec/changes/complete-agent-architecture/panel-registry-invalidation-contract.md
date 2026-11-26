# Residência invalidada pelo registry — 4.7 parcial

## Falha e correção

AgentPanelResidency antes conferia rebind/inativação/unbind somente na próxima consulta ou evento do painel. Sem outra consulta, EmbeddedModels podia conservar o estado aberto apesar da perda do registro físico/perfil. A proteção por tarefa é distinta e deve continuar independente.

WindowContextRegistry agora publica invalidações síncronas após suas mutações de binding, unbind, ativação, fechamento reversível/veto e clear. Os observadores apenas invalidam consumidores; não concedem autoridade. Um observador que lança exceção não impede os demais nem reverte o estado já escrito; o diagnóstico é fechado, sem texto privado da exceção.

AgentPanelResidency assina somente enquanto possui algum dono e remove a assinatura ao aposentar o último. Cada invalidação confere janela/WebContents/frame, contexto/lifecycle da janela, registro do remetente e perfil/partition/status. Alteração incompatível retira listeners e publica a transição agregada imediatamente. closing reversível e veto conservam um dono existente; abertura nova continua exigindo active. Reativar o registry não ressuscita painel antigo: é necessário novo open confiável. Remover um dono não afeta outra janela normal/privada. clear invalida os consumidores após limpar os registros; unsubscribe é idempotente e não há callback de modelo retido por manager ocioso.

Este mecanismo observa mutações pelas APIs do registry. Não intercepta mutação externa direta de um objeto ProfileContext, nem cria um novo gerenciador geral de lifecycle. Navegação/crash/destruição continuam usando os listeners físicos existentes; reentrada, falhas de runtime e recursos completos permanecem critérios próprios.

## Provas

Nove novos casos determinísticos: cinco mutações sem leitura de anyOpen/novo IPC (unbindWindow, unbindWebContents, rebind de perfil, inativação de sender e clear); outro dono privado/reativação sem herdar open; assinatura removida/reabertura única; fechamento reversível/veto; isolamento de observador defeituoso com erro sanitizado. Getters nativos destruídos e listeners/callbacks obsoletos conservam regressões anteriores. Serviços/EventEmitter são fixtures nesses testes.

smoke_agent_panel_residency.cjs foi ampliado para janelas Electron reais com preload sandboxed, registry/IPC/model manager/SDK/Rust e Qwen reais. Conserva os cenários anteriores de dois painéis, inferência sem recarga, remetente inválido, navegação, crash e destruição física. Acrescenta unbind normal preservando privado, veto sem fechar residência, último unbind sem destruir renderer e sem nova mensagem, recusa do renderer antigo, reativação exigindo fresh open e inativação do sender. Laya é somente observador de fixture; não é prova de residência de uma sessão ONNX. Shell/wiring de extensões e partitions são controlados, sem bootstrap main/UI completos ou coordenador privado integral. O relatório aprovado e hashes exatos delimitam quais estágios ocorreram; falha nunca vira aprovação por intenção.

## Estado

21/55 concluídas,34 abertas,124 cenários/63 origens,12/38/13 e not-attested.4.7 continua aberta: recursos/filas/buffers/posse e lifecycle completo entre perfis, processos descendentes, Laya real e sessão prolongada requerem matriz integral. Qualidade semântica local continua reprovada;9.5 e distribuição/desempenho por alvo permanecem abertos. A revisão de planejamento não foi aplicada e os relatórios históricos mantêm seus candidatos.
