import { vi } from 'vitest';

export const setMouseDelay = vi.fn();
export const setKeyboardDelay = vi.fn();
export const getMousePos = vi.fn(() => ({ x: 100, y: 100 }));
export const moveMouse = vi.fn();
export const mouseClick = vi.fn();
