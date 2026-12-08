import { AGENT_PRESENTATION_SOURCE } from './agent_presentation';
/**
 * Visual Perception Layer
 * Implements "Set-of-Marks" (SoM) visual grounding for the agent.
 * Identifying and labeling interactive elements on the screen allows the VLM to "click by number".
 * Supports recursive Shadow DOM traversal, iframes, and anti-collision tag positioning.
 */

import { safeAgentFailure } from '../security/agent_failure';
import { randomUUID } from 'node:crypto';
import { createObservationId } from '../core/observation_id';
import type { BrowserManager } from '../core/browser_manager';
import { sanitizeAgentMarks } from '../security/agent_context_privacy';
import { ACTIONABILITY_SOURCE, type TargetOperation } from './actionability';
import { INTERACTION_CONTEXT_SOURCE } from './interaction_context';
import { FOCUSED_CONTROL_SOURCE } from './focused_control';

export interface MarkedElement {
  id: number;
  observable?: { visible?: boolean; enabled?: boolean; expanded?: boolean; checked?: boolean; selected?: boolean;
    text?: string; text_complete?: boolean; value_status: 'complete' | 'empty' | 'partial' | 'unavailable' | 'protected' };
  observationId?: string;
  targetIdentity?: string;
  documentLink?: { order: number; headingLevel?: number; peerIndex?: number; headingKind?: string; section?: string; needsReveal: boolean };
  tagName: string;
  inputType?: string;
  role?: string;
  ariaLabel?: string;
  ariaAutoComplete?: string;
  ariaExpanded?: boolean;
  ariaHasPopup?: string;
  autocomplete?: string;
  semanticHint?: string;
  interactionContext?: { document_origin?: string | null; active: boolean; control_type: string; destination: string | null;
    form_action: string | null; form_method: string | null; form_role: string | null;
    form_name: string | null; form_fields: string[] };
  name?: string;
  placeholder?: string;
  value?: string;
  valueRedacted?: boolean;
  contextRedacted?: boolean;
  disabled?: boolean;
  editable?: boolean;
  readOnly?: boolean;
  text: string;
  xpath: string;
  rect: { x: number; y: number; width: number; height: number };
  center: { x: number; y: number };
}

export interface MarkInteractiveElementsOptions {
  renderMarkers?: boolean;
  suppressCursorRestore?: boolean;
  requireCurrent?: boolean;
  includeDocumentLinks?: boolean;
}

export class VisualPerceptionLayer {
  private browserManager: BrowserManager;
  private currentMarks: Map<number, MarkedElement> = new Map();
  private nextMarkId = 1;
  private observationEpoch = 0;
  private markScopeRevision?: number;
  private markScopeKnown = false;
  private lastCursorPosition?: { x: number; y: number; action: 'move' | 'click' | 'type' | 'loading' };

  constructor(browserManager: BrowserManager) {
    this.browserManager = browserManager;
  }

  private scopeRevisionIsCurrent(revision: number | undefined): boolean {
    const read = this.browserManager.getAgentScopeRevision;
    if (typeof read !== 'function') return revision === undefined;
    const current = read.call(this.browserManager);
    return Number.isSafeInteger(current) && current >= 0 && revision === current;
  }

  private marksAreCurrent(): boolean {
    return this.markScopeKnown && this.scopeRevisionIsCurrent(this.markScopeRevision);
  }

  /**
   * Injects visual markers (numbered tags) over all interactive elements in the viewport.
   * Traverses open Shadow DOM and accessible iframes.
   */
  public async markInteractiveElements(options: MarkInteractiveElementsOptions = {}): Promise<MarkedElement[]> {
    const unavailable = (): MarkedElement[] => {
      if (options.requireCurrent) throw new Error('Target observation is unavailable or superseded');
      return [];
    };
    const epoch = ++this.observationEpoch;
    const scopeRevision = this.browserManager.getAgentScopeRevision?.();
    const current = () => epoch === this.observationEpoch && this.scopeRevisionIsCurrent(scopeRevision);
    const observationId = createObservationId();
    this.markScopeKnown = false;
    this.currentMarks.clear();
    try {
      // Clear presentation without invalidating this collection's own epoch.
      await this.clearMarkers();
      if (!current()) return unavailable();
      // IDs belong to one observation only. Never carry the numeric namespace
      // across navigation, scroll, or re-analysis generations.
      this.nextMarkId = 1;

      const renderMarkers = options.renderMarkers ?? true;
      let markedElements = await this.browserManager.evaluateAgent<MarkedElement[]>(`(() => {
        const overlays = ${AGENT_PRESENTATION_SOURCE};
        const RENDER_MARKERS = ${renderMarkers ? 'true' : 'false'};
        const MARKER_CONTAINER_ID = 'oyvyo-som-container';
        const Z_INDEX = 2147483647;

        // Remove existing containers from previous observations.
        overlays.clear('markers');

        const container = RENDER_MARKERS ? (() => {
          const host = document.createElement('div');
          host.id = MARKER_CONTAINER_ID + '-' + ${JSON.stringify(observationId)};
          overlays.register('markers',host);
          host.style.position = 'fixed';
          host.style.top = '0';
          host.style.left = '0';
          host.style.width = '100vw';
          host.style.height = '100vh';
          host.style.pointerEvents = 'none';
          host.style.zIndex = Z_INDEX.toString();
          document.body.appendChild(host);
          return host;
        })() : null;

        function isVisible(el, offsetX = 0, offsetY = 0) {
          const rect = el.getBoundingClientRect();
          const top = rect.top + offsetY;
          const bottom = rect.bottom + offsetY;
          const left = rect.left + offsetX;
          const right = rect.right + offsetX;

          if (rect.width <= 0 || rect.height <= 0 || bottom <= 0 || top >= window.innerHeight || right <= 0 || left >= window.innerWidth) {
            return false;
          }
          const style = window.getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
        }

        function zIndexOf(el) {
          let node = el;
          let maxZ = 0;
          while (node && node !== document.body && node !== document.documentElement) {
            const style = window.getComputedStyle(node);
            const val = Number(style.zIndex);
            if (Number.isFinite(val) && val > maxZ) {
              maxZ = val;
            }
            node = node.parentElement;
          }
          return maxZ;
        }

        function areaOf(el) {
          const rect = el.getBoundingClientRect();
          return rect.width * rect.height;
        }

        function isModalDialog(el) {
          if (!isVisible(el)) return false;
          if (!el || el === document.body || el === document.documentElement || el.tagName === 'BODY' || el.tagName === 'HTML') return false;
          const tag = (el.tagName || '').toLowerCase();
          if (tag === 'header' || tag === 'nav' || tag === 'footer') return false;
          const role = (el.getAttribute('role') || '').toLowerCase();
          if (role === 'navigation' || role === 'banner' || role === 'contentinfo' || role === 'toolbar') return false;

          const ariaModal = el.getAttribute('aria-modal');
          if (tag === 'dialog' && el.hasAttribute('open')) return true;
          if (ariaModal === 'true') return true;

          // Apenas role="dialog" ou role="alertdialog" explícitos com área e posicionamento de modal real
          if (role === 'dialog' || role === 'alertdialog') {
            const style = window.getComputedStyle(el);
            const isPositioned = style.position === 'fixed' || style.position === 'absolute';
            const hasInteractive = Boolean(el.querySelector && el.querySelector('button, input, textarea, [role="button"], a[href]'));
            return isPositioned && hasInteractive && (areaOf(el) > (window.innerWidth * window.innerHeight * 0.12));
          }

          return false;
        }

        function findActiveModal() {
          const explicitCandidates = Array.from(document.querySelectorAll('dialog[open],[role="dialog"]:not([aria-hidden="true"]),[role="alertdialog"]:not([aria-hidden="true"]),[aria-modal="true"]:not([aria-hidden="true"])'))
            .filter(isModalDialog);

          if (explicitCandidates.length > 0) {
            const sorted = explicitCandidates.sort((a, b) => (zIndexOf(b) - zIndexOf(a)) || (areaOf(a) - areaOf(b)));
            return sorted[0];
          }

          return null;
        }

        // Dialogs/top-layer overlays hide the page below. In that state the
        // agent must ground itself on the foreground surface, not on stale page
        // controls visible through the dimmed backdrop.
        const modal = findActiveModal();
        const modalContainer = modal && RENDER_MARKERS ? (() => {
          const host = document.createElement('div');
          host.id = MARKER_CONTAINER_ID + '-modal-' + ${JSON.stringify(observationId)};
          overlays.register('markers',host);
          host.style.position = 'fixed'; host.style.inset = '0';
          host.style.width = '100vw'; host.style.height = '100vh';
          host.style.pointerEvents = 'none'; host.style.zIndex = Z_INDEX.toString();
          (modal.parentElement || document.body).appendChild(host);
          return host;
        })() : null;

        function getXPath(element) {
          if (element.id && element.id !== '') return 'id("' + element.id + '")';
          if (element === document.body) return element.tagName;
          let ix = 0;
          const siblings = element.parentNode ? element.parentNode.childNodes : [];
          for (let i = 0; i < siblings.length; i++) {
            const sibling = siblings[i];
            if (sibling === element) return getXPath(element.parentNode) + '/' + element.tagName + '[' + (ix + 1) + ']';
            if (sibling.nodeType === 1 && sibling.tagName === element.tagName) ix++;
          }
          return element.tagName || '';
        }

        const selectors = [
          'a[href]', 'button', 'summary', 'input', 'textarea', 'select',
          '[role="button"]', '[role="link"]', '[role="checkbox"]', '[role="menuitem"]',
          '[role="tab"]', '[role="switch"]', '[role="option"]', '[role="treeitem"]',
          '[role="gridcell"]', '[role="listbox"]',
          '[role="textbox"]', '[role="searchbox"]', '[role="combobox"]',
          '[tabindex]:not([tabindex="-1"])',
          '[onclick]', '[contenteditable]:not([contenteditable="false"])', '[aria-haspopup]', '[aria-controls]'
        ];

        function clean(value) {
          return String(value || '').replace(/\\s+/g, ' ').trim();
        }

        function labelledByText(el) {
          const ids = clean(el.getAttribute && el.getAttribute('aria-labelledby')).split(' ').filter(Boolean);
          return ids.map((id) => document.getElementById(id)).filter(Boolean).map((node) => clean(node.innerText || node.textContent || '')).filter(Boolean).join(' ');
        }

        function accessibleTextOf(el) {
          const direct = clean(
            (el.getAttribute && el.getAttribute('aria-label')) ||
            labelledByText(el) ||
            (el.getAttribute && el.getAttribute('title')) ||
            (el.getAttribute && el.getAttribute('placeholder')) ||
            el.value ||
            el.innerText?.trim() ||
            el.querySelector?.('img[alt]')?.getAttribute('alt') ||
            el.querySelector?.('svg[aria-label]')?.getAttribute('aria-label') ||
            el.querySelector?.('svg title')?.textContent ||
            el.textContent ||
            ''
          );
          return direct;
        }

        function isTopmost(el) {
          const r = el.getBoundingClientRect();
          let x = r.left + r.width / 2, y = r.top + r.height / 2;
          let node = el, view = el.ownerDocument.defaultView;
          while (view) {
            if (x < 0 || y < 0 || x >= view.innerWidth || y >= view.innerHeight) return false;
            let root = node.getRootNode();
            while (true) {
              if (typeof root.elementFromPoint !== 'function') return false;
              const hit = root.elementFromPoint(x, y);
              if (!hit || (hit !== node && !node.contains(hit))) return false;
              if (root.nodeType === 9) break;
              if (!root.host) return false;
              node = root.host; root = node.getRootNode();
            }
            if (view === view.top) return true;
            const frame = view.frameElement;
            if (!frame?.isConnected || frame.ownerDocument.defaultView.getComputedStyle(frame).transform !== 'none') return false;
            const bounds = frame.getBoundingClientRect();
            x += bounds.left + frame.clientLeft; y += bounds.top + frame.clientTop;
            node = frame; view = frame.ownerDocument.defaultView;
          }
          return false;
        }

        // Recursive collection traversing Shadow DOM and accessible iframes
        function collectInteractive(root, offsetX = 0, offsetY = 0) {
          const items = [];
          if (!root) return items;

          try {
            const seenElements = new Set();
            const found = root.querySelectorAll ? root.querySelectorAll(selectors.join(',')) : [];
            found.forEach((el) => {
              if (isVisible(el, offsetX, offsetY) && isTopmost(el, offsetX, offsetY)) {
                seenElements.add(el);
                const r = el.getBoundingClientRect();
                items.push({
                  el,
                  rect: {
                    x: r.left + offsetX,
                    y: r.top + offsetY,
                    width: r.width,
                    height: r.height,
                  },
                });
              }
            });

            // Suporte essencial a SPAs (React / Material-UI / Styled-Components):
            // Cards e botões estilizados que não usam tags button/a nativas mas possuem cursor: pointer
            const candidates = root.querySelectorAll ? root.querySelectorAll('div, span, li, tr, td, article, section') : [];
            candidates.forEach((el) => {
              if (!seenElements.has(el) && el.children.length <= 6) {
                try {
                  const s = window.getComputedStyle(el);
                  if (s.cursor === 'pointer' && isVisible(el, offsetX, offsetY) && isTopmost(el, offsetX, offsetY)) {
                    const r = el.getBoundingClientRect();
                    // Evitar containers de tela cheia ou micro-elementos insignificantes
                    if (r.width >= 16 && r.height >= 16 && r.width < window.innerWidth * 0.95 && r.height < window.innerHeight * 0.95) {
                      seenElements.add(el);
                      items.push({
                        el,
                        rect: {
                          x: r.left + offsetX,
                          y: r.top + offsetY,
                          width: r.width,
                          height: r.height,
                        },
                      });
                    }
                  }
                } catch {
                  // Ignore style computation errors
                }
              }
            });

            // Inspect all nodes for shadowRoot and iframes
            const allNodes = root.querySelectorAll ? root.querySelectorAll('*') : [];
            allNodes.forEach((node) => {
              if (node.shadowRoot) {
                items.push(...collectInteractive(node.shadowRoot, offsetX, offsetY));
              }
              if (node.tagName === 'IFRAME') {
                try {
                  const frameDoc = node.contentDocument || node.contentWindow?.document;
                  if (frameDoc) {
                    const fr = node.getBoundingClientRect();
                    items.push(...collectInteractive(frameDoc, offsetX + fr.left + node.clientLeft, offsetY + fr.top + node.clientTop));
                  }
                } catch {
                  // Ignore cross-origin frame access errors
                }
              }
            });
          } catch {
            // Ignore subtree access errors
          }

          return items;
        }

        const rawItems = collectInteractive(modal || document, 0, 0);
        const documentItems = modal ? collectInteractive(document, 0, 0) : [];
        // Some modeless surfaces declare a modal role while leaving the
        // document interactive. Use an independently hit-tested outside
        // control as evidence; a clickable backdrop is insufficient.
        const outsideControl = modal && documentItems.some(({el}) =>
          !modal.contains(el) && !el.contains(modal) && !el.closest('[inert],[aria-hidden="true"]') &&
          el.matches('a[href],button,input,textarea,select,[role="link"],[role="button"]') &&
          !el.matches(':disabled,[aria-disabled="true"]') && !(modal.id && clean(el.getAttribute('aria-controls')).split(' ').includes(modal.id)));
        const confined = modal && (modal.matches(':modal') || !outsideControl);
        const effectiveItems = modal && !confined ? documentItems : rawItems;
        const documentLinks = new Map();
        if (${options.includeDocumentLinks === true} && !confined) {
          const visibleItems = new Map(effectiveItems.map(item => [item.el, item]));
          const orderedLinks = [];
          const outlineLinks = [];
          const targetLimit = 120;
          const anchors = document.querySelectorAll('a[href]');
          const peerGroups = new Map();
          const headingSelector = 'h1,h2,h3,h4,h5,h6,[role="heading"]';
          const landmarkSelector = 'main,nav,aside,header,footer,[role="main"],[role="navigation"],[role="complementary"],[role="banner"],[role="contentinfo"],[role="region"]';
          const sections = new WeakMap(), outlines = new Map();
          for (const h of document.querySelectorAll(headingSelector)) {
            const level = Number(h.getAttribute('aria-level') || h.tagName.slice(1));
            if (!level || !h.checkVisibility() || h.closest('[inert],[aria-hidden="true"]')) continue;
            const landmark = h.closest(landmarkSelector) || document;
            const stack = outlines.get(landmark) || [];
            while (stack.length && stack[stack.length - 1].level >= level) stack.pop();
            sections.set(h, stack[stack.length - 1]?.title);
            stack.push({level, title: clean(h.innerText || h.textContent).slice(0,60)});
            outlines.set(landmark, stack);
          }
          for (let i = 0; i < anchors.length; i++) {
            const el = anchors[i];
            if (el.getAttribute('role') && el.getAttribute('role') !== 'link') continue;
            const rect = el.getBoundingClientRect();
            if (!rect.width || !rect.height || !el.checkVisibility({opacityProperty:true,visibilityProperty:true}) ||
                el.closest('[inert],[aria-hidden="true"]') || !['https:', 'http:'].includes(el.protocol)) continue;
            const enclosing = el.closest(headingSelector);
            const heading = el.querySelector(headingSelector) ||
              (enclosing?.querySelectorAll('a[href]').length === 1 ? enclosing : null);
            const title = clean(heading?.innerText || accessibleTextOf(el));
            if (!title) continue;
            const level = heading ? Number(heading.getAttribute('aria-level') || heading.tagName.slice(1)) : undefined;
            const headingKind = heading && (/^H[1-6]$/.test(heading.tagName) ? heading.tagName.toLowerCase() : 'aria-heading-' + level);
            let peerIndex;
            if (headingKind) {
              const landmark = el.closest(landmarkSelector) || document;
              if (!peerGroups.has(landmark)) peerGroups.set(landmark, new Map());
              const counts = peerGroups.get(landmark);
              peerIndex = (counts.get(headingKind) || 0) + 1;
              counts.set(headingKind, peerIndex);
            }
            const item = visibleItems.get(el);
            const outside = rect.bottom <= 0 || rect.top >= innerHeight;
            if (!item && !outside) continue;
            if (!item && orderedLinks.length >= targetLimit && !(heading && outlineLinks.length < targetLimit)) continue;
            documentLinks.set(el, { order: i + 1, headingLevel: level || undefined, headingKind, peerIndex, section: heading && sections.get(heading), needsReveal: !item, title });
            const reference = item || {el, rect};
            orderedLinks.push(reference);
            if (heading) outlineLinks.push(reference);
          }
          // Keep actionable viewport controls as well as a bounded sample of the
          // document outline. All references retain the original anchor object.
          const byElement = new Map([...effectiveItems, ...orderedLinks].map(item => [item.el, item]));
          // On dense pages, preserve both viewport controls and navigable
          // headings beyond the fold. Reference ordering stays document-based.
          const selected = new Set();
          if (byElement.size > targetLimit) {
            for (const item of outlineLinks.slice(0, targetLimit / 2)) selected.add(item.el);
          }
          for (const el of byElement.keys()) {
            if (selected.size === targetLimit) break;
            selected.add(el);
          }
          effectiveItems.splice(0, effectiveItems.length, ...Array.from(selected, el => byElement.get(el)));
        }
        const marked = [];
        const placedBoxes = [];
        let counter = 1;

        // Anti-collision marker positioning helper
        function resolveMarkerPosition(desiredX, desiredY) {
          let x = desiredX;
          let y = desiredY;
          const boxW = 28;
          const boxH = 18;

          if (y < 2) y = 2;
          if (x < 2) x = 2;
          if (x + boxW > window.innerWidth) x = window.innerWidth - boxW - 4;

          let attempts = 0;
          while (attempts < 5) {
            const collision = placedBoxes.find((b) =>
              Math.abs(b.x - x) < boxW && Math.abs(b.y - y) < boxH
            );
            if (!collision) break;
            x += 16;
            if (x + boxW > window.innerWidth) {
              x = 4;
              y += boxH + 2;
            }
            attempts++;
          }

          placedBoxes.push({ x, y, width: boxW, height: boxH });
          return { x, y };
        }

        window.__oyvyoTargets = new Map();
        const identityKey=Symbol.for('oyvyo.agent.target-identities.v1');
        if(!globalThis[identityKey])globalThis[identityKey]=new WeakMap();
        const identities=globalThis[identityKey];
        effectiveItems.forEach(({ el, rect }) => {
          let targetIdentity=identities.get(el);
          if(!targetIdentity){const nonce=new Uint32Array(4);crypto.getRandomValues(nonce);targetIdentity=Array.from(nonce,n=>n.toString(16).padStart(8,'0')).join('');identities.set(el,targetIdentity);}
          const link = documentLinks.get(el);
          const localRect = el.getBoundingClientRect();
          window.__oyvyoTargets.set(counter, { el, href: el.tagName === 'A' ? el.href : undefined, label: el.getAttribute('aria-label'), observationId: ${JSON.stringify(observationId)}, rect: { x: localRect.x, y: localRect.y, width: localRect.width, height: localRect.height }, text: el.innerText, value: el.value });
          const centerX = rect.x + rect.width / 2;
          const centerY = rect.y + rect.height / 2;

          if (RENDER_MARKERS && container) {
            const tagPos = resolveMarkerPosition(rect.x - 2, rect.y - 18);
            const tag = document.createElement('div');
            tag.textContent = counter.toString();
            tag.style.position = 'fixed';
            tag.style.left = tagPos.x + 'px';
            tag.style.top = tagPos.y + 'px';
            tag.style.backgroundColor = '#FF0000';
            tag.style.color = '#FFFFFF';
            tag.style.border = '2px solid #FFFFFF';
            tag.style.borderRadius = '4px';
            tag.style.padding = '2px 6px';
            tag.style.fontSize = '12px';
            tag.style.fontWeight = 'bold';
            tag.style.fontFamily = 'monospace';
            tag.style.boxShadow = '0 2px 4px rgba(0,0,0,0.5)';
            tag.style.zIndex = (Z_INDEX + 1).toString();
            tag.style.pointerEvents = 'none';

            const inModal = Boolean(modal && (el === modal || (modal.contains && modal.contains(el))));
            (inModal && modalContainer ? modalContainer : container).appendChild(tag);
          }

          const rawValue = typeof el.value === 'string' ? el.value : undefined;
          const projectedValue = rawValue && rawValue.trim() ? rawValue.trim().slice(0,80) : undefined;
          const rawText = typeof el.innerText === 'string' ? el.innerText : undefined;
          const explicitBoolean = name => { const value = el.getAttribute && el.getAttribute(name); return value === 'true' ? true : value === 'false' ? false : undefined; };
          const tag = (el.tagName || '').toLowerCase(), inputType = (el.getAttribute && el.getAttribute('type') || '').toLowerCase();
          const expanded = tag === 'summary' && el.parentElement?.tagName === 'DETAILS' &&
            el.parentElement.querySelector(':scope > summary') === el ? el.parentElement.open : explicitBoolean('aria-expanded');
          const nativeEnabled = typeof el.matches === 'function' && el.matches(':enabled,:disabled') ? el.matches(':enabled') : undefined;
          const ariaDisabled = explicitBoolean('aria-disabled');
          const observable = { visible:typeof el.checkVisibility === 'function' ? el.checkVisibility({opacityProperty:true,visibilityProperty:true,contentVisibilityAuto:true}) && isVisible(el,rect.x-localRect.left,rect.y-localRect.top) : undefined,
            enabled:nativeEnabled === false || ariaDisabled === true ? false : nativeEnabled === true || ariaDisabled === false ? true : undefined,
            expanded,
            checked:tag === 'input' && ['checkbox','radio'].includes(inputType) && typeof el.checked === 'boolean' ? el.checked : explicitBoolean('aria-checked'),
            selected:tag === 'option' && typeof el.selected === 'boolean' ? el.selected : explicitBoolean('aria-selected'),
            text:rawText === undefined ? undefined : rawText.slice(0,80),text_complete:rawText === undefined ? undefined : rawText.length <= 80,
            value_status:rawValue === undefined ? 'unavailable' : rawValue === '' ? 'empty' : rawValue === projectedValue ? 'complete' : 'partial' };
          const interactionContext = ${INTERACTION_CONTEXT_SOURCE}(el);
          marked.push({
            id: counter,
            targetIdentity,
            ...(link ? { documentLink: { order: link.order, headingLevel: link.headingLevel, headingKind: link.headingKind, peerIndex: link.peerIndex, section: link.section || undefined, needsReveal: link.needsReveal } } : {}),
            observable,
            tagName: el.tagName ? el.tagName.toLowerCase() : 'element',
            inputType: el.getAttribute && el.getAttribute('type') ? el.getAttribute('type').toLowerCase() : undefined,
            role: el.getAttribute?.('role') || (el.tagName?.toLowerCase() === 'a' && el.hasAttribute('href') ? 'link' : undefined),
            ariaLabel: link?.title.slice(0,120) || (el.getAttribute ? el.getAttribute('aria-label') || undefined : undefined),
            ariaAutoComplete: el.getAttribute ? el.getAttribute('aria-autocomplete') || undefined : undefined,
            ariaExpanded: expanded,
            ariaHasPopup: el.getAttribute ? el.getAttribute('aria-haspopup') || undefined : undefined,
            autocomplete: el.getAttribute ? el.getAttribute('autocomplete') || undefined : undefined,
            interactionContext,
            name: el.getAttribute ? el.getAttribute('name') || undefined : undefined,
            placeholder: el.getAttribute ? el.getAttribute('placeholder') || undefined : undefined,
            value: typeof el.value === 'string' && el.value.trim() ? el.value.trim().slice(0, 80) : undefined,
            disabled: Boolean(el.disabled),
            readOnly: Boolean(el.readOnly || el.hasAttribute('readonly')),
            editable: Boolean(
              (el.tagName === 'TEXTAREA') ||
              (el.tagName === 'INPUT' && !['hidden', 'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color'].includes((el.getAttribute('type') || '').toLowerCase())) ||
              el.isContentEditable ||
              (el.hasAttribute('contenteditable') && el.getAttribute('contenteditable') !== 'false') ||
              el.getAttribute('role') === 'textbox'
            ),
            text: accessibleTextOf(el).slice(0, 80),
            xpath: getXPath(el),
            rect: {
              x: rect.x,
              y: rect.y,
              width: rect.width,
              height: rect.height,
            },
            center: {
              x: centerX,
              y: centerY,
            },
          });

          counter++;
        });

        return marked;
      })()`);

      if (!current()) return unavailable();
      if (Array.isArray(markedElements)) {
        if(options.requireCurrent && (markedElements.some(mark=>!/^[a-f\d]{32}$/.test(mark.targetIdentity ?? '')) ||
            new Set(markedElements.map(mark=>mark.targetIdentity)).size!==markedElements.length)) return unavailable();
        markedElements = sanitizeAgentMarks(markedElements.map((mark, index) => ({ ...mark, id: index + 1, observationId })));
        this.currentMarks.clear();
        markedElements.forEach((m) => this.currentMarks.set(m.id, m));
        this.markScopeRevision = scopeRevision;
        this.markScopeKnown = true;
        this.nextMarkId = markedElements.length + 1;
        // A full navigation replaces the document and removes injected DOM. Recreate
        // the cursor at its last position after every fresh page observation.
        if (this.lastCursorPosition && !options.suppressCursorRestore) {
          await this.updateVirtualCursor(
            this.lastCursorPosition.x,
            this.lastCursorPosition.y,
            this.lastCursorPosition.action,
          );
        }
        if (!current()) return unavailable();
        console.log(`[VisualPerception] Marked ${markedElements.length} elements with IDs:`, markedElements.map((m) => m.id));
        return markedElements;
      }
      return unavailable();
    } catch (error) {
      if (options.requireCurrent) throw new Error('Target observation is unavailable or superseded');
      console.error('[VisualPerception] Failed to mark elements:', safeAgentFailure(error));
      return unavailable();
    }
  }

  /**
   * Removes all visual markers from the page.
   */
  public invalidateObservation(): void { ++this.observationEpoch; this.currentMarks.clear(); this.markScopeKnown = false; }

  public async unmarkElements(): Promise<void> {
    this.invalidateObservation();
    await this.clearMarkers();
  }

  /** Cosmetic page cleanup must never keep the chat task busy if the renderer
   * stops answering CDP. The evaluation timeout only bounds script execution;
   * this outer deadline also bounds context creation and protocol setup. */
  private async evaluateOverlayCleanup(expression: string): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        this.browserManager.evaluateAgent(expression, { isCurrent: () => true, timeoutMs: 500 }),
        new Promise<void>(resolve => { timer = setTimeout(resolve, 750); }),
      ]);
    } catch {
      // Overlay cleanup is best effort. It must not delay the final chat reply.
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private async clearMarkers(): Promise<void> {
    await this.evaluateOverlayCleanup(`(() => {
        const overlays = ${AGENT_PRESENTATION_SOURCE};
        overlays.clear('markers');
        window.__oyvyoTargets?.clear();
      })()`);
  }

  /** Reveal the chosen anchor by identity, then hit-test its new position. */
  public async revealObservedLink(id: number, observationId?: string): Promise<boolean> {
    const mark = this.getElementById(id);
    if (!mark?.documentLink?.needsReveal) return true;
    if (!observationId || mark.observationId !== observationId) return false;
    const position = await this.browserManager.evaluateAgent<MarkedElement['rect'] | null>(`(() => {
      const target = window.__oyvyoTargets?.get(${id});
      const el = target?.el;
      if (target?.observationId !== ${JSON.stringify(observationId)} || !el?.isConnected ||
          el.href !== target.href || el.innerText !== target.text || el.getAttribute('aria-label') !== target.label) return null;
      el.scrollIntoView({block:'center', inline:'nearest', behavior:'instant'});
      const {x,y,width,height} = el.getBoundingClientRect();
      const rect = {x,y,width,height};
      if (!${ACTIONABILITY_SOURCE}({...target,rect}, {x:x+width/2,y:y+height/2}, 'click')) return null;
      target.rect = rect;
      return rect;
    })()`);
    if (!position || this.getElementById(id) !== mark) return false;
    mark.rect = position;
    mark.center = { x: position.x + position.width / 2, y: position.y + position.height / 2 };
    return true;
  }

  /** Validate DOM identity and geometry after inference/permission latency. */
  public async isElementCurrent(id: number, operation: TargetOperation = 'click', observationId?: string): Promise<boolean> {
    if (!this.marksAreCurrent()) return false;
    const mark = this.currentMarks.get(id);
    if (!Number.isSafeInteger(id) || !mark || (observationId !== undefined && observationId !== mark.observationId)) return false;
    try {
      const current = await this.browserManager.evaluateAgent<boolean>(`(() => {
        const target = window.__oyvyoTargets?.get(${id});
        return target?.observationId === ${JSON.stringify(mark.observationId)} && ${ACTIONABILITY_SOURCE}(target, ${JSON.stringify(mark.center)}, ${JSON.stringify(operation)});
      })()`);
      return current === true && this.currentMarks.get(id) === mark && this.marksAreCurrent();
    } catch { return false; }
  }

  public getElementById(id: number): MarkedElement | undefined {
    return this.marksAreCurrent() ? this.currentMarks.get(id) : undefined;
  }

  /** Keep the exact observed receiver after our own value mutation; never refocus. */
  public async isTextTargetFocused(id: number, observationId: string, afterOwnMutation = false,
    evaluateAgent?: <T = unknown>(expression: string) => Promise<T | undefined>): Promise<boolean> {
    if (!this.marksAreCurrent()) return false;
    const mark = this.currentMarks.get(id);
    if (!Number.isSafeInteger(id) || id < 1 || !mark || mark.observationId !== observationId) return false;
    try {
      const evaluate = evaluateAgent ?? this.browserManager.evaluateAgent.bind(this.browserManager);
      const current = await evaluate<boolean>(`(() => {
        const target = window.__oyvyoTargets?.get(${id});
        if (target?.observationId !== ${JSON.stringify(observationId)} || target.el !== ${FOCUSED_CONTROL_SOURCE}()) return false;
        const candidate = ${afterOwnMutation ? '{...target, value:target.el.value, text:target.el.innerText}' : 'target'};
        return ${ACTIONABILITY_SOURCE}(candidate, ${JSON.stringify(mark.center)}, 'text');
      })()`);
      return current === true && this.currentMarks.get(id) === mark && this.marksAreCurrent();
    } catch { return false; }
  }

  /**
   * Retrieves all currently marked interactive elements.
   */
  public getAllElements(): MarkedElement[] {
    return this.marksAreCurrent() ? Array.from(this.currentMarks.values()) : [];
  }

  /**
   * Finds an interactive element containing or nearest to the specified coordinates.
   */
  public findElementNear(x: number, y: number, maxDistance = 48): MarkedElement | undefined {
    if (!this.marksAreCurrent()) return undefined;
    // 1. Prioridade: ponto exatamente dentro da caixa delimitadora do elemento
    for (const el of this.currentMarks.values()) {
      if (el.rect && x >= el.rect.x && x <= el.rect.x + el.rect.width && y >= el.rect.y && y <= el.rect.y + el.rect.height) {
        return el;
      }
    }
    // 2. Proximidade euclidiana do centro
    let bestEl: MarkedElement | undefined;
    let minDistance = maxDistance;
    for (const el of this.currentMarks.values()) {
      if (el.center) {
        const dist = Math.hypot(el.center.x - x, el.center.y - y);
        if (dist < minDistance) {
          minDistance = dist;
          bestEl = el;
        }
      }
    }
    return bestEl;
  }

  /** Fresh destination metadata; raw values remain in the trusted host only. */
  public async readLiveInteractionContext(id: number, observationId?: string): Promise<MarkedElement['interactionContext']> {
    if (!this.marksAreCurrent()) return undefined;
    const mark = this.currentMarks.get(id);
    if (!Number.isSafeInteger(id) || id < 1 || !mark || (observationId !== undefined && observationId !== mark.observationId)) return undefined;
    try {
      const context = await this.browserManager.evaluateAgent<MarkedElement['interactionContext']>(`(() => {
        const target = window.__oyvyoTargets?.get(${id});
        const element = target?.el;
        if (target?.observationId !== ${JSON.stringify(mark.observationId)} || !element?.isConnected) return undefined;
        return ${INTERACTION_CONTEXT_SOURCE}(element);
      })()`);
      return this.currentMarks.get(id) === mark && this.marksAreCurrent() ? context : undefined;
    } catch { return undefined; }
  }

  /**
   * Gets visual context prompt describing the marked elements.
   */
  public getContextPrompt(elements: MarkedElement[]): string {
    if (elements.length === 0) return '';

    return `
INTERACTION CANDIDATES:
The following visible interactive elements were collected from the current observation. IDs are executable fallback references; visible red labels may or may not be rendered on screen.
For clicks, use the corresponding ID only when the visual/contextual evidence is not enough by itself.

${elements.map((e) => {
      const semantic = [
        e.inputType ? `type=${e.inputType}` : '',
        e.role ? `role=${e.role}` : '',
        e.name ? `name=${e.name}` : '',
        e.ariaLabel ? `aria-label=${e.ariaLabel}` : '',
        e.semanticHint ? `intent=${e.semanticHint}` : '',
        e.placeholder ? `placeholder=${e.placeholder}` : '',
        e.value ? `value="${e.value}"` : '',
        e.editable === true ? 'editable' : e.editable === false ? 'not-editable' : '',
        e.disabled ? 'disabled' : '',
      ].filter(Boolean).join(' ');
      return `[${e.id}] <${e.tagName}${semantic ? ` ${semantic}` : ''}> "${e.text}"`;
}).join('\n')}
`;
  }

  /**
   * Updates or creates the virtual cursor indicator on the page.
   */
  public async updateVirtualCursor(x: number, y: number, action: 'move' | 'click' | 'type' | 'loading' = 'move'): Promise<void> {
    this.lastCursorPosition = { x, y, action };
    try {
      await this.browserManager.evaluateAgent(`(() => {
        const overlays = ${AGENT_PRESENTATION_SOURCE};
        const CURSOR_ID = 'oyvyo-virtual-cursor';
        let cursor = overlays.get('cursor');

        // Cancel any pending dismissal timer
        if (window.__oyvyoCursorRemoveTimer) {
          clearTimeout(window.__oyvyoCursorRemoveTimer);
          window.__oyvyoCursorRemoveTimer = null;
        }

        if (!cursor) {
          cursor = document.createElement('div');
          cursor.id = CURSOR_ID + '-' + ${JSON.stringify(randomUUID())};
          overlays.register('cursor',cursor);
          cursor.style.position = 'fixed';
          cursor.style.left = '0';
          cursor.style.top = '0';
          cursor.style.pointerEvents = 'none';
          cursor.style.userSelect = 'none';
          cursor.style.zIndex = '2147483647';
          cursor.style.transition = 'transform 0.1s cubic-bezier(0.2, 0, 0.2, 1)';
          cursor.style.willChange = 'transform';
          cursor.style.transform = 'translate3d(' + ${x} + 'px, ' + ${y} + 'px, 0)';

          const pointer = document.createElement('div');
          pointer.style.position = 'relative';
          pointer.style.width = '24px';
          pointer.style.height = '24px';
          pointer.style.pointerEvents = 'none';
          pointer.style.userSelect = 'none';

          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svg.setAttribute('width', '24');
          svg.setAttribute('height', '24');
          svg.setAttribute('viewBox', '0 0 24 24');
          svg.style.filter = 'drop-shadow(0 2px 5px rgba(0,0,0,0.5)) drop-shadow(0 0 4px rgba(59,130,246,0.6))';
          svg.style.pointerEvents = 'none';
          svg.style.userSelect = 'none';

          const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          path.setAttribute('d', 'M2 2L9.5 21L13.5 13.5L21 9.5L2 2Z');
          path.setAttribute('fill', '#2563EB');
          path.setAttribute('stroke', '#FFFFFF');
          path.setAttribute('stroke-width', '1.5');
          path.setAttribute('stroke-linejoin', 'round');
          svg.appendChild(path);

          const dot = document.createElement('div');
          dot.style.position = 'absolute';
          dot.style.left = '-3px';
          dot.style.top = '-3px';
          dot.style.width = '7px';
          dot.style.height = '7px';
          dot.style.borderRadius = '50%';
          dot.style.backgroundColor = '#38BDF8';
          dot.style.border = '1.5px solid #FFFFFF';
          dot.style.boxShadow = '0 0 8px #38BDF8';
          dot.style.pointerEvents = 'none';
          dot.style.userSelect = 'none';

          pointer.appendChild(svg);
          pointer.appendChild(dot);
          cursor.appendChild(pointer);
          (document.documentElement || document.body).appendChild(cursor);
        } else {
          cursor.style.transform = 'translate3d(' + ${x} + 'px, ' + ${y} + 'px, 0)';
        }

        cursor.style.opacity = '1';

        // Remove spinner on normal physical interaction
        if ('${action}' !== 'loading') {
          overlays.clear('spinner');
        }

        if ('${action}' === 'click') {
          const ripple = document.createElement('div');
          overlays.register('ripple',ripple);
          ripple.style.position = 'fixed';
          ripple.style.left = '${x}px';
          ripple.style.top = '${y}px';
          ripple.style.width = '16px';
          ripple.style.height = '16px';
          ripple.style.borderRadius = '50%';
          ripple.style.border = '2px solid #2563EB';
          ripple.style.backgroundColor = 'rgba(37, 99, 235, 0.25)';
          ripple.style.boxShadow = '0 0 12px rgba(37, 99, 235, 0.8)';
          ripple.style.transform = 'translate(-50%, -50%) scale(0.3)';
          ripple.style.transition = 'transform 0.35s ease-out, opacity 0.35s ease-out';
          ripple.style.zIndex = '2147483646';
          ripple.style.pointerEvents = 'none';
          ripple.style.userSelect = 'none';
          (document.documentElement || document.body).appendChild(ripple);
          requestAnimationFrame(() => {
            ripple.style.transform = 'translate(-50%, -50%) scale(3.5)';
            ripple.style.opacity = '0';
          });
          setTimeout(() => ripple.remove(), 380);
        }
      })()`);
    } catch (error) {
      console.warn('[VisualPerception] Failed to update virtual cursor:', safeAgentFailure(error));
    }
  }

  /**
   * Sets the loading/thinking state on the virtual cursor (spinner around the pointer tip).
   */
  public async setCursorLoading(loading: boolean, x?: number, y?: number): Promise<void> {
    try {
      await this.browserManager.evaluateAgent(`(() => {
        const overlays = ${AGENT_PRESENTATION_SOURCE};
        const CURSOR_ID = 'oyvyo-virtual-cursor';
        let cursor = overlays.get('cursor');

        // Cancel any pending dismissal
        if (window.__oyvyoCursorRemoveTimer) {
          clearTimeout(window.__oyvyoCursorRemoveTimer);
          window.__oyvyoCursorRemoveTimer = null;
        }

        if (!cursor) {
          const posX = typeof ${x} === 'number' && !isNaN(${x}) ? ${x} : Math.round(window.innerWidth / 2);
          const posY = typeof ${y} === 'number' && !isNaN(${y}) ? ${y} : Math.round(window.innerHeight / 3);
          cursor = document.createElement('div');
          cursor.id = CURSOR_ID + '-' + ${JSON.stringify(randomUUID())};
          overlays.register('cursor',cursor);
          cursor.style.position = 'fixed';
          cursor.style.left = '0';
          cursor.style.top = '0';
          cursor.style.pointerEvents = 'none';
          cursor.style.userSelect = 'none';
          cursor.style.zIndex = '2147483647';
          cursor.style.transition = 'transform 0.1s cubic-bezier(0.2, 0, 0.2, 1)';
          cursor.style.willChange = 'transform';
          cursor.style.transform = 'translate3d(' + posX + 'px, ' + posY + 'px, 0)';

          const pointer = document.createElement('div');
          pointer.style.position = 'relative';
          pointer.style.width = '24px';
          pointer.style.height = '24px';
          pointer.style.pointerEvents = 'none';
          pointer.style.userSelect = 'none';

          const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
          svg.setAttribute('width', '24');
          svg.setAttribute('height', '24');
          svg.setAttribute('viewBox', '0 0 24 24');
          svg.style.filter = 'drop-shadow(0 2px 5px rgba(0,0,0,0.5)) drop-shadow(0 0 4px rgba(59,130,246,0.6))';
          svg.style.pointerEvents = 'none';
          svg.style.userSelect = 'none';

          const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
          path.setAttribute('d', 'M2 2L9.5 21L13.5 13.5L21 9.5L2 2Z');
          path.setAttribute('fill', '#2563EB');
          path.setAttribute('stroke', '#FFFFFF');
          path.setAttribute('stroke-width', '1.5');
          path.setAttribute('stroke-linejoin', 'round');
          svg.appendChild(path);

          const dot = document.createElement('div');
          dot.style.position = 'absolute';
          dot.style.left = '-3px';
          dot.style.top = '-3px';
          dot.style.width = '7px';
          dot.style.height = '7px';
          dot.style.borderRadius = '50%';
          dot.style.backgroundColor = '#38BDF8';
          dot.style.border = '1.5px solid #FFFFFF';
          dot.style.boxShadow = '0 0 8px #38BDF8';
          dot.style.pointerEvents = 'none';
          dot.style.userSelect = 'none';

          pointer.appendChild(svg);
          pointer.appendChild(dot);
          cursor.appendChild(pointer);
          (document.documentElement || document.body).appendChild(cursor);
        }

        cursor.style.opacity = '1';

        // Inject keyframes if not present
        const STYLE_ID = 'oyvyo-cursor-styles';
        let style = overlays.get('styles');
        if (!style) {
          style = document.createElement('style');
          style.id = STYLE_ID + '-' + ${JSON.stringify(randomUUID())};
          overlays.register('styles',style);
          style.textContent = '@keyframes '+style.id+'-spin {0%{transform:rotate(0deg)}100%{transform:rotate(360deg)}}';
          (document.head || document.documentElement).appendChild(style);
        }

        let spinner = overlays.get('spinner');
        if (${loading}) {
          if (!spinner) {
            spinner = document.createElement('div');
            spinner.id = style.id + '-spinner';
            overlays.register('spinner',spinner);
            spinner.style.cssText = 'position:absolute;top:-8px;left:-8px;width:22px;height:22px;border:2.5px solid rgba(56,189,248,0.25);border-top-color:#38BDF8;border-right-color:#60A5FA;border-radius:50%;animation:'+style.id+'-spin 0.75s cubic-bezier(0.4,0,0.2,1) infinite;box-shadow:0 0 10px rgba(56,189,248,0.65);pointer-events:none;user-select:none;z-index:2147483647';
            spinner.className = 'oyvyo-cursor-spinner';
            const pointer = cursor.querySelector('div') || cursor;
            pointer.appendChild(spinner);
          }
        } else {
          if (spinner) {
            overlays.clear('spinner');
          }
        }
      })()`);
    } catch (error) {
      console.warn('[VisualPerception] Failed to update cursor loading state:', safeAgentFailure(error));
    }
  }

  /**
   * Schedules virtual cursor dismissal after the specified delay (default: 5000ms).
   */
  public async scheduleCursorDismissal(delayMs = 5000): Promise<void> {
    this.lastCursorPosition = undefined;
    await this.evaluateOverlayCleanup(`(() => {
        const overlays = ${AGENT_PRESENTATION_SOURCE};
        const CURSOR_ID = 'oyvyo-virtual-cursor';
        const cursor = overlays.get('cursor');
        if (!cursor) return;

        // Remove active spinner when scheduled for dismissal
        overlays.clear('spinner');

        if (window.__oyvyoCursorRemoveTimer) {
          clearTimeout(window.__oyvyoCursorRemoveTimer);
        }

        window.__oyvyoCursorRemoveTimer = setTimeout(() => {
          cursor.style.transition = 'opacity 0.6s cubic-bezier(0.4, 0, 0.2, 1), transform 0.6s cubic-bezier(0.4, 0, 0.2, 1)';
          cursor.style.opacity = '0';
          cursor.style.transform += ' scale(0.6)';
          setTimeout(() => {
            if (cursor && cursor.parentNode) {
              cursor.remove();
            }
          }, 650);
        }, ${delayMs});
      })()`);
  }

  /**
   * Creates a visual ripple effect at the specified coordinates and updates virtual cursor position.
   */
  public async visualizeClick(x: number, y: number): Promise<void> {
    await this.updateVirtualCursor(x, y, 'click');
  }
}

export default VisualPerceptionLayer;
