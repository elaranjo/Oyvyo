## ADDED Requirements

### Requirement: Operações da janela respeitam seu owner

Comandos de janela e aba SHALL afetar exclusivamente a janela e o perfil que originaram a solicitação, inclusive quando outra janela tem o foco ou uma aba global foi ativada anteriormente.

#### Scenario: Duas janelas com perfis distintos
- **WHEN** a janela A solicita fechar, navegar, imprimir ou fazer zoom enquanto a aba da janela B foi a última ativa
- **THEN** apenas a aba/janela A é afetada

#### Scenario: Sender sem owner atual
- **WHEN** uma janela foi fechada antes da execução do comando
- **THEN** o comando é rejeitado sem fallback para a janela principal ou perfil default
