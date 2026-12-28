// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModeSwitchPreviewDialog } from '../../src/components/dialogs/ModeSwitchPreviewDialog';
import { analyzeModeSwitchPreview } from '../../src/features/editor/modeSwitchPreview';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
  vi.unstubAllGlobals();
});

type DialogProps = Parameters<typeof ModeSwitchPreviewDialog>[0];

async function mountDialog(props: Partial<DialogProps> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  const onCancel = vi.fn();
  const onContinue = vi.fn();
  const onDontAskAgainChange = vi.fn();
  const propsWithDefaults: DialogProps = {
    open: true,
    fileName: 'guide.md',
    originalMarkdown: '# 标题',
    loading: false,
    preview: null,
    skippedLargeDocument: false,
    error: null,
    dontAskAgain: false,
    onDontAskAgainChange,
    onCancel,
    onContinue,
    ...props,
  };
  await act(async () => {
    root.render(createElement(ModeSwitchPreviewDialog, propsWithDefaults));
  });
  return { container, root, onCancel, onContinue, onDontAskAgainChange };
}

function findButton(container: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll('button')).find(
    (item) => item.textContent === label,
  );
  expect(button, `Missing button: ${label}`).toBeTruthy();
  return button as HTMLButtonElement;
}

describe('ModeSwitchPreviewDialog', () => {
  it('lists high-risk and formatting changes, toggles full diff and handles cancel/continue', async () => {
    const original = '---\ntitle: 测试\n---\n\n# 标题\n\n正文段落。';
    const target = '# 标题\n\n修改后的段落。';
    const preview = analyzeModeSwitchPreview(original, target);
    const { container, onCancel, onContinue, onDontAskAgainChange } = await mountDialog({
      originalMarkdown: original,
      preview,
    });

    expect(container.querySelector('[role="dialog"]')).not.toBeNull();
    expect(container.querySelector('.mode-switch-preview-summary')?.textContent).toContain(
      `共 ${preview.summary.itemCount} 项提示`,
    );
    expect(container.querySelector('.mode-switch-preview-item.high-risk')?.textContent).toContain(
      '高风险',
    );
    expect(container.querySelector('.mode-switch-preview-high-count')?.textContent).toContain(
      `高风险 ${preview.summary.highRiskCount} 项`,
    );

    await act(async () => {
      findButton(container, '查看完整差异').click();
    });
    expect(container.querySelector('.history-diff')).not.toBeNull();
    const removedText = Array.from(container.querySelectorAll('.history-diff-line.removed'))
      .map((line) => line.textContent)
      .join('\n');
    const addedText = Array.from(container.querySelectorAll('.history-diff-line.added'))
      .map((line) => line.textContent)
      .join('\n');
    expect(removedText).toContain('title: 测试');
    expect(addedText).toContain('修改后的段落。');
    expect(findButton(container, '收起完整差异').getAttribute('aria-expanded')).toBe('true');

    const checkbox = container.querySelector('.mode-switch-preview-skip input') as HTMLInputElement;
    await act(async () => {
      checkbox.click();
    });
    expect(onDontAskAgainChange).toHaveBeenCalledWith(true);

    await act(async () => {
      findButton(container, '取消（留在源码）').click();
      findButton(container, '继续切换').click();
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('closes safely with Escape and backdrop click', async () => {
    const preview = analyzeModeSwitchPreview('* 项目', '- 项目');
    const { container, onCancel } = await mountDialog({ preview });

    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onCancel).toHaveBeenCalledTimes(1);

    await act(async () => {
      (container.querySelector('.modal-backdrop') as HTMLElement).click();
    });
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('copies the original Markdown to the clipboard', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });
    const original = '---\ntitle: 测试\n---\n\n# 标题';
    const preview = analyzeModeSwitchPreview(original, '# 标题');
    const { container } = await mountDialog({ originalMarkdown: original, preview });

    await act(async () => {
      findButton(container, '复制原 Markdown').click();
      await Promise.resolve();
    });

    expect(writeText).toHaveBeenCalledWith(original);
    expect(container.querySelector('.mode-switch-preview-copy-status')?.textContent).toBe(
      '已复制原 Markdown',
    );
  });

  it('shows a cancellable loading state and disables continuing while computing', async () => {
    const { container, onCancel, onContinue } = await mountDialog({
      loading: true,
      originalMarkdown: '# 原始',
    });

    expect(container.querySelector('.mode-switch-preview-status')?.textContent).toContain(
      '正在计算',
    );
    const continueButton = findButton(container, '继续切换');
    expect(continueButton.disabled).toBe(true);
    await act(async () => {
      continueButton.click();
    });
    expect(onContinue).not.toHaveBeenCalled();

    await act(async () => {
      findButton(container, '取消（留在源码）').click();
    });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it('offers a large-document notice and allows continuing', async () => {
    const { container, onContinue } = await mountDialog({
      skippedLargeDocument: true,
      originalMarkdown: '# 大文档',
    });

    expect(container.querySelector('.mode-switch-preview-notice')?.textContent).toContain(
      '已跳过完整差异分析',
    );
    await act(async () => {
      findButton(container, '继续切换').click();
    });
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('surfaces preview failures while still allowing the user to continue', async () => {
    const { container, onContinue } = await mountDialog({
      error: '预览计算失败',
      originalMarkdown: '# 原始',
    });

    expect(container.querySelector('[role="alert"]')?.textContent).toContain('预览计算失败');
    const continueButton = findButton(container, '继续切换');
    expect(continueButton.disabled).toBe(false);
    await act(async () => {
      continueButton.click();
    });
    expect(onContinue).toHaveBeenCalledTimes(1);
  });

  it('renders nothing when closed', async () => {
    const { container } = await mountDialog({ open: false });
    expect(container.innerHTML).toBe('');
  });
});
