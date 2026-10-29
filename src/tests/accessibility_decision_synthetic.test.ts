import { describe, expect, it } from 'vitest';
import { AccessibilityTreeExtractor, type AXNodeSnapshot } from '../ai/accessibility_tree';
import { DecisionGate } from '../ai/decision_gate';
import { executeCommands } from '../agents/command_executor';
import type { ActionCommand } from '../agents/action_agent';

// Synthetic fixture: no model inference or real browser execution is measured.
describe('Synthetic accessibility ranking and decision gating', () => {
  it('ranks current controls, applies a mocked gate, and serially dispatches the grounded commands', async () => {
    const extractor = new AccessibilityTreeExtractor();

    // 1. Synthetic Accessibility Tree Snapshot (Complex Form)
    const mockTree: AXNodeSnapshot[] = [
      {
        nodeId: 'node_name',
        role: 'textbox',
        name: 'Full Name',
        description: 'First and last name',
        isActionable: true,
      },
      {
        nodeId: 'node_email',
        role: 'textbox',
        name: 'Email Address',
        description: 'Work or personal email',
        isActionable: true,
      },
      {
        nodeId: 'node_zip',
        role: 'textbox',
        name: 'Postal Code / ZIP',
        description: '5 or 9 digit postal code',
        isActionable: true,
      },
      {
        nodeId: 'node_terms',
        role: 'checkbox',
        name: 'I agree to the Terms and Privacy Policy',
        isActionable: true,
      },
      {
        nodeId: 'node_submit',
        role: 'button',
        name: 'Complete Order and Pay',
        description: 'Finalize order submission',
        isActionable: true,
      },
    ];

    // Exercise the ranking helper before the fixture.
    extractor.rankNodesByQuery(mockTree, 'test', 1);

    const mockDecisionClient = {
      model: 'mock-decision',
      version: '1.0',
      decide: async () => ({
        answers: {
          status: {
            type: 'choice' as const,
            choice: 'ready',
            probabilities: { ready: 0.96, blocked: 0.04 },
            confidence: 0.96,
          },
        },
        model: 'mock-decision',
        version: '1.0',
        latencyMs: 5,
      }),
    };

    const gate = new DecisionGate(mockDecisionClient, { mode: 'active', timeoutMs: 80 });

    const formFields = [
      { query: 'Full Name', value: 'Alice Smith', action: 'replaceText' as const },
      { query: 'Email Address', value: 'alice@example.com', action: 'replaceText' as const },
      { query: 'Postal Code', value: '94016', action: 'replaceText' as const },
      { query: 'Complete Order', value: '', action: 'click' as const },
    ];

    const generatedSubActions: ActionCommand[] = [];

    // 2. Perform Native Grounding & Local Gate Validation for each field
    for (const field of formFields) {

      // Rank this synthetic accessibility snapshot.
      const ranked = extractor.rankNodesByQuery(mockTree, field.query, 1, 0.3);
      expect(ranked.length).toBeGreaterThan(0);
      const targetNode = ranked[0].node;

      // Apply a deterministic mocked decision.
      const preCheck = await gate.evaluatePrecondition({
        actionType: field.action,
        targetName: targetNode.name,
        targetRole: targetNode.role,
      });
      expect(preCheck.proceed).toBe(true);


      if (field.action === 'replaceText') {
        generatedSubActions.push({
          type: 'replaceText',
          data: {
            axNodeId: targetNode.nodeId,
            name: targetNode.name,
            text: field.value,
          },
        });
      } else {
        generatedSubActions.push({
          type: 'click',
          data: {
            axNodeId: targetNode.nodeId,
            name: targetNode.name,
          },
        });
      }
    }

    const executedActions: ActionCommand[] = [];
    const results = await executeCommands(generatedSubActions, {
      actionAgent: { execute: async (command) => { executedActions.push(command); } },
      log: () => {},
    }, 1);
    expect(results.map(result => result.result)).toEqual(['success', 'success', 'success', 'success']);
    expect(executedActions).toEqual(generatedSubActions);
    expect(generatedSubActions.map(command => (command.data as { axNodeId: string }).axNodeId))
      .toEqual(['node_name', 'node_email', 'node_zip', 'node_submit']);
  });
});
