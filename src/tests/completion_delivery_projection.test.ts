import { describe, expect, it } from 'vitest';
import { projectAcceptedCompletion } from '../core/completion_delivery_projection';

describe('accepted completion delivery projection', () => {
  it.each([
    {
      name: 'quotes an eligible page observation',
      input: { answerText: 'A tarifa é 37.', explanation: 'Completed.', quote: 'Tarifa: 37.',
        evidenceSources: ['page_observation'], readingSources: [],
        currentPageSource: { title: 'Comprovante', url: 'https://example.test/receipt' } },
      reply: 'A tarifa é 37.\nFonte: Comprovante — https://example.test/receipt\nEvidência na página: Tarifa: 37.',
      cited: [{ title: 'Comprovante', url: 'https://example.test/receipt' }],
    },
    {
      name: 'uses native evidence when no quote is available',
      input: { explanation: 'Completed.', evidenceSources: ['native_tool_observation'], readingSources: [] },
      reply: 'Completed.\nEntrega confirmada pela avaliação do estado atual do navegador.', cited: [],
    },
    {
      name: 'uses visual evidence when neither quote nor native evidence exists',
      input: { explanation: 'Completed.', evidenceSources: ['visual_reasoning_model'], readingSources: [] },
      reply: 'Completed.\nEntrega confirmada pela avaliação visual do modelo de raciocínio.', cited: [],
    },
  ])('$name', ({ input, reply, cited }) => {
    const result = projectAcceptedCompletion(input);
    expect(result.reply).toBe(reply);
    expect(result.citedSources).toEqual(cited);
  });

  it('deduplicates citations and omits an ineligible current-page source', () => {
    const withReading = projectAcceptedCompletion({
      answerText: 'Resumo.', explanation: 'Completed.', quote: 'Public result.',
      evidenceSources: ['page_observation'],
      readingSources: [{ title: 'Fonte lida', url: 'https://example.test/source' }],
      currentPageSource: { title: 'Current', url: 'https://example.test/source' },
    });
    expect(withReading.citedSources).toEqual([{ title: 'Fonte lida', url: 'https://example.test/source' }]);
    expect(withReading.reply.match(/https:\/\/example\.test\/source/g)).toHaveLength(1);

    const withoutEligiblePageSource = projectAcceptedCompletion({
      explanation: 'Completed.', quote: 'A [redacted] value.', evidenceSources: ['page_observation'], readingSources: [],
    });
    // Source eligibility is decided by the runtime before this pure projection.
    // An accepted quote remains in the reply even when its source is not citable.
    expect(withoutEligiblePageSource.reply).toContain('Evidência na página: A [redacted] value.');
    expect(withoutEligiblePageSource.citedSources).toEqual([]);
    expect(withoutEligiblePageSource.reply).not.toContain('\nFonte:');
  });
});
