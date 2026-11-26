import type { TerminalWindowCloseEvidence } from './terminal_window_close';
import type { TerminalWindowCloseReceipt } from '../core/rust_sidecar_client';
import type { NativeDocumentWitness } from './native_tool_readback';
import type { RustSidecarClient, SidecarAction } from '../core/rust_sidecar_client';
import type { BrowserToolId, BrowserToolPlanningContext, BrowserToolScope, BrowserTabTransitionReceipt } from './browser_task_contracts';
import type { NativeToolObservation } from './native_tool_observation';

export interface BrowserSelfCloseHandover {
  receipt: BrowserTabTransitionReceipt;
  document: NativeDocumentWitness;
  isCurrent: () => boolean | Promise<boolean>;
}

export interface BrowserTaskToolExecutionRequest {
  context: BrowserToolPlanningContext;
  action: SidecarAction;
  authority: Pick<RustSidecarClient, 'beginNativeToolAction'>;
  /** Recheck the task's observation, guidance and human activity before effects. */
  isCurrent: () => boolean | Promise<boolean>;
  signal?: AbortSignal;
  /** Native-only expected before state; checked synchronously before zoom mutation. */
  expectedZoomBaseline?: { factor: number; default_factor: number };
  /** Trusted runtime privacy/source guard; never deserialized from a model or IPC payload. */
  pdfExport?: { isAllowed: () => boolean | Promise<boolean> };
  pageShare?: { isAllowed: () => boolean | Promise<boolean> };
  clipboardCopy?: {isAllowed:()=>boolean|Promise<boolean>};
  pageExport?: { isAllowed: () => boolean | Promise<boolean> };
  document?: NativeDocumentWitness;
  /** Host-only redaction preparation on the blank destination before any HTTP navigation. */
  prepareCreatedTab?: (tabId: string) => void | Promise<void>;
  prepareSelfCloseDestination?: (tabId: string) => void | Promise<void>;
  commitSelfCloseHandover?: (readback: NativeToolObservation) => Promise<BrowserSelfCloseHandover>;
}
export interface BrowserTaskToolExecutionResult {
  schemaVersion: 1;
  scope: BrowserToolScope;
  actionId: string;
  commandSha256: string;
  tool: BrowserToolId;
  executionStatus: 'succeeded' | 'dispatched' | 'failed' | 'denied' | 'cancelled' | 'unknown';
  reason: 'native_effect_observed' | 'native_request_dispatched' | 'native_service_unavailable' | 'native_context_changed' | 'native_dispatch_rejected' | 'native_effect_uncertain' | 'native_execution_cancelled';
  observation?: { kind: 'zoom'; factor: number } | { kind: 'find_request'; requestId: number } | { kind: 'find_stop_request'; dispatched: true };
}

export interface TerminalWindowTaskExecutionRequest extends BrowserTaskToolExecutionRequest {
  prepareTerminalWindow: (evidence: TerminalWindowCloseEvidence) => Promise<TerminalWindowCloseReceipt>;
}
export interface TerminalWindowTaskExecutionResult {
  status: 'denied' | 'dispatched' | 'unknown';
  preparationAttempted: boolean;
  evidence?: TerminalWindowCloseEvidence;
}
