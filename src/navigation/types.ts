export type DocumentStatus = 'idle' | 'loading' | 'committed' | 'error';

export type ErrorCategory =
  | 'dns'
  | 'network'
  | 'timeout'
  | 'offline'
  | 'tls'
  | 'http'
  | 'blocked'
  | 'aborted'
  | 'unknown';

export type OriginKind = 'secure-web' | 'insecure-web' | 'internal' | 'file' | 'error' | 'blocked';

export type SecurityState = 'secure' | 'insecure' | 'warning' | 'dangerous' | 'internal';

export interface CertErrorDetails {
  errorCode: number;
  errorDescription: string;
  url: string;
  host: string;
}

export interface NavigationSnapshot {
  readonly id: string;
  readonly tabId: string;
  readonly revision: number;
  readonly committedUrl: string;
  readonly displayUrl: string;
  readonly pendingUrl?: string;
  readonly title: string;
  readonly favicon?: string;
  readonly canGoBack: boolean;
  readonly canGoForward: boolean;
  readonly isLoading: boolean;
  readonly documentStatus: DocumentStatus;
  readonly errorCategory?: ErrorCategory;
  readonly attemptedUrl?: string;
  readonly originKind: OriginKind;
  readonly securityState: SecurityState;
  readonly certErrorDetails?: CertErrorDetails;
}

export type InputResolutionType = 'empty' | 'url' | 'search' | 'blocked';

export interface InputResolution {
  readonly type: InputResolutionType;
  readonly rawInput: string;
  readonly resolvedUrl?: string;
  readonly searchQuery?: string;
  readonly providerName?: string;
  readonly errorReason?: string;
}

export type SuggestionSource = 'open-tab' | 'bookmark' | 'history' | 'search';

export interface OmniboxSuggestion {
  readonly id: string;
  readonly source: SuggestionSource;
  readonly title: string;
  readonly url: string;
  readonly displayUrl: string;
  readonly score: number;
  readonly tabId?: string; // For open-tab source
  readonly favicon?: string;
  readonly matchedIndices?: [number, number][];
}

export interface SuggestionQueryRequest {
  readonly query: string;
  readonly sequenceId: number;
  readonly limit?: number;
}

export interface SuggestionQueryResponse {
  readonly query: string;
  readonly sequenceId: number;
  readonly suggestions: OmniboxSuggestion[];
}

export type NavigationCommand =
  | 'navigate'
  | 'back'
  | 'forward'
  | 'reload'
  | 'stop'
  | 'home'
  | 'focus-location';

export interface NavigationCommandPayload {
  readonly command: NavigationCommand;
  readonly tabId?: string;
  readonly url?: string;
}

export interface NavigationCommandResult {
  readonly success: boolean;
  readonly command: NavigationCommand;
  readonly tabId?: string;
  readonly error?: string;
}
