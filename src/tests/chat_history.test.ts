import { expect, it } from 'vitest';
import { historyForRequest } from '../agents/chat_history';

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
