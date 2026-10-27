import { Menu, MenuItem, clipboard } from 'electron';
import type { BrowserWindow, WebContents, ContextMenuParams } from 'electron';
import { navigateTabFromWebContents, openTabFromWebContents } from '../main/tabs';
import { pageToolsDispatcher } from './page_tools_dispatcher';

export function isSafeWebUrl(rawUrl: string | undefined | null): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function buildNativeContextMenu(
  window: BrowserWindow,
  webContents: WebContents,
  params: ContextMenuParams
): Menu {
  const menu = new Menu();
  const isAgentControlled = pageToolsDispatcher.isAgentControlActive();

  // 1. Link actions
  if (params.linkURL && isSafeWebUrl(params.linkURL)) {
    const linkUrl = params.linkURL;
    menu.append(
      new MenuItem({
        label: 'Abrir link',
        enabled: !isAgentControlled,
        click: () => {
          void navigateTabFromWebContents(linkUrl, webContents);
        },
      })
    );
    menu.append(
      new MenuItem({
        label: 'Abrir link em nova aba',
        enabled: !isAgentControlled,
        click: () => {
          openTabFromWebContents(linkUrl, webContents, 'foreground');
        },
      })
    );
    menu.append(
      new MenuItem({
        label: 'Abrir link em aba de fundo',
        enabled: !isAgentControlled,
        click: () => {
          openTabFromWebContents(linkUrl, webContents, 'background');
        },
      })
    );
    menu.append(
      new MenuItem({
        label: 'Copiar endereço do link',
        click: () => {
          clipboard.writeText(linkUrl);
        },
      })
    );
    menu.append(new MenuItem({ type: 'separator' }));
  }

  // 2. Image / Media actions
  if (params.hasImageContents || params.mediaType === 'image') {
    const srcUrl = params.srcURL;
    if (srcUrl && isSafeWebUrl(srcUrl)) {
      menu.append(
        new MenuItem({
          label: 'Abrir imagem em nova aba',
          enabled: !isAgentControlled,
          click: () => {
            openTabFromWebContents(srcUrl, webContents, 'foreground');
          },
        })
      );
      menu.append(
        new MenuItem({
          label: 'Abrir imagem em aba de fundo',
          enabled: !isAgentControlled,
          click: () => {
            openTabFromWebContents(srcUrl, webContents, 'background');
          },
        })
      );
      menu.append(
        new MenuItem({
          label: 'Copiar imagem',
          click: () => {
            if (webContents && !webContents.isDestroyed()) {
              webContents.copyImageAt(params.x, params.y);
            }
          },
        })
      );
      menu.append(
        new MenuItem({
          label: 'Copiar endereço da imagem',
          click: () => {
            clipboard.writeText(srcUrl);
          },
        })
      );
      menu.append(
        new MenuItem({
          label: 'Salvar imagem como...',
          enabled: !isAgentControlled,
          click: () => {
            if (webContents && !webContents.isDestroyed()) {
              webContents.downloadURL(srcUrl);
            }
          },
        })
      );
      menu.append(new MenuItem({ type: 'separator' }));
    }
  }

  // 3. Selection actions
  if (params.selectionText && params.selectionText.trim().length > 0) {
    const selectedText = params.selectionText.trim();
    const truncated = selectedText.length > 30 ? `${selectedText.substring(0, 30)}...` : selectedText;

    menu.append(
      new MenuItem({
        label: 'Copiar',
        role: 'copy',
      })
    );
    menu.append(
      new MenuItem({
        label: `Pesquisar no Google por "${truncated}"`,
        enabled: !isAgentControlled,
        click: () => {
          const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(selectedText)}`;
          openTabFromWebContents(searchUrl, webContents, 'foreground');
        },
      })
    );
    menu.append(
      new MenuItem({
        label: `Pesquisar em aba de fundo por "${truncated}"`,
        enabled: !isAgentControlled,
        click: () => {
          const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(selectedText)}`;
          openTabFromWebContents(searchUrl, webContents, 'background');
        },
      })
    );
    menu.append(
      new MenuItem({
        label: 'Imprimir...',
        enabled: !isAgentControlled,
        click: () => {
          pageToolsDispatcher.executeCommand('print', webContents);
        },
      })
    );
    menu.append(new MenuItem({ type: 'separator' }));
  }

  // 4. Editable field actions
  if (params.isEditable) {
    menu.append(
      new MenuItem({
        label: 'Desfazer',
        role: 'undo',
        enabled: !isAgentControlled && (params.editFlags?.canUndo ?? true),
      })
    );
    menu.append(
      new MenuItem({
        label: 'Refazer',
        role: 'redo',
        enabled: !isAgentControlled && (params.editFlags?.canRedo ?? true),
      })
    );
    menu.append(new MenuItem({ type: 'separator' }));
    menu.append(
      new MenuItem({
        label: 'Recortar',
        role: 'cut',
        enabled: !isAgentControlled && (params.editFlags?.canCut ?? true),
      })
    );
    menu.append(
      new MenuItem({
        label: 'Copiar',
        role: 'copy',
        enabled: params.editFlags?.canCopy ?? true,
      })
    );
    menu.append(
      new MenuItem({
        label: 'Colar',
        role: 'paste',
        enabled: !isAgentControlled && (params.editFlags?.canPaste ?? true),
      })
    );
    menu.append(
      new MenuItem({
        label: 'Excluir',
        role: 'delete',
        enabled: !isAgentControlled && (params.editFlags?.canDelete ?? true),
      })
    );
    menu.append(new MenuItem({ type: 'separator' }));
    menu.append(
      new MenuItem({
        label: 'Selecionar tudo',
        role: 'selectAll',
        enabled: params.editFlags?.canSelectAll ?? true,
      })
    );
    menu.append(new MenuItem({ type: 'separator' }));
  }

  // 5. General page navigation items (if not clicking link/selection/editable)
  if (!params.linkURL && !params.selectionText && !params.isEditable) {
    menu.append(
      new MenuItem({
        label: 'Voltar',
        enabled: !isAgentControlled && (webContents.canGoBack ? webContents.canGoBack() : false),
        click: () => {
          if (webContents && !webContents.isDestroyed() && webContents.goBack) {
            webContents.goBack();
          }
        },
      })
    );
    menu.append(
      new MenuItem({
        label: 'Avançar',
        enabled: !isAgentControlled && (webContents.canGoForward ? webContents.canGoForward() : false),
        click: () => {
          if (webContents && !webContents.isDestroyed() && webContents.goForward) {
            webContents.goForward();
          }
        },
      })
    );
    menu.append(
      new MenuItem({
        label: 'Recarregar',
        enabled: !isAgentControlled,
        click: () => {
          if (webContents && !webContents.isDestroyed() && webContents.reload) {
            webContents.reload();
          }
        },
      })
    );
    menu.append(new MenuItem({ type: 'separator' }));
    menu.append(
      new MenuItem({
        label: 'Salvar página como...',
        enabled: !isAgentControlled,
        click: () => {
          pageToolsDispatcher.executeCommand('save-page', webContents);
        },
      })
    );
    menu.append(
      new MenuItem({
        label: 'Imprimir...',
        enabled: !isAgentControlled,
        click: () => {
          pageToolsDispatcher.executeCommand('print', webContents);
        },
      })
    );
    menu.append(new MenuItem({ type: 'separator' }));
  }

  // 6. Developer inspection
  menu.append(
    new MenuItem({
      label: 'Inspecionar elemento',
      click: () => {
        if (webContents && !webContents.isDestroyed()) {
          webContents.inspectElement(params.x, params.y);
          if (!webContents.isDevToolsOpened()) {
            webContents.openDevTools();
          }
        }
      },
    })
  );

  return menu;
}
