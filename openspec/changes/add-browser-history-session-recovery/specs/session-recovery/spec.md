## Purpose

Preserva o contexto de navegação entre execuções e recupera sessões interrompidas de forma previsível, configurável e resistente a dados incompletos ou corrompidos.

## ADDED Requirements

### Requirement: Snapshot versionado da sessão
O navegador SHALL persistir de forma atômica e versionada as janelas, abas abertas, ordem, aba ativa e dados mínimos necessários no store fornecido pelo `ProfileContext`. Dados de outro perfil, contextos privados ou credenciais embutidas em URL MUST NOT ser persistidos.

#### Scenario: Estado de abas alterado
- **WHEN** uma aba ou janela é criada, fechada, reordenada, ativada ou navega para um novo destino confirmado
- **THEN** um snapshot atualizado é agendado sem bloquear a interação

#### Scenario: Encerramento normal
- **WHEN** a aplicação encerra normalmente
- **THEN** o snapshot final representa o último estado consistente observável

#### Scenario: Escrita interrompida
- **WHEN** o processo termina durante a gravação
- **THEN** o próximo início encontra o snapshot anterior íntegro ou detecta o novo snapshot como inválido

### Requirement: Execução da política de startup resolvida
O serviço de recuperação SHALL consumir de `browser-default-settings` uma política já validada e resolvida para o `ProfileContext`, com exatamente um dos modos `new-tab`, `home-pages[]` ou `restore`. Esta capability MUST NOT possuir, persistir ou editar a preferência de startup.

#### Scenario: Restaurar sessão anterior
- **WHEN** a política resolvida é `restore` e existe snapshot válido para o perfil
- **THEN** o navegador recria janelas, ordem das abas e aba ativa do snapshot

#### Scenario: Iniciar com nova página
- **WHEN** a política resolvida é `new-tab`
- **THEN** o navegador solicita ao destino de nova aba compartilhado uma sessão limpa sem reabrir as abas anteriores

#### Scenario: Destinos configurados
- **WHEN** a política resolvida é `home-pages[]`
- **THEN** o navegador abre os destinos já validados na ordem fornecida para o perfil

#### Scenario: Política ausente ou incompatível
- **WHEN** a fundação de settings não consegue fornecer uma política válida
- **THEN** o serviço solicita o fallback `new-tab` sem gravar uma preferência substituta

### Requirement: Recuperação após encerramento inesperado
O navegador SHALL detectar no store do `ProfileContext` quando a sessão anterior não foi encerrada de forma limpa e oferecer recuperação sem substituir o snapshot recuperável antes da decisão do usuário.

#### Scenario: Sessão interrompida encontrada
- **WHEN** o navegador inicia após crash e encontra snapshot válido da sessão interrompida
- **THEN** oferece restaurar o contexto anterior ou iniciar uma sessão limpa

#### Scenario: Usuário restaura crash
- **WHEN** o usuário escolhe restaurar
- **THEN** as janelas e abas recuperáveis são recriadas e falhas individuais não impedem as demais

#### Scenario: Usuário descarta recuperação
- **WHEN** o usuário escolhe iniciar uma sessão limpa
- **THEN** o navegador não abre os destinos anteriores e marca a decisão de forma consistente

### Requirement: Fallback para sessão inválida
Dados de sessão incompatíveis, ausentes ou corrompidos MUST NOT impedir a inicialização. O navegador SHALL preservar uma cópia diagnóstica sem conteúdo sensível quando possível e iniciar uma sessão mínima segura.

#### Scenario: Snapshot corrompido
- **WHEN** o snapshot falha em validação, leitura ou migração
- **THEN** o navegador abre uma nova página funcional e informa que a sessão não pôde ser restaurada

#### Scenario: Aba individual inválida
- **WHEN** apenas uma entrada de aba do snapshot é inválida
- **THEN** o navegador ignora essa entrada, restaura as demais e reporta a recuperação parcial

### Requirement: Lista de abas fechadas recentemente
O navegador SHALL persistir uma lista limitada de abas fechadas recentemente com destino e contexto suficiente para reabertura, respeitando exclusões de privacidade e limpeza de histórico.

#### Scenario: Reabrir aba fechada
- **WHEN** o usuário solicita reabrir a aba fechada mais recente
- **THEN** o navegador recria a aba no destino preservado e a remove da posição correspondente da lista

#### Scenario: Limite excedido
- **WHEN** a lista ultrapassa seu limite configurado
- **THEN** os itens mais antigos são descartados primeiro

#### Scenario: Histórico limpo
- **WHEN** o usuário limpa todo o histórico e solicita remover dados relacionados
- **THEN** destinos persistidos na lista de abas fechadas também são removidos
