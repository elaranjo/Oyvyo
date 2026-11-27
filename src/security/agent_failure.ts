/** Untrusted exception text is classified locally, never copied into an error result. */
export type AgentFailureCode = 'cancelled' | 'permission_denied' | 'target_absent' | 'target_not_editable' |
  'target_disabled' | 'target_stale' | 'timeout' | 'sidecar_unavailable' | 'capability_unavailable' | 'authentication_failed' | 'operation_failed' | 'private_input_unavailable' | 'observation_privacy_unavailable';
const messages: Record<AgentFailureCode, { en: string; pt: string }> = {
  observation_privacy_unavailable: { en: 'The browser could not safely read this tab after encountering protected page data.', pt: 'O navegador encontrou dados protegidos na página e não conseguiu retomar a leitura segura desta aba.' },
  private_input_unavailable: { en: 'Private input is unavailable, outside its scope or in an unsupported format.', pt: 'O dado privado está indisponível, fora do escopo ou em formato não aceito.' },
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

/** A typed sidecar rejection keeps its protocol code separate from untrusted message text. */
export class AgentSidecarRejectedError extends Error {
  constructor(readonly sidecarCode: string, message: string) {
    super(message);
    this.name = 'Error';
  }
}

export function safeAgentFailure(error: unknown): { code: AgentFailureCode; name: string } {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const name = error instanceof Error && names.has(error.name) ? error.name : 'UnknownError';
  const sidecarCode = error instanceof AgentSidecarRejectedError ? error.sidecarCode : undefined;
  let code: AgentFailureCode = 'operation_failed';
  if (sidecarCode === 'task_cancelled' || sidecarCode === 'request_cancelled') code = 'cancelled';
  else if (sidecarCode === 'permission_denied') code = 'permission_denied';
  else if (name === 'AbortError' || /\bcancel(?:led|ed|ada|ado)?\b|\babort(?:ed)?\b/i.test(text)) code = 'cancelled';
  else if (/permission_denied|permission denied|authori[sz]ation denied|recusad[oa]|rejeitad[oa]|autorização recusada/i.test(text)) code = 'permission_denied';
  else if (/not editable|no editable element/i.test(text)) code = 'target_not_editable';
  else if (/target absent|target (?:is )?not found|no longer available/i.test(text)) code = 'target_absent';
  else if (/disabled|desabilitado/i.test(text)) code = 'target_disabled';
  else if (/stale|expirada|observation expired|changed during|alvo mudou/i.test(text)) code = 'target_stale';
  else if (/sidecar (?:exited|is not running)|rust sidecar startup failed/i.test(text)) code = 'sidecar_unavailable';
  else if (/timed? out|timeout/i.test(text)) code = 'timeout';
  else if (/does not provide|capabilit|incompatible handshake/i.test(text)) code = 'capability_unavailable';
  else if (/\b401\b|authentication failed|unauthorized/i.test(text)) code = 'authentication_failed';
  else if (/Private observation redaction capacity is unavailable|Raw export inspection capacity unavailable/i.test(text)) code = 'observation_privacy_unavailable';
  else if (/private input/i.test(text)) code = 'private_input_unavailable';
  return { code, name };
}

/** Closed, non-sensitive diagnostic for failures returned by provider adapters. */
export function safeAgentFailureDiagnosticCode(error: unknown): string {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const sidecarCode = error && typeof error === 'object' && 'sidecarCode' in error
    ? (error as { sidecarCode?: unknown }).sidecarCode
    : undefined;
  if (sidecarCode === 'permission_denied') {
    const reason = /^policy_denied:([a-z_]+)$/.exec(text)?.[1];
    const reasons = new Set([
      'configured_permission_rule_denied', 'invalid_action_destination', 'unsupported_action_destination',
      'unsupported_action_destination_scheme', 'action_destination_host_missing', 'action_destination_credentials_present',
      'unsupported_action_destination_scheme_navigate', 'unsupported_action_destination_scheme_click',
      'unsupported_action_destination_scheme_type', 'unsupported_action_destination_scheme_select',
      'unsupported_action_destination_scheme_key',
      'action_destination_contains_control_characters',
      'redacted_destination_is_not_authority', 'private_reference_destination_is_not_authority',
      'opaque_action_destination', 'private_input_purpose_unsupported', 'native_tool_denied', 'native_policy_denied',
    ]);
    return reason && reasons.has(reason) ? `policy_${reason}` : 'permission_denied';
  }
  if (sidecarCode === 'task_cancelled' || sidecarCode === 'request_cancelled') return 'cancelled';
  if (sidecarCode === 'external_provider_required') return 'provider_not_configured';
  const protocolDiagnostics = new Set([
    'unexpected_action_response', 'invalid_action_shape', 'invalid_typed_expectation',
    'action_scope_mismatch', 'invalid_action_envelope',
  ]);
  if (typeof sidecarCode === 'string' && protocolDiagnostics.has(sidecarCode)) return sidecarCode;
  if (error instanceof AgentSidecarRejectedError) {
    return 'sidecar_rejected';
  }
  if (/OpenAI API key is not configured|provider API key is not configured/i.test(text)) return 'provider_not_configured';
  if (/provider request timed out|provider response read timed out/i.test(text)) return 'provider_timeout';
  if (/provider request failed|provider response read failed/i.test(text)) return 'provider_transport_failure';
  if (/provider returned HTTP 401|\b401\b|authentication failed|unauthorized/i.test(text)) return 'provider_authentication_failed';
  if (/provider returned HTTP 4\d\d/i.test(text)) return 'provider_rejected_request';
  if (/provider returned HTTP 5\d\d/i.test(text)) return 'provider_server_failure';
  if (/provider returned invalid JSON|invalid macro-planning response|invalid .*provider response/i.test(text)) return 'provider_invalid_response';
  if (/provider request construction failed|provider client initialization failed|provider runtime initialization failed/i.test(text)) return 'provider_runtime_failure';
  return safeAgentFailure(error).code;
}

/** Bounded provider rejection metadata; never returns the provider's message/body. */
export function safeProviderRejectionDiagnostics(error: unknown): Record<string, number | string> {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const status = /provider returned HTTP (4\d\d|5\d\d)\b/.exec(text)?.[1];
  if (!status) return {};
  const token = (name: string) => new RegExp(`(?:^|\\s)${name}=([A-Za-z0-9_.-]{1,96})(?=\\s|$)`).exec(text)?.[1];
  const codes = new Set(['invalid_json_schema', 'invalid_request_error', 'invalid_api_key', 'model_not_found',
    'unsupported_value', 'unsupported_parameter', 'rate_limit_exceeded', 'insufficient_quota', 'context_length_exceeded',
    'billing_hard_limit_reached', 'permission_denied', 'not_found']);
  const types = new Set(['invalid_request_error', 'authentication_error', 'permission_error', 'rate_limit_error', 'server_error']);
  const params = new Set(['response_format', 'model', 'messages', 'max_tokens', 'max_completion_tokens', 'tools', 'input']);
  const code = token('code'), type = token('type'), param = token('param');
  return {
    providerStatus: Number(status),
    ...(code ? { providerErrorCode: codes.has(code) ? code : 'other' } : {}),
    ...(type ? { providerErrorType: types.has(type) ? type : 'other' } : {}),
    ...(param ? { providerErrorParam: params.has(param) ? param : 'other' } : {}),
  };
}
export function agentFailureMessage(error: unknown, language: 'en' | 'pt' = 'en'): string {
  const failure = safeAgentFailure(error);
  return `[${failure.code}] ${messages[failure.code][language]}`;
}

/** Use only after the owning cancellation token confirms an explicit stop. */
export function agentCancellationMessage(language: 'en' | 'pt' = 'en'): string {
  return `[cancelled] ${messages.cancelled[language]}`;
}
