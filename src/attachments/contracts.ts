export type AttachmentKind = 'text' | 'pdf' | 'png' | 'jpeg';

export interface AttachmentInfo {
  incorporated?: boolean;
  id: string;
  name: string;
  size: number;
  kind: AttachmentKind;
  mode: 'text' | 'visual';
  pdf?: { pageCount: number; readablePages: number; hasText: boolean };
}

export interface AttachmentSelection {
  files: AttachmentInfo[];
  errors: { name: string; reason: string }[];
}

export interface AttachmentDestination {
  provider: 'openai' | 'anthropic' | 'gemini' | 'ollama';
  endpoint?: string;
  model: string;
  profile_id: string;
  revision: string;
}

export type AttachmentMode = 'text' | 'visual' | 'native_pdf';

export interface AttachmentCapability {
  mode: AttachmentMode;
  fingerprint: string;
  profile_id: string;
  revision: string;
  state: 'unknown' | 'incompatible' | 'verified';
  reason: 'probe_inconclusive' | 'adapter_has_no_pdf_transport' | 'synthetic_probe_matched';
  expires_at_ms: number;
  proof_id: string | null;
}

export type AttachmentPart = {
  source_id: string;
  page?: number;
  previous_questions?: string[];
  requested_fields?: string[];
} & ({ text: string; png?: never } | { png: string; text?: never });

/** Private main-to-worker contract. The shell never supplies grants. */
export interface AttachmentEgressGrant {
  source_id: string;
  mode: 'text' | 'visual';
  destination: AttachmentDestination;
  purpose_sha256: string;
  window_id: string;
  conversation_id: string;
  expires_at_ms: number;
}

export interface AttachmentProgress {
  id: string;
  stage: 'preparing' | 'reading' | 'read' | 'partial' | 'failed';
  mode?: 'text' | 'visual';
  reader?: string;
  detail?: string;
}
export interface AttachmentReview extends AttachmentInfo {
  progress?: AttachmentProgress;
  state: 'unverified' | 'verified' | 'unknown' | 'incompatible';
  reason?: string;
  validUntil?: number;
}
export interface AttachmentReviewResult {
  retention?: 'session' | 'profile';
  configurationKey?: string;
  revision?: string;
  files: AttachmentReview[];
  model: string;
  destination: string;
}
