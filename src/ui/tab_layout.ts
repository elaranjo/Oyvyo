export interface TabLayoutItem {
  isPinned?: boolean;
}

export interface TabSections<T extends TabLayoutItem> {
  pinned: T[];
  regular: T[];
}

/** Keeps the pinned region and the regular region deterministic and disjoint. */
export function splitPinnedTabs<T extends TabLayoutItem>(tabs: T[]): TabSections<T> {
  return {
    pinned: tabs.filter((tab) => tab.isPinned === true),
    regular: tabs.filter((tab) => tab.isPinned !== true),
  };
}

export interface ContextMenuPosition {
  left: number;
  top: number;
}

export interface ContextMenuViewport {
  width: number;
  height: number;
}

export interface ContextMenuSize {
  width?: number;
  height?: number;
  margin?: number;
}

/** Places a fixed menu inside the viewport so it cannot be clipped or lost. */
export function clampContextMenuPosition(
  x: number,
  y: number,
  viewport: ContextMenuViewport,
  size: ContextMenuSize = {},
): ContextMenuPosition {
  const width = Math.max(1, size.width ?? 224);
  const height = Math.max(1, size.height ?? 420);
  const margin = Math.max(0, size.margin ?? 8);
  const maxLeft = Math.max(margin, viewport.width - width - margin);
  const maxTop = Math.max(margin, viewport.height - height - margin);
  return {
    left: Math.min(Math.max(margin, Math.round(x)), maxLeft),
    top: Math.min(Math.max(margin, Math.round(y)), maxTop),
  };
}
