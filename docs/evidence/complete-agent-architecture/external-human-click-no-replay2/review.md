# Intervenção nativa após uma ação mutável

Após a alteração que permite nova espera de leitura após intervenção humana, os processos `external-humanwait-failure1` a `3` injetaram duas respostas inválidas depois de uma consulta e terminaram suspensos com apenas um clique e sem falso sucesso. Não havia intervenção humana nesses controles.

Nos processos `external-human-click-no-replay2` a `4`, o agente clicou uma vez em “Consultar emissão”; após duas falhas de avaliação injetadas, o teste enviou um clique nativo CUA em área vazia da página. Cada execução registrou um clique confiável no botão, um clique confiável em `HTML`, uma intervenção no checkpoint, uma única ação de clique selecionada pelo agente e suspensão sem entrega. A exceção para espera não liberou repetição desse clique na amostra. O primeiro runner aguardava 12 segundos; nos dois seguintes o prazo de preparação foi ampliado para 30 segundos, com hashes separados.

Em todas as tentativas a ferramenta CUA informou que a janela havia fechado ao solicitar o estado depois do clique. Os eventos confiáveis capturados na página, seus horários e o checkpoint registram que o clique e a intervenção ocorreram antes do encerramento; o estado visual posterior não foi observado pela CUA. O processo `external-human-click-no-replay1` não executou o teste por erro de preparação do runner e contém apenas o corpus; foi preservado.

As falhas de avaliação e o prazo foram injetados, o modelo Ollama real foi usado nas demais avaliações e o ChatPanel rodou em shell sintético. Não é teste de aplicativo instalado, de outras ações mutáveis ou de todas as formas de intervenção. O gate de produto permanece fechado e a tarefa 12.3 aberta.
