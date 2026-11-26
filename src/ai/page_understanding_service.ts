import { randomUUID } from 'node:crypto';
import { FOCUSED_CONTROL_SOURCE } from './focused_control';
import type { StructureCaptureHint } from '../core/structure_read';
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
  maxReadChars: 2_000_000,
  maxChunkChars: 8_000,
  maxBlocks: 400,
  maxRegions: 100,
  maxElements: 300,
  maxDepth: 12,
};

const EXTRACTION_EXPRESSION = (limits: Required<PageUnderstandingLimits>, hint?: StructureCaptureHint, expandedChars = 2_000_000): string => `(() => {
  const requested = ${JSON.stringify(hint ?? null)};
  const prefix = (text, budget) => { let end=Math.min(text.length,budget);if(end<text.length&&end>0&&/[\\uD800-\\uDBFF]/.test(text[end-1]))end--;return text.slice(0,end); };
  const fieldBudget = (group,index,ordinary) => requested && requested.group===group && requested.index===index ? Math.max(ordinary,${expandedChars}) : ordinary;
  const focused = ${FOCUSED_CONTROL_SOURCE}();
  const collect = (root, ownerDocument, offsetX, offsetY, nodeBudget, bases) => {
  const document = root, window = ownerDocument.defaultView;
  const innerWidth = window.innerWidth, innerHeight = window.innerHeight;
  const getComputedStyle = element => element.ownerDocument.defaultView.getComputedStyle(element);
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
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + offsetX, y: r.top + offsetY, width: r.width, height: r.height }; };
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
  const rawNodes = Array.from(document.querySelectorAll('*'));
  const scannedNodes = rawNodes.slice(0,nodeBudget), scannedSet = new Set(scannedNodes);
  const all = scannedNodes.filter((el) => {
    let depth = 0; let node = el;
    while (node && node.parentElement) { if (++depth > ${limits.maxDepth}) return false; node = node.parentElement; }
    return true;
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
    const explicitCandidates = Array.from(document.querySelectorAll('dialog[open],[role="dialog"]:not([aria-hidden="true"]),[role="alertdialog"]:not([aria-hidden="true"]),[aria-modal="true"]:not([aria-hidden="true"])')).filter(el => scannedSet.has(el) && isModalDialog(el));
    if (explicitCandidates.length > 0) return explicitCandidates.sort((a, b) => (zIndexOf(b) - zIndexOf(a)) || (areaOf(a) - areaOf(b)))[0];
    const overlays = Array.from(document.querySelectorAll('[class*="overlay" i],[class*="backdrop" i],[class*="modal" i]')).filter((el) => {
      if (!scannedSet.has(el) || !visible(el) || el === document.body || el === document.documentElement) return false;
      const style = getComputedStyle(el); return (style.position === 'fixed' || style.position === 'absolute') && zIndexOf(el) >= 10;
    });
    for (const overlay of overlays) {
      const inner = overlay.querySelector('dialog,[role="dialog"],[class*="modal" i]:not([class*="overlay" i]),[class*="dialog" i],[class*="content" i],[class*="sheet" i],[class*="drawer" i]');
      if (inner && isModalDialog(inner)) return inner;
    }
    const genericCandidates = Array.from(document.querySelectorAll('[class*="modal" i],[class*="dialog" i],[class*="sheet" i],[class*="drawer" i],[class*="popup" i]')).filter(el => scannedSet.has(el) && isModalDialog(el));
    if (genericCandidates.length > 0) return genericCandidates.sort((a, b) => (zIndexOf(b) - zIndexOf(a)) || (areaOf(a) - areaOf(b)))[0];
    return null;
  };
  const modal = findActiveModal();
  const scopedAll = modal ? Array.from(modal.querySelectorAll('*')).filter(el=>scannedSet.has(el)) : all;
  const regionCandidates = scopedAll.filter((el) => roleFor(el) && visible(el));
  const regionElements = regionCandidates.slice(0, ${limits.maxRegions});
  regionElements.forEach((el, index) => {
    const inferred = roleFor(el), source=textOf(el), text=prefix(source,fieldBudget('regions',bases.regions+regions.length,2000)); const item = { role: inferred.role, label: attr(el, 'aria-label') || attr(el, 'id'), text, textPartial:text.length<source.length, rect: rectOf(el), confidence: inferred.confidence, signals: inferred.signals };
    regions.push(item); regionByElement.set(el, index);
  });
  const blockSelector = 'h1,h2,h3,h4,h5,h6,p,li,dt,dd,table,article,form,img,video,canvas,svg,[role="article"],[role="heading"]';
  const blockCandidates = Array.from((modal || document).querySelectorAll(blockSelector)).filter(el=>scannedSet.has(el)&&visible(el));
  blockCandidates.slice(0, ${limits.maxBlocks}).forEach((el) => {
    const tag = el.tagName.toLowerCase(); const role = attr(el, 'role');
    let type = 'unknown'; let level;
    if (/^h[1-6]$/.test(tag) || role === 'heading') { type = 'heading'; level = Number(attr(el, 'aria-level') || tag.slice(1)) || undefined; }
    else if (tag === 'p' || tag === 'dt' || tag === 'dd') type = 'paragraph';
    else if (tag === 'li') type = 'list';
    else if (tag === 'table') type = 'table';
    else if (tag === 'article' || role === 'article') type = 'article';
    else if (tag === 'form') type = 'form';
    else if (['img', 'video', 'canvas', 'svg'].includes(tag)) type = 'image';
    else if (tag === 'form' || role === 'dialog' || role === 'widget') type = 'widget';
    const text = tag === 'img' ? (attr(el, 'alt') || '') : (tag === 'canvas' || tag === 'svg') ? (attr(el, 'aria-label') || attr(el, 'title') || '') : tag === 'table'
      ? String(el.innerText || el.textContent || '').replace(/[ \\t\\f\\v]+/g, ' ').trim()
      : clean(el.innerText || el.textContent || '') || textOf(el);
    let parent = el.parentElement; let regionIndex;
    while (parent && regionIndex === undefined) { regionIndex = regionByElement.get(parent); parent = parent.parentElement; }
    if (text || type === 'image' || type === 'table') { const selected=prefix(text,fieldBudget('blocks',bases.blocks+blocks.length,8000)); blocks.push({ type, text:selected, textPartial:selected.length<text.length, headingLevel: level, rect: rectOf(el), regionIndex }); }
  });
  const interactiveSelector = 'a[href],button,input,textarea,select,summary,[role="button"],[role="link"],[role="checkbox"],[role="menuitem"],[role="option"],[role="tab"],[role="textbox"],[role="combobox"],[role="gridcell"],[tabindex]:not([tabindex="-1"]),[onclick],[contenteditable]:not([contenteditable="false"])';
  const nonEditable = new Set(['hidden','button','submit','reset','checkbox','radio','file','image','range','color']);
  const structural = Array.from((modal || document).querySelectorAll(interactiveSelector)).filter(el=>scannedSet.has(el));
  const weak = scopedAll.filter(el => {
    if (typeof el.onclick === 'function') return true;
    const parent = el.parentElement || el.getRootNode().host;
    return getComputedStyle(el).cursor === 'pointer' && (!parent || getComputedStyle(parent).cursor !== 'pointer');
  });
  const candidates = [...new Set([...structural, ...weak])].filter(visible);
  candidates.slice(0, ${limits.maxElements}).forEach((el, index) => {
    const tag = el.tagName.toLowerCase(); const inputType = attr(el, 'type')?.toLowerCase(); const role = attr(el, 'role');
    const label = attr(el, 'aria-label') || labelledByText(el) || attr(el, 'title') || attr(el, 'placeholder') || (el.labels && el.labels[0] ? textOf(el.labels[0]) : undefined);
    const semanticHint = semanticHintOf(el);
    const editingBlocked = Boolean(el.readOnly || el.disabled || el.matches(':disabled') || attr(el, 'aria-readonly') === 'true' || attr(el, 'aria-disabled') === 'true');
    const editable = !editingBlocked && (tag === 'textarea' || (tag === 'input' && !nonEditable.has(inputType || '')) || el.isContentEditable || (el.hasAttribute('contenteditable') && attr(el, 'contenteditable') !== 'false'));
    const state = { focused: focused === el, expanded: attr(el, 'aria-expanded') === undefined ? undefined : attr(el, 'aria-expanded') === 'true', selected: attr(el, 'aria-selected') === undefined ? undefined : attr(el, 'aria-selected') === 'true', checked: ['checkbox','radio'].includes(inputType || '') && typeof el.checked === 'boolean' ? el.checked : attr(el, 'aria-checked') === 'true' ? true : attr(el, 'aria-checked') === 'false' ? false : undefined, checkedMixed: attr(el, 'aria-checked') === 'mixed', disabled: Boolean(el.disabled || el.matches(':disabled') || attr(el, 'aria-disabled') === 'true'), visible: true, value: typeof el.value === 'string' ? el.value.slice(0, 1000) : undefined };
    const style = getComputedStyle(el); const signals = [signal('attribute', tag, 0.4)];
    if (role) signals.push(signal('aria', 'role=' + role, 0.9)); if (label) signals.push(signal('text', 'label=' + label, 0.7)); if (semanticHint) signals.push(signal('text', 'intent=' + semanticHint, 0.8)); if (attr(el, 'onclick') || el.onclick) signals.push(signal('behavior', 'click-handler', 0.6)); if (style.cursor === 'pointer') signals.push(signal('style', 'cursor-pointer', 0.5)); if (el.tabIndex >= 0) signals.push(signal('attribute', 'tabindex', 0.5));
    elements.push({ tag, inputType, role, label, semanticHint, name: attr(el, 'name'), placeholder: attr(el, 'placeholder'), text: prefix(textOf(el),fieldBudget('controls',bases.controls+elements.length,500)), textPartial:textOf(el).length>fieldBudget('controls',bases.controls+elements.length,500), editable, disabled: state.disabled, state, rect: rectOf(el), signals, confidence: role || el.matches(interactiveSelector) ? 0.9 : 0.55 });
    if (state.focused) focusedElementIndex = index;
  });
  const fullText = clean(document.nodeType === 9 ? document.body?.innerText || document.documentElement?.innerText || '' : Array.from(document.children || []).filter(visible).map(el => el.innerText || el.textContent || '').join(' '));
  const scrollContainers = all.filter((el) => { const s = getComputedStyle(el); return (s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 20; }).length;
  const validationErrors = [];
  const errorElements = Array.from(document.querySelectorAll('[aria-invalid="true"], [role="alert"], .invalid-feedback, .error-message, .form-error, [class*="error" i], [class*="invalid" i]')).filter(el=>scannedSet.has(el)&&visible(el));
  for (const el of errorElements) {
    const errText = clean(textOf(el));
    if (errText && errText.length > 2 && errText.length < 200 && !validationErrors.includes(errText)) {
      if (/obrigat[oó]rio|required|inv[aá]lido|inv[aá]lida|invalid|erro|error|preencha/i.test(errText)) {
        validationErrors.push(errText);
        if (validationErrors.length >= 10) break;
      }
    }
  }
  return { fullText: fullText.slice(0, ${limits.maxTextChars}), contentPartial: fullText.length > ${limits.maxTextChars} || scrollContainers > 0 || candidates.length > ${limits.maxElements} || regionCandidates.length > ${limits.maxRegions} || blockCandidates.length > ${limits.maxBlocks} || rawNodes.length > scannedNodes.length || all.length < scannedNodes.length, scanned:scannedNodes, nodeScanLimited:rawNodes.length>scannedNodes.length, regions, contentBlocks: blocks, interactiveElements: elements, focusedElementIndex, validationErrors };
  };
  const result = { url:location.href, title:document.title, fullText:'', contentPartial:false, partialReason:undefined, regions:[], contentBlocks:[], interactiveElements:[], focusedElementIndex:undefined,
    viewport:{width:innerWidth,height:innerHeight,scrollX,scrollY,scrollHeight:document.documentElement.scrollHeight},validationErrors:[] };
  const limitsFound = new Set(), seen = new WeakSet();
  const queue = [{root:document,ownerDocument:document,x:0,y:0,depth:0}];
  const truncate = reason => {result.contentPartial=true;limitsFound.add(reason);};
  let visited=0, scanned=0;
  while(queue.length) {
    if(visited++ >= 48){truncate('document-graph-limit');break;}
    if(scanned>=20000){truncate('node-scan-limit');break;}
    const entry=queue.shift();if(seen.has(entry.root))continue;seen.add(entry.root);
    const part=collect(entry.root,entry.ownerDocument,entry.x,entry.y,20000-scanned,{regions:result.regions.length,blocks:result.contentBlocks.length,controls:result.interactiveElements.length});scanned+=part.scanned.length;
    if(part.nodeScanLimited)truncate('node-scan-limit');
    if(part.contentPartial)truncate('bounded-subdocument');
    if([...part.regions,...part.contentBlocks,...part.interactiveElements].some(item=>item.textPartial))truncate('fragment-text-limit');
    const base=result.regions.length, availableRegions=Math.max(0,${limits.maxRegions}-base);
    const addedRegions=part.regions.slice(0,availableRegions);result.regions.push(...addedRegions);
    const blocks=part.contentBlocks.map(block=>({...block,regionIndex:typeof block.regionIndex==='number' && block.regionIndex<addedRegions.length?base+block.regionIndex:undefined}));
    const blockRoom=Math.max(0,${limits.maxBlocks}-result.contentBlocks.length);
    if(blocks.length>blockRoom||addedRegions.length<part.regions.length)truncate('entries-limit');
    result.contentBlocks.push(...blocks.slice(0,blockRoom));
    const elementBase=result.interactiveElements.length, elementRoom=Math.max(0,${limits.maxElements}-elementBase);
    if(part.interactiveElements.length>elementRoom)truncate('entries-limit');
    result.interactiveElements.push(...part.interactiveElements.slice(0,elementRoom));
    if(part.focusedElementIndex!==undefined&&part.focusedElementIndex<elementRoom)result.focusedElementIndex=elementBase+part.focusedElementIndex;
    const combined=[result.fullText,part.fullText].filter(Boolean).join(' ');if(combined.length>${limits.maxTextChars})truncate('text-limit');
    result.fullText=combined.slice(0,${limits.maxTextChars});
    result.validationErrors=[...new Set([...result.validationErrors,...part.validationErrors])].slice(0,10);
    const nodes=part.scanned;
    for(const node of nodes) {
      if(!node.shadowRoot&&node.tagName!=='IFRAME')continue;
      if(entry.depth>=${limits.maxDepth}){truncate('document-depth-limit');continue;}
      if(queue.length>=48){truncate('document-graph-limit');continue;}
      if(node.shadowRoot)queue.push({root:node.shadowRoot,ownerDocument:node.ownerDocument,x:entry.x,y:entry.y,depth:entry.depth+1});
      if(node.tagName==='IFRAME'){
        const bounds=node.getBoundingClientRect(),style=node.ownerDocument.defaultView.getComputedStyle(node);
        if(bounds.width<=0||bounds.height<=0||style.display==='none'||style.visibility==='hidden')continue;
        let transformed=false,ancestor=node;
        while(ancestor){const computed=ancestor.ownerDocument.defaultView.getComputedStyle(ancestor);if(computed.transform!=='none'||(computed.zoom&&computed.zoom!=='normal'&&Number(computed.zoom)!==1)){transformed=true;break;}ancestor=ancestor.parentElement||ancestor.getRootNode().host;}
        if(transformed){truncate('transformed-frame');continue;}
        try {const child=node.contentDocument;if(!child?.documentElement){truncate('inaccessible-frame');continue;}
          queue.push({root:child,ownerDocument:child,x:entry.x+bounds.left+node.clientLeft,y:entry.y+bounds.top+node.clientTop,depth:entry.depth+1});
        }catch{truncate('inaccessible-frame');}
      }
    }
  }
  if(limitsFound.size)result.partialReason=[...limitsFound].join(',');
  return result;
})()`;

/** Semantic AX acquisition: do not expand thousands of inline text boxes.
 * Read-only names/state remain evidence; native action targeting has its own lease. */
async function boundedAgentAX(accessibility: any, frameId: string): Promise<{ nodes: unknown[]; limited: boolean }> {
  if (typeof accessibility?.getRootAXNode !== 'function' || typeof accessibility?.getChildAXNodes !== 'function') {
    if (typeof accessibility?.getFullAXTree !== 'function') throw new Error('AX evidence unavailable');
    const tree = await accessibility.getFullAXTree({ frameId, depth: 12 });
    if (!Array.isArray(tree?.nodes)) throw new Error('AX evidence unavailable');
    return { nodes: tree.nodes.slice(0, 256), limited: true };
  }
  let root: any; let setupCalls = 1;
  try { root = await accessibility.getRootAXNode({ frameId }); } catch { /* Enable once only if this session needs AX initialization. */ }
  if (typeof root?.node?.nodeId !== 'string' && typeof accessibility.enable === 'function') {
    await accessibility.enable(); setupCalls += 2; root = await accessibility.getRootAXNode({ frameId });
  }
  if (typeof root?.node?.nodeId !== 'string') throw new Error('AX evidence unavailable');
  const queue = [{ node: root.node, depth: 0 }];
  const nodes: unknown[] = [], seen = new Set<string>();
  const deadline = Date.now() + 1500; let calls = setupCalls, limited = false;
  while (queue.length && nodes.length < 256) {
    const { node, depth } = queue.shift()!;
    if (typeof node?.nodeId !== 'string' || seen.has(node.nodeId)) continue;
    seen.add(node.nodeId); nodes.push(node);
    if (!node.childIds?.length) continue;
    if (['statictext', 'inlinetextbox', 'linebreak'].includes(String(node.role?.value ?? '').toLowerCase())) { limited = true; continue; }
    if (depth >= 12 || calls >= 64 || Date.now() >= deadline) { limited = true; continue; }
    calls++;
    const children = await accessibility.getChildAXNodes({ id: node.nodeId, frameId });
    const room = Math.max(0, 256 - nodes.length - queue.length);
    if (Array.isArray(children?.nodes)) {
      if (children.nodes.length > room) limited = true;
      queue.push(...children.nodes.slice(0, room).map((child: unknown) => ({ node: child, depth: depth + 1 })));
    }
  }
  return { nodes, limited: limited || queue.length > 0 };
}

export class PageUnderstandingService {
  private readonly browserManager: BrowserManager;
  private readonly limits: Required<PageUnderstandingLimits>;
  private generation = 0;
  private current?: PageUnderstandingSnapshot;
  private readonly enabled: boolean;
  private readonly agentReadChars: number;

  constructor(browserManager: BrowserManager, limits: PageUnderstandingLimits = {}, enabled = process.env.OYVYO_PAGE_UNDERSTANDING !== 'false') {
    this.browserManager = browserManager;
    if (limits.maxReadChars !== undefined && (!Number.isSafeInteger(limits.maxReadChars) || limits.maxReadChars < 8000 || limits.maxReadChars > 2_000_000)) throw new Error('Invalid structural read budget');
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    this.agentReadChars = Math.min(limits.maxReadChars ?? DEFAULT_LIMITS.maxReadChars, limits.maxTextChars ?? DEFAULT_LIMITS.maxReadChars, 2_000_000);
    this.enabled = enabled;
  }

  public getCurrentSnapshot(): PageUnderstandingSnapshot | undefined { return this.current; }

  public invalidate(): void { this.current = undefined; }

  public async capture(): Promise<PageUnderstandingSnapshot | null> { return this.captureInternal(false); }

  /** Transient raw evidence for the trusted task adapter, never the shared cache.
   * The adapter must sanitize it against current observed private fields. */
  public async captureForAgent(scope: { profileId: string; tabId: string }, hint?: StructureCaptureHint): Promise<PageUnderstandingSnapshot | null> {
    if (hint && (Object.keys(hint).length !== 2 || !['group', 'index'].every(key => Object.hasOwn(hint, key)) || !['regions', 'blocks', 'controls'].includes(hint.group) ||
      !Number.isSafeInteger(hint.index) || hint.index < 0 || hint.index >= (hint.group === 'regions' ? 24 : 60))) throw new Error('Invalid structural capture hint');
    return this.captureInternal(true, scope, hint);
  }

  private async captureInternal(agent: boolean, scope?: { profileId: string; tabId: string }, hint?: StructureCaptureHint): Promise<PageUnderstandingSnapshot | null> {
    if (!this.enabled) return null;
    const scopeCurrent = () => !agent || Boolean(scope && this.browserManager.getCurrentProfileId() === scope.profileId && this.browserManager.getCurrentTabId() === scope.tabId);
    if (!scopeCurrent()) return null;
    const client = agent ? await this.browserManager.ensureConnection() : undefined;
    const document = client && agent ? await this.browserManager.captureAgentDocument(client) : undefined;
    if (agent && (!client || !document || !scopeCurrent())) return null;
    const expression = EXTRACTION_EXPRESSION(agent ? { ...this.limits, maxTextChars: Math.min(this.limits.maxTextChars, 16_000),
      maxRegions: Math.min(this.limits.maxRegions, 24), maxBlocks: Math.min(this.limits.maxBlocks, 60),
      maxElements: Math.min(this.limits.maxElements, 60) } : this.limits, hint, this.agentReadChars);
    const raw = agent ? await this.browserManager.evaluateAgent<RawUnderstanding>(expression) :
      await this.browserManager.evaluate<RawUnderstanding>(expression);
    if (!raw || typeof raw !== 'object') return null;
    let accessibilityTree: unknown[] | undefined;
    let axLimited = false;
    try {
      const connection = client ?? this.browserManager.getCDP() ?? await this.browserManager.ensureConnection();
      const bounded = agent ? await boundedAgentAX((connection as any)?.Accessibility, document!.frameId) : undefined;
      axLimited = bounded?.limited === true;
      const tree = agent ? { nodes: bounded!.nodes } : await (connection as any)?.Accessibility?.getFullAXTree?.();
      if (Array.isArray(tree?.nodes)) accessibilityTree = agent ? tree.nodes.slice(0, 256).map((node: any) => ({
        ignored: Boolean(node?.ignored),
        role: { value: typeof node?.role?.value === 'string' ? node.role.value : '' },
        name: { value: typeof node?.name?.value === 'string' ? node.name.value : '' },
        description: { value: typeof node?.description?.value === 'string' ? node.description.value : '' },
        properties: (Array.isArray(node?.properties) ? node.properties : []).filter((property: any) =>
          ['editable', 'disabled', 'focused', 'expanded', 'selected', 'checked'].includes(property?.name) &&
          (typeof property?.value?.value === 'boolean' || ['true', 'false', 'mixed'].includes(property?.value?.value)))
          .map((property: any) => ({ name: property.name, value: { value: property.value.value } })),
      })) : tree.nodes;
    } catch {
      // A página continua utilizável quando Accessibility não está disponível.
    }
    if (agent && (!client || !document || !await this.browserManager.isAgentDocumentCurrent(client, document) || !scopeCurrent())) return null;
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
      fullText: raw.fullText || '', textChunks: this.chunk(raw.fullText || ''), contentPartial: Boolean(raw.contentPartial) || agent, partialReason: agent ? ['bounded-agent-structure', raw.partialReason, axLimited ? 'bounded-ax-tree' : undefined].filter(Boolean).join(':') : raw.partialReason,
      regions, contentBlocks, interactiveElements, focusedElementId: typeof raw.focusedElementIndex === 'number' ? raw.focusedElementIndex + 1 : undefined, viewport: raw.viewport, accessibilityTree,
      validationErrors: raw.validationErrors,
    };
    if (agent) return snapshot;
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
