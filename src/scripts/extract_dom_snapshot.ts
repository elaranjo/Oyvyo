/**
 * Script de Extração Nativa de Snapshots do DOM com Coordenadas de Bounding Box
 * 
 * Este script é injetado via CDP Runtime.evaluate para extrair todos os nós interativos
 * da página com coordenadas matemáticas calculadas diretamente pelo motor do Chromium.
 */

export const EXTRACT_DOM_SNAPSHOT_JS = `
(() => {
  const startTime = performance.now();
  const actionableTags = new Set(['BUTTON', 'A', 'INPUT', 'TEXTAREA', 'SELECT', 'DETAILS', 'SUMMARY']);
  const actionableRoles = new Set(['button', 'link', 'textbox', 'searchbox', 'checkbox', 'combobox', 'menuitem', 'option', 'radio', 'tab', 'switch']);

  const elements = Array.from(document.querySelectorAll('*'));
  const nodes = [];

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    const rect = el.getBoundingClientRect();

    // Filtra elementos não visíveis ou sem dimensão no viewport
    if (rect.width <= 0 || rect.height <= 0) continue;
    if (rect.bottom < 0 || rect.top > window.innerHeight || rect.right < 0 || rect.left > window.innerWidth) continue;

    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') continue;

    const tag = el.tagName;
    const role = el.getAttribute('role') || tag.toLowerCase();
    const isActionable = actionableTags.has(tag) || 
                         actionableRoles.has(role) || 
                         el.getAttribute('onclick') !== null || 
                         el.getAttribute('tabindex') !== null || 
                         style.cursor === 'pointer';

    if (!isActionable) continue;

    const name = el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('alt') || el.getAttribute('title') || '';
    const description = el.getAttribute('aria-description') || '';
    const value = (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) ? el.value : '';

    nodes.push({
      target_id: 0,
      node_id: el.getAttribute('data-oyvyo-id') || 'node_' + i,
      role: role,
      name: name.trim().slice(0, 150) || undefined,
      description: description.trim().slice(0, 150) || undefined,
      value: value.trim().slice(0, 100) || undefined,
      is_actionable: true,
      bounding_box: {
        x: Math.round(rect.left),
        y: Math.round(rect.top),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        center_x: Math.round(rect.left + rect.width / 2),
        center_y: Math.round(rect.top + rect.height / 2),
      }
    });
  }

  const executionTimeMs = performance.now() - startTime;
  return {
    nodes: nodes,
    executionTimeMs: executionTimeMs,
    url: window.location.href,
    title: document.title
  };
})();
`;
