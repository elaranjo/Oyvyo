## ADDED Requirements

### Requirement: Operações de aba e CDP são uma transação de ownership

Qualquer operação que altere aba ativa, janela, BrowserView ou existência de aba SHALL atualizar o vínculo CDP de forma ordenada antes de anunciar sucesso ao usuário ou ao agente.

#### Scenario: Ativação de aba
- **WHEN** uma aba diferente é selecionada por clique, atalho, busca ou restauração
- **THEN** o target anterior é desanexado, o novo target autorizado é anexado e somente o novo conteúdo recebe comandos

#### Scenario: Fechamento da aba controlada
- **WHEN** a aba alvo do agente é fechada
- **THEN** o vínculo antigo é invalidado, uma aba sobrevivente é escolhida quando possível e o agente recebe o novo estado antes de qualquer ação subsequente

### Requirement: Operações em lote não deixam ponteiros obsoletos

O BrowserManager SHALL rejeitar comandos cujo `tabId`, `windowId` ou target não corresponda à revisão atual publicada, e SHALL solicitar snapshot completo após falha de sincronização.

#### Scenario: Comando chega após fechamento
- **WHEN** um comando preparado para uma aba chega depois que ela foi fechada ou transferida
- **THEN** o comando falha com erro de estado obsoleto e não alcança outra aba por substituição implícita

#### Scenario: Falha de attach
- **WHEN** o attach ao target novo falha durante uma troca
- **THEN** o navegador informa desconexão visível, não executa ação no target antigo e reconcilia a seleção antes de permitir nova tentativa

### Requirement: Execução agêntica é protegida durante mutações incompatíveis

Operações que destruam ou transfiram o target atualmente usado pelo agente SHALL ser bloqueadas, confirmadas ou serializadas segundo o mesmo guard de execução; nenhuma operação humana silenciosa pode invalidar o plano sem reobservação.

#### Scenario: Agente ocupado e fechamento
- **WHEN** o usuário tenta fechar a aba controlada durante uma ação ativa
- **THEN** a operação é bloqueada ou solicita confirmação explícita, e o agente mantém seu checkpoint intacto

#### Scenario: Intervenção aprovada
- **WHEN** uma operação humana autorizada invalida o target do agente
- **THEN** a execução pausa, o plano antigo é invalidado, uma observação nova é obtida e a retomada usa o histórico existente
