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

  it('keeps the requested outcome separate from replaceable execution steps', () => {
    const task: ChatMessage = { id: 'assistant', role: 'assistant', text: 'Continuing',
      goal: { id: 'task-1:2', text: 'Find the requested emails and summarize them' },
      plan: [{ id: '3', goalId: 'task-1:2', description: 'Run the current search', action: 'pressKey',
        status: 'in_progress', successCriteria: 'Current results appear' }] };
    expect(getActivePlanMessage([task])?.goal).toEqual({ id: 'task-1:2', text: 'Find the requested emails and summarize them' });
    expect(task.plan?.every(step => step.goalId === task.goal?.id)).toBe(true);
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
