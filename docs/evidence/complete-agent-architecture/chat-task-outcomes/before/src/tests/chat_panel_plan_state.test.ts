import { describe, expect, it } from 'vitest';
import { getActivePlanMessage, getPlanCompletionState, type ChatMessage } from '../ui/ChatPanel';

describe('ChatPanel active plan selection', () => {
  it('does not show a completed plan from an earlier request after a newer request has no plan', () => {
    const messages: ChatMessage[] = [
      {
        id: 'assistant-old',
        role: 'assistant',
        text: 'Old task completed',
        plan: [{
          id: '1',
          description: 'Search Google',
          action: 'click',
          status: 'completed',
          successCriteria: 'Search completed'
        }]
      },
      { id: 'user-new', role: 'user', text: 'pesquise por coalas' },
      { id: 'assistant-new', role: 'assistant', text: 'Action failed', plan: [] }
    ];

    expect(getActivePlanMessage(messages)).toBeUndefined();
  });

  it('shows the latest assistant plan when the current request has one', () => {
    const currentPlan: ChatMessage = {
      id: 'assistant-new',
      role: 'assistant',
      text: 'Working',
      plan: [{
        id: '1',
        description: 'Search for koalas',
        action: 'type',
        status: 'in_progress',
        successCriteria: 'Search results appear'
      }]
    };

    expect(getActivePlanMessage([{ id: 'user', role: 'user', text: 'search' }, currentPlan])).toBe(currentPlan);
  });

  it('does not report all action steps as achieved when the task itself failed', () => {
    const failedTask: ChatMessage = {
      id: 'assistant-failed',
      role: 'assistant',
      text: 'Could not complete the search',
      success: false,
      plan: [{
        id: '1',
        description: 'Click first link',
        action: 'clickId',
        status: 'completed',
        successCriteria: 'Search results appear'
      }]
    };

    expect(getPlanCompletionState(failedTask)).toBe('failed');
  });
});
