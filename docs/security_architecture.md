# Arquitetura de Segurança e Limites de Confiança

Este documento descreve as diretrizes de segurança, limites de isolamento, tratamento de TLS, páginas internas e canais de IPC do Aether Browser.

---

## 1. Padrões Seguros Invariantes (Secure Defaults)

Todas as janelas (`BrowserWindow`), abas (`BrowserView`), popups e páginas internas são criadas por meio da fábrica centralizada `createSecureWebPreferences` (`src/security/web_content_config.ts`).

### Invariantes de Conteúdo Web:
- **Same-Origin Policy (SOP) & CORS**: Ativados por padrão (`webSecurity: true`).
- **Context Isolation**: Sempre ativado (`contextIsolation: true`).
- **Node.js Integration**: Sempre desativado (`nodeIntegration: false`, `nodeIntegrationInWorker: false`, `nodeIntegrationInSubFrames: false`).
- **Sandbox**: Sempre ativado (`sandbox: true`).
- **Conteúdo Inseguro**: Rejeitado (`allowRunningInsecureContent: false`).

---

## 2. Exceção Exclusiva para Desenvolvimento (Development-Only Exception)

Uma exceção para testes locais pode ser ativada configurando a variável de ambiente:
```bash
AETHER_INSECURE_DEV_MODE=1
```

### Regras de Proteção e Hard-Stop:
- **Apenas em builds não empacotadas**: A exceção só é permitida quando `app.isPackaged === false`.
- **Hard-Stop em Produção**: Se a aplicação estiver empacotada (`app.isPackaged === true`), qualquer flag ou variável de ambiente solicitando modo inseguro é **estritamente rejeitada e ignorada**, mantendo todas as proteções ativas.
- **Aviso Visível**: Quando ativado em desenvolvimento, um alerta explícito é emitido no console.

---

## 3. Validação TLS e Tratamento de Falhas de Certificado

- **Remoção de Bypasses Globais**: Não há flags `--ignore-certificate-errors` nem callbacks permissivos como `setCertificateVerifyProc(() => callback(0))` em produção.
- **Página de Erro Interna**: Erros de certificado TLS são interceptados e direcionados para a rota interna segura `aether://cert-error?host=...&error=...`.
- **Sanitização de Diagnósticos**: As URLs de erro passam por `sanitizeTlsDiagnostics`, que remove tokens de autenticação, credenciais de usuário, parâmetros de busca, fragmentos e caminhos antes da exibição ou registro em logs.

---

## 4. Registro de Páginas Internas (`internal-page-registry`)

Todas as páginas privilegiadas do navegador usam o scheme `aether://` gerenciado por `internalPageRegistry` (`src/security/internal_page_registry.ts`):
- **Scheme Privilegiado**: Registrado antes de `app.whenReady()`.
- **Roteamento Fechado**: Apenas rotas explicitamente declaradas na allowlist são servidas; rotas desconhecidas retornam `404`.
- **Bloqueio de Path Traversal**: Tentativas de navegação usando `..`, `%2e%2e`, barras invertidas ou caracteres nulos retornam `400 Bad Request`.
- **CSP Declarativa Estrita**: Cada página aplica sua própria CSP (padrão: `default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; script-src 'self'`).
- **Consumidores Compartilhados**: Erro TLS, nova aba (`aether://newtab`) e modo leitura (`aether://reader`) compartilham a mesma fundação sem schemes ou portas TCP paralelas.

---

## 5. Automação via `webContents.debugger`

- **Sem Porta HTTP/WS CDP em Produção**: A automação do navegador não abre portas TCP como `--remote-debugging-port`.
- **Anexação Direta ao Target Gerenciado**: O `WebContentsDebuggerAdapter` (`src/core/debugger_adapter.ts`) anexa sessões `webContents.debugger` diretamente ao `webContents` da aba ativa.
- **Serialização de Posse e Fail-Closed**: Ao trocar ou fechar abas, o target antigo é desanexado e qualquer comando para targets órfãos é rejeitado imediatamente.

---

## 6. IPC Tipado e Gerenciamento de Streams

- **Substituição de WebSocket Local**: O painel e o processo principal comunicam-se via IPC tipado do Electron (`ipcMain` / `ipcRenderer`) exposto pelo `contextBridge`.
- **Validação de Remetente e Carga Útil**: `validateIpcSender` e `validateChatPayload` validam IDs de WebContents remetentes e impõem limites de tamanho de mensagem (máximo 64 KB).
- **Ciclo de Vida de Streams**: O `StreamLifecycleManager` garante exatamente um evento terminal (`completed`, `cancelled` ou `error`) e realiza a limpeza de recursos quando abas ou janelas são fechadas.

---

## 7. Regra de Rollback

Caso seja necessário realizar rollback de qualquer alteração de segurança:
- Reverter a release como uma unidade completa via controle de versão (`git revert`).
- **Nunca reintroduzir bypasses globais (`--disable-web-security`, `--ignore-certificate-errors`, `callback(0)`) em código de produção.**
