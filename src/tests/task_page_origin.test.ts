import { describe, expect, it } from 'vitest';
import { taskPageOrigin } from '../core/task_page_origin';

describe('task page origin wire format', () => {
  it.each([
    ['oyvyo://newtab/', 'oyvyo://newtab'],
    ['HTTPS://Example.com/path?q=1', 'https://example.com'],
    ['https://user:secret@example.com/path', 'https://example.com'],
    ['about:blank', ''],
  ])('normalizes %s like the Rust sidecar', (url, expected) => {
    expect(taskPageOrigin(url)).toBe(expected);
  });
});
