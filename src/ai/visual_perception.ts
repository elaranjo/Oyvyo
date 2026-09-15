/**
 * Visual Perception Layer
 * Implements "Set-of-Marks" (SoM) visual grounding for the agent.
 * Identifying and labeling interactive elements on the screen allows the VLM to "click by number".
 * Supports recursive Shadow DOM traversal, iframes, and anti-collision tag positioning.
 */

import type { BrowserManager } from '../core/browser_manager';

export interface MarkedElement {
  id: number;
  tagName: string;
  inputType?: string;
  role?: string;
  ariaLabel?: string;
  name?: string;
  placeholder?: string;
  disabled?: boolean;
  editable?: boolean;
  text: string;
  xpath: string;
  rect: { x: number; y: number; width: number; height: number };
  center: { x: number; y: number };
}

export class VisualPerceptionLayer {
  private browserManager: BrowserManager;
  private currentMarks: Map<number, MarkedElement> = new Map();
  private nextMarkId = 1;

  constructor(browserManager: BrowserManager) {
    this.browserManager = browserManager;
  }

  /**
   * Injects visual markers (numbered tags) over all interactive elements in the viewport.
   * Traverses open Shadow DOM and accessible iframes.
   */
  public async markInteractiveElements(): Promise<MarkedElement[]> {
    try {
      // Clean up previous marks first
      await this.unmarkElements();
      // IDs belong to one observation only. Never carry the numeric namespace
      // across navigation, scroll, or re-analysis generations.
      this.nextMarkId = 1;

      let markedElements = await this.browserManager.evaluate<MarkedElement[]>(`(() => {
        const MARKER_CONTAINER_ID = 'ybytu-som-container';
        const Z_INDEX = 2147483647;

        // Remove existing container if any
        const existing = document.getElementById(MARKER_CONTAINER_ID);
        if (existing) existing.remove();

        const container = document.createElement('div');
        container.id = MARKER_CONTAINER_ID;
        container.style.position = 'fixed';
        container.style.top = '0';
        container.style.left = '0';
        container.style.width = '100vw';
        container.style.height = '100vh';
        container.style.pointerEvents = 'none';
        container.style.zIndex = Z_INDEX.toString();
        document.body.appendChild(container);

        function isVisible(el, offsetX = 0, offsetY = 0) {
          const rect = el.getBoundingClientRect();
          const top = rect.top + offsetY;
          const bottom = rect.bottom + offsetY;
          const left = rect.left + offsetX;
          const right = rect.right + offsetX;

          if (rect.width === 0 || rect.height === 0 || bottom < 0 || top > window.innerHeight || right < 0 || left > window.innerWidth) {
            return false;
          }
          const style = window.getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
        }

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
          'a[href]', 'button', 'input', 'textarea', 'select', 
          '[role="button"]', '[role="link"]', '[role="checkbox"]', '[role="menuitem"]',
          '[tabindex]:not([tabindex="-1"])',
          '[onclick]', '.btn', '.button'
        ];

        // Recursive collection traversing Shadow DOM and accessible iframes
        function collectInteractive(root, offsetX = 0, offsetY = 0) {
          const items = [];
          if (!root) return items;

          try {
            const found = root.querySelectorAll ? root.querySelectorAll(selectors.join(',')) : [];
            found.forEach((el) => {
              if (isVisible(el, offsetX, offsetY)) {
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
                    items.push(...collectInteractive(frameDoc, offsetX + fr.left, offsetY + fr.top));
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

        const rawItems = collectInteractive(document, 0, 0);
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

        rawItems.forEach(({ el, rect }) => {
          const centerX = rect.x + rect.width / 2;
          const centerY = rect.y + rect.height / 2;

          const tagPos = resolveMarkerPosition(rect.x - 2, rect.y - 18);

          const tag = document.createElement('div');
          tag.textContent = counter.toString();
          tag.style.position = 'absolute';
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

          container.appendChild(tag);

          marked.push({
            id: counter,
            tagName: el.tagName ? el.tagName.toLowerCase() : 'element',
            inputType: el.getAttribute && el.getAttribute('type') ? el.getAttribute('type').toLowerCase() : undefined,
            role: el.getAttribute ? el.getAttribute('role') || undefined : undefined,
            ariaLabel: el.getAttribute ? el.getAttribute('aria-label') || undefined : undefined,
            name: el.getAttribute ? el.getAttribute('name') || undefined : undefined,
            placeholder: el.getAttribute ? el.getAttribute('placeholder') || undefined : undefined,
            disabled: Boolean(el.disabled),
            editable: Boolean(
              (el.tagName === 'TEXTAREA') ||
              (el.tagName === 'INPUT' && !['hidden', 'button', 'submit', 'reset', 'checkbox', 'radio', 'file', 'image', 'range', 'color'].includes((el.getAttribute('type') || '').toLowerCase())) ||
              el.isContentEditable ||
              el.getAttribute('contenteditable') === 'true' ||
              el.getAttribute('role') === 'textbox'
            ),
            text: (el.textContent || el.value || el.placeholder || '').slice(0, 50).replace(/\\n/g, ' ').trim(),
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

      if (Array.isArray(markedElements)) {
        markedElements = markedElements.map((mark, index) => ({ ...mark, id: index + 1 }));
        this.currentMarks.clear();
        markedElements.forEach((m) => this.currentMarks.set(m.id, m));
        this.nextMarkId = markedElements.length + 1;
        console.log(`[VisualPerception] Marked ${markedElements.length} elements with IDs:`, markedElements.map((m) => m.id));
        return markedElements;
      }
      return [];
    } catch (error) {
      console.error('[VisualPerception] Failed to mark elements:', error);
      return [];
    }
  }

  /**
   * Removes all visual markers from the page.
   */
  public async unmarkElements(): Promise<void> {
    try {
      await this.browserManager.evaluate<void>(`(() => {
        const container = document.getElementById('ybytu-som-container');
        if (container) container.remove();
      })()`);
      this.currentMarks.clear();
    } catch {
      // Ignore errors during cleanup
    }
  }

  /**
   * Retrieves a marked element by its ID.
   */
  public getElementById(id: number): MarkedElement | undefined {
    return this.currentMarks.get(id);
  }

  /**
   * Gets visual context prompt describing the marked elements.
   */
  public getContextPrompt(elements: MarkedElement[]): string {
    if (elements.length === 0) return '';

    return `
INTERACTIVE ELEMENTS (Marked with Red Numbers):
The following interactive elements are visible and labeled on the screen. Every marker from this observation is listed below.
To interact with them, use the corresponding ID number.

${elements.map((e) => {
      const semantic = [
        e.inputType ? `type=${e.inputType}` : '',
        e.role ? `role=${e.role}` : '',
        e.name ? `name=${e.name}` : '',
        e.ariaLabel ? `aria-label=${e.ariaLabel}` : '',
        e.placeholder ? `placeholder=${e.placeholder}` : '',
        e.editable === true ? 'editable' : e.editable === false ? 'not-editable' : '',
        e.disabled ? 'disabled' : '',
      ].filter(Boolean).join(' ');
      return `[${e.id}] <${e.tagName}${semantic ? ` ${semantic}` : ''}> "${e.text}"`;
}).join('\n')}
`;
  }

  /**
   * Creates a visual ripple effect at the specified coordinates to feedback interaction to the user.
   */
  public async visualizeClick(x: number, y: number): Promise<void> {
    try {
      await this.browserManager.evaluate(`(() => {
        const clickVisual = document.createElement('div');
        clickVisual.style.position = 'fixed';
        clickVisual.style.left = '${x}px';
        clickVisual.style.top = '${y}px';
        clickVisual.style.width = '20px';
        clickVisual.style.height = '20px';
        clickVisual.style.backgroundColor = 'rgba(255, 0, 0, 0.5)';
        clickVisual.style.border = '2px solid white';
        clickVisual.style.borderRadius = '50%';
        clickVisual.style.transform = 'translate(-50%, -50%) scale(0)';
        clickVisual.style.transition = 'transform 0.3s ease-out, opacity 0.3s ease-out';
        clickVisual.style.zIndex = '2147483647';
        clickVisual.style.pointerEvents = 'none';

        document.body.appendChild(clickVisual);

        requestAnimationFrame(() => {
          clickVisual.style.transform = 'translate(-50%, -50%) scale(1.5)';
          clickVisual.style.opacity = '0';
        });

        setTimeout(() => {
          clickVisual.remove();
        }, 400);
      })()`);
    } catch (error) {
      console.warn('[VisualPerception] Failed to visualize click:', error);
    }
  }
}

export default VisualPerceptionLayer;
