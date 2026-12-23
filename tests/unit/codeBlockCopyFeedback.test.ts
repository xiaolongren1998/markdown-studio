// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCodeBlockCopyFeedback, type CodeBlockCopyFeedback } from '../../src/features/editor/codeBlockCopyFeedback';

function setup() {
  const root = document.createElement('div');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'copy-button';
  button.innerHTML = '<span class="icon">copy</span>Copy';
  button.setAttribute('title', 'Copy code');
  root.append(button);
  document.body.append(root);
  return { root, button };
}

describe('codeBlockCopyFeedback', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('shows a copied state when onCopy is called after a click', () => {
    const { root, button } = setup();
    const feedback = createCodeBlockCopyFeedback({ root });

    button.click();
    feedback.onCopy();

    expect(button.dataset.copyState).toBe('copied');
    expect(button.textContent).toBe('✓已复制');
    expect(button.getAttribute('title')).toBe('已复制到剪贴板');

    vi.advanceTimersByTime(1600);
    expect(button.dataset.copyState).toBeUndefined();
    expect(button.innerHTML).toBe('<span class="icon">copy</span>Copy');
    expect(button.getAttribute('title')).toBe('Copy code');
    feedback.destroy();
  });

  it('shows a failure state when onCopy is never called', () => {
    const { root, button } = setup();
    const feedback = createCodeBlockCopyFeedback({ root });

    button.click();
    vi.advanceTimersByTime(600);

    expect(button.dataset.copyState).toBe('failed');
    expect(button.textContent).toBe('!复制失败');
    expect(button.getAttribute('title')).toBe('复制失败，请重试');

    vi.advanceTimersByTime(1600);
    expect(button.dataset.copyState).toBeUndefined();
    expect(button.innerHTML).toBe('<span class="icon">copy</span>Copy');
    feedback.destroy();
  });

  it('ignores clicks outside copy buttons and other roots', () => {
    const { root, button } = setup();
    const other = document.createElement('button');
    root.append(other);
    const feedback = createCodeBlockCopyFeedback({ root });

    other.click();
    feedback.onCopy();
    expect(button.dataset.copyState).toBeUndefined();

    const outside = document.createElement('button');
    outside.className = 'copy-button';
    document.body.append(outside);
    outside.click();
    feedback.onCopy();
    expect(outside.dataset.copyState).toBeUndefined();

    feedback.destroy();
  });

  it('restores active button state on destroy', () => {
    const { root, button } = setup();
    const feedback = createCodeBlockCopyFeedback({ root });

    button.click();
    feedback.onCopy();
    expect(button.dataset.copyState).toBe('copied');
    feedback.destroy();

    expect(button.dataset.copyState).toBeUndefined();
    expect(button.innerHTML).toBe('<span class="icon">copy</span>Copy');
  });
});
