import {
  TOOLBAR_FOLDER_ID,
  OTHER_FOLDER_ID,
  type BookmarkFolderNode,
  type BookmarkItemNode,
  type BookmarkTreeSnapshot,
} from './types';
import type { IntermediateBookmarkNode } from './bookmarks_importer';

/**
 * Exports a consistent BookmarkTreeSnapshot to standard Netscape Bookmark HTML format.
 */
export function exportBookmarksToHtml(snapshot: BookmarkTreeSnapshot): string {
  const nodes = snapshot.nodes;
  let html = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<!-- This is an automatically generated file.
     It will be read and overwritten.
     DO NOT EDIT! -->
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
`;

  function renderFolder(folderId: string, indent: string): string {
    const folder = nodes[folderId] as BookmarkFolderNode;
    if (!folder || !Array.isArray(folder.children)) return '';

    let out = '';
    for (const childId of folder.children) {
      const child = nodes[childId];
      if (!child) continue;

      if (child.type === 'folder') {
        const addDate = child.dateAdded ? Math.floor(child.dateAdded / 1000) : 0;
        out += `${indent}<DT><H3 ADD_DATE="${addDate}">${escapeHtml(child.title)}</H3>\n`;
        out += `${indent}<DL><p>\n`;
        out += renderFolder(child.id, indent + '    ');
        out += `${indent}</DL><p>\n`;
      } else {
        const bm = child as BookmarkItemNode;
        const addDate = bm.dateAdded ? Math.floor(bm.dateAdded / 1000) : 0;
        const iconAttr = bm.favicon ? ` ICON="${escapeHtml(bm.favicon)}"` : '';
        out += `${indent}<DT><A HREF="${escapeHtml(bm.url)}" ADD_DATE="${addDate}"${iconAttr}>${escapeHtml(bm.title)}</A>\n`;
      }
    }
    return out;
  }

  // Render toolbar folder first, then other folder
  if (nodes[TOOLBAR_FOLDER_ID]) {
    html += `    <DT><H3 PERSONAL_TOOLBAR_FOLDER="true">Bookmarks Bar</H3>\n    <DL><p>\n`;
    html += renderFolder(TOOLBAR_FOLDER_ID, '        ');
    html += `    </DL><p>\n`;
  }

  if (nodes[OTHER_FOLDER_ID]) {
    html += `    <DT><H3>Other Bookmarks</H3>\n    <DL><p>\n`;
    html += renderFolder(OTHER_FOLDER_ID, '        ');
    html += `    </DL><p>\n`;
  }

  html += '</DL><p>\n';
  return html;
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Parses Netscape HTML format into IntermediateBookmarkNode tree.
 */
export function parseBookmarksFromHtml(html: string): IntermediateBookmarkNode[] {
  const rootNodes: IntermediateBookmarkNode[] = [];
  const lines = html.split('\n');

  const stack: Array<{ children: IntermediateBookmarkNode[] }> = [{ children: rootNodes }];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Check for folder header: <DT><H3...>FolderName</H3>
    const folderMatch = line.match(/<H3[^>]*>(.*?)<\/H3>/i);
    if (folderMatch) {
      const title = unescapeHtml(folderMatch[1].trim());
      // Skip system folder containers from creating extra nested folders if desired, or treat as normal folder
      const newFolder: IntermediateBookmarkNode = {
        type: 'folder',
        title: title || 'Folder',
        children: [],
      };
      stack[stack.length - 1].children.push(newFolder);
      // Wait for next <DL> to push onto stack
      continue;
    }

    if (/<DL/i.test(line)) {
      const currentChildren = stack[stack.length - 1].children;
      const lastNode = currentChildren[currentChildren.length - 1];
      if (lastNode && lastNode.type === 'folder' && lastNode.children) {
        stack.push({ children: lastNode.children });
      }
      continue;
    }

    if (/<\/DL>/i.test(line)) {
      if (stack.length > 1) {
        stack.pop();
      }
      continue;
    }

    // Check for bookmark link: <DT><A HREF="url"...>Title</A>
    const linkMatch = line.match(/<A\s+HREF="([^"]+)"[^>]*>(.*?)<\/A>/i);
    if (linkMatch) {
      const url = unescapeHtml(linkMatch[1].trim());
      const title = unescapeHtml(linkMatch[2].trim()) || url;
      stack[stack.length - 1].children.push({
        type: 'bookmark',
        title,
        url,
      });
    }
  }

  return rootNodes;
}

function unescapeHtml(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}
