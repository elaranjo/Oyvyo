import { redactAgentText } from '../security/agent_context_privacy';
import { parse as parseHtml } from 'parse5';
import postcss from 'postcss';
import type { NativePageFormat } from './native_page_delivery';

export interface NativePageArtifactResource {
  name?: string;
  content?: Buffer;
}

const MAX_ARTIFACT_BYTES = 32 * 1024 * 1024;
const MAX_TEXT_BYTES = 2 * 1024 * 1024;
const MAX_MIME_PARTS = 256;
const TEXT_MIME = /^(?:text\/(?:html|css|plain|xml)|application\/(?:xhtml\+xml|json|xml)|image\/svg\+xml)$/i;

function decodeText(bytes: Buffer, charset = 'utf-8'): string | undefined {
  if (!bytes.length || bytes.length > MAX_TEXT_BYTES || bytes.includes(0)) return undefined;
  if (!/^(?:utf-8|us-ascii|windows-1252|iso-8859-1)$/i.test(charset)) return undefined;
  try {
    const text = new TextDecoder(charset, { fatal: true }).decode(bytes);
    if (redactAgentText(text) !== text || /<(?:script|img|picture|svg|canvas|video|audio|object|embed|iframe|frame|applet)\b/i.test(text) ||
        /<\s*[a-z][a-z\d]*-[a-z\d-]+(?:\s|>)/i.test(text) || /\burl\s*\(/i.test(text) ||
        /@import\b/i.test(text) || /\bon[a-z][a-z\d_-]*\s*=/i.test(text) || /\bjavascript\s*:/i.test(text) ||
        /(?:href|src|poster|background)\s*=\s*["']?data:/i.test(text) ||
        /<link\b(?=[^>]*\brel\s*=\s*["']?[^>]*\bstylesheet\b)(?=[^>]*\bhref\s*=\s*["']?(?:https?:)?\/\/)[^>]*>/i.test(text)) return undefined;
    return text;
  } catch {
    return undefined;
  }
}

function cssIsSafe(source: string): boolean {
  if (!source || source.length > MAX_TEXT_BYTES) return false;
  try {
    const root = postcss.parse(source, { from: undefined });
    let safe = true;
    root.walkComments(() => { safe = false; });
    root.walkAtRules(rule => {
      if (rule.name.toLowerCase() === 'import' || /\\/u.test(rule.name + rule.params) || /\burl\s*\(/i.test(rule.params)) safe = false;
    });
    root.walkDecls(declaration => {
      const value = declaration.value;
      // CSS escapes can spell a network-loading function without its literal
      // name. Reject escaped declarations instead of guessing at decoding.
      if (value.includes('\\') || /\burl\s*\(|\b(?:image-set|-webkit-image-set|expression)\s*\(/i.test(value)) safe = false;
    });
    return safe;
  } catch {
    return false;
  }
}

interface HtmlArtifactNode {
  tagName?: string;
  nodeName?: string;
  attrs?: Array<{ name: string; value: string }>;
  childNodes?: HtmlArtifactNode[];
  content?: HtmlArtifactNode;
  value?: string;
  data?: string;
}

function htmlIsSafe(source: string): boolean {
  let parseErrors = 0;
  let document: HtmlArtifactNode;
  try {
    document = parseHtml(source, { scriptingEnabled: false, onParseError: error => { if (error.code !== 'missing-doctype') parseErrors++; } }) as unknown as HtmlArtifactNode;
  } catch { return false; }
  if (parseErrors) return false;

  let safe = true;
  const seen = new WeakSet<object>();
  const visit = (node: HtmlArtifactNode): string => {
    if (!safe || seen.has(node)) return '';
    seen.add(node);
    const tag = node.tagName?.toLowerCase();
    if (tag && /^(?:script|img|picture|svg|canvas|video|audio|object|embed|iframe|frame|applet|base)$/i.test(tag)) safe = false;
    let text = '';
    for (const attribute of node.attrs ?? []) {
      const name = attribute.name.toLowerCase(), value = attribute.value;
      if (/^on[a-z]/i.test(name) || name === 'srcdoc' || redactAgentText(value) !== value ||
          /^(?:javascript|vbscript|data):/i.test(value.trim())) safe = false;
      if (name === 'style' && !cssIsSafe(value)) safe = false;
      if (tag === 'link' && name === 'rel' && value.toLowerCase().split(/\s+/).includes('stylesheet')) {
        const href = node.attrs?.find(item => item.name.toLowerCase() === 'href')?.value.trim();
        if (!href || href.startsWith('//') || /^[a-z][a-z\d+.-]*:/i.test(href)) safe = false;
      }
    }
    if (tag === 'style') {
      const styleText = (node.childNodes ?? []).map(child => child.value ?? '').join('');
      if (!cssIsSafe(styleText)) safe = false;
    }
    if (node.value !== undefined) {
      if (redactAgentText(node.value) !== node.value) safe = false;
      text += node.value;
    }
    if (node.data !== undefined) {
      if (redactAgentText(node.data) !== node.data) safe = false;
      text += node.data;
    }
    for (const child of node.childNodes ?? []) text += visit(child);
    if (node.content) text += visit(node.content);
    return text;
  };
  visit(document);
  return safe;
}

function headerSeparator(bytes: Buffer, start: number): { index: number; length: number } | undefined {
  const crlf = bytes.indexOf(Buffer.from('\r\n\r\n'), start);
  const lf = bytes.indexOf(Buffer.from('\n\n'), start);
  if (crlf < 0 && lf < 0) return undefined;
  if (crlf >= 0 && (lf < 0 || crlf <= lf)) return { index: crlf, length: 4 };
  return { index: lf, length: 2 };
}

function parseHeaders(bytes: Buffer): Map<string, string> | undefined {
  const separator = headerSeparator(bytes, 0);
  if (!separator || separator.index > 64 * 1024) return undefined;
  const source = bytes.subarray(0, separator.index).toString('latin1').replace(/\r?\n[ \t]+/g, ' ');
  const headers = new Map<string, string>();
  for (const line of source.split(/\r?\n/)) {
    const colon = line.indexOf(':');
    if (colon <= 0) return undefined;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    // MIME header duplication has parser-dependent precedence. Fail closed so
    // the privacy scan cannot inspect a different interpretation than the
    // reader that later opens the saved archive.
    if (!key || headers.has(key) || /[\r\n\p{Cc}]/u.test(value)) return undefined;
    headers.set(key, value);
  }
  return headers;
}

function decodeQuotedPrintable(bytes: Buffer): Buffer | undefined {
  const source = bytes.toString('latin1');
  if (/=(?![\da-f]{2}|\r?\n)/i.test(source)) return undefined;
  const decoded = source.replace(/=\r?\n/g, '').replace(/=([\da-f]{2})/gi, (_all, hex: string) => String.fromCharCode(parseInt(hex, 16)));
  return Buffer.from(decoded, 'latin1');
}

function decodeMimeBody(bytes: Buffer, transferEncoding: string): Buffer | undefined {
  switch (transferEncoding.toLowerCase()) {
    case '7bit': case '8bit': case 'binary': return bytes;
    case 'quoted-printable': return decodeQuotedPrintable(bytes);
    case 'base64': {
      const encoded = bytes.toString('ascii').replace(/[\r\n\t ]/g, '');
      if (!encoded || encoded.length % 4 !== 0 || !/^(?:[a-z\d+/]{4})*(?:[a-z\d+/]{2}==|[a-z\d+/]{3}=)?$/i.test(encoded)) return undefined;
      return Buffer.from(encoded, 'base64');
    }
    default: return undefined;
  }
}

function mhtmlTextParts(document: Buffer): string[] | undefined {
  if (document.length > MAX_ARTIFACT_BYTES) return undefined;
  const outerHeaders = parseHeaders(document);
  const contentType = outerHeaders?.get('content-type');
  if (!outerHeaders || !contentType || !/^multipart\/related\b/i.test(contentType)) return undefined;
  const outerHeaderText = [...outerHeaders].map(([name, value]) => name + ': ' + value).join('\n');
  if (decodeText(Buffer.from(outerHeaderText)) === undefined) return undefined;
  const boundaryMatch = contentType.match(/(?:^|;)\s*boundary\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^;\s]+))/i);
  const boundary = (boundaryMatch?.[1] ?? boundaryMatch?.[2] ?? '').replace(/\\(.)/g, '$1');
  if (!boundary || boundary.length > 200 || /[\r\n]/.test(boundary)) return undefined;
  const outerSeparator = headerSeparator(document, 0);
  if (!outerSeparator) return undefined;
  const delimiter = Buffer.from(`--${boundary}`, 'ascii');
  const nextDelimiter = Buffer.from(`\r\n--${boundary}`, 'ascii');
  let cursor = document.indexOf(delimiter, outerSeparator.index + outerSeparator.length);
  if (cursor < 0) return undefined;
  const parts: string[] = [];
  for (let count = 0; count < MAX_MIME_PARTS; count++) {
    if (!document.subarray(cursor, cursor + delimiter.length).equals(delimiter)) return undefined;
    cursor += delimiter.length;
    if (document.subarray(cursor, cursor + 2).toString('ascii') === '--') {
      const rest = document.subarray(cursor + 2).toString('latin1');
      return parts.length && /^\r?\n?$/.test(rest) ? parts : undefined;
    }
    if (document.subarray(cursor, cursor + 2).toString('ascii') !== '\r\n') return undefined;
    cursor += 2;
    const separator = headerSeparator(document, cursor);
    if (!separator || separator.index - cursor > 64 * 1024) return undefined;
    const headers = parseHeaders(document.subarray(cursor, separator.index + separator.length));
    const partType = headers?.get('content-type');
    if (!headers || !partType || !TEXT_MIME.test(partType.split(';', 1)[0].trim())) return undefined;
    const partHeaderText = [...headers].map(([name, value]) => name + ': ' + value).join('\n');
    if (decodeText(Buffer.from(partHeaderText)) === undefined) return undefined;
    const bodyStart = cursor + separator.index - cursor + separator.length;
    const end = document.indexOf(nextDelimiter, bodyStart);
    if (end < 0) return undefined;
    const encoded = document.subarray(bodyStart, end);
    const body = decodeMimeBody(encoded, headers.get('content-transfer-encoding') || '7bit');
    const charset = partType.match(/(?:^|;)\s*charset\s*=\s*(?:"([^"]+)"|([^;\s]+))/i);
    const text = body && decodeText(body, charset?.[1] ?? charset?.[2] ?? 'utf-8');
    if (text === undefined) return undefined;
    if (partType.split(';', 1)[0].trim().toLowerCase() === 'text/css' && !cssIsSafe(text)) return undefined;
    if (/^(?:text\/html|application\/xhtml\+xml|image\/svg\+xml)$/i.test(partType.split(';', 1)[0].trim()) && !htmlIsSafe(text)) return undefined;
    parts.push(text);
    cursor = end + 2;
  }
  return undefined;
}

/** Validate the actual saved page payload, including related assets, before publication. */
export function isAgentNativePageArtifactSafe(format: NativePageFormat, document: Buffer,
  resources: readonly NativePageArtifactResource[]): boolean {
  if (!Buffer.isBuffer(document) || !document.length || document.length > MAX_ARTIFACT_BYTES || resources.length > 4096) return false;
  if (format === 'MHTML') return resources.length === 0 && mhtmlTextParts(document) !== undefined;
  const text = decodeText(document);
  if (text === undefined) return false;
  if (!htmlIsSafe(text)) return false;
  for (const resource of resources) {
    if (!resource.content || typeof resource.name !== 'string' || !resource.name || /\.(?:m|c)?js(?:$|[?#])/i.test(resource.name)) return false;
    const resourceText = decodeText(resource.content);
    if (resourceText === undefined) return false;
    if (/\.css$/i.test(resource.name ?? '') ? !cssIsSafe(resourceText) : /\.(?:html?|xhtml)$/i.test(resource.name ?? '') && !htmlIsSafe(resourceText)) return false;
  }
  return true;
}
