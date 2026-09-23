## MODIFIED Requirements

### Requirement: Ciclo de decisão e observação
O runtime SHALL executar o ciclo de agente no padrão ReAct atômico (1 ação por turno): montar contexto atualizado, obter decisão contendo 1 único comando executável, validar, autorizar, executar via CDP, observar evidências imediatas e reconciliar com o checklist de macro-metas persistido no SQLite interno do Electron. O runtime SHALL proibir a execução de lotes cegos de comandos múltiplos sem re-observação intermediária da página. A decisão de continuação SHALL usar o estado reconciliado dos passos, e não apenas o `currentStep` informado pelo modelo.

#### Scenario: Execução de ação atômica e avanço
- **WHEN** um único comando é gerado e sua evidência confirma o sucesso do micro-passo
- **THEN** o runtime atualiza a observação, marca o progresso no checklist e solicita o próximo comando

#### Scenario: Ação concluída com continuação
- **WHEN** comandos válidos de um passo são autorizados e sua evidência confirma o critério
- **THEN** o runtime marca o passo como concluído, atualiza a observação e consulta o modelo para o próximo passo pendente

#### Scenario: Resposta informativa sem ações
- **WHEN** o modelo retorna uma resposta válida sem comandos e sem trabalho pendente
- **THEN** o runtime encerra com sucesso sem executar ação no navegador

#### Scenario: Ciclo completo
- **WHEN** uma interação recebe uma solicitação executável
- **THEN** o runtime percorre contexto, decisão, validação, autorização, execução e observação

#### Scenario: Decisão baseada em página atual
- **WHEN** o modelo precisa escolher uma ação
- **THEN** recebe conteúdo, regiões, elementos, estados e referências da observação atual

#### Scenario: Estado alterado sem navegação
- **WHEN** uma ação altera um componente sem mudar a URL
- **THEN** o runtime atualiza o contexto antes de pedir o próximo comando

## ADDED Requirements

### Requirement: Despachante de modalidade e escalação visual
O gate de recuperação (`loop-recovery`) SHALL incluir o ramo `escalate_to_visual` avaliado pelo modelo System-1 (Laya). Quando falhas consecutivas de execução ocorrerem no DOM ou em elementos não interativos via script, o Laya SHALL determinar se a intervenção deve comutar para percepção visual pontual via Qwen3-VL 2B antes de recorrer ao abortamento seguro.

#### Scenario: Comutação para visual após falha no DOM
- **WHEN** ações repetidas no DOM falham em produzir mutação esperada e o gate avalia `escalate_to_visual`
- **THEN** o runtime aciona a captura de screenshot e delega a localização física do alvo ao Qwen3-VL 2B

#### Scenario: Abortamento seguro mantido
- **WHEN** a intervenção visual e as tentativas limitadas falham em resolver o obstáculo
- **THEN** o runtime aciona o ramo `abort` e libera a interface do usuário

### Requirement: Suspensão de abas em segundo plano (Tab Sleeper)
Durante a execução de um loop ativo do agente, o runtime SHALL notificar o gerenciador de abas para suspender (`webContents.discard()`) abas inativas em segundo plano, liberando entre 500 MB e 1 GB de RAM no Chromium para máquinas com 8 GB de memória.

#### Scenario: Abas suspensas durante automação
- **WHEN** o agente inicia uma tarefa interativa
- **THEN** as abas que não estão em foco pelo usuário ou pelo agente são suspensas para preservar a memória do sistema

#### Scenario: Aba restaurada sob demanda
- **WHEN** o usuário seleciona uma aba previamente suspensa pelo Tab Sleeper
- **THEN** o navegador recarrega o estado da aba normalmente
