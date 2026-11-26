/** Untrusted exception text is classified locally, never copied into an error result. */
export type AgentFailureCode = 'cancelled' | 'permission_denied' | 'target_absent' | 'target_not_editable' |
  'target_disabled' | 'target_stale' | 'timeout' | 'sidecar_unavailable' | 'capability_unavailable' | 'authentication_failed' | 'operation_failed' | 'private_input_unavailable';
const messages: Record<AgentFailureCode, { en: string; pt: string }> = {
  private_input_unavailable: { en: 'Private input is unavailable, outside its scope or in an unsupported format. Quote the value and confirm the tab and destination.', pt: 'O dado privado está indisponível, fora do escopo ou em formato não aceito. Informe o valor entre aspas e confirme a aba e o destino.' },
  cancelled: { en: 'The task was cancelled.', pt: 'A tarefa foi cancelada.' },
  permission_denied: { en: 'Permission denied. The operation was not authorized.', pt: 'Recusado: a operação não foi autorizada.' },
  target_absent: { en: 'Target absent. Observe the current page again.', pt: 'O alvo não está disponível. Observe a página atual novamente.' },
  target_not_editable: { en: 'The target is not editable. Choose a current editable control.', pt: 'O alvo não é editável. Escolha um controle editável atual.' },
  target_disabled: { en: 'The target is disabled. Choose an enabled control.', pt: 'O alvo está desabilitado. Escolha um controle habilitado.' },
  target_stale: { en: 'The target or observation is stale. Reobserve before continuing.', pt: 'A observação ou autorização está expirada. Observe a página novamente antes de continuar.' },
  timeout: { en: 'The operation timed out. Reconcile its result before another attempt.', pt: 'O prazo da operação expirou. Reconcilie seu resultado antes de outra tentativa.' },
  sidecar_unavailable: { en: 'The Rust sidecar is unavailable. Preserve the task and reconcile before continuing.', pt: 'O serviço Rust está indisponível. Preserve a tarefa e reconcilie o estado antes de continuar.' },
  capability_unavailable: { en: 'The required capability is unavailable or incompatible.', pt: 'A capacidade necessária está indisponível ou é incompatível.' },
  authentication_failed: { en: 'Provider authentication failed. Check its configuration.', pt: 'A autenticação do provider falhou. Confira sua configuração.' },
  operation_failed: { en: 'The operation failed. Observe and reconcile the current state before continuing.', pt: 'A operação falhou. Observe e reconcilie o estado atual antes de continuar.' },
};
const names = new Set(['Error', 'TypeError', 'RangeError', 'SyntaxError', 'AbortError', 'TimeoutError']);
export function safeAgentFailure(error: unknown): { code: AgentFailureCode; name: string } {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const name = error instanceof Error && names.has(error.name) ? error.name : 'UnknownError';
  let code: AgentFailureCode = 'operation_failed';
  if (name === 'AbortError' || /\bcancel(?:led|ed|ada|ado)?\b|\babort(?:ed)?\b/i.test(text)) code = 'cancelled';
  else if (/permission_denied|permission denied|authori[sz]ation denied|recusad[oa]|autorização recusada/i.test(text)) code = 'permission_denied';
  else if (/not editable|no editable element/i.test(text)) code = 'target_not_editable';
  else if (/target absent|target (?:is )?not found|no longer available/i.test(text)) code = 'target_absent';
  else if (/disabled|desabilitado/i.test(text)) code = 'target_disabled';
  else if (/stale|expirada|observation expired|changed during|alvo mudou/i.test(text)) code = 'target_stale';
  else if (/sidecar (?:exited|is not running)|rust sidecar startup failed/i.test(text)) code = 'sidecar_unavailable';
  else if (/timed? out|timeout/i.test(text)) code = 'timeout';
  else if (/does not provide|capabilit|incompatible handshake/i.test(text)) code = 'capability_unavailable';
  else if (/\b401\b|authentication failed|unauthorized/i.test(text)) code = 'authentication_failed';
  else if (/private input/i.test(text)) code = 'private_input_unavailable';
  return { code, name };
}
export function agentFailureMessage(error: unknown, language: 'en' | 'pt' = 'en'): string {
  const failure = safeAgentFailure(error);
  return `[${failure.code}] ${messages[failure.code][language]}`;
}
