## MODIFIED Requirements

### Requirement: AIControl com comportamento definido
O sistema SHALL utilizar estritamente o protocolo CDP (`Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`) para todas as interações no navegador web, eliminando o uso de drivers de mouse globais do sistema operacional (`robotjs`) na navegação web para evitar divergências de coordenadas de tela e riscos de segurança.

#### Scenario: Modo AI com AIControl funcional
- **WHEN** o modo AI está ativo
- **THEN** as ações de navegação web são executadas via CDP no viewport do navegador sem invocar o driver robotjs do sistema operacional

#### Scenario: Modo AI com AIControl não inicializado
- **WHEN** o modo AI é solicitado para automação de páginas web
- **THEN** a execução procede de forma transparente via CDP, sem depender de inicialização prévia de dispositivos virtuais de sistema operacional
