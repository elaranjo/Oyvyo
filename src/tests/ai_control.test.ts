import { describe, expect, it, vi, beforeEach } from 'vitest';
import { AIControl } from '../ai/ai_control_mode';

function makeRobotMock() {
  return {
    setMouseDelay: vi.fn(),
    setKeyboardDelay: vi.fn(),
    getMousePos: vi.fn(() => ({ x: 100, y: 100 })),
    moveMouse: vi.fn(),
    mouseClick: vi.fn(),
  };
}

function makeRobotControl() {
  return new AIControl(makeRobotMock());
}

describe('AIControl', () => {
  let control: AIControl;

  beforeEach(() => {
    control = new AIControl();
  });

  it('defaults to USER mode', () => {
    expect(control.getMode()).toBe('USER');
  });

  it('setMode/getMode round-trip', () => {
    control.setMode('AI');
    expect(control.getMode()).toBe('AI');
    control.setMode('USER');
    expect(control.getMode()).toBe('USER');
  });

  it('moveMouseRel throws a clear error when robotjs is not initialized', () => {
    expect(() => control.moveMouseRel(10, 20)).toThrow(/robotjs não inicializado/);
  });

  it('click throws a clear error when robotjs is not initialized', () => {
    expect(() => control.click('left')).toThrow(/robotjs não inicializado/);
  });

  it('initVirtualDevices keeps an already-injected robot', async () => {
    const injected = makeRobotControl();
    await injected.initVirtualDevices();
    expect(() => injected.moveMouseRel(10, 20)).not.toThrow();
  });

  it('moveMouseRel delegates to robotjs when initialized', () => {
    const robot = makeRobotMock();
    const injected = new AIControl(robot);
    injected.moveMouseRel(10, 20);
    expect(robot.getMousePos).toHaveBeenCalled();
    expect(robot.moveMouse).toHaveBeenCalledWith(110, 120);
  });

  it('click delegates to robotjs when initialized', () => {
    const robot = makeRobotMock();
    const injected = new AIControl(robot);
    injected.click('right');
    expect(robot.mouseClick).toHaveBeenCalledWith('right');
  });

  it('logs only a safe error category when a native mouse command fails', () => {
    const marker = 'PRIVATE-ROBOT-ERROR-MARKER';
    const error = new Error(`failed at https://example.test/?token=${marker}`);
    const robot = makeRobotMock();
    robot.getMousePos.mockImplementation(() => { throw error; });
    const injected = new AIControl(robot);
    const warn = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    injected.moveMouseRel(1, 1);

    expect(warn).toHaveBeenCalledWith('[AIControl] moveMouseRel failed', 'Error');
    expect(JSON.stringify(warn.mock.calls)).not.toContain(marker);
    warn.mockRestore();
  });

  it('shutdown clears the robot reference', async () => {
    const injected = makeRobotControl();
    await injected.shutdown();
    expect(() => injected.moveMouseRel(1, 1)).toThrow(/robotjs não inicializado/);
  });
});
