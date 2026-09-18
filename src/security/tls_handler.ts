import { internalPageRegistry } from './internal_page_registry';

export interface SanitizedTlsDiagnostic {
  host: string;
  errorCategory: string;
  sanitizedUrl: string;
}

/**
 * Sanitizes TLS error information to ensure credentials, tokens, query params,
 * fragments, and paths are completely stripped before logging or displaying.
 */
export function sanitizeTlsDiagnostics(rawUrl: string, rawError: string): SanitizedTlsDiagnostic {
  let host = 'unknown-host';
  let sanitizedUrl = 'https://unknown-host/';

  try {
    const parsed = new URL(rawUrl);
    host = parsed.hostname || 'unknown-host';
    const portPart = parsed.port ? `:${parsed.port}` : '';
    sanitizedUrl = `${parsed.protocol}//${host}${portPart}/`;
  } catch {
    // If URL parsing fails, extract safe host-like characters
    const match = rawUrl.match(/https?:\/\/([^/?#:]+)/i);
    if (match) {
      host = match[1];
      sanitizedUrl = `https://${host}/`;
    }
  }

  // Normalize error category to standard known codes
  let errorCategory = 'CERT_ERROR_UNKNOWN';
  const upperError = (rawError || '').toUpperCase();
  if (upperError.includes('DATE') || upperError.includes('EXPIRED') || upperError.includes('NOT_YET_VALID')) {
    errorCategory = 'CERT_DATE_INVALID';
  } else if (upperError.includes('AUTHORITY') || upperError.includes('UNTRUSTED') || upperError.includes('SELF_SIGNED') || upperError.includes('AUTHORITY_INVALID')) {
    errorCategory = 'CERT_AUTHORITY_INVALID';
  } else if (upperError.includes('COMMON_NAME') || upperError.includes('NAME_INVALID')) {
    errorCategory = 'CERT_COMMON_NAME_INVALID';
  } else if (upperError.includes('REVOKED')) {
    errorCategory = 'CERT_REVOKED';
  } else if (upperError.includes('WEAK_KEY') || upperError.includes('WEAK_SIGNATURE')) {
    errorCategory = 'CERT_WEAK_CRYPTO';
  } else if (rawError) {
    errorCategory = rawError.replace(/[^A-Z0-9_]/gi, '_').toUpperCase();
  }

  return {
    host,
    errorCategory,
    sanitizedUrl,
  };
}

/**
 * Escapes HTML entities to prevent XSS when rendering user-controlled or network-derived strings.
 */
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Registers the standard certificate-error page in the internal page registry.
 */
export function registerCertificateErrorPage(): void {
  internalPageRegistry.registerPage({
    id: 'certificate-error',
    route: 'cert-error',
    csp: "default-src 'none'; style-src 'unsafe-inline'; font-src 'self';",
    renderHtml: (params) => {
      const host = escapeHtml(params.host || 'desconhecido');
      const error = escapeHtml(params.error || 'CERT_ERROR');

      return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <title>Aviso de Segurança: Certificado Inválido</title>
  <style>
    :root {
      --bg: #0f172a;
      --card-bg: #1e293b;
      --text: #f8fafc;
      --text-muted: #94a3b8;
      --danger: #ef4444;
      --primary: #3b82f6;
    }
    body {
      margin: 0;
      padding: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      background-color: var(--bg);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      color: var(--text);
    }
    .card {
      background-color: var(--card-bg);
      border-radius: 12px;
      padding: 32px;
      max-width: 520px;
      width: 90%;
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5);
      border: 1px solid rgba(239, 68, 68, 0.2);
    }
    .icon {
      font-size: 40px;
      margin-bottom: 16px;
    }
    h1 {
      margin: 0 0 12px 0;
      font-size: 22px;
      font-weight: 600;
    }
    p {
      margin: 0 0 16px 0;
      line-height: 1.5;
      color: var(--text-muted);
      font-size: 14px;
    }
    .badge {
      display: inline-block;
      padding: 4px 8px;
      border-radius: 6px;
      background-color: rgba(239, 68, 68, 0.15);
      color: var(--danger);
      font-family: monospace;
      font-size: 12px;
      margin-bottom: 20px;
    }
    .host-box {
      font-family: monospace;
      color: var(--text);
      font-weight: 600;
    }
    .actions {
      display: flex;
      gap: 12px;
      margin-top: 24px;
    }
    .btn {
      padding: 10px 18px;
      border-radius: 6px;
      font-weight: 500;
      font-size: 14px;
      cursor: pointer;
      text-decoration: none;
      text-align: center;
      border: none;
    }
    .btn-primary {
      background-color: var(--primary);
      color: white;
    }
    .btn-secondary {
      background-color: transparent;
      border: 1px solid #475569;
      color: var(--text-muted);
    }
  </style>
</head>
<body>
  <div class="card">
    <div class="icon">🛡️</div>
    <h1>Sua conexão não é privada</h1>
    <p>O navegador impediu o acesso a <span class="host-box">${host}</span> porque o servidor apresentou um certificado de segurança inválido ou não confiável.</p>
    <div class="badge">Código do Erro: ${error}</div>
    <p>Nenhuma credencial ou dado foi transmitido ao servidor de destino.</p>
  </div>
</body>
</html>`;
    },
  });
}

/**
 * Registers default built-in conformance page templates (new-tab and reader-mode contracts).
 */
export function registerBuiltInPages(): void {
  registerCertificateErrorPage();

  // Register new-tab fixture/contract
  internalPageRegistry.registerPage({
    id: 'newtab',
    route: 'newtab',
    csp: "default-src 'none'; style-src 'unsafe-inline'; font-src 'self';",
    renderHtml: () => `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <title>Nova Guia</title>
  <style>
    body { background: #0f172a; color: #f8fafc; font-family: sans-serif; display: flex; align-items: center; justify-content: center; height: 100vh; margin: 0; }
  </style>
</head>
<body>
  <h2>Aether Browser</h2>
</body>
</html>`,
  });

  // Register reader-mode fixture/contract
  internalPageRegistry.registerPage({
    id: 'reader',
    route: 'reader',
    csp: "default-src 'none'; style-src 'unsafe-inline'; font-src 'self';",
    renderHtml: (params) => {
      const title = escapeHtml(params.title || 'Modo Leitura');
      const content = escapeHtml(params.content || '');
      return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <title>${title}</title>
  <style>
    body { max-width: 680px; margin: 40px auto; padding: 0 20px; font-family: Georgia, serif; line-height: 1.8; color: #333; }
  </style>
</head>
<body>
  <h1>${title}</h1>
  <div>${content}</div>
</body>
</html>`;
    },
  });
}
