## ADDED Requirements

### Requirement: Salvar abas em lote como pasta de favoritos

O navegador SHALL permitir salvar todas as abas selecionadas ou todas as abas persistíveis de uma janela em uma nova pasta de favoritos, preservando ordem, títulos e URLs sanitizadas no `ProfileContext` atual.

#### Scenario: Salvar todas as abas da janela
- **WHEN** o usuário confirma salvar as abas persistíveis da janela em uma pasta válida
- **THEN** uma única operação cria a pasta e os favoritos na ordem das abas, reporta contagens e não altera ou fecha abas abertas

#### Scenario: Aba não persistível no lote
- **WHEN** o conjunto contém página interna, erro, contexto privado ou URL com credencial
- **THEN** a entrada é omitida ou sanitizada conforme a política, o resultado informa a omissão e nenhum dado proibido é gravado

#### Scenario: Falha de persistência em lote
- **WHEN** a pasta ou algum favorito não pode ser salvo de forma durável
- **THEN** a operação retorna falha transacional ou relatório explícito de itens confirmados, sem anunciar sucesso total falso

#### Scenario: Perfil isolado
- **WHEN** janelas de perfis diferentes executam salvar abas em lote
- **THEN** cada operação grava somente no store do perfil que a iniciou e não inclui abas de outra janela ou perfil
