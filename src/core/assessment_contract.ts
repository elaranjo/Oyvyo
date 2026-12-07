/** Parses the strict JSON object shared by model assessment contracts. */
export function parseAssessmentObject(raw: string, kind: string, fields: readonly string[]): Record<string, unknown> {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error(`${kind} assessor returned no JSON object`);
  const value: unknown = JSON.parse(match[0]);
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !fields.includes(key)) ||
      fields.some(key => !Object.hasOwn(value, key))) {
    throw new Error(`${kind} assessor returned fields outside its contract`);
  }
  return value as Record<string, unknown>;
}
