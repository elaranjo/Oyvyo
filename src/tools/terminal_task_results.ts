/** Renderer projection of terminal history. No goal text, page, URL, scopes or execution authority. */
export interface TerminalTaskResult {
  id: string;
  evidenceSha256: string;
  goal: 'complete' | 'pending' | 'uncertain';
  effect: 'confirmed' | 'not_confirmed' | 'uncertain';
  closed: boolean;
  updatedAtMs: number;
}
export interface TerminalResultAcknowledgement { id: string; evidenceSha256: string }
export function isTerminalResultAcknowledgement(value: unknown): value is TerminalResultAcknowledgement {
  if(!value||typeof value!=='object'||Array.isArray(value))return false;
  const data=value as Record<string,unknown>;
  return Object.keys(data).length===2&&['id','evidenceSha256'].every(key=>Object.hasOwn(data,key)&&typeof data[key]==='string'&&/^[a-f0-9]{64}$/.test(data[key] as string));
}
export interface TerminalContinuationSummary extends TerminalResultAcknowledgement {
  goal: 'pending' | 'uncertain';
  capturedAtMs: number;
}
export interface TerminalResultsResponse {
  success: boolean; profileId?: string; partition?: string;
  continuations?: TerminalContinuationSummary[];
  items?: TerminalTaskResult[]; recoveredFromBackup?: boolean; error?: string;
}
