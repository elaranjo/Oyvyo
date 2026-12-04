import { describe, expect, it } from 'vitest';
import { extractiveMismatchKind, isOrderedExtractiveSynthesis, normalizeExtractivePresentation } from '../core/extractive_synthesis';

describe('ordered extractive synthesis', () => {
  const source='Cobalto custa 37 unidades. Rubi custa 42 unidades. Safira custa 51 unidades.';
  it('accepts only complete observed sentences in order', () => {
    expect(isOrderedExtractiveSynthesis('Cobalto custa 37 unidades.\nRubi custa 42 unidades.',source)).toBe(true);
    expect(isOrderedExtractiveSynthesis('Cobalto custa 37 unidades.\nRubi custa 42 unidades.',source.replace(' Rubi', '\n\nRubi'))).toBe(true);
    expect(isOrderedExtractiveSynthesis('Cobalto custa 37 unidades.\nSafira custa 51 unidades.',source)).toBe(false);
    expect(isOrderedExtractiveSynthesis('A. A. B.', 'A. A. A. B.')).toBe(true);
    expect(isOrderedExtractiveSynthesis('Rubi custa 42 unidades. Cobalto custa 37 unidades.',source)).toBe(false);
    expect(isOrderedExtractiveSynthesis('Cobalto custa 37 unidades.',source)).toBe(false);
  });
  it.each([
    'Cobalto custa 42 unidades. Rubi custa 37 unidades.',
    'Cobalto custa 37 unidades. Rubi custa 42 unidades e inclui jantar.',
    'Cobalto custa 37 unidades. Portanto Rubi custa 42 unidades.',
    'Cobalto custa 37 unidades. Cobalto custa 37 unidades.',
    'custa 37 unidades. Rubi custa 42 unidades.',
  ])('rejects modified, fabricated, duplicated or partial sentences', answer => {
    expect(isOrderedExtractiveSynthesis(answer,source)).toBe(false);
  });
  it('preserves Unicode content and refuses oversized input', () => {
    expect(isOrderedExtractiveSynthesis('Primeiro voo: 🛩️. Segundo voo: café.','Primeiro voo: 🛩️. Segundo voo: café.')).toBe(true);
    expect(isOrderedExtractiveSynthesis('A. B.','x'.repeat(2_000_001))).toBe(false);
  });
  it('diagnoses mismatches using closed categories without returning answer or source', () => {
    expect(extractiveMismatchKind('Safira custa 51 unidades. Cobalto custa 37 unidades.',source)).toBe('extractive_order_or_repetition');
    expect(extractiveMismatchKind('Cobalto custa 37 unidades. Safira custa 51 unidades.',source)).toBe('extractive_gap');
    expect(extractiveMismatchKind('Cobalto custa 37 unidades. Cobalto custa 37 unidades.',source)).toBe('extractive_order_or_repetition');
    expect(extractiveMismatchKind('Cobalto custa 37 unidades. Safira custa 999 unidades.',source)).toBe('extractive_missing_sentence');
    expect(extractiveMismatchKind('Cobalto custa 37 unidades.',source)).toBe('extractive_diagnostic_unavailable');
    expect(extractiveMismatchKind('A. B.','x'.repeat(2_000_001))).toBe('extractive_diagnostic_unavailable');
  });
  it('rejects an omitted qualification between selected sentences', () => {
    const qualified = 'A tarifa é 37 unidades. O valor só vale para residentes. O pagamento ocorre na chegada.';
    const incomplete = 'A tarifa é 37 unidades. O pagamento ocorre na chegada.';
    expect(isOrderedExtractiveSynthesis(incomplete, qualified)).toBe(false);
    expect(extractiveMismatchKind(incomplete, qualified)).toBe('extractive_gap');
  });
  it('removes only surrounding quotation or list formatting from consecutive source sentences', () => {
    const plain='Cobalto custa 37 unidades.\nRubi custa 42 unidades.';
    expect(normalizeExtractivePresentation(`“${plain}”`,source)).toBe(plain);
    expect(normalizeExtractivePresentation('- Cobalto custa 37 unidades.\n- Rubi custa 42 unidades.',source)).toBe(plain);
    for (const answer of [
      'Preços: - Cobalto custa 37 unidades.\n- Rubi custa 42 unidades.',
      '- Cobalto custa 37 unidades.\n- Safira custa 51 unidades.',
      '- Cobalto custa 37 unidades.\n- Rubi custa 42 unidades e inclui jantar.',
      '- Cobalto custa 37 unidades.\n- Rubi custa 42 unidades.\nFonte: exemplo',
      'Cobalto custa 37 unidades.\nRubi custa 42 unidades.',
    ]) expect(normalizeExtractivePresentation(answer,source)).toBeUndefined();
  });
  it('removes only an exact trailing current source identity', () => {
    const plain='Cobalto custa 37 unidades.\nRubi custa 42 unidades.';
    const identity={title:'Tabela pública',url:'https://example.com/table'};
    expect(normalizeExtractivePresentation(`${plain}\n\nFonte: Tabela pública — https://example.com/table`,source,identity)).toBe(plain);
    expect(normalizeExtractivePresentation(`${plain}\nSource: Tabela pública — https://example.com/table`,source,identity)).toBe(plain);
    for(const footer of ['Fonte: Tabela pública — https://example.com/other',
      'Fonte: Outra tabela — https://example.com/table', 'Fonte: Tabela pública — https://example.com/table\nCobra taxa adicional.',
      'Fonte: Tabela pública — https://example.com/table?token=secret']) {
      expect(normalizeExtractivePresentation(`${plain}\n${footer}`,source,identity)).toBeUndefined();
    }
    expect(normalizeExtractivePresentation(`${plain}\nFonte: Tabela pública — https://example.com/table`,source)).toBeUndefined();
    expect(normalizeExtractivePresentation(`${plain}\nFonte: Tabela pública — https://example.com/table`,source,{...identity,title:'Tabela\npública'})).toBeUndefined();
  });
  it('normalizes a single excerpt only when it exactly matches the supplied quote and source', () => {
    const quote='Cobalto custa 37 unidades.';
    const identity={title:'Tabela pública',url:'https://example.com/table'};
    expect(normalizeExtractivePresentation(`“${quote}”`,source,identity,quote)).toBe(quote);
    expect(normalizeExtractivePresentation(`${quote}\nFonte: Tabela pública — https://example.com/table`,source,identity,quote)).toBe(quote);
    expect(normalizeExtractivePresentation(`“${quote}”`,source,identity,'Rubi custa 42 unidades.')).toBeUndefined();
    expect(normalizeExtractivePresentation('“Cobalto custa 99 unidades.”',source,identity,'Cobalto custa 99 unidades.')).toBeUndefined();
    expect(normalizeExtractivePresentation(`${quote}\nFonte: Tabela pública — https://example.com/wrong`,source,identity,quote)).toBeUndefined();
    expect(normalizeExtractivePresentation(`“${quote}”`,source,identity)).toBeUndefined();
  });
});
