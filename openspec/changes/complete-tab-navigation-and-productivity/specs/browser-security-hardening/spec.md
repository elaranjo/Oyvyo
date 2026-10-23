## ADDED Requirements

### Requirement: Comandos de abas são validados no limite privilegiado

Criação, duplicação, movimento, fechamento em lote, busca, restauração e mute SHALL validar remetente, janela, aba, perfil, partição, URL, revisão e autorização no processo principal; IDs fornecidos pelo renderer não são autoridade suficiente.

#### Scenario: Payload válido
- **WHEN** o comando contém alvo existente, contexto autorizado e parâmetros dentro dos limites
- **THEN** somente a operação solicitada no escopo validado é executada e o resultado identifica o estado efetivo

#### Scenario: Payload adulterado
- **WHEN** o renderer envia ID de outra janela, partição, perfil, grupo ou target
- **THEN** a operação é rejeitada sem mutar dados e sem revelar se o alvo existe

### Requirement: Privacidade de abas fechadas e busca é preservada

Abas privadas, URLs com credenciais, dados de partição privada, conteúdo de páginas e estado de áudio transitório MUST NOT aparecer em snapshots comuns, histórico persistente, lista de fechadas ou índice de busca não privado.

#### Scenario: Fechar aba privada
- **WHEN** uma aba privada é fechada ou movida para descarte
- **THEN** nenhum destino, título, grupo, favicon, áudio ou relação com outras abas é gravado em store comum

#### Scenario: URL com credencial
- **WHEN** uma aba comum navega para URL contendo usuário ou senha embutidos
- **THEN** a URL é sanitizada antes de qualquer snapshot, duplicação, lista fechada ou favorito

### Requirement: Duplicação e movimento não ampliam capacidades de origem

Uma aba duplicada ou movida SHALL herdar somente permissões, partição e políticas que o destino já autoriza, sem usar transferência para contornar isolamento, certificado, popup ou permissão de origem.

#### Scenario: Duplicar conteúdo remoto
- **WHEN** o usuário duplica uma aba web
- **THEN** a nova BrowserView recebe as mesmas fronteiras de sandbox e origem, sem compartilhar handles privilegiados ou sessão debugger

#### Scenario: Mover para janela incompatível
- **WHEN** o destino usa partição, perfil ou política de segurança incompatível
- **THEN** a transferência é negada ou convertida em nova navegação explícita somente após confirmação, sem copiar o contexto protegido

### Requirement: Ações bloqueadas durante autorização sensível

Operações de aba que possam destruir, mover ou expor uma navegação de autenticação, permissão ou autorização ativa SHALL respeitar o estado de autorização e não devem confirmar mutação antes da decisão exigida.

#### Scenario: Autorização pendente
- **WHEN** uma aba possui solicitação de permissão ou autorização pendente e o usuário inicia operação destrutiva
- **THEN** o navegador bloqueia ou solicita confirmação clara, preservando o estado da autorização até resolução ou cancelamento

#### Scenario: Origem protegida
- **WHEN** uma operação tenta restaurar ou duplicar destino classificado como protegido e inválido
- **THEN** o destino é recusado ou exibido em estado de erro seguro, sem aprovação global de certificado ou permissão
