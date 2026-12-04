import { expect, it } from 'vitest';
import { recordSourceReading, sourceReadingAnchors, sourceReadingProblem, type SourceReading } from '../core/source_readings';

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

it('does not treat a joined historical projection as one contiguous source quote', () => {
  const url='https://example.org/article', readings: SourceReading[]=[{title:'Article',url}];
  const projected='Tarifa: 37.\n\nPagamento na chegada.';
  const original='Tarifa: 37. Só para residentes. Pagamento na chegada.';
  recordSourceReading(readings,{title:'Article',url,text:projected},'tarifa pagamento',true,undefined,original);
  expect(sourceReadingProblem(readings,[{id:1,quote:projected}])).toBeDefined();
  expect(sourceReadingProblem(readings,[{id:1,quote:'Tarifa: 37.'}])).toBeUndefined();
  expect(sourceReadingAnchors(readings[0])).toEqual(['Tarifa: 37.','Pagamento na chegada.']);
  const restored=JSON.parse(JSON.stringify(readings)) as SourceReading[];
  expect(sourceReadingProblem(restored,[{id:1,quote:'Tarifa: 37.'}])).toBe('Read the selected document at '+url);
  recordSourceReading(restored,{title:'Article',url,text:projected},'tarifa pagamento',true,undefined,original);
  expect(sourceReadingProblem(restored,[{id:1,quote:'Tarifa: 37.'}])).toBeUndefined();
});

it('requires each restored source to be observed again before both quotes can be accepted', () => {
  const first='https://example.org/a',second='https://example.org/b';
  const readings: SourceReading[]=[{title:'A',url:first},{title:'B',url:second}];
  recordSourceReading(readings,{title:'A',url:first,text:'Primeira fonte observada.'},'fonte',false);
  recordSourceReading(readings,{title:'B',url:second,text:'Segunda fonte observada.'},'fonte',false);
  const restored=JSON.parse(JSON.stringify(readings)) as SourceReading[];
  const quotes=[{id:1,quote:'Primeira fonte'},{id:2,quote:'Segunda fonte'}];
  expect(sourceReadingProblem(restored,quotes)).toContain(first);
  recordSourceReading(restored,{title:'A',url:first,text:'Primeira fonte observada.'},'fonte',false);
  expect(sourceReadingProblem(restored,quotes)).toContain(second);
  recordSourceReading(restored,{title:'B',url:second,text:'Segunda fonte observada.'},'fonte',false);
  expect(sourceReadingProblem(restored,quotes)).toBeUndefined();
});
