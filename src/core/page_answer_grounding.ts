const NAMED_TIME_OF_DAY_TERMS = /(?<![\p{L}])(?:morning|afternoon|evening|night|manhã|manha|tarde|noite|a\.m\.?|p\.m\.?)(?![\p{L}])/giu;
const NUMERIC_MERIDIEM = /\b\d{1,2}(?::\d{2})?\s*(am|pm)\b/giu;
const UNCERTAINTY_TERMS = /\b(?:not specified|does not specify|doesn't specify|not say|does not say|doesn't say|unclear|unknown|unspecified|não especifica|nao especifica|não diz|nao diz|não informa|nao informa|não está claro|nao esta claro|não fica claro|nao fica claro|sem indicar|sem especificar)\b/i;

function normalizePeriod(term: string): string {
  const normalized = term.toLocaleLowerCase();
  if (['morning', 'manhã', 'manha', 'a.m.', 'a.m', 'am'].includes(normalized)) return 'am';
  if (['afternoon', 'evening', 'night', 'tarde', 'noite', 'p.m.', 'p.m', 'pm'].includes(normalized)) return 'pm';
  return normalized;
}

function timeOfDayPeriods(text: string): string[] {
  return [
    ...[...text.matchAll(NAMED_TIME_OF_DAY_TERMS)].map(match => normalizePeriod(match[0])),
    ...[...text.matchAll(NUMERIC_MERIDIEM)].map(match => normalizePeriod(match[1])),
  ];
}

/** Reject a common unsupported precision leap while preserving uncertainty statements. */
export function pageAnswerTemporalGroundingIssue(pageText: string, answerText: string): 'unsupported_time_of_day' | undefined {
  const sourceTerms = new Set(timeOfDayPeriods(pageText));
  const clauses = answerText.split(/(?<=[.!?;])\s+|\n+|\s+(?:but|however|mas|porém|porem)\s+/iu).map(clause => clause.trim()).filter(Boolean);
  for (const clause of clauses) {
    const answerTerms = timeOfDayPeriods(clause);
    const unsupported = answerTerms.some(term => !sourceTerms.has(term));
    if (!unsupported || UNCERTAINTY_TERMS.test(clause)) continue;
    return 'unsupported_time_of_day';
  }
  return undefined;
}
