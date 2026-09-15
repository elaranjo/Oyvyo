## Purpose

Define o comportamento do `AIControl`/HID: decidir entre auditar o uso de `robotjs` (input de sistema real) ou limpar o modo AI no-op, eliminando a contradição com a documentação.

## ADDED Requirements

### Requirement: AIControl com comportamento definido
O `AIControl` SHALL ter um comportamento explícito e documentado: ou executa input HID real auditado, ou é um stub puro sem efeitos colaterais. Não pode ser um no-op silencioso que parece ativo.

#### Scenario: Modo AI com AIControl funcional
- **WHEN** o modo AI está ativo e `initVirtualDevices()` foi chamado com sucesso
- **THEN** `moveMouseRel`/`click`/`typeKey` executam input real

#### Scenario: Modo AI com AIControl não inicializado
- **WHEN** o modo AI está ativo mas `initVirtualDevices()` não foi chamado ou falhou
- **THEN** o sistema reporta explicitamente que o input AI não está disponível, em vez de no-op silencioso

### Requirement: Contradição com documentação resolvida
O uso de `robotjs` (input de sistema não-auditado) SHALL ser reconciliado com o aviso do CLAUDE.md/README de que HID não está implementado.

#### Scenario: Decisão de auditar robotjs
- **WHEN** `robotjs` é mantido como mecanismo de input
- **THEN** passa por revisão de segurança e a documentação é atualizada para refletir o uso real

#### Scenario: Decisão de remover robotjs
- **WHEN** `robotjs` é removido
- **THEN** o modo AI degrada explicitamente para CDP ou é desabilitado, e a dependência é removida
