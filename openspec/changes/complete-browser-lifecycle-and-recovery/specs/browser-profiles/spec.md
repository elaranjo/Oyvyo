## ADDED Requirements

### Requirement: Troca de perfil vincula uma janela ao perfil solicitado

Uma troca de perfil SHALL criar ou selecionar contexto de janela e abas do perfil escolhido e atualizar a UI somente após a vinculação efetiva; uma troca que falha MUST manter contexto anterior e informar o erro.

#### Scenario: Perfil B selecionado
- **WHEN** a janela do perfil A solicita B
- **THEN** sua sessão, abas, favoritos, histórico, settings e permissões exibidos pertencem a B, e A permanece íntegro

#### Scenario: Criação de contexto falha
- **WHEN** a janela ou sessão de B não pode ser criada
- **THEN** a interface não anuncia B como ativo e nenhuma aba de A passa a usar a partição de B

### Requirement: Fechar uma janela preserva as demais

Fechamento, restauração e limpeza de uma janela SHALL limitar seus efeitos ao owner; encerrar o processo depende de não restarem janelas comuns ou privadas abertas.

#### Scenario: Fecha janela secundária
- **WHEN** a janela B é fechada com A ainda aberta
- **THEN** abas, navegação e dados de A permanecem utilizáveis e B recebe snapshot/teardown próprio
