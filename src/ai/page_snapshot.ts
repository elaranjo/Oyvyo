export type PageRegionRole = 'header' | 'nav' | 'main' | 'aside' | 'section' | 'footer' | 'form' | 'unknown';
export type ContentBlockType = 'heading' | 'paragraph' | 'list' | 'table' | 'article' | 'form' | 'image' | 'widget' | 'unknown';

export interface PageRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface EvidenceSignal {
  source: 'html' | 'aria' | 'attribute' | 'layout' | 'style' | 'behavior' | 'text' | 'visual';
  value: string;
  weight: number;
}

export interface PageRegion {
  /** This field was clipped before host sanitization; never a completeness claim. */
  textPartial?: boolean;
  id: string;
  role: PageRegionRole;
  label?: string;
  text: string;
  rect?: PageRect;
  parentId?: string;
  confidence: number;
  signals: EvidenceSignal[];
}

export interface ContentBlock {
  /** This field was clipped before host sanitization; never a completeness claim. */
  textPartial?: boolean;
  id: string;
  type: ContentBlockType;
  text: string;
  headingLevel?: number;
  rect?: PageRect;
  regionId?: string;
}

export interface ElementState {
  focused: boolean;
  expanded?: boolean;
  selected?: boolean;
  checked?: boolean;
  checkedMixed?: boolean;
  disabled: boolean;
  visible: boolean;
  value?: string;
}

export interface ElementFingerprint {
  tag: string;
  role?: string;
  text: string;
  label?: string;
  rect: PageRect;
}

export interface EphemeralElementRef {
  observationId: string;
  visualId: number;
  fingerprint: ElementFingerprint;
}

export interface InteractiveElementSnapshot {
  /** This field was clipped before host sanitization; never a completeness claim. */
  textPartial?: boolean;
  ref: EphemeralElementRef;
  tag: string;
  inputType?: string;
  role?: string;
  label?: string;
  semanticHint?: string;
  name?: string;
  placeholder?: string;
  text: string;
  editable: boolean;
  disabled: boolean;
  state: ElementState;
  rect: PageRect;
  regionId?: string;
  signals: EvidenceSignal[];
  confidence: number;
}

export interface PageUnderstandingSnapshot {
  observationId: string;
  generation: number;
  capturedAt: number;
  url: string;
  title: string;
  fullText: string;
  textChunks: string[];
  contentPartial: boolean;
  partialReason?: string;
  regions: PageRegion[];
  contentBlocks: ContentBlock[];
  interactiveElements: InteractiveElementSnapshot[];
  focusedElementId?: number;
  viewport: { width: number; height: number; scrollX: number; scrollY: number; scrollHeight: number };
  accessibilityTree?: unknown[];
  validationErrors?: string[];
}

export interface PageUnderstandingLimits {
  /** Raw units for one explicitly requested field; sanitized context stays separately bounded. */
  maxReadChars?: number;
  maxTextChars?: number;
  maxChunkChars?: number;
  maxBlocks?: number;
  maxRegions?: number;
  maxElements?: number;
  maxDepth?: number;
}
