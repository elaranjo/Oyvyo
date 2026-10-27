## ADDED Requirements

### Requirement: Fechamento normal preserva estado antes de destruir a janela

O navegador SHALL registrar snapshot consistente de cada janela/perfil e aguardar persistência confirmada antes de descartar o último estado necessário à restauração. Um fechamento cancelado MUST conservar janela, abas e sessão anteriores.

#### Scenario: Fecha última janela normalmente
- **WHEN** o usuário fecha a última janela
- **THEN** após reabrir, a política de startup restaura abas e seleção salvas até o fechamento

#### Scenario: Fecha uma de duas janelas
- **WHEN** a janela A fecha e B continua aberta
- **THEN** ambas são restauráveis segundo a política e nenhuma aba de B é fechada ou serializada como pertencente a A

### Requirement: Interrupção de escrita não substitui versão íntegra

Escritas de sessão SHALL ser atômicas e versionadas; se fonte primária falha e fallback é usado, a próxima leitura SHALL selecionar o snapshot íntegro mais recente, sem substituir dados novos por um primário antigo.

#### Scenario: Escrita primária falha
- **WHEN** a versão N é salva em fallback após falha da fonte primária na versão N-1
- **THEN** o próximo startup recupera N ou pede decisão visível diante de inconsistência, nunca restaura N-1 silenciosamente como versão atual

#### Scenario: Crash durante escrita
- **WHEN** o processo termina entre preparar e confirmar um snapshot
- **THEN** a última versão confirmada continua disponível e a recuperação não mistura abas de duas revisões
