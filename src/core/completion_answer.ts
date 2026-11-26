/** A versioned answer is user-facing content, never the verifier's explanation
 * or proof of semantic correctness. Rust independently validates this wire. */
export interface CompletionAnswer { schemaVersion: 1; text: string; }
export function completionAnswerWire(answer: CompletionAnswer | undefined, completed: boolean, capabilities: readonly string[]): { answer?: { schema_version: 1; text: string } } {
  if (answer === undefined) return {};
  if (!capabilities.includes('agent.completion-answer.v1')) throw new Error('Rust sidecar does not provide agent.completion-answer.v1');
  if (!completed || !answer || Object.keys(answer).length !== 2 || answer.schemaVersion !== 1 || typeof answer.text !== 'string' ||
      !answer.text.trim() || answer.text.length > 8000 || Array.from(answer.text).length > 4000 || answer.text.includes('\0') ||
      Buffer.from(answer.text,'utf8').toString('utf8') !== answer.text) throw new Error('Invalid completion answer');
  return { answer: { schema_version: 1, text: answer.text } };
}

/** Strict model-side wire parser. Pending/uncertain output has no delivered
 * answer; missing, extra or unsupported fields are never legacy coercions. */
export function parseCompletionAnswer(value: unknown, completed: boolean): CompletionAnswer | undefined {
  if (!completed) {
    if (value !== null) throw new Error('Incomplete completion must have answer=null');
    return undefined;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 2 ||
      !Object.hasOwn(value, 'schema_version') || !Object.hasOwn(value, 'text')) throw new Error('Invalid completion answer');
  const wire = value as Record<string, unknown>;
  const answer = { schemaVersion: wire.schema_version, text: wire.text } as CompletionAnswer;
  completionAnswerWire(answer, true, ['agent.completion-answer.v1']);
  return answer;
}
