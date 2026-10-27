import { describe, expect, it } from 'vitest';
import { AccessibilityRanking } from '../ai/accessibility_ranking';

describe('AccessibilityRanking', () => {
  it('scores and orders actionable targets without a native addon', () => {
    const ranking = new AccessibilityRanking();
    const results = ranking.rankAxNodesByRelevance([
      { nodeId: 'terms', role: 'link', name: 'Terms and Conditions', isActionable: true },
      { nodeId: 'submit', role: 'button', name: 'Submit Application', isActionable: true },
    ], 'submit button', 5, 0.2);
    expect(results[0]?.nodeId).toBe('submit');
    expect(results[0]?.score).toBeGreaterThan(0.6);
  });

  it('returns no match for unrelated page content', () => {
    const ranking = new AccessibilityRanking();
    expect(ranking.rankAxNodesByRelevance([
      { nodeId: 'help', role: 'link', name: 'Help', isActionable: true },
    ], 'finalize purchase')).toEqual([]);
  });
});
