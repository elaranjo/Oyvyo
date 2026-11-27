import { expect, it } from 'vitest';
import { recordSourceReading, sourceReadingProblem, type SourceReading } from '../core/source_readings';

it('requires a separate fresh excerpt for each selected document across unrelated navigation', () => {
  const readings: SourceReading[] = [
    { title: 'Relatório', url: 'https://example.org/paper?version=1' },
    { title: 'Relatório', url: 'https://example.org/paper?version=2' },
  ];
  const record = (url: string, text: string, from?: string) =>
    recordSourceReading(readings, { title: 'Relatório', url, text }, 'Resultados', false, from);
  const quotes = [{ id: 1, quote: 'mudança pequena' }, { id: 2, quote: 'mudança significativa' }];
  record('https://example.org/paper?version=3', 'mudança pequena e mudança significativa');
  expect(sourceReadingProblem(readings, quotes)).toContain(readings[0].url);
  record(readings[1].url, 'O resultado foi uma mudança significativa.');
  expect(sourceReadingProblem(readings, quotes)).toContain(readings[0].url);
  record('https://example.org/arquivo/original', 'O resultado foi uma mudança pequena.', readings[0].url);
  record('https://example.org/outro', 'Outra leitura.');
  expect(sourceReadingProblem(readings, [...quotes].reverse())).toBeUndefined();
  expect(sourceReadingProblem(readings, [quotes[1], quotes[1]])).toBeDefined();
  expect(sourceReadingProblem(readings, [{ id: 2, quote: quotes[0].quote }, { id: 1, quote: quotes[1].quote }])).toBeDefined();
  record(readings[0].url, 'A edição mudou.');
  expect(sourceReadingProblem(readings, quotes)).toBeDefined();
  record(readings[1].url, '');
  expect(sourceReadingProblem(readings, quotes)).toContain(readings[1].url);
});
