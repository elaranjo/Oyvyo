/**
 * Type definitions and contracts for Everyday Browser Page Tools (find, zoom, print, context menu, save, copy, share).
 */

export type PageToolCommandId =
  | 'find-in-page'
  | 'find-next'
  | 'find-previous'
  | 'stop-find'
  | 'zoom-in'
  | 'zoom-out'
  | 'zoom-reset'
  | 'set-zoom'
  | 'get-zoom'
  | 'print'
  | 'print-to-pdf'
  | 'save-page'
  | 'copy-url'
  | 'share-page';

export type CommandStatus = 'success' | 'cancelled' | 'error';

export interface CommandResult<T = void> {
  status: CommandStatus;
  data?: T;
  error?: string;
  tabId?: string;
  operationId?: string;
}

export interface FindInPageOptions {
  text: string;
  forward?: boolean;
  matchCase?: boolean;
  findNext?: boolean;
}

export interface FindResult {
  tabId: string;
  requestId: number;
  activeMatchOrdinal: number;
  matches: number;
  finalUpdate?: boolean;
}

export const ZOOM_LEVELS: readonly number[] = [
  0.25, 0.33, 0.5, 0.67, 0.75, 0.8, 0.9, 1.0, 1.1, 1.25, 1.5, 1.75, 2.0, 2.5, 3.0, 4.0, 5.0,
];

export const DEFAULT_ZOOM_LEVEL = 1.0;
export const MIN_ZOOM = 0.25;
export const MAX_ZOOM = 5.0;

export interface ZoomState {
  tabId: string;
  origin: string;
  zoomFactor: number;
  zoomPercent: number;
  isDefault: boolean;
  profileDefault: number;
  hasOverride: boolean;
}

export interface PrintOptions {
  silent?: boolean;
  printBackground?: boolean;
  deviceName?: string;
}

export interface PrintToPdfOptions {
  landscape?: boolean;
  displayHeaderFooter?: boolean;
  printBackground?: boolean;
}

export type SavePageFormat = 'HTMLComplete' | 'HTMLOnly' | 'MHTML';

export interface SavePageOptions {
  format?: SavePageFormat;
}

export interface SharePayload {
  title?: string;
  text?: string;
  url?: string;
}

export interface ShareCapability {
  available: boolean;
  reason?: string;
}

export interface ContextMenuTargetParams {
  x: number;
  y: number;
  linkURL?: string;
  linkText?: string;
  srcURL?: string;
  mediaType?: 'none' | 'image' | 'audio' | 'video' | 'canvas' | 'file' | 'plugin';
  hasImageContents?: boolean;
  isEditable?: boolean;
  selectionText?: string;
  titleText?: string;
  misspelledWord?: string;
  dictionarySuggestions?: string[];
  frameURL?: string;
  pageURL?: string;
  editFlags?: {
    canUndo: boolean;
    canRedo: boolean;
    canCut: boolean;
    canCopy: boolean;
    canPaste: boolean;
    canDelete: boolean;
    canSelectAll: boolean;
  };
}

/**
 * Normalizes and extracts canonical web origin from a URL.
 * Internal URLs (aether://, about:, data:, chrome:) or invalid URLs return null.
 */
export function extractCanonicalOrigin(rawUrl: string | undefined | null): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin.toLowerCase();
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Calculates next step zoom in standard increments.
 */
export function getNextZoomLevel(currentZoom: number, direction: 'in' | 'out'): number {
  const rounded = Math.round(currentZoom * 100) / 100;
  if (direction === 'in') {
    for (const level of ZOOM_LEVELS) {
      if (level > rounded + 0.01) {
        return level;
      }
    }
    return MAX_ZOOM;
  } else {
    for (let i = ZOOM_LEVELS.length - 1; i >= 0; i--) {
      if (ZOOM_LEVELS[i] < rounded - 0.01) {
        return ZOOM_LEVELS[i];
      }
    }
    return MIN_ZOOM;
  }
}

/**
 * Validates and bounds a zoom level between [MIN_ZOOM, MAX_ZOOM].
 */
export function clampZoomLevel(zoom: number): number {
  if (typeof zoom !== 'number' || Number.isNaN(zoom)) return 1.0;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom * 100) / 100));
}
