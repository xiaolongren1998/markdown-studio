// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HealthCheckDialog } from '../../src/components/dialogs/HealthCheckDialog';
import { documentHealthService } from '../../src/services/health-service/documentHealthService';
import type {
  DocumentHealthIssue,
  DocumentHealthReport,
  DocumentHealthStats,
} from '../../src/features/health/documentHealth';

vi.mock('../../src/services/health-service/documentHealthService', () => ({
  documentHealthService: {
    isDesktop: vi.fn(),
    scanDocument: vi.fn(),
    scanWorkspace: vi.fn(),
  },
}));

const scanDocumentMock = vi.mocked(documentHealthService.scanDocument);
const scanWorkspaceMock = vi.mocked(documentHealthService.scanWorkspace);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

const baseStats: DocumentHealthStats = {
  scannedDocuments: 1,
  skippedLargeDocuments: 0,
  skippedUnreadableDocuments: 0,
  skippedOverLimitDocuments: 0,
  scannedLinks: 2,
  scannedImages: 1,
  truncated: false,
  cancelled: false,
};

function makeReport(
  issues: DocumentHealthIssue[],
  stats: Partial<DocumentHealthStats> = {},
): DocumentHealthReport {
  return { issues, stats: { ...baseStats, ...stats } };
}

function makeIssue(overrides: Partial<DocumentHealthIssue>): DocumentHealthIssue {
  return {
    id: 'issue-1',
    kind: 'broken-link',
    severity: 'error',
    filePath: 'C:\\docs\\guide.md',
    line: 3,
    message: '链接目标不存在：./missing.md',
    relatedPath: 'C:\\docs\\missing.md',
    fixHint: '请检查相对路径与文件名。',
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  scanDocumentMock.mockResolvedValue(makeReport([]));
  scanWorkspaceMock.mockResolvedValue(makeReport([]));
});

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
});

async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function mountDialog(props: Partial<Parameters<typeof HealthCheckDialog>[0]> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  const onClose = vi.fn();
  const onJump = vi.fn();
  await act(async () => {
    root.render(
      createElement(HealthCheckDialog, {
        open: true,
        filePath: 'C:\\docs\\guide.md',
        markdown: '# Guide',
        workspacePath: 'C:\\docs',
        openDocuments: [],
        onClose,
        onJump,
        ...props,
      }),
    );
  });
  await flush();
  return { container, onClose, onJump };
}

describe('HealthCheckDialog', () => {
  it('scans the active document, lists issues with location and jumps on click', async () => {
    const broken = makeIssue({ id: 'broken' });
    const compat = makeIssue({
      id: 'compat',
      kind: 'markdown-compat',
      severity: 'warning',
      line: 5,
      message: '检测到原始 HTML 节点：请确认切回 WYSIWYG 后未被静默丢弃。',
      relatedPath: null,
      fixHint: '这是当前解析器的兼容性提醒。',
    });
    scanDocumentMock.mockResolvedValue(makeReport([broken, compat]));

    const { container, onJump } = await mountDialog();

    expect(scanDocumentMock).toHaveBeenCalledWith(
      expect.objectContaining({
        filePath: 'C:\\docs\\guide.md',
        markdown: '# Guide',
        workspacePath: 'C:\\docs',
      }),
    );
    expect(container.textContent).toContain('已检查 1 个文档');
    expect(container.textContent).toContain('发现 2 个问题');
    expect(container.textContent).toContain('guide.md · 第 3 行');
    expect(container.textContent).toContain('链接目标不存在：./missing.md');
    expect(container.textContent).toContain('建议：请检查相对路径与文件名。');

    const issueButtons = Array.from(container.querySelectorAll('.health-issue')) as HTMLElement[];
    expect(issueButtons).toHaveLength(2);
    await act(async () => {
      issueButtons[0].click();
    });
    expect(onJump).toHaveBeenCalledWith(broken);
  });

  it('filters issues by kind and keeps unused images non-navigable', async () => {
    const broken = makeIssue({ id: 'broken' });
    const compat = makeIssue({
      id: 'compat',
      kind: 'markdown-compat',
      severity: 'warning',
      line: 1,
      message: '检测到 YAML Front Matter',
    });
    const unused = makeIssue({
      id: 'unused',
      kind: 'unused-image',
      severity: 'info',
      filePath: 'C:\\docs\\assets\\unused.png',
      line: 0,
      message: '未检测到引用的图片资产：assets/unused.png',
      relatedPath: null,
    });
    scanDocumentMock.mockResolvedValue(makeReport([broken, compat, unused]));

    const { container } = await mountDialog();

    const unusedRow = Array.from(container.querySelectorAll('.health-issue')).find((element) =>
      element.textContent?.includes('assets/unused.png'),
    );
    expect(unusedRow?.tagName).toBe('DIV');
    expect(container.querySelectorAll('.health-filters button')).toHaveLength(5);

    const filterButtons = Array.from(container.querySelectorAll('.health-filters button')) as HTMLButtonElement[];
    const compatFilter = filterButtons.find((button) => button.textContent === '兼容性提醒 (1)');
    expect(compatFilter).toBeTruthy();
    await act(async () => {
      compatFilter?.click();
    });
    const filteredRows = Array.from(container.querySelectorAll('.health-issue'));
    expect(filteredRows).toHaveLength(1);
    expect(filteredRows[0].textContent).toContain('YAML Front Matter');

    const allFilter = filterButtons.find((button) => button.textContent === '全部 (3)');
    await act(async () => {
      allFilter?.click();
    });
    expect(container.querySelectorAll('.health-issue')).toHaveLength(3);
  });

  it('shows an explicit empty state when no issues are found', async () => {
    scanDocumentMock.mockResolvedValue(makeReport([], { scannedDocuments: 2 }));

    const { container } = await mountDialog();

    expect(container.querySelector('.health-empty')?.textContent).toContain('未发现问题');
    expect(container.textContent).toContain('已检查 2 个文档');
    expect(container.querySelectorAll('.health-issue')).toHaveLength(0);
  });

  it('renders a readable error when the scan fails', async () => {
    scanDocumentMock.mockRejectedValue(new Error('读取文档失败：权限不足'));

    const { container } = await mountDialog();

    expect(container.querySelector('.health-error')?.textContent).toContain('读取文档失败：权限不足');
    expect(container.querySelector('.health-list')).toBeNull();
  });

  it('explains that an unsaved document cannot be checked', async () => {
    const { container } = await mountDialog({ filePath: null, workspacePath: '' });

    expect(scanDocumentMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain('当前文档尚未保存到磁盘');
  });

  it('runs a cancellable workspace scan with progress and skipped-item notices', async () => {
    let resolveScan: ((report: DocumentHealthReport) => void) | null = null;
    scanWorkspaceMock.mockImplementation(
      (input) =>
        new Promise<DocumentHealthReport>((resolve) => {
          input.onProgress?.(1, 2);
          resolveScan = resolve;
          input.signal?.addEventListener('abort', () => {
            resolve(makeReport([], { cancelled: true }));
          });
        }),
    );

    const { container } = await mountDialog();
    expect(scanDocumentMock).toHaveBeenCalledTimes(1);

    const scopeButtons = Array.from(container.querySelectorAll('.health-scope-tabs button')) as HTMLButtonElement[];
    const workspaceButton = scopeButtons.find((button) => button.textContent === '当前工作区');
    await act(async () => {
      workspaceButton?.click();
    });
    await flush();

    expect(scanWorkspaceMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('正在扫描工作区');
    expect(container.textContent).toContain('已处理 1/2 个文档');

    const cancelButton = Array.from(container.querySelectorAll('.health-toolbar-actions button')).find(
      (button) => button.textContent === '取消扫描',
    ) as HTMLButtonElement | undefined;
    expect(cancelButton).toBeTruthy();
    await act(async () => {
      cancelButton?.click();
    });
    await flush();

    expect(container.textContent).toContain('扫描已取消');
    // The pending promise was already resolved by the abort listener; resolving is harmless if unused.
    resolveScan?.(makeReport([]));
  });

  it('shows skipped-item and truncation notices from the workspace report', async () => {
    scanWorkspaceMock.mockResolvedValue(
      makeReport([makeIssue({ id: 'unused', kind: 'unused-image', line: 0, filePath: 'C:\\docs\\assets\\a.png', message: '未检测到引用的图片资产：assets/a.png' })], {
        scannedDocuments: 2,
        skippedLargeDocuments: 1,
        skippedUnreadableDocuments: 2,
        skippedOverLimitDocuments: 3,
        truncated: true,
      }),
    );

    const { container } = await mountDialog({ filePath: null, workspacePath: 'C:\\docs' });
    await flush();

    // With no active document, the workspace scope is selected by default.
    expect(scanWorkspaceMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('已跳过 1 个超过 5 MiB 的文档');
    expect(container.textContent).toContain('有 2 个文档无法读取');
    expect(container.textContent).toContain('已跳过 3 个文档');
    expect(container.textContent).toContain('问题数量达到上限，结果已截断');
  });

  it('renders nothing while closed and does not scan', async () => {
    const { container } = await mountDialog({ open: false });

    expect(container.innerHTML).toBe('');
    expect(scanDocumentMock).not.toHaveBeenCalled();
    expect(scanWorkspaceMock).not.toHaveBeenCalled();
  });
});
