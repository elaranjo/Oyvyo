import { expect, it } from 'vitest';
import { historyForRequest, selectHistoryReferences } from '../agents/chat_history';

it('includes every part of a long transcript in recall without changing the conversation', async () => {
  const turns = [
    { role: 'user' as const, content: 'A primeira peça é um alaúde.' },
    { role: 'assistant' as const, content: '🎻'.repeat(25_000) },
    { role: 'user' as const, content: 'A última peça é uma viola.' },
  ];
  const transcript = turns.map(turn => JSON.stringify(turn)).join('\n');
  const chunks: string[] = [];
  const question = 'Quais eram as duas peças?';
  const view = await historyForRequest(turns, question, async (chunk, previous, request) => {
    expect(request).toBe(question);
    expect(Buffer.byteLength(chunk)).toBeLessThanOrEqual(48 * 1024);
    chunks.push(chunk);
    return [previous, ...['alaúde', 'viola'].filter(piece => chunk.includes(piece))].join(' ').trim();
  });
  expect(chunks.length).toBeGreaterThan(1);
  expect(chunks.join('')).toBe(transcript);
  expect(view).toHaveLength(1);
  expect(view[0].content).toContain('alaúde viola');
  expect(turns.map(turn => JSON.stringify(turn)).join('\n')).toBe(transcript);
});

it('recovers exact host text including quotes and newlines across multiple ranking batches', async () => {
  const original = '“λ”\nNo segundo turno, use https://example.test/relatório.';
  const turns = [
    { role: 'user' as const, content: original },
    { role: 'assistant' as const, content: ('🧩"\\').repeat(12000) },
    { role: 'user' as const, content: 'Agora aplique a correção final.' },
  ];
  let batches = 0;
  const selected = await selectHistoryReferences(turns, async passages => {
    batches++;
    expect(Buffer.byteLength(JSON.stringify(passages))).toBeLessThanOrEqual(48 * 1024);
    return passages.filter(p => p.role === 'user').map(p => p.id);
  });
  expect(batches).toBeGreaterThan(1);
  expect(JSON.parse(selected!)).toEqual([original, turns[2].content]);
});

it('accepts an independent request and rejects a selection outside the supplied conversation', async () => {
  const turns = [{ role: 'assistant' as const, content: 'Texto anterior.' }];
  await expect(selectHistoryReferences(turns, async () => [])).resolves.toBeUndefined();
  await expect(selectHistoryReferences(turns, async () => [40])).rejects.toThrow();
  await expect(selectHistoryReferences(turns, async () => ['texto inventado'])).rejects.toThrow();
});
