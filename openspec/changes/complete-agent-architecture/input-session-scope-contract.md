# Sequências de entrada vinculadas à sessão — 3.4 parcial

## Falha e correção

O cliente WebContentsDebuggerAdapter é um objeto persistente com proxies que resolvem o destino no instante de cada chamada. Capturar esse objeto e conferir sua identidade não impede retarget. Entre mousePressed/mouseReleased, keyDown/keyUp ou select-all/delete/insert, uma troca podia enviar o evento seguinte a outro WebContents. A última guarda de actionability antes do press não cobre esse intervalo posterior.

captureInputSession captura WebContents, epoch de attach e epoch de documento. Antes de cada comando Input confere o vínculo; após a resposta confere novamente. Retarget, detach/reattach, destruição, navegação/frame removido e limpeza de contextos invalidam o vínculo. Trocar o alias lógico de tab no mesmo WebContents também invalida, inclusive ida e volta. O destino físico do comando é o WebContents capturado, nunca um getter do destino atual. Não há replay automático ou fallback ao proxy dinâmico quando a captura falha.

HumanInteraction e CdpInputDispatcher capturam uma vez o domínio de entrada para cada sequência de clique, texto, substituição, tecla e limpeza/inserção. As guardas anteriores de documento, alvo, foco, autorização e geração continuam vigentes. Clientes CRI de alvo fixo conservam seu transporte fixo; fixtures sem adaptador identificam esse limite. A captura de transporte não concede autorização nem substitui BrowserManager/AgentWorld/ActionAgent.

## Evidências

Testes de adaptador cobrem invalidação antes do despacho em retarget, reconexão, alias A-B-A e eventos de documento, além de resposta em voo obsoleta. Testes de integração unitária passam o adaptador real a ambos os despachadores e trocam seu destino após o primeiro comando consequente: nove sequências precisam parar sem qualquer comando Input no novo alvo.

smoke_input_session_scope.cjs usa Electron/Chromium e os dois despachadores compilados, dois WebContents reais e páginas públicas sintéticas. Dois positivos exigem exatamente um clique original. Quinze negativos combinam cinco sequências com retarget, reconexão e navegação após o primeiro comando consequente: nenhuma sequência despacha outro comando e a página decoy permanece sem eventos/valor alterado. Navegação também preserva a nova página original. A injeção de mudança fica no wrapper de sendCommand do harness, depois do comando CDP real; não é implementação de produção nem entrada completa de chat/modelo/autorização.

O primeiro harness destruía todas as janelas antes de criar as seguintes e falhou em loadURL após o primeiro positivo. Essa execução não foi aprovada; o harness passa a manter as janelas antigas até criar as novas. O script e o relatório iniciais permanecem separados. O ensaio intermediário17casos antecede o ajuste do alias lógico; somente o relatório nativo final com hashes atuais pode ser atribuído ao candidato final.

## Limites e estado

Um comando já enviado pode ter produzido efeito antes de a mudança ser observada. A rejeição da resposta não significa rollback ou ausência de efeito. Não há envio de keyUp/mouseReleased a outro documento para tentar limpar o estado; uma sequência interrompida exige reconciliação de resultado incerto. A captura não resolve mudança de foco/DOM no mesmo documento, atomicidade com o event loop da página, todos os contextos AX/OOPIF ou o lifecycle de recuperação. Eventos de subframe/contextos podem invalidar conservadoramente uma sequência. Perfil/aba/revisão do runtime continuam guardas independentes.

3.4 permanece aberta junto de3.2/5/7/9/10/11 e demais critérios não comprovados.22/55 concluídas,33abertas;124cenários/63origens;12implementadas/38parciais/13sem prova;not-attested. Qualidade semântica anterior9/9reprovada não é renovada nem convertida em sucesso por esse smoke. Sem mudança de modelo, flag, planejamento aprovado, dependência, conta, download, commit ou publicação. Relatório em docs/evidence/complete-agent-architecture/input-session-scope/validation.json.
