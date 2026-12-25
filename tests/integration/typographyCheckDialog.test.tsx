// @vitest-environment jsdom

import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TypographyCheckDialog } from '../../src/components/dialogs/TypographyCheckDialog';
import {
  DEFAULT_TYPOGRAPHY_RULES,
  type TypographyFixPlan,
  type TypographyIssue,
  type TypographyRuleId,
} from '../../src/core/markdown/typography';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

interface StatefulDialogProps {
  markdown: string;
  initialEnabled?: boolean;
  initialRules?: Record<TypographyRuleId, boolean>;
  initialCheckCodeBlocks?: boolean;
  onJump?: (issue: TypographyIssue) => void;
  onApply?: (plan: TypographyFixPlan) => boolean;
  onToggleEnabledSpy?: (enabled: boolean) => void;
  onToggleRuleSpy?: (ruleId: TypographyRuleId, enabled: boolean) => void;
  onToggleCheckCodeBlocksSpy?: (enabled: boolean) => void;
}

function StatefulDialog({
  markdown,
  initialEnabled = true,
  initialRules = DEFAULT_TYPOGRAPHY_RULES,
  initialCheckCodeBlocks = false,
  onJump = () => undefined,
  onApply = () => true,
  onToggleEnabledSpy,
  onToggleRuleSpy,
  onToggleCheckCodeBlocksSpy,
}: StatefulDialogProps) {
  const [enabled, setEnabled] = useState(initialEnabled);
  const [rules, setRules] = useState<Record<TypographyRuleId, boolean>>({
    ...initialRules,
  });
  const [checkCodeBlocks, setCheckCodeBlocks] = useState(initialCheckCodeBlocks);
  return createElement(TypographyCheckDialog, {
    open: true,
    markdown,
    typographyEnabled: enabled,
    rules,
    checkCodeBlocks,
    onToggleEnabled: (value) => {
      onToggleEnabledSpy?.(value);
      setEnabled(value);
    },
    onToggleRule: (ruleId, value) => {
      onToggleRuleSpy?.(ruleId, value);
      setRules((previous) => ({ ...previous, [ruleId]: value }));
    },
    onToggleCheckCodeBlocks: (value) => {
      onToggleCheckCodeBlocksSpy?.(value);
      setCheckCodeBlocks(value);
    },
    onClose: () => undefined,
    onJump,
    onApply,
  });
}

async function waitUntil(predicate: () => boolean, timeoutMs = 4000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Timed out waiting for condition');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
}

function mountRoot(): { container: HTMLElement; root: Root } {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  return { container, root };
}

function findButtonByText(container: HTMLElement, text: string): HTMLButtonElement {
  const buttons = Array.from(container.querySelectorAll('button')) as HTMLButtonElement[];
  const button = buttons.find((item) => item.textContent?.includes(text));
  if (!button) throw new Error(`Button not found: ${text}`);
  return button;
}

function findRuleToggleInput(container: HTMLElement, text: string): HTMLInputElement {
  const labels = Array.from(
    container.querySelectorAll('.typography-rule-toggle'),
  ) as HTMLElement[];
  const label = labels.find((item) => item.textContent?.includes(text));
  if (!label) throw new Error(`Rule toggle not found: ${text}`);
  const input = label.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
  if (!input) throw new Error(`Rule toggle input not found: ${text}`);
  return input;
}

async function mountDialog(props: StatefulDialogProps) {
  const { container, root } = mountRoot();
  const onJump = vi.fn();
  const onApply = vi.fn(() => true);
  const onToggleEnabledSpy = vi.fn();
  const onToggleRuleSpy = vi.fn();
  const onToggleCheckCodeBlocksSpy = vi.fn();
  await act(async () => {
    root.render(
      createElement(StatefulDialog, {
        ...props,
        onJump,
        onApply,
        onToggleEnabledSpy,
        onToggleRuleSpy,
        onToggleCheckCodeBlocksSpy,
      }),
    );
  });
  return {
    container,
    root,
    onJump,
    onApply,
    onToggleEnabledSpy,
    onToggleRuleSpy,
    onToggleCheckCodeBlocksSpy,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
});

describe('TypographyCheckDialog', () => {
  it('lists issues with rule, location, snippet, filters and locates on click', async () => {
    const markdown = '你好,世界\n中文English\n“未闭合';
    const { container, onJump } = await mountDialog({ markdown });

    await waitUntil(() => container.textContent?.includes('发现 3 个问题') ?? false);
    expect(container.textContent).toContain('可自动修正 2 处');
    expect(container.textContent).toContain('中文语境使用半角标点');
    expect(container.textContent).toContain('第 1 行 · 第 3 列');
    expect(container.textContent).toContain('可自动修正：改为「，」');
    expect(container.textContent).toContain('中文English');
    expect(container.textContent).toContain('引号/括号不配对');

    const filterButton = findButtonByText(container, '引号/括号不配对 (1)');
    await act(async () => {
      filterButton.click();
    });
    expect(container.querySelectorAll('.typography-issue')).toHaveLength(1);
    expect(container.textContent).toContain('“未闭合');

    const mainButton = container.querySelector(
      '.typography-issue-main',
    ) as HTMLButtonElement | null;
    expect(mainButton).not.toBeNull();
    await act(async () => {
      mainButton?.click();
    });
    expect(onJump).toHaveBeenCalledTimes(1);
    expect(onJump.mock.calls[0][0]).toMatchObject({
      ruleId: 'unpaired-quotes',
      line: 3,
    });
  });

  it('shows a clean empty state and skips scanning when the total switch is off', async () => {
    const clean = await mountDialog({
      markdown: '中文 English。\n\n你好，世界。',
    });
    await waitUntil(() => clean.container.textContent?.includes('未发现排版问题') ?? false);
    expect(clean.container.querySelector('.health-empty')?.textContent).toContain(
      '未发现排版问题',
    );
    expect(clean.container.querySelectorAll('.typography-issue')).toHaveLength(0);

    const disabled = await mountDialog({
      markdown: '你好,世界',
      initialEnabled: false,
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    expect(disabled.container.textContent).toContain('排版体检总开关已关闭');
    expect(disabled.container.querySelectorAll('.typography-issue')).toHaveLength(0);
    expect(disabled.container.querySelector('.health-status')).toBeNull();
    expect(disabled.container.querySelector('.health-notice')).toBeNull();

    await act(async () => {
      findButtonByText(disabled.container, '规则设置').click();
    });
    const enabledInput = findRuleToggleInput(disabled.container, '启用排版体检');
    expect(enabledInput.checked).toBe(false);
    await act(async () => {
      enabledInput.click();
    });
    expect(disabled.onToggleEnabledSpy).toHaveBeenCalledWith(true);
    await waitUntil(() => disabled.container.textContent?.includes('发现 1 个问题') ?? false);
  });

  it('persists rule switches and rescans when toggled', async () => {
    const { container, onToggleRuleSpy } = await mountDialog({
      markdown: '你好\u3000世界\n\n中文English',
    });
    await waitUntil(() => container.textContent?.includes('发现 1 个问题') ?? false);

    await act(async () => {
      findButtonByText(container, '规则设置').click();
    });
    const whitespaceInput = findRuleToggleInput(container, '空格混用或行尾空白');
    expect(whitespaceInput.checked).toBe(false);
    await act(async () => {
      whitespaceInput.click();
    });
    expect(onToggleRuleSpy).toHaveBeenCalledWith('spacing-whitespace', true);
    await waitUntil(() => container.textContent?.includes('发现 2 个问题') ?? false);

    const spacingInput = findRuleToggleInput(container, '中英文/数字间缺少空格');
    await act(async () => {
      spacingInput.click();
    });
    expect(onToggleRuleSpy).toHaveBeenCalledWith('cjk-latin-spacing', false);
    await waitUntil(() => container.textContent?.includes('发现 1 个问题') ?? false);
  });

  it('checks code blocks only when explicitly enabled', async () => {
    const { container, onToggleCheckCodeBlocksSpy } = await mountDialog({
      markdown: '```\n中文English\n```',
    });
    await waitUntil(() => container.textContent?.includes('未发现排版问题') ?? false);

    await act(async () => {
      findButtonByText(container, '规则设置').click();
    });
    const codeInput = findRuleToggleInput(container, '检查代码块与行内代码');
    expect(codeInput.checked).toBe(false);
    await act(async () => {
      codeInput.click();
    });
    expect(onToggleCheckCodeBlocksSpy).toHaveBeenCalledWith(true);
    await waitUntil(() => container.textContent?.includes('发现 1 个问题') ?? false);
    expect(container.textContent).toContain('中英文/数字间缺少空格');
  });

  it('previews a diff, applies selected or all safe fixes, and cancels without changes', async () => {
    const markdown = '你好,世界。中文English。真的！！';
    const { container, onApply } = await mountDialog({ markdown });
    await waitUntil(() => container.textContent?.includes('发现 3 个问题') ?? false);
    expect(container.textContent).toContain('可自动修正 2 处');

    await act(async () => {
      findButtonByText(container, '一键修正全部安全项 (2)').click();
    });
    expect(container.textContent).toContain('将修正 2 处问题');
    expect(container.textContent).toContain('另有 1 处仅提示项不会自动修改');
    const removedTexts = Array.from(
      container.querySelectorAll('.history-diff-line.removed .history-diff-text'),
    ).map((node) => node.textContent);
    const addedTexts = Array.from(
      container.querySelectorAll('.history-diff-line.added .history-diff-text'),
    ).map((node) => node.textContent);
    expect(removedTexts).toContain('你好,世界。中文English。真的！！');
    expect(addedTexts).toContain('你好，世界。中文 English。真的！！');

    await act(async () => {
      findButtonByText(container, '取消').click();
    });
    expect(container.querySelector('.typography-preview-diff')).toBeNull();
    expect(onApply).not.toHaveBeenCalled();

    const firstCheck = container.querySelector(
      '.typography-issue-check',
    ) as HTMLInputElement | null;
    expect(firstCheck).not.toBeNull();
    await act(async () => {
      firstCheck?.click();
    });
    await act(async () => {
      findButtonByText(container, '修正选中项 (1)').click();
    });
    expect(container.textContent).toContain('将修正 1 处问题');
    await act(async () => {
      findButtonByText(container, '应用修正').click();
    });
    expect(onApply).toHaveBeenCalledTimes(1);
    const selectedPlan = onApply.mock.calls[0][0] as TypographyFixPlan;
    expect(selectedPlan.affectedIssues).toBe(1);
    expect(selectedPlan.fixedText).toBe('你好，世界。中文English。真的！！');
    expect(container.querySelector('.typography-preview-diff')).toBeNull();

    await act(async () => {
      findButtonByText(container, '一键修正全部安全项 (2)').click();
    });
    await act(async () => {
      findButtonByText(container, '应用修正').click();
    });
    expect(onApply).toHaveBeenCalledTimes(2);
    const allPlan = onApply.mock.calls[1][0] as TypographyFixPlan;
    expect(allPlan.affectedIssues).toBe(2);
    expect(allPlan.fixedText).toBe('你好，世界。中文 English。真的！！');
    expect(allPlan.skippedIssueIds).toHaveLength(1);
  });

  it('cancels an in-flight scan and rescans on demand', async () => {
    const { container, root } = mountRoot();
    const onJump = vi.fn();
    const onApply = vi.fn(() => true);
    act(() => {
      root.render(
        createElement(StatefulDialog, {
          markdown: '中文English\n'.repeat(800),
          onJump,
          onApply,
        }),
      );
    });
    expect(container.querySelector('.health-status')).not.toBeNull();
    const cancelButton = findButtonByText(container, '取消扫描');
    act(() => {
      cancelButton.click();
    });
    await waitUntil(() => container.textContent?.includes('扫描已取消') ?? false);
    expect(container.querySelector('.health-status')).toBeNull();

    await act(async () => {
      findButtonByText(container, '重新扫描').click();
    });
    await waitUntil(
      () =>
        container.querySelector('.health-status') === null &&
        !container.textContent?.includes('扫描已取消') &&
        container.textContent?.includes('发现 800 个问题') === true,
      8000,
    );
    expect(container.querySelectorAll('.typography-issue').length).toBeGreaterThan(0);
  });
});
