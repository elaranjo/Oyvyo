import { NEW_TAB_BRAND_IMAGE } from './brand_image';
import type { InternalPageDefinition } from '../security/internal_page_registry';

/**
 * Renders the HTML document for the internal New Tab page (oyvyo://newtab).
 */
export function renderNewTabHtml(): string {
  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Nova Aba</title>
  <style>
    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    }
    body {
      background: radial-gradient(circle at 50% 20%, #f0f9ff 0%, #e0f2fe 50%, #f8fafc 100%);
      color: #1e293b;
      min-height: 100vh;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 40px 20px;
      user-select: none;
    }
    .container {
      width: 100%;
      max-width: 860px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 32px;
    }
    .header {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
      margin-top: 20px;
    }
    .logo-title {
      font-size: 38px;
      font-weight: 700;
      letter-spacing: -1px;
      background: linear-gradient(135deg, #0284c7 0%, #0369a1 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
    }
    .logo-title img { display: block; width: min(360px, 75vw); height: auto; }
    .search-container {
      width: 100%;
      max-width: 600px;
      position: relative;
    }
    .search-box {
      width: 100%;
      display: flex;
      align-items: center;
      background: #ffffff;
      border: 1px solid rgba(0, 0, 0, 0.12);
      border-radius: 28px;
      padding: 12px 20px;
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.06);
      transition: box-shadow 0.2s, border-color 0.2s;
    }
    .search-box:focus-within {
      box-shadow: 0 6px 24px rgba(2, 132, 199, 0.18);
      border-color: #0284c7;
    }
    .search-input {
      flex: 1;
      border: none;
      outline: none;
      font-size: 16px;
      color: #0f172a;
      background: transparent;
      margin-left: 10px;
    }
    .search-submit {
      border: 0;
      border-radius: 18px;
      padding: 8px 14px;
      background: #0284c7;
      color: #ffffff;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
    }
    .search-submit:focus-visible {
      outline: 2px solid #075985;
      outline-offset: 2px;
    }
    .search-status {
      min-height: 20px;
      margin: 8px 16px 0;
      color: #b91c1c;
      font-size: 13px;
    }
    .section-container {
      width: 100%;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }
    .section-title {
      font-size: 14px;
      font-weight: 600;
      color: #64748b;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .shortcuts-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(110px, 1fr));
      gap: 16px;
      width: 100%;
    }
    .shortcut-card {
      background: rgba(255, 255, 255, 0.85);
      border: 1px solid rgba(255, 255, 255, 0.6);
      border-radius: 12px;
      padding: 14px 8px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 10px;
      cursor: pointer;
      box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
      transition: transform 0.15s, box-shadow 0.15s, background 0.15s;
      position: relative;
      text-decoration: none;
      color: inherit;
    }
    .shortcut-card:hover, .shortcut-card:focus {
      transform: translateY(-2px);
      box-shadow: 0 6px 16px rgba(0, 0, 0, 0.08);
      background: #ffffff;
      outline: none;
    }
    .shortcut-icon {
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: #f1f5f9;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 20px;
      font-weight: 600;
      color: #0284c7;
    }
    .shortcut-title {
      font-size: 12px;
      font-weight: 500;
      text-align: center;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      max-width: 90px;
    }
    .btn-remove-shortcut {
      position: absolute;
      top: 4px;
      right: 4px;
      width: 18px;
      height: 18px;
      border-radius: 50%;
      background: rgba(0, 0, 0, 0.08);
      border: none;
      cursor: pointer;
      display: none;
      align-items: center;
      justify-content: center;
      font-size: 10px;
      color: #475569;
    }
    .shortcut-card:hover .btn-remove-shortcut {
      display: flex;
    }
    .btn-add-shortcut {
      border: 1px dashed #94a3b8;
      background: rgba(255, 255, 255, 0.5);
    }
    .btn-add-shortcut .shortcut-icon {
      background: transparent;
      border: 1px dashed #94a3b8;
      font-size: 22px;
      color: #64748b;
    }
    .recent-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      width: 100%;
    }
    .recent-item {
      background: rgba(255, 255, 255, 0.85);
      border: 1px solid rgba(0, 0, 0, 0.06);
      border-radius: 8px;
      padding: 10px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      text-decoration: none;
      color: inherit;
      cursor: pointer;
      transition: background 0.15s;
    }
    .recent-item:hover, .recent-item:focus {
      background: #ffffff;
      outline: none;
    }
    .recent-info {
      display: flex;
      flex-direction: column;
      gap: 2px;
      overflow: hidden;
    }
    .recent-title {
      font-size: 13px;
      font-weight: 500;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .recent-url {
      font-size: 11px;
      color: #64748b;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .modal-overlay {
      position: fixed;
      inset: 0;
      background: rgba(0, 0, 0, 0.4);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 100;
    }
    .modal-overlay.open {
      display: flex;
    }
    .modal-card {
      background: #ffffff;
      border-radius: 12px;
      padding: 24px;
      width: 360px;
      box-shadow: 0 16px 32px rgba(0, 0, 0, 0.2);
    }
    .form-group {
      margin-bottom: 14px;
    }
    .form-group label {
      display: block;
      font-size: 12px;
      font-weight: 500;
      margin-bottom: 4px;
      color: #475569;
    }
    .form-group input {
      width: 100%;
      padding: 8px 12px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      font-size: 13px;
    }
    .modal-buttons {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      margin-top: 18px;
    }
    .btn {
      padding: 8px 14px;
      border-radius: 6px;
      border: none;
      font-size: 13px;
      font-weight: 500;
      cursor: pointer;
    }
    .btn-primary { background: #0284c7; color: #ffffff; }
    .btn-secondary { background: #e2e8f0; color: #334155; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1 class="logo-title"><img src="${NEW_TAB_BRAND_IMAGE}" alt="Oyvyo"></h1>
    </div>

    <div class="search-container" id="search-section">
      <form id="search-form" class="search-box" role="search" aria-label="Pesquisar na Web">
        <span style="color: #64748b; font-size: 18px;">🔍</span>
        <input
          id="search-input"
          class="search-input"
          type="text"
          placeholder="Pesquisar na Web..."
          autocomplete="off"
          autofocus
        />
        <button id="search-submit" class="search-submit" type="submit" aria-label="Pesquisar">Pesquisar</button>
      </form>
      <p id="search-status" class="search-status" role="status" aria-live="polite"></p>
    </div>

    <div class="section-container" id="shortcuts-section">
      <div class="section-title">
        <span>Atalhos</span>
      </div>
      <div class="shortcuts-grid" id="shortcuts-grid">
        <!-- Rendered dynamically -->
      </div>
    </div>

    <div class="section-container" id="recent-section" style="display: none;">
      <div class="section-title">
        <span>Visitados Recentemente</span>
      </div>
      <div class="recent-list" id="recent-list">
        <!-- Rendered dynamically -->
      </div>
    </div>
  </div>

  <!-- Add Shortcut Modal -->
  <div class="modal-overlay" id="add-shortcut-modal">
    <div class="modal-card">
      <h3 style="margin-bottom: 14px; font-size: 16px;">Adicionar Atalho</h3>
      <form id="add-shortcut-form">
        <div class="form-group">
          <label for="shortcut-name">Nome</label>
          <input type="text" id="shortcut-name" required placeholder="Ex: GitHub" />
        </div>
        <div class="form-group">
          <label for="shortcut-url">URL</label>
          <input type="url" id="shortcut-url" required placeholder="https://..." />
        </div>
        <div class="modal-buttons">
          <button type="button" class="btn btn-secondary" id="btn-cancel-modal">Cancelar</button>
          <button type="submit" class="btn btn-primary">Adicionar</button>
        </div>
      </form>
    </div>
  </div>

  <script>
    (function() {
      let pageData = { shortcuts: [], preferences: { showShortcuts: true, showRecent: true, showSearch: true }, recentVisits: [] };

      async function loadData() {
        if (window.oyvyoNewTabAPI?.getData) {
          try {
            pageData = await window.oyvyoNewTabAPI.getData();
            render();
          } catch (e) {
            console.error('Failed to load newtab data:', e);
          }
        }
      }

      function render() {
        // Search
        const searchSection = document.getElementById('search-section');
        searchSection.style.display = pageData.preferences.showSearch ? 'block' : 'none';

        // Shortcuts
        const shortcutsSection = document.getElementById('shortcuts-section');
        shortcutsSection.style.display = pageData.preferences.showShortcuts ? 'flex' : 'none';

        const grid = document.getElementById('shortcuts-grid');
        grid.innerHTML = '';

        pageData.shortcuts.forEach(function(s) {
          const card = document.createElement('a');
          card.className = 'shortcut-card';
          card.href = s.url;
          card.tabIndex = 0;
          card.title = s.title + '\\n' + s.url;

          card.addEventListener('click', function(e) {
            e.preventDefault();
            if (window.oyvyoNewTabAPI?.navigate) {
              window.oyvyoNewTabAPI.navigate(s.url);
            } else {
              window.location.href = s.url;
            }
          });

          const icon = document.createElement('div');
          icon.className = 'shortcut-icon';
          icon.textContent = s.title.charAt(0).toUpperCase();

          const title = document.createElement('div');
          title.className = 'shortcut-title';
          title.textContent = s.title;

          const btnRemove = document.createElement('button');
          btnRemove.className = 'btn-remove-shortcut';
          btnRemove.textContent = '✕';
          btnRemove.title = 'Remover atalho';
          btnRemove.addEventListener('click', async function(e) {
            e.preventDefault();
            e.stopPropagation();
            if (window.oyvyoNewTabAPI?.removeShortcut) {
              await window.oyvyoNewTabAPI.removeShortcut(s.id);
              await loadData();
            }
          });

          card.appendChild(icon);
          card.appendChild(title);
          card.appendChild(btnRemove);
          grid.appendChild(card);
        });

        // Add Shortcut Card
        const addCard = document.createElement('div');
        addCard.className = 'shortcut-card btn-add-shortcut';
        addCard.tabIndex = 0;
        addCard.title = 'Adicionar Atalho';
        addCard.innerHTML = '<div class="shortcut-icon">+</div><div class="shortcut-title">Adicionar</div>';
        addCard.addEventListener('click', function() {
          document.getElementById('add-shortcut-modal').classList.add('open');
          document.getElementById('shortcut-name').focus();
        });
        grid.appendChild(addCard);

        // Recent Visits
        const recentSection = document.getElementById('recent-section');
        const recentList = document.getElementById('recent-list');
        if (pageData.preferences.showRecent && pageData.recentVisits && pageData.recentVisits.length > 0) {
          recentSection.style.display = 'flex';
          recentList.innerHTML = '';
          pageData.recentVisits.forEach(function(r) {
            const item = document.createElement('a');
            item.className = 'recent-item';
            item.href = r.url;
            item.tabIndex = 0;
            item.addEventListener('click', function(e) {
              e.preventDefault();
              if (window.oyvyoNewTabAPI?.navigate) {
                window.oyvyoNewTabAPI.navigate(r.url);
              } else {
                window.location.href = r.url;
              }
            });
            item.innerHTML = '<div class="recent-info"><span class="recent-title">' + escapeHtml(r.title) + '</span><span class="recent-url">' + escapeHtml(r.url) + '</span></div>';
            recentList.appendChild(item);
          });
        } else {
          recentSection.style.display = 'none';
        }
      }

      function escapeHtml(str) {
        return (str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      }

      // Search submission goes through the trusted main-process IPC bridge.
      // Handle the button's click explicitly because native agent input may
      // dispatch a click without producing the form's implicit submit event.
      async function startSearch() {
        const input = document.getElementById('search-input');
        const status = document.getElementById('search-status');
        const button = document.getElementById('search-submit');
        const query = input.value.trim();
        if (!query || button.disabled) return;
        if (!window.oyvyoNewTabAPI?.search) {
          status.textContent = 'Não foi possível iniciar a pesquisa. Tente novamente.';
          return;
        }
        status.textContent = '';
        button.disabled = true;
        try {
          const result = await window.oyvyoNewTabAPI.search(query);
          if (!result?.success) status.textContent = 'Não foi possível iniciar a pesquisa. Tente novamente.';
        } catch {
          status.textContent = 'Não foi possível iniciar a pesquisa. Tente novamente.';
        } finally {
          button.disabled = false;
        }
      }

      document.getElementById('search-form').addEventListener('submit', function(e) {
        e.preventDefault();
        void startSearch();
      });
      document.getElementById('search-submit').addEventListener('click', function(e) {
        e.preventDefault();
        void startSearch();
      });

      // Transfer focus on Ctrl/Cmd+L
      window.addEventListener('keydown', function(e) {
        if ((e.ctrlKey || e.metaKey) && (e.key === 'l' || e.key === 'L')) {
          e.preventDefault();
          window.oyvyoNewTabAPI?.focusOmnibox();
        }
      });

      // Modal handling
      document.getElementById('btn-cancel-modal').addEventListener('click', function() {
        document.getElementById('add-shortcut-modal').classList.remove('open');
      });

      document.getElementById('add-shortcut-form').addEventListener('submit', async function(e) {
        e.preventDefault();
        const nameInput = document.getElementById('shortcut-name');
        const urlInput = document.getElementById('shortcut-url');
        if (window.oyvyoNewTabAPI?.addShortcut) {
          await window.oyvyoNewTabAPI.addShortcut({ title: nameInput.value.trim(), url: urlInput.value.trim() });
          document.getElementById('add-shortcut-modal').classList.remove('open');
          nameInput.value = '';
          urlInput.value = '';
          await loadData();
        }
      });

      window.addEventListener('DOMContentLoaded', loadData);
      loadData();
    })();
  </script>
</body>
</html>`;
}

export const NEWTAB_PAGE_DEFINITION: InternalPageDefinition = {
  id: 'newtab',
  route: 'newtab',
  csp: "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src 'self' data:; font-src 'self';",
  allowExternalNavigation: true,
  renderHtml: () => renderNewTabHtml(),
};
