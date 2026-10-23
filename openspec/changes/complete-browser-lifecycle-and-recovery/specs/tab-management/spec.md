## ADDED Requirements

### Requirement: Fechamento respeita bloqueio de saída da página

Fechar aba ou janela SHALL respeitar o cancelamento válido de `beforeunload` nos casos suportados pelo runtime, publicar o estado somente após resultado nativo e manter a aba quando o usuário escolhe permanecer.

#### Scenario: Usuário cancela saída
- **WHEN** página com alterações pendentes apresenta confirmação e o usuário cancela
- **THEN** aba/janela continuam abertas, o conteúdo não é destruído e a sessão não registra a aba como fechada

#### Scenario: Usuário confirma saída
- **WHEN** o usuário confirma fechar a aba com `beforeunload`
- **THEN** apenas a aba alvo é fechada e as demais preservam foco e contexto

### Requirement: Falha de renderer oferece recuperação local

O navegador SHALL sinalizar aba sem resposta ou renderer destruído e oferecer recarga/fechamento no contexto correspondente, sem derrubar outras abas ou esconder o erro.

#### Scenario: Renderer de aba cai
- **WHEN** o processo de conteúdo da aba A termina inesperadamente
- **THEN** a janela mostra um estado recuperável para A e a aba B permanece navegável
