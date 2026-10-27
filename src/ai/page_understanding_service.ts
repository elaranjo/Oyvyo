import { randomUUID } from 'node:crypto';
import type { BrowserManager } from '../core/browser_manager';
import type {
  ContentBlock,
  EvidenceSignal,
  InteractiveElementSnapshot,
  PageRegion,
  PageUnderstandingLimits,
  PageUnderstandingSnapshot,
  PageRect,
} from './page_snapshot';

interface RawUnderstanding {
  url: string;
  title: string;
  fullText: string;
  contentPartial: boolean;
  partialReason?: string;
  regions: Omit<PageRegion, 'id'>[];
  contentBlocks: Array<Omit<ContentBlock, 'id' | 'regionId'> & { regionIndex?: number }>;
  interactiveElements: Omit<InteractiveElementSnapshot, 'ref' | 'regionId'>[];
  focusedElementIndex?: number;
  viewport: PageUnderstandingSnapshot['viewport'];
  validationErrors?: string[];
}

const DEFAULT_LIMITS: Required<PageUnderstandingLimits> = {
  maxTextChars: 480_000,
  maxChunkChars: 8_000,
  maxBlocks: 400,
  maxRegions: 100,
  maxElements: 300,
  maxDepth: 12,
};

const EXTRACTION_EXPRESSION = (limits: Required<PageUnderstandingLimits>): string => `(() => {
  const clean = (value) => String(value || '').replace(/\\s+/g, ' ').trim();
  const attr = (el, name) => el.getAttribute(name) || undefined;
  const labelledByText = (el) => {
    const ids = clean(attr(el, 'aria-labelledby') || '').split(' ').filter(Boolean);
    return ids.map((id) => document.getElementById(id)).filter(Boolean).map((node) => clean(node.innerText || node.textContent || '')).filter(Boolean).join(' ');
  };
  const accessibleTextOf = (el) => clean(attr(el, 'aria-label') || labelledByText(el) || attr(el, 'title') || attr(el, 'placeholder') || el.value || el.innerText || el.textContent || '');
  const textOf = (el) => accessibleTextOf(el);
  const semanticHintOf = (el) => {
    const role = (attr(el, 'role') || '').toLowerCase();
    const ariaHasPopup = (attr(el, 'aria-haspopup') || '').toLowerCase();
    const ariaAutocomplete = attr(el, 'aria-autocomplete');
    const className = clean((el.className && typeof el.className === 'string' ? el.className : '')).toLowerCase();
    const text = clean([accessibleTextOf(el), attr(el, 'name'), attr(el, 'data-control-name'), className].filter(Boolean).join(' ')).toLowerCase();
    if (role === 'combobox' || ariaAutocomplete || ariaHasPopup === 'listbox' || /combobox|autocomplete|select-dropdown/.test(className)) return 'combobox-input';
    if (role === 'option' || /option|select-item|pac-item/.test(className)) return 'combobox-option';
    if (role === 'gridcell' || attr(el, 'aria-roledescription') === 'datepicker' || /calendar|datepicker|day-cell|picker-cell/.test(className)) return 'datepicker-cell';
    if (/\\b(start|write|create|compose|new|add|escrever|criar|novo|nova)\\b/.test(text) && /\\b(post|article|artigo|publica[cç][aã]o|publicar)\\b/.test(text)) return 'compose-content';
    if (/\\b(search|buscar|pesquisar)\\b/.test(text)) return 'search';
    if (/\\b(send|submit|publish|postar|publicar|enviar)\\b/.test(text)) return 'submit';
    return undefined;
  };
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; };
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0'; };
  const signal = (source, value, weight) => ({ source, value, weight });
  const regions = [];
  const blocks = [];
  const elements = [];
  const regionByElement = new WeakMap();
  let focusedElementIndex;
  const regionTags = new Map([['header', 'header'], ['nav', 'nav'], ['main', 'main'], ['aside', 'aside'], ['footer', 'footer'], ['form', 'form']]);
  const roleMap = new Map([['banner', 'header'], ['navigation', 'nav'], ['main', 'main'], ['complementary', 'aside'], ['contentinfo', 'footer'], ['form', 'form'], ['region', 'section']]);
  const roleFor = (el) => {
    const tag = el.tagName.toLowerCase();
    const explicit = (attr(el, 'role') || '').toLowerCase();
    if (roleMap.has(explicit)) return { role: roleMap.get(explicit), confidence: 1, signals: [signal('aria', 'role=' + explicit, 1)] };
    if (regionTags.has(tag)) return { role: regionTags.get(tag), confidence: 1, signals: [signal('html', tag, 1)] };
    const token = clean((el.id || '') + ' ' + (el.className && typeof el.className === 'string' ? el.className : '')).toLowerCase();
    const match = token.match(/\\b(header|navbar|navigation|nav|sidebar|aside|footer|main|content|article|section|menu)\\b/);
    if (match) {
      const role = match[1] === 'navbar' || match[1] === 'navigation' || match[1] === 'nav' ? 'nav' : match[1] === 'sidebar' ? 'aside' : match[1] === 'content' || match[1] === 'article' ? 'main' : match[1];
      return { role, confidence: 0.55, signals: [signal('attribute', match[0], 0.55)] };
    }
    return null;
  };
  const all = Array.from(document.querySelectorAll('*')).filter((el) => {
    let depth = 0; let node = el; while (node && node.parentElement && depth < ${limits.maxDepth}) { depth++; node = node.parentElement; }
    return depth <= ${limits.maxDepth};
  });
  const zIndexOf = (el) => { let node = el; let maxZ = 0; while (node && node !== document.body && node !== document.documentElement) { const style = window.getComputedStyle(node); const val = Number(style.zIndex); if (Number.isFinite(val) && val > maxZ) maxZ = val; node = node.parentElement; } return maxZ; };
  const areaOf = (el) => { const r = el.getBoundingClientRect(); return r.width * r.height; };
  const isModalDialog = (el) => {
    if (!visible(el)) return false;
    if (!el || el === document.body || el === document.documentElement || el.tagName === 'BODY' || el.tagName === 'HTML') return false;
    const viewportArea = innerWidth * innerHeight; const area = areaOf(el);
    if (area >= viewportArea * 0.95 || area < 2000) return false;
    const tag = el.tagName.toLowerCase(); const role = (attr(el, 'role') || '').toLowerCase(); const ariaModal = attr(el, 'aria-modal');
    if (tag === 'dialog' || role === 'dialog' || role === 'alertdialog' || ariaModal === 'true') return true;
    const style = getComputedStyle(el); const isPositioned = style.position === 'fixed' || style.position === 'absolute' || zIndexOf(el) > 0;
    const hasInteractive = Boolean(el.querySelector && el.querySelector('button, input, textarea, [contenteditable], [role="button"], [role="textbox"], a[href]'));
    return isPositioned && hasInteractive && area > viewportArea * 0.04;
  };
  const findActiveModal = () => {
    const explicitCandidates = Array.from(document.querySelectorAll('dialog[open],[role="dialog"]:not([aria-hidden="true"]),[role="alertdialog"]:not([aria-hidden="true"]),[aria-modal="true"]:not([aria-hidden="true"])')).filter(isModalDialog);
    if (explicitCandidates.length > 0) return explicitCandidates.sort((a, b) => (zIndexOf(b) - zIndexOf(a)) || (areaOf(a) - areaOf(b)))[0];
    const overlays = Array.from(document.querySelectorAll('[class*="overlay" i],[class*="backdrop" i],[class*="modal" i]')).filter((el) => {
      if (!visible(el) || el === document.body || el === document.documentElement) return false;
      const style = getComputedStyle(el); return (style.position === 'fixed' || style.position === 'absolute') && zIndexOf(el) >= 10;
    });
    for (const overlay of overlays) {
      const inner = overlay.querySelector('dialog,[role="dialog"],[class*="modal" i]:not([class*="overlay" i]),[class*="dialog" i],[class*="content" i],[class*="sheet" i],[class*="drawer" i]');
      if (inner && isModalDialog(inner)) return inner;
    }
    const genericCandidates = Array.from(document.querySelectorAll('[class*="modal" i],[class*="dialog" i],[class*="sheet" i],[class*="drawer" i],[class*="popup" i]')).filter(isModalDialog);
    if (genericCandidates.length > 0) return genericCandidates.sort((a, b) => (zIndexOf(b) - zIndexOf(a)) || (areaOf(a) - areaOf(b)))[0];
    return null;
  };
  const modal = findActiveModal();
  const scopedAll = modal ? Array.from(modal.querySelectorAll('*')) : all;
  const regionElements = scopedAll.filter((el) => roleFor(el) && visible(el)).slice(0, ${limits.maxRegions});
  regionElements.forEach((el, index) => {
    const inferred = roleFor(el); const item = { role: inferred.role, label: attr(el, 'aria-label') || attr(el, 'id'), text: textOf(el).slice(0, 2000), rect: rectOf(el), confidence: inferred.confidence, signals: inferred.signals };
    regions.push(item); regionByElement.set(el, index);
  });
  const blockSelector = 'h1,h2,h3,h4,h5,h6,p,li,dt,dd,table,article,form,img,video,[role="article"],[role="heading"]';
  Array.from((modal || document).querySelectorAll(blockSelector)).filter(visible).slice(0, ${limits.maxBlocks}).forEach((el) => {
    const tag = el.tagName.toLowerCase(); const role = attr(el, 'role');
    let type = 'unknown'; let level;
    if (/^h[1-6]$/.test(tag) || role === 'heading') { type = 'heading'; level = Number(attr(el, 'aria-level') || tag.slice(1)) || undefined; }
    else if (tag === 'p' || tag === 'dt' || tag === 'dd') type = 'paragraph';
    else if (tag === 'li') type = 'list';
    else if (tag === 'table') type = 'table';
    else if (tag === 'article' || role === 'article') type = 'article';
    else if (tag === 'form') type = 'form';
    else if (tag === 'img' || tag === 'video') type = 'image';
    else if (tag === 'form' || role === 'dialog' || role === 'widget') type = 'widget';
    const text = tag === 'img' ? (attr(el, 'alt') || '') : textOf(el);
    let parent = el.parentElement; let regionIndex;
    while (parent && regionIndex === undefined) { regionIndex = regionByElement.get(parent); parent = parent.parentElement; }
    if (text || type === 'image' || type === 'table') blocks.push({ type, text: text.slice(0, 8000), headingLevel: level, rect: rectOf(el), regionIndex: regionByElement.get(el.parentElement) });
  });
  const interactiveSelector = 'a[href],button,input,textarea,select,summary,[role="button"],[role="link"],[role="checkbox"],[role="menuitem"],[role="option"],[role="tab"],[role="textbox"],[role="combobox"],[role="gridcell"],[tabindex]:not([tabindex="-1"]),[onclick],[contenteditable]:not([contenteditable="false"])';
  const nonEditable = new Set(['hidden','button','submit','reset','checkbox','radio','file','image','range','color']);
  Array.from((modal || document).querySelectorAll(interactiveSelector)).filter(visible).slice(0, ${limits.maxElements}).forEach((el, index) => {
    const tag = el.tagName.toLowerCase(); const inputType = attr(el, 'type')?.toLowerCase(); const role = attr(el, 'role');
    const label = attr(el, 'aria-label') || labelledByText(el) || attr(el, 'title') || attr(el, 'placeholder') || (el.labels && el.labels[0] ? textOf(el.labels[0]) : undefined);
    const semanticHint = semanticHintOf(el);
    const editable = tag === 'textarea' || (tag === 'input' && !nonEditable.has(inputType || '')) || el.isContentEditable || (el.hasAttribute('contenteditable') && attr(el, 'contenteditable') !== 'false') || role === 'textbox';
    const state = { focused: document.activeElement === el, expanded: attr(el, 'aria-expanded') === undefined ? undefined : attr(el, 'aria-expanded') === 'true', selected: attr(el, 'aria-selected') === undefined ? undefined : attr(el, 'aria-selected') === 'true', checked: typeof el.checked === 'boolean' ? el.checked : undefined, disabled: Boolean(el.disabled || attr(el, 'aria-disabled') === 'true'), visible: true, value: typeof el.value === 'string' ? el.value.slice(0, 1000) : undefined };
    const style = getComputedStyle(el); const signals = [signal('attribute', tag, 0.4)];
    if (role) signals.push(signal('aria', 'role=' + role, 0.9)); if (label) signals.push(signal('text', 'label=' + label, 0.7)); if (semanticHint) signals.push(signal('text', 'intent=' + semanticHint, 0.8)); if (attr(el, 'onclick') || el.onclick) signals.push(signal('behavior', 'click-handler', 0.6)); if (style.cursor === 'pointer') signals.push(signal('style', 'cursor-pointer', 0.5)); if (el.tabIndex >= 0) signals.push(signal('attribute', 'tabindex', 0.5));
    elements.push({ tag, inputType, role, label, semanticHint, name: attr(el, 'name'), placeholder: attr(el, 'placeholder'), text: textOf(el).slice(0, 500), editable, disabled: state.disabled, state, rect: rectOf(el), signals, confidence: role || tag !== 'div' ? 0.9 : 0.55 });
    if (state.focused) focusedElementIndex = index;
  });
  const fullText = clean(document.body?.innerText || document.documentElement?.innerText || '');
  const scrollContainers = all.filter((el) => { const s = getComputedStyle(el); return (s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 20; }).length;
  const validationErrors = [];
  const errorElements = Array.from(document.querySelectorAll('[aria-invalid="true"], [role="alert"], .invalid-feedback, .error-message, .form-error, [class*="error" i], [class*="invalid" i]')).filter(visible);
  for (const el of errorElements) {
    const errText = clean(textOf(el));
    if (errText && errText.length > 2 && errText.length < 200 && !validationErrors.includes(errText)) {
      if (/obrigat[oó]rio|required|inv[aá]lido|inv[aá]lida|invalid|erro|error|preencha/i.test(errText)) {
        validationErrors.push(errText);
        if (validationErrors.length >= 10) break;
      }
    }
  }
  return { url: location.href, title: document.title, fullText: fullText.slice(0, ${limits.maxTextChars}), contentPartial: fullText.length > ${limits.maxTextChars} || scrollContainers > 0, partialReason: fullText.length > ${limits.maxTextChars} ? 'text-limit' : scrollContainers > 0 ? 'scroll-container-or-virtualization' : undefined, regions, contentBlocks: blocks, interactiveElements: elements, focusedElementIndex, viewport: { width: innerWidth, height: innerHeight, scrollX: scrollX, scrollY: scrollY, scrollHeight: document.documentElement.scrollHeight }, validationErrors: validationErrors.length > 0 ? validationErrors : undefined };
})()`;

export class PageUnderstandingService {
  private readonly browserManager: BrowserManager;
  private readonly limits: Required<PageUnderstandingLimits>;
  private generation = 0;
  private current?: PageUnderstandingSnapshot;
  private readonly enabled: boolean;

  constructor(browserManager: BrowserManager, limits: PageUnderstandingLimits = {}, enabled = process.env.OYVYO_PAGE_UNDERSTANDING !== 'false') {
    this.browserManager = browserManager;
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.enabled = enabled;
  }

  public getCurrentSnapshot(): PageUnderstandingSnapshot | undefined { return this.current; }

  public invalidate(): void { this.current = undefined; }

  public async capture(): Promise<PageUnderstandingSnapshot | null> {
    if (!this.enabled) return null;
    const raw = await this.browserManager.evaluate<RawUnderstanding>(EXTRACTION_EXPRESSION(this.limits));
    if (!raw || typeof raw !== 'object') return null;
    let accessibilityTree: unknown[] | undefined;
    try {
      const client = this.browserManager.getCDP() ?? await this.browserManager.ensureConnection();
      const tree = await (client as any)?.Accessibility?.getFullAXTree?.();
      if (Array.isArray(tree?.nodes)) accessibilityTree = tree.nodes;
    } catch {
      // A página continua utilizável quando Accessibility não está disponível.
    }
    const observationId = randomUUID();
    const regionIds = raw.regions.map((_, index) => `region-${observationId}-${index + 1}`);
    const regions = raw.regions.map((region, index) => ({ ...region, id: regionIds[index] }));
    const contentBlocks = raw.contentBlocks.map((block, index) => ({ ...block, id: `block-${observationId}-${index + 1}`, regionId: typeof block.regionIndex === 'number' ? regionIds[block.regionIndex] : undefined })) as ContentBlock[];
    const interactiveElements = raw.interactiveElements.map((element, index) => {
      const visualId = index + 1;
      const ref = { observationId, visualId, fingerprint: { tag: element.tag, role: element.role, text: element.text, label: element.label, rect: element.rect } };
      return { ...element, ref, regionId: this.findRegion(element.rect, regions), signals: element.signals as EvidenceSignal[] };
    }) as InteractiveElementSnapshot[];
    const snapshot: PageUnderstandingSnapshot = {
      observationId, generation: ++this.generation, capturedAt: Date.now(), url: raw.url || '', title: raw.title || '',
      fullText: raw.fullText || '', textChunks: this.chunk(raw.fullText || ''), contentPartial: Boolean(raw.contentPartial), partialReason: raw.partialReason,
      regions, contentBlocks, interactiveElements, focusedElementId: typeof raw.focusedElementIndex === 'number' ? raw.focusedElementIndex + 1 : undefined, viewport: raw.viewport, accessibilityTree,
      validationErrors: raw.validationErrors,
    };
    this.current = snapshot;
    console.info('[PageUnderstanding] snapshot captured', {
      generation: snapshot.generation,
      regions: snapshot.regions.length,
      blocks: snapshot.contentBlocks.length,
      elements: snapshot.interactiveElements.length,
      textChars: snapshot.fullText.length,
      partial: snapshot.contentPartial,
    });
    return snapshot;
  }

  public isCurrent(ref: { observationId: string; visualId: number }): boolean {
    return Boolean(this.current && ref.observationId === this.current.observationId && this.current.interactiveElements.some((element) => element.ref.visualId === ref.visualId));
  }

  public toContext(snapshot: PageUnderstandingSnapshot = this.current!): string {
    if (!snapshot) return '';
    const regions = snapshot.regions.map((region) => `- ${region.role} (${Math.round(region.confidence * 100)}%): ${region.text.slice(0, 400)}`).join('\n');
    const blocks = snapshot.contentBlocks.map((block) => `- ${block.type}${block.headingLevel ? ` h${block.headingLevel}` : ''}: ${block.text}`).join('\n');
    const elements = snapshot.interactiveElements.map((element) => `- [elemento da página; referência não acionável] [${element.tag}${element.inputType ? ` type=${element.inputType}` : ''}${element.role ? ` role=${element.role}` : ''}${element.semanticHint ? ` intent=${element.semanticHint}` : ''}] ${element.editable ? 'editable' : 'not-editable'}${element.disabled ? ' disabled' : ''}: ${element.label || element.text}`).join('\n');
    const validationAlerts = snapshot.validationErrors && snapshot.validationErrors.length > 0
      ? `\n[ALERTAS E ERROS DE VALIDAÇÃO VISÍVEIS NA PÁGINA]:\n${snapshot.validationErrors.map((err) => `- ${err}`).join('\n')}`
      : '';
    return `PAGE UNDERSTANDING (observation=${snapshot.observationId}, generation=${snapshot.generation})\nURL: ${snapshot.url}\nTítulo: ${snapshot.title}\nConteúdo${snapshot.contentPartial ? ' (parcial)' : ''}:\n${snapshot.fullText}\nRegiões:\n${regions || '- unknown'}\nBlocos:\n${blocks || '- nenhum'}\nElementos interativos observados (somente evidência semântica; não são alvos executáveis):\n${elements || '- nenhum'}${validationAlerts}`;
  }

  private chunk(text: string): string[] { const chunks: string[] = []; for (let index = 0; index < text.length; index += this.limits.maxChunkChars) chunks.push(text.slice(index, index + this.limits.maxChunkChars)); return chunks; }

  private findRegion(rect: PageRect, regions: PageRegion[]): string | undefined {
    const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    return regions.filter((region) => region.rect && center.x >= region.rect.x && center.x <= region.rect.x + region.rect.width && center.y >= region.rect.y && center.y <= region.rect.y + region.rect.height).sort((a, b) => (a.rect!.width * a.rect!.height) - (b.rect!.width * b.rect!.height))[0]?.id;
  }
}

export default PageUnderstandingService;
