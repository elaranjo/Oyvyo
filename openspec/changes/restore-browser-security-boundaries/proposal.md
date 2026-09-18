## Why

O navegador atualmente desativa a política de mesma origem, aceita certificados inválidos e expõe superfícies de automação locais sem o isolamento esperado de um produto de navegação. Nenhuma funcionalidade de uso diário deve avançar sobre essa base, pois ela compromete a confiança em páginas, sessões e credenciais.

## What Changes

- **BREAKING**: remover `--disable-web-security`, `--ignore-certificate-errors` e `webSecurity: false` dos processos e views de produção.
- Restaurar validação TLS padrão e apresentar falhas de certificado sem ignorá-las silenciosamente.
- Executar renderer e conteúdo web com sandbox, context isolation e navegação privilegiada mínima compatíveis com Electron.
- Substituir o remote debugging port bruto por sessões `webContents.debugger` anexadas somente aos targets gerenciados pelo processo principal.
- Eliminar o WebSocket interno quando houver equivalente IPC e adicionar testes de regressão de isolamento.
- Definir uma exceção de desenvolvimento explícita, opt-in e impossível de ativar acidentalmente em build empacotado.
- Criar um registro único de páginas internas com scheme privilegiado, roteamento fechado, CSP por página e allowlist de preload, compartilhado por erros TLS, nova aba e reader mode.

## Capabilities

### New Capabilities

- `internal-page-registry`: registro, roteamento e política de segurança comuns para páginas internas confiáveis do navegador.

### Modified Capabilities

- `browser-security-hardening`: tornar executáveis e verificáveis os requisitos existentes de SOP, TLS, sandbox, CDP local e IPC interno seguro.

## Impact

Afeta `src/main.ts`, criação de `BrowserWindow`/`BrowserView`, anexação do debugger por `webContents`, WebSocket bridge, scheme/roteamento de páginas internas, preload/IPC, testes de processo principal e configuração de desenvolvimento. Nova aba e reader mode passam a depender de `internal-page-registry`. Pode revelar integrações que dependem hoje de CORS ou certificados inválidos e exigirá migração controlada.
