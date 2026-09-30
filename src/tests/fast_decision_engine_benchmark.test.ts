import { describe, expect, it } from 'vitest';
import { AccessibilityTreeExtractor, type AXNodeSnapshot } from '../ai/accessibility_tree';
import { DecisionGate } from '../ai/decision_gate';
import { executeMacroActionChunk, detectStateDrift, type SpecStep } from '../agents/agent_loop_runtime';
import type { ActionCommand } from '../agents/action_agent';

describe('Fast Hybrid Decision Engine - End-to-End Benchmark', () => {
  it('executes end-to-end form fill grounding and local gating with sub-50ms per-step latency', async () => {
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

    // Warm-up local native ranking and decision gate
    extractor.rankNodesByQuery(mockTree, 'test', 1);

    const mockDecisionClient = {
      model: 'laya-sub50ms',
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
        model: 'laya-sub50ms',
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

    const perStepLatencies: number[] = [];
    const generatedSubActions: ActionCommand[] = [];

    // 2. Perform Native Grounding & Local Gate Validation for each field
    for (const field of formFields) {
      const stepStart = performance.now();

      // Step A: Fast Vector Grounding via Rust Native Core (<10ms)
      const ranked = extractor.rankNodesByQuery(mockTree, field.query, 1, 0.3);
      expect(ranked.length).toBeGreaterThan(0);
      const targetNode = ranked[0].node;

      // Step B: Fast Decision Gate Precondition Check (<25ms)
      const preCheck = await gate.evaluatePrecondition({
        actionType: field.action,
        targetName: targetNode.name,
        targetRole: targetNode.role,
      });
      expect(preCheck.proceed).toBe(true);

      const stepDuration = performance.now() - stepStart;
      perStepLatencies.push(stepDuration);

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

    // 3. Assemble and Execute Macro-Action Chunk
    const macroStep: SpecStep = {
      id: 'step_checkout_macro',
      description: 'Fill checkout form and submit',
      action: 'macroAction',
      type: 'macro',
      status: 'pending',
      successCriteria: 'Order submitted',
      subActions: generatedSubActions,
    };

    const executedActions: ActionCommand[] = [];
    const chunkStart = performance.now();
    const chunkResult = await executeMacroActionChunk(macroStep, async (cmd) => {
      executedActions.push(cmd);
    });
    const chunkDuration = performance.now() - chunkStart;

    // 4. Assertions & Performance Constraints
    expect(chunkResult.success).toBe(true);
    expect(chunkResult.executedCount).toBe(4);
    expect(chunkDuration).toBeLessThan(200);
    expect(executedActions).toHaveLength(4);

    // Verify each decision/grounding step completed in under 50ms
    for (let i = 0; i < perStepLatencies.length; i++) {
      expect(perStepLatencies[i]).toBeLessThan(50);
    }

    const avgStepLatency = perStepLatencies.reduce((a, b) => a + b, 0) / perStepLatencies.length;
    expect(avgStepLatency).toBeLessThan(30);

    // Verify zero state drift
    const drift = detectStateDrift({
      expectedUrl: 'https://store.example.com/checkout',
      currentUrl: 'https://store.example.com/checkout',
      expectedNodeNames: ['Full Name', 'Email Address', 'Complete Order and Pay'],
      currentNodeNames: mockTree.map((n) => n.name!).filter(Boolean),
    });
    expect(drift.drifted).toBe(false);
  });
});
