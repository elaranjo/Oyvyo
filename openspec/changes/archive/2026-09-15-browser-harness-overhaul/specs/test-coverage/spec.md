## ADDED Requirements

### Requirement: Testes de integração com navegador real (E2E Harness)
A suíte de testes SHALL incluir testes de integração que iniciam uma instância real de Chromium/CDP ou Electron headless e validam a execução de comandos contra uma página HTML de teste local.

#### Scenario: Execução de ações reais contra página de teste
- **WHEN** os testes de integração do harness do navegador são executados
- **THEN** uma página local contendo botões, inputs, iframes e SPAs é carregada, os marcadores SoM são gerados com precisão e cliques reais via CDP são confirmados sem mocks de CDP
