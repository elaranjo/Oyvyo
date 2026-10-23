## ADDED Requirements

### Requirement: Política de cookies é efetiva e isolada por perfil

A preferência de cookies SHALL persistir por perfil e ser aplicada à sessão usada pelas abas desse perfil; a classificação de mesmo site MUST usar domínio registrável correto e respeitar esquemas e exceções pertinentes.

#### Scenario: Domínios com sufixo público composto
- **WHEN** origens diferentes sob um sufixo como `com.br` trocam requisições
- **THEN** elas não são tratadas como o mesmo site apenas por partilhar as duas últimas partes do host

#### Scenario: Reinício e dois perfis
- **WHEN** um perfil bloqueia cookies de terceiros, outro os permite e o app reinicia
- **THEN** cada aba mantém a política do seu perfil sem afetar a outra

### Requirement: Limpeza de dados usa escopo derivado da janela

Operações de inventário e limpeza SHALL atuar na partição confiável da janela/aba solicitante; uma partição indicada no payload MUST NOT ampliar nem alterar esse escopo sem seleção autorizada explícita.

#### Scenario: Payload altera partição
- **WHEN** uma janela pede limpeza indicando a partição de outro perfil
- **THEN** o pedido é recusado sem apagar nem enumerar dados alheios
