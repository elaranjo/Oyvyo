import { internalPageRegistry } from '../security/internal_page_registry';
import type { ErrorCategory } from './types';
import { safeErrorNameForLog } from '../security/log_redaction';

export interface NavigationErrorRecord {
  token: string;
  tabId: string;
  attemptedUrl: string;
  errorCategory: ErrorCategory;
  errorCode?: number;
  errorDescription?: string;
  timestamp: number;
}

// In-memory token store for navigation retries
const errorTokenStore = new Map<string, NavigationErrorRecord>();

export function storeNavigationError(record: Omit<NavigationErrorRecord, 'token' | 'timestamp'>): string {
  const token = `err-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
  const fullRecord: NavigationErrorRecord = {
    ...record,
    token,
    timestamp: Date.now(),
  };
  errorTokenStore.set(token, fullRecord);

  // Clean old tokens (> 100 entries)
  if (errorTokenStore.size > 100) {
    const oldestKey = errorTokenStore.keys().next().value;
    if (oldestKey) errorTokenStore.delete(oldestKey);
  }

  return token;
}

export function getNavigationErrorByToken(token: string): NavigationErrorRecord | undefined {
  return errorTokenStore.get(token);
}

export function removeNavigationErrorByToken(token: string): void {
  errorTokenStore.delete(token);
}

function getFriendlyErrorTitle(category: ErrorCategory): string {
  switch (category) {
    case 'offline':
      return 'Você não está conectado à internet';
    case 'dns':
      return 'Não foi possível encontrar o endereço do servidor';
    case 'timeout':
      return 'O servidor demorou muito para responder';
    case 'tls':
      return 'Sua conexão não é privada ou segura';
    case 'blocked':
      return 'Navegação bloqueada por segurança';
    case 'http':
    case 'network':
    default:
      return 'Não foi possível acessar este site';
  }
}

function getFriendlyErrorDescription(category: ErrorCategory, attemptedUrl: string, errorDescription?: string): string {
  if (errorDescription) return errorDescription;
  switch (category) {
    case 'offline':
      return 'Verifique seus cabos de rede, modem e roteador ou reconecte o Wi-Fi.';
    case 'dns':
      return `O DNS não conseguiu resolver o endereço para "${attemptedUrl}". Verifique a digitação ou as configurações de rede.`;
    case 'timeout':
      return `A conexão com "${attemptedUrl}" expirou antes de receber uma resposta.`;
    case 'tls':
      return `O certificado de segurança de "${attemptedUrl}" não é confiável.`;
    case 'blocked':
      return 'Esta página ou esquema foi bloqueado pelas políticas de segurança do navegador.';
    case 'http':
    case 'network':
    default:
      return `Ocorreu uma falha de rede ao tentar carregar "${attemptedUrl}".`;
  }
}

export function renderNetErrorHtml(params: Record<string, string>): string {
  const attemptedUrl = params.url ? decodeURIComponent(params.url) : 'sobre:em-branco';
  const category = (params.category as ErrorCategory) || 'network';
  const description = params.desc ? decodeURIComponent(params.desc) : undefined;

  const title = getFriendlyErrorTitle(category);
  const detail = getFriendlyErrorDescription(category, attemptedUrl, description);

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      background-color: #f8fafc;
      color: #1e293b;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 24px;
      user-select: none;
    }
    .card {
      background: #ffffff;
      border-radius: 16px;
      padding: 40px;
      max-width: 560px;
      width: 100%;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.06);
      border: 1px solid #e2e8f0;
      text-align: center;
    }
    .icon {
      width: 64px;
      height: 64px;
      margin: 0 auto 20px auto;
      border-radius: 50%;
      background: #fee2e2;
      color: #ef4444;
      display: flex;
      align-items: center;
      justify-content: center;
    }
    .icon svg {
      width: 32px;
      height: 32px;
    }
    h1 {
      font-size: 20px;
      font-weight: 600;
      margin-bottom: 12px;
      color: #0f172a;
    }
    p {
      font-size: 14px;
      line-height: 1.6;
      color: #64748b;
      margin-bottom: 24px;
    }
    .url-badge {
      display: inline-block;
      background: #f1f5f9;
      padding: 6px 12px;
      border-radius: 8px;
      font-family: monospace;
      font-size: 13px;
      color: #475569;
      word-break: break-all;
      margin-bottom: 24px;
      max-width: 100%;
    }
    .actions {
      display: flex;
      gap: 12px;
      justify-content: center;
    }
    .btn {
      padding: 10px 20px;
      border-radius: 8px;
      font-size: 14px;
      font-weight: 500;
      cursor: pointer;
      border: none;
      transition: background-color 0.15s ease;
    }
    .btn-primary {
      background: #2563eb;
      color: #ffffff;
    }
    .btn-primary:hover {
      background: #1d4ed8;
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="12" y1="8" x2="12" y2="12"></line>
        <line x1="12" y1="16" x2="12.01" y2="16"></line>
      </svg>
    </div>
    <h1>${title}</h1>
    <div class="url-badge">${attemptedUrl}</div>
    <p>${detail}</p>
    <div class="actions">
      <button class="btn btn-primary" onclick="window.location.reload()">Tentar novamente</button>
    </div>
  </div>
</body>
</html>`;
}

export function registerNavigationErrorPage(): void {
  try {
    internalPageRegistry.registerPage({
      id: 'net-error',
      route: 'net-error',
      csp: "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:;",
      renderHtml: renderNetErrorHtml,
    });
  } catch (err) {
    // If already registered, ignore
    console.log('[Navigation] net-error page already registered or skipped:', safeErrorNameForLog(err));
  }
}
