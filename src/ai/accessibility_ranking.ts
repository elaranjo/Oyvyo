export interface AccessibilityNodeCandidate {
  nodeId: string;
  role: string;
  name?: string;
  description?: string;
  value?: string;
  isActionable: boolean;
}

export interface RankedAccessibilityNode {
  nodeId: string;
  score: number;
  matchReason: string;
}

const ACTIONABLE_ROLES = new Set([
  'button', 'link', 'textbox', 'searchbox', 'checkbox', 'combobox',
  'menuitem', 'radio', 'tab', 'switch', 'slider',
]);

function tokens(text: string): Set<string> {
  return new Set(text.toLowerCase().split(/[^a-z0-9]+/).filter(word => word.length >= 2));
}

function tokenSimilarity(text: string, query: string): number {
  const textTokens = tokens(text);
  const queryTokens = tokens(query);
  if (textTokens.size === 0 || queryTokens.size === 0) return 0;
  const intersection = [...queryTokens].filter(token => textTokens.has(token)).length;
  const union = new Set([...textTokens, ...queryTokens]).size;
  return 0.7 * (intersection / queryTokens.size) + 0.3 * (intersection / union);
}

export class AccessibilityRanking {
  normalizeAxNode(role: string, name?: string): boolean {
    const normalizedRole = role.toLowerCase();
    return ACTIONABLE_ROLES.has(normalizedRole) || Boolean(name && !['generic', 'none'].includes(normalizedRole));
  }

  calculateSemanticRelevance(text: string, query: string): number {
    const normalizedText = text.trim().toLowerCase();
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedText || !normalizedQuery) return 0;
    if (normalizedText === normalizedQuery) return 1;
    if (normalizedText.includes(normalizedQuery) || normalizedQuery.includes(normalizedText)) return 0.8;
    return tokenSimilarity(normalizedText, normalizedQuery);
  }

  rankAxNodesByRelevance(
    nodes: AccessibilityNodeCandidate[],
    query: string,
    limit = 10,
    minScore = 0.25,
  ): RankedAccessibilityNode[] {
    const ranked: RankedAccessibilityNode[] = [];
    for (const node of nodes) {
      let score = 0;
      let reason = 'none';
      for (const [value, weight, label] of [
        [node.name, 1, 'name_match'],
        [node.description, 0.95, 'description_match'],
        [node.value, 0.85, 'value_match'],
        [node.role, 0.7, 'role_match'],
      ] as const) {
        if (!value) continue;
        const candidate = this.calculateSemanticRelevance(value, query) * weight;
        if (candidate > score) {
          score = candidate;
          reason = `${label}: ${value}`;
        }
      }
      if (node.isActionable && score > 0.3) score = Math.min(1, score + 0.05);
      if (score >= minScore) ranked.push({ nodeId: node.nodeId, score: Math.round(score * 1000) / 1000, matchReason: reason });
    }
    return ranked.sort((a, b) => b.score - a.score).slice(0, limit);
  }
}
