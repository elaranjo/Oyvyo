/** Opaque renderer receipt; native checkpoint identity stays in the host. */
export interface RecoveredTaskDeliveryReference { messageId: string; token: string; textSha256: string }
export function isRecoveredTaskDeliveryReference(value: unknown): value is RecoveredTaskDeliveryReference {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === 3 && ['messageId', 'token', 'textSha256'].every(k => Object.hasOwn(v, k)) &&
    typeof v.messageId === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(v.messageId) &&
    typeof v.token === 'string' && /^[a-f0-9]{64}$/.test(v.token) && typeof v.textSha256 === 'string' && /^[a-f0-9]{64}$/.test(v.textSha256);
}
