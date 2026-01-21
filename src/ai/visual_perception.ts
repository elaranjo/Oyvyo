/**
 * Visual Perception Layer
 * Implements "Set-of-Marks" (SoM) visual grounding for the agent.
 * Identifying and labeling interactive elements on the screen allows the VLM to "click by number".
 */

import type { BrowserManager } from '../core/browser_manager';

export interface MarkedElement {
  id: number;
  tagName: string;
  text: string;
  xpath: string;
  rect: { x: number; y: number; width: number; height: number };
  center: { x: number; y: number };
}

export class VisualPerceptionLayer {
  private browserManager: BrowserManager;
  private currentMarks: Map<number, MarkedElement> = new Map();

  constructor(browserManager: BrowserManager) {
    this.browserManager = browserManager;
  }

  /**
   * Injects visual markers (numbered tags) over all interactive elements in the viewport.
   * Returns a map of the marked elements.
   */
  public async markInteractiveElements(): Promise<MarkedElement[]> {
    try {
      // Clean up previous marks first
      await this.unmarkElements();

      const markedElements = await this.browserManager.evaluate<MarkedElement[]>(`(() => {
        // defined marker styles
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

        // Helper to check visibility
        function isVisible(el) {
          const rect = el.getBoundingClientRect();
          if (rect.width === 0 || rect.height === 0 || rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) {
            return false;
          }
          const style = window.getComputedStyle(el);
          return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
        }

        // Helper to generate xpath
        function getXPath(element) {
          if (element.id !== '') return 'id("' + element.id + '")';
          if (element === document.body) return element.tagName;
          let ix = 0;
          const siblings = element.parentNode.childNodes;
          for (let i = 0; i < siblings.length; i++) {
            const sibling = siblings[i];
            if (sibling === element) return getXPath(element.parentNode) + '/' + element.tagName + '[' + (ix + 1) + ']';
            if (sibling.nodeType === 1 && sibling.tagName === element.tagName) ix++;
          }
          return '';
        }

        // Find interactive elements
        const selectors = [
          'a[href]', 'button', 'input', 'textarea', 'select', 
          '[role="button"]', '[role="link"]', '[role="checkbox"]', '[role="menuitem"]',
          '[tabindex]:not([tabindex="-1"])',
          '[onclick]', '.btn', '.button'
        ];
        
        const elements = document.querySelectorAll(selectors.join(','));
        const marked = [];
        let counter = 1;

        elements.forEach((el) => {
          if (!isVisible(el)) return;

          const rect = el.getBoundingClientRect();
          const centerX = rect.left + rect.width / 2;
          const centerY = rect.top + rect.height / 2;

          // Create marker
          const tag = document.createElement('div');
          tag.textContent = counter.toString();
          tag.style.position = 'absolute';
          tag.style.left = (rect.left - 2) + 'px';
          tag.style.top = (rect.top - 20) + 'px'; // Float above element
          tag.style.backgroundColor = '#FF0000'; // High contrast red
          tag.style.color = '#FFFFFF';
          tag.style.border = '2px solid #FFFFFF';
          tag.style.borderRadius = '4px';
          tag.style.padding = '2px 6px';
          tag.style.fontSize = '12px';
          tag.style.fontWeight = 'bold';
          tag.style.fontFamily = 'monospace';
          tag.style.boxShadow = '0 2px 4px rgba(0,0,0,0.5)';
          tag.style.zIndex = (Z_INDEX + 1).toString();
          
          // Ensure marker is within viewport
          if (parseFloat(tag.style.top) < 0) tag.style.top = (rect.top + 2) + 'px';
          
          container.appendChild(tag);

          marked.push({
            id: counter,
            tagName: el.tagName.toLowerCase(),
            text: (el.textContent || el.value || el.placeholder || '').slice(0, 50).replace(/\\n/g, ' ').trim(),
            xpath: getXPath(el),
            rect: {
              x: rect.left,
              y: rect.top,
              width: rect.width,
              height: rect.height
            },
            center: {
              x: centerX,
              y: centerY
            }
          });

          counter++;
        });

        return marked;
      })()`);

      if (Array.isArray(markedElements)) {
        this.currentMarks.clear();
        markedElements.forEach(m => this.currentMarks.set(m.id, m));
        console.log(`[VisualPerception] Marked ${markedElements.length} elements with IDs:`, markedElements.map(m => m.id));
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
    } catch (error) {
      // Ignore errors during cleanup
    }
  }

  /**
   * Retrieves a marked element by its ID.
   */
  public getElementById(id: number): MarkedElement | undefined {
    console.log(`[VisualPerception] Searching for ID ${id}, currentMarks has ${this.currentMarks.size} elements`);
    console.log(`[VisualPerception] Available IDs:`, Array.from(this.currentMarks.keys()));
    const element = this.currentMarks.get(id);
    if (!element) {
      console.warn(`[VisualPerception] ID ${id} not found in currentMarks Map`);
    } else {
      console.log(`[VisualPerception] Found element with ID ${id}:`, element);
    }
    return element;
  }

  /**
   * Finds marked elements matching a predicate function.
   */
  public findMatchingElements(predicate: (element: MarkedElement) => boolean): MarkedElement[] {
    const matches: MarkedElement[] = [];
    for (const element of this.currentMarks.values()) {
      if (predicate(element)) {
        matches.push(element);
      }
    }
    return matches.sort((a, b) => a.id - b.id);
  }

  /**
   * Gets visual context prompt describing the marked elements.
   */
  public getContextPrompt(elements: MarkedElement[]): string {
    if (elements.length === 0) return '';

    // Simplifies the list for the LLM token context
    const visibleItems = elements.slice(0, 60); // Cap at 60 items to save tokens

    return `
INTERACTIVE ELEMENTS (Marked with Red Numbers):
The following interactive elements are visible and labeled on the screen. 
To interact with them, use the corresponding ID number.

${visibleItems.map(e => `[${e.id}] <${e.tagName}> "${e.text}"`).join('\n')}
${elements.length > 60 ? `...and ${elements.length - 60} more elements.` : ''}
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
                clickVisual.style.pointerEvents = 'none'; // Click through
                
                document.body.appendChild(clickVisual);

                // Trigger animation
                requestAnimationFrame(() => {
                    clickVisual.style.transform = 'translate(-50%, -50%) scale(1.5)';
                    clickVisual.style.opacity = '0';
                });

                // Cleanup
                setTimeout(() => {
                    clickVisual.remove();
                }, 400);
            })()`);
    } catch (error) {
      console.warn('[VisualPerception] Failed to visualize click:', error);
    }
  }
}
