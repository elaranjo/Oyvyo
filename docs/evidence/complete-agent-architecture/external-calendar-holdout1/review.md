# Seleção de data em calendário sintético

Em três processos independentes, o modelo `deepseek-v4.1-flash:cloud` pelo Ollama abriu o calendário sintético, escolheu 18 de abril entre os dias 17, 18 e 19, e informou o código exibido para a data escolhida. Cada processo registrou exatamente dois cliques confiáveis, uma revisão semântica, confirmação pelo ChatPanel e nove chamadas observadas sem imagens. A fixture e seu resultado esperado foram fixados antes das execuções.

O calendário é um componente HTML simples no mesmo mês e não prova navegação entre meses, controles nativos de data, acessibilidade por teclado ou todos os calendários. O cenário foi elaborado durante a implementação, não é avaliação externa cega; a página, o perfil e o shell são sintéticos e o candidato isolado habilita o gate experimental. O produto continua com gate de conclusão fechado e a tarefa 12.3 permanece aberta.
