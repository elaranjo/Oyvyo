import { describe, expect, it } from 'vitest';
import { pageAnswerTemporalGroundingIssue } from '../core/page_answer_grounding';

describe('direct page answer grounding', () => {
  const page = 'O observatório abre às nove horas.';

  it('detects a time-of-day inference that is absent from the page', () => {
    expect(pageAnswerTemporalGroundingIssue(page,
      'A página diz: "O observatório abre às nove horas." Normalmente, isso quer dizer nove da manhã.'))
      .toBe('unsupported_time_of_day');
  });

  it('accepts the literal answer and a specific uncertainty statement', () => {
    expect(pageAnswerTemporalGroundingIssue(page, 'O observatório abre às nove horas.')).toBeUndefined();
    expect(pageAnswerTemporalGroundingIssue(page, 'A página não especifica se é de manhã ou à noite.')).toBeUndefined();
  });

  it('accepts a time-of-day detail that the page states', () => {
    expect(pageAnswerTemporalGroundingIssue('O observatório abre às nove horas da manhã.',
      'O observatório abre às nove horas da manhã.')).toBeUndefined();
  });

  it('does not confuse the English verb am with a meridiem marker', () => {
    expect(pageAnswerTemporalGroundingIssue(page, 'I am checking the page now.')).toBeUndefined();
  });

  it('still catches an unsupported assertion after an uncertainty clause', () => {
    expect(pageAnswerTemporalGroundingIssue(page,
      'The page does not specify morning or night, but normally nine means morning.')).toBe('unsupported_time_of_day');
  });

  it('recognizes a numeric AM/PM marker as a time qualifier', () => {
    expect(pageAnswerTemporalGroundingIssue(page, 'It opens at 9 AM.')).toBe('unsupported_time_of_day');
    expect(pageAnswerTemporalGroundingIssue('It opens at 9 AM.', 'It opens in the morning.')).toBeUndefined();
  });
});
