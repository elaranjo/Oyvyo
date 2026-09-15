import { randomUUID } from 'node:crypto';
import type { BrowserManager } from '../core/browser_manager';
import type {
  ContentBlock,
  ContentBlockType,
  ElementState,
  EvidenceSignal,
  InteractiveElementSnapshot,
  PageRegion,
  PageRegionRole,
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
  const textOf = (el) => clean(el.innerText || el.textContent || el.value || el.getAttribute('aria-label') || '');
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; };
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.display !== 'none' && s.visibility !== 'hidden' && s.opacity !== '0'; };
  const attr = (el, name) => el.getAttribute(name) || undefined;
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
  const regionElements = all.filter((el) => roleFor(el) && visible(el)).slice(0, ${limits.maxRegions});
  regionElements.forEach((el, index) => {
    const inferred = roleFor(el); const item = { role: inferred.role, label: attr(el, 'aria-label') || attr(el, 'id'), text: textOf(el).slice(0, 2000), rect: rectOf(el), confidence: inferred.confidence, signals: inferred.signals };
    regions.push(item); regionByElement.set(el, index);
  });
  const blockSelector = 'h1,h2,h3,h4,h5,h6,p,li,dt,dd,table,article,form,img,video,[role="article"],[role="heading"]';
  Array.from(document.querySelectorAll(blockSelector)).filter(visible).slice(0, ${limits.maxBlocks}).forEach((el) => {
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
  const interactiveSelector = 'a[href],button,input,textarea,select,summary,[role="button"],[role="link"],[role="checkbox"],[role="menuitem"],[role="option"],[role="tab"],[role="textbox"],[tabindex]:not([tabindex="-1"]),[onclick]';
  const nonEditable = new Set(['hidden','button','submit','reset','checkbox','radio','file','image','range','color']);
  Array.from(document.querySelectorAll(interactiveSelector)).filter(visible).slice(0, ${limits.maxElements}).forEach((el, index) => {
    const tag = el.tagName.toLowerCase(); const inputType = attr(el, 'type')?.toLowerCase(); const role = attr(el, 'role');
    const label = attr(el, 'aria-label') || attr(el, 'title') || (el.labels && el.labels[0] ? textOf(el.labels[0]) : undefined);
    const editable = tag === 'textarea' || (tag === 'input' && !nonEditable.has(inputType || '')) || el.isContentEditable || attr(el, 'contenteditable') === 'true' || role === 'textbox';
    const state = { focused: document.activeElement === el, expanded: attr(el, 'aria-expanded') === undefined ? undefined : attr(el, 'aria-expanded') === 'true', selected: attr(el, 'aria-selected') === undefined ? undefined : attr(el, 'aria-selected') === 'true', checked: typeof el.checked === 'boolean' ? el.checked : undefined, disabled: Boolean(el.disabled || attr(el, 'aria-disabled') === 'true'), visible: true, value: typeof el.value === 'string' ? el.value.slice(0, 1000) : undefined };
    const style = getComputedStyle(el); const signals = [signal('attribute', tag, 0.4)];
    if (role) signals.push(signal('aria', 'role=' + role, 0.9)); if (label) signals.push(signal('text', 'label=' + label, 0.7)); if (attr(el, 'onclick') || el.onclick) signals.push(signal('behavior', 'click-handler', 0.6)); if (style.cursor === 'pointer') signals.push(signal('style', 'cursor-pointer', 0.5)); if (el.tabIndex >= 0) signals.push(signal('attribute', 'tabindex', 0.5));
    elements.push({ tag, inputType, role, label, name: attr(el, 'name'), placeholder: attr(el, 'placeholder'), text: textOf(el).slice(0, 500), editable, disabled: state.disabled, state, rect: rectOf(el), signals, confidence: role || tag !== 'div' ? 0.9 : 0.55 });
    if (state.focused) focusedElementIndex = index;
  });
  const fullText = clean(document.body?.innerText || document.documentElement?.innerText || '');
  const scrollContainers = all.filter((el) => { const s = getComputedStyle(el); return (s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 20; }).length;
  return { url: location.href, title: document.title, fullText: fullText.slice(0, ${limits.maxTextChars}), contentPartial: fullText.length > ${limits.maxTextChars} || scrollContainers > 0, partialReason: fullText.length > ${limits.maxTextChars} ? 'text-limit' : scrollContainers > 0 ? 'scroll-container-or-virtualization' : undefined, regions, contentBlocks: blocks, interactiveElements: elements, focusedElementIndex, viewport: { width: innerWidth, height: innerHeight, scrollX: scrollX, scrollY: scrollY, scrollHeight: document.documentElement.scrollHeight } };
})()`;

export class PageUnderstandingService {
  private readonly browserManager: BrowserManager;
  private readonly limits: Required<PageUnderstandingLimits>;
  private generation = 0;
  private current?: PageUnderstandingSnapshot;
  private readonly enabled: boolean;

  constructor(browserManager: BrowserManager, limits: PageUnderstandingLimits = {}, enabled = process.env.YBYTU_PAGE_UNDERSTANDING !== 'false') {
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
    const elements = snapshot.interactiveElements.map((element) => `- [elemento da página; referência não acionável] [${element.tag}${element.inputType ? ` type=${element.inputType}` : ''}${element.role ? ` role=${element.role}` : ''}] ${element.editable ? 'editable' : 'not-editable'}${element.disabled ? ' disabled' : ''}: ${element.label || element.text}`).join('\n');
    return `PAGE UNDERSTANDING (observation=${snapshot.observationId}, generation=${snapshot.generation})\nURL: ${snapshot.url}\nTítulo: ${snapshot.title}\nConteúdo${snapshot.contentPartial ? ' (parcial)' : ''}:\n${snapshot.fullText}\nRegiões:\n${regions || '- unknown'}\nBlocos:\n${blocks || '- nenhum'}\nElementos interativos observados (somente evidência semântica; não são alvos executáveis):\n${elements || '- nenhum'}`;
  }

  private chunk(text: string): string[] { const chunks: string[] = []; for (let index = 0; index < text.length; index += this.limits.maxChunkChars) chunks.push(text.slice(index, index + this.limits.maxChunkChars)); return chunks; }

  private findRegion(rect: PageRect, regions: PageRegion[]): string | undefined {
    const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    return regions.filter((region) => region.rect && center.x >= region.rect.x && center.x <= region.rect.x + region.rect.width && center.y >= region.rect.y && center.y <= region.rect.y + region.rect.height).sort((a, b) => (a.rect!.width * a.rect!.height) - (b.rect!.width * b.rect!.height))[0]?.id;
  }
}

export default PageUnderstandingService;
