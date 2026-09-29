import { describe, it, expect } from 'vitest';
import { NativeCoreBridge } from '../core/native_core_bridge';

describe('NativeCoreBridge', () => {
  it('should load native core binary or fallback without errors', () => {
    const core = NativeCoreBridge.getCore();
    expect(core).toBeDefined();

    const isActionable = core.normalizeAxNode('button', 'Submit');
    expect(isActionable).toBe(true);

    const score = core.calculateSemanticRelevance('Submit Order', 'Submit');
    expect(score).toBeGreaterThan(0.5);
  });

  it('should create NativeAgenticRuntime instance if native module is compiled', () => {
    const runtime = NativeCoreBridge.createNativeRuntime('task_test_1', 10, true);
    if (NativeCoreBridge.isNativeAvailable()) {
      expect(runtime).toBeDefined();
      const state = runtime!.getState();
      expect(state.taskId).toBe('task_test_1');
      expect(state.status).toBe('Idle');
    } else {
      expect(runtime).toBeNull();
    }
  });
});
