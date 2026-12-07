export interface CompletionDeliverySource {
  title: string;
  url: string;
}

export interface AcceptedCompletionProjectionInput {
  answerText?: string;
  explanation: string;
  quote?: string;
  evidenceSources: readonly string[];
  readingSources: readonly CompletionDeliverySource[];
  /** Runtime supplies this only after current-page citation policy passes. */
  currentPageSource?: CompletionDeliverySource;
}

export interface AcceptedCompletionProjection {
  reply: string;
  citedSources: CompletionDeliverySource[];
}

/** Formats only an already accepted completion; it does not assess evidence. */
export function projectAcceptedCompletion(
  input: AcceptedCompletionProjectionInput,
): AcceptedCompletionProjection {
  const quote = input.quote?.trim();
  const evidence = quote
    ? `Evidência na página: ${quote}`
    : input.evidenceSources.includes('native_tool_observation')
      ? 'Entrega confirmada pela avaliação do estado atual do navegador.'
      : 'Entrega confirmada pela avaliação visual do modelo de raciocínio.';

  const sources = new Map<string, CompletionDeliverySource>();
  for (const source of input.readingSources) sources.set(source.url, source);
  if (input.currentPageSource && !sources.has(input.currentPageSource.url)) {
    sources.set(input.currentPageSource.url, input.currentPageSource);
  }
  const citedSources = [...sources.values()];
  const citation = input.readingSources.length
    ? citedSources.map(source => `\nFonte: ${source.title} — ${source.url}`).join('')
    : input.currentPageSource
      ? `\nFonte: ${input.currentPageSource.title} — ${input.currentPageSource.url}`
      : '';
  return {
    reply: `${input.answerText ?? input.explanation}${citation}\n${evidence}`,
    citedSources,
  };
}
