## 1. Estado e contratos de progressão

- [x] 1.1 Definir o estado público de passos concluídos, passo pendente, evidência e contagem de correções; verificar com typecheck e testes unitários de transição.
- [x] 1.2 Implementar reconciliação entre plano local, `currentStep` do modelo e resultados estruturados; verificar que um passo confirmado não volta a ficar pendente.
- [x] 1.3 Adicionar eventos de passo concluído, repetição rejeitada e próximo passo esperado; verificar ordem e conteúdo dos eventos.

## 2. Integração no loop

- [x] 2.1 Alterar a continuação do loop para usar o estado reconciliado como fonte de verdade; verificar plano de três etapas sem repetição do primeiro comando.
- [x] 2.2 Separar retry de ferramenta e correção de passo, mantendo limites independentes; verificar que uma repetição não executa novamente a ação já concluída.
- [x] 2.3 Fortalecer o prompt de correção para exigir somente o próximo passo pendente e IDs da observação atual; verificar resposta com `currentStep` correto.
- [x] 2.4 Tratar passos informativos de resumo sem comando de navegador quando houver conteúdo suficiente; verificar conclusão com sucesso e sem execução adicional.

## 3. Observação e targeting

- [x] 3.1 Capturar evidência antes/depois de submit incluindo URL, conteúdo e geração de marks; verificar submissão SPA e navegação tradicional.
- [x] 3.2 Garantir que a renovação de marks ocorre antes da decisão do clique seguinte e que IDs antigos são rejeitados; verificar com o browser harness.
- [x] 3.3 Preservar falha/inconclusividade quando não houver mudança observável; verificar que o passo permanece pendente e recebe retry apropriado.

## 4. Testes e diagnóstico operacional

- [x] 4.1 Adicionar teste de regressão para “pesquisar coalas → abrir terceiro resultado → resumir”; verificar que todos os três passos terminam.
- [x] 4.2 Adicionar testes para modelo repetindo `currentStep=1`, resposta sem comandos e timeout/perda de CDP; verificar estados terminais corretos.
- [x] 4.3 Executar a suíte do browser harness e registrar eventos de progressão no caso de falha; verificar `npm test -- --run`.
- [x] 4.4 Atualizar documentação de troubleshooting com a diferença entre erros de infraestrutura (certificado/Autofill/ícones) e falha de progressão; verificar links e exemplos.
- [x] 4.5 Executar `openspec validate --changes fix-agent-loop-step-progression --strict`, `npm run typecheck` e `npm test -- --run`.
