export type DownloadState =
  | 'queued'
  | 'progressing'
  | 'paused'
  | 'completed'
  | 'cancelled'
  | 'interrupted'
  | 'blocked'
  | 'failed';

export type DownloadDangerType =
  | 'safe'
  | 'dangerous_file'
  | 'dangerous_url'
  | 'dangerous_content'
  | 'uncommon_content'
  | 'potentially_unwanted'
  | 'unknown';

export interface DownloadItemRecord {
  id: string;
  profileId: string;
  /** Trusted storage/session partition that owns this transfer. */
  partition?: string;
  isPrivate: boolean;
  url: string;
  origin: string;
  filename: string;
  savePath: string;
  mimeType?: string;
  totalBytes: number;
  receivedBytes: number;
  state: DownloadState;
  dangerType: DownloadDangerType;
  dangerAccepted?: boolean;
  startTime: number;
  endTime?: number;
  lastProgressTime?: number;
  estimatedSpeedBytesPerSec?: number;
  paused: boolean;
  canResume: boolean;
  errorMessage?: string;
  fileAvailable?: boolean;
  retryOfId?: string;
}

export type DownloadCommand =
  | 'pause'
  | 'resume'
  | 'cancel'
  | 'retry'
  | 'open'
  | 'show'
  | 'remove-history'
  | 'clear-history'
  | 'accept-danger';

export const TERMINAL_DOWNLOAD_STATES: ReadonlySet<DownloadState> = new Set([
  'completed',
  'cancelled',
  'interrupted',
  'blocked',
  'failed',
]);

export function isTerminalDownloadState(state: DownloadState): boolean {
  return TERMINAL_DOWNLOAD_STATES.has(state);
}

export const ALLOWED_TRANSITIONS: Record<DownloadState, ReadonlySet<DownloadState>> = {
  queued: new Set(['progressing', 'paused', 'cancelled', 'blocked', 'failed', 'interrupted']),
  progressing: new Set(['paused', 'completed', 'cancelled', 'interrupted', 'blocked', 'failed']),
  paused: new Set(['progressing', 'cancelled', 'interrupted', 'failed']),
  interrupted: new Set(['progressing', 'failed', 'cancelled']),
  completed: new Set([]),
  cancelled: new Set([]),
  blocked: new Set(['progressing', 'cancelled']), // can transition to progressing if danger is accepted
  failed: new Set([]),
};

export function isValidDownloadTransition(from: DownloadState, to: DownloadState): boolean {
  if (from === to) return true;
  return ALLOWED_TRANSITIONS[from]?.has(to) ?? false;
}

export function isCommandAllowedForState(state: DownloadState, command: DownloadCommand, canResume: boolean = true): boolean {
  switch (command) {
    case 'pause':
      return state === 'progressing' || state === 'queued';
    case 'resume':
      return (state === 'paused' || (state === 'interrupted' && canResume));
    case 'cancel':
      return state === 'queued' || state === 'progressing' || state === 'paused' || state === 'blocked';
    case 'retry':
      return isTerminalDownloadState(state);
    case 'open':
    case 'show':
      return state === 'completed';
    case 'remove-history':
      return isTerminalDownloadState(state);
    case 'clear-history':
      return true;
    case 'accept-danger':
      return state === 'blocked';
    default:
      return false;
  }
}

export interface DownloadProgressEvent {
  item: DownloadItemRecord;
}

export interface DownloadQueryOptions {
  search?: string;
  state?: DownloadState;
  limit?: number;
  offset?: number;
}

export interface DownloadQueryResult {
  items: DownloadItemRecord[];
  totalCount: number;
  hasMore: boolean;
}
