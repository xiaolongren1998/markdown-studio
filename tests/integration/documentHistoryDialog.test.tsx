// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DocumentHistoryDialog } from '../../src/components/dialogs/DocumentHistoryDialog';
import { documentHistoryService } from '../../src/services/history-service/documentHistoryService';

vi.mock('../../src/services/history-service/documentHistoryService', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('../../src/services/history-service/documentHistoryService')
  >();
  return {
    ...actual,
    documentHistoryService: {
      ...actual.documentHistoryService,
      list: vi.fn(),
      read: vi.fn(),
    },
  };
});

const listMock = vi.mocked(documentHistoryService.list);
const readMock = vi.mocked(documentHistoryService.read);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const entries = [
  {
    id: '200-1',
    documentKey: 'key',
    filePath: 'C:\\docs\\guide.md',
    fileName: 'guide.md',
    createdAt: 1_700_000_200,
    sizeBytes: 2048,
    contentHash: 'hash-2',
    reason: 'save',
  },
  {
    id: '100-1',
    documentKey: 'key',
    filePath: 'C:\\docs\\guide.md',
    fileName: 'guide.md',
    createdAt: 1_700_000_100,
    sizeBytes: 512,
    contentHash: 'hash-1',
    reason: 'external-reload',
  },
];

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

beforeEach(() => {
  listMock.mockReset();
  readMock.mockReset();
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

async function mountDialog(props: Partial<Parameters<typeof DocumentHistoryDialog>[0]> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  const onClose = vi.fn();
  const onRestore = vi.fn(async () => undefined);
  const onSaveAs = vi.fn(async () => undefined);
  await act(async () => {
    root.render(
      createElement(DocumentHistoryDialog, {
        open: true,
        filePath: 'C:\\docs\\guide.md',
        currentContent: 'title\nnew line\nbody',
        onClose,
        onRestore,
        onSaveAs,
        ...props,
      }),
    );
  });
  await flush();
  return { container, onClose, onRestore, onSaveAs };
}

function mockContents(contents: Record<string, string>) {
  readMock.mockImplementation(async (id: string) => {
    const value = contents[id];
    if (value === undefined) throw new Error(`missing snapshot ${id}`);
    return value;
  });
}

describe('DocumentHistoryDialog', () => {
  it('lists snapshots and previews the latest one automatically', async () => {
    listMock.mockResolvedValue(entries);
    mockContents({
      '200-1': 'title\nnew line\nbody',
      '100-1': 'title\nold line\nbody',
    });

    const { container } = await mountDialog();

    expect(listMock).toHaveBeenCalledWith('C:\\docs\\guide.md');
    const items = Array.from(container.querySelectorAll('.history-item')) as HTMLButtonElement[];
    expect(items).toHaveLength(2);
    expect(items[0].classList.contains('selected')).toBe(true);
    expect(container.textContent).toContain('保存');
    expect(container.textContent).toContain('外部重载前');
    const previewTab = container.querySelectorAll('.history-preview-tabs button')[0] as HTMLButtonElement;
    await act(async () => {
      previewTab.click();
    });
    expect(container.querySelector('.history-content')?.textContent).toBe('title\nnew line\nbody');
  });

  it('compares the selected snapshot with its previous version by default', async () => {
    listMock.mockResolvedValue(entries);
    mockContents({
      '200-1': 'title\nnew line\nbody',
      '100-1': 'title\nold line\nbody',
    });

    const { container } = await mountDialog({ currentContent: 'title\nnew line\nbody' });

    const previousTab = container.querySelectorAll('.history-preview-tabs button')[1] as HTMLButtonElement;
    expect(previousTab.classList.contains('active')).toBe(true);
    expect(container.querySelector('.history-diff-summary')?.textContent).toContain(
      '+1 / -1（相较上一版本）',
    );
    const removed = container.querySelector('.history-diff-line.removed');
    const added = container.querySelector('.history-diff-line.added');
    expect(removed?.textContent).toContain('old line');
    expect(added?.textContent).toContain('new line');
  });

  it('switches to comparing with current document content', async () => {
    listMock.mockResolvedValue(entries);
    mockContents({
      '200-1': 'title\nold line\nbody',
      '100-1': 'title\nold line\nbody',
    });

    const { container } = await mountDialog({ currentContent: 'title\nnew line\nbody' });

    const currentTab = container.querySelectorAll('.history-preview-tabs button')[2] as HTMLButtonElement;
    await act(async () => {
      currentTab.click();
    });

    expect(currentTab.classList.contains('active')).toBe(true);
    expect(container.querySelector('.history-diff-summary')?.textContent).toContain('+1 / -1');
    const removed = container.querySelector('.history-diff-line.removed');
    const added = container.querySelector('.history-diff-line.added');
    expect(removed?.textContent).toContain('old line');
    expect(added?.textContent).toContain('new line');
  });

  it('explains that the oldest snapshot has no earlier version to compare', async () => {
    listMock.mockResolvedValue(entries);
    mockContents({
      '200-1': 'title\nnew line\nbody',
      '100-1': 'title\nold line\nbody',
    });

    const { container } = await mountDialog();
    const items = Array.from(container.querySelectorAll('.history-item')) as HTMLButtonElement[];
    await act(async () => {
      items[1].click();
    });
    await flush();

    expect(container.querySelector('.history-diff-summary')?.textContent).toBe('最早快照');
    expect(container.textContent).toContain('这是最早的历史快照');
  });

  it('reports identical content when comparing with an unchanged current document', async () => {
    const currentContent = 'title\nnew line\nbody';
    listMock.mockResolvedValue([entries[0]]);
    mockContents({ '200-1': currentContent });

    const { container } = await mountDialog({ currentContent });
    const currentTab = container.querySelectorAll('.history-preview-tabs button')[2] as HTMLButtonElement;
    await act(async () => {
      currentTab.click();
    });

    expect(container.querySelector('.history-diff-summary')?.textContent).toBe('与当前文档一致');
  });

  it('restores the selected snapshot and closes on success', async () => {
    listMock.mockResolvedValue(entries);
    readMock.mockResolvedValue('title\nold line\nbody');

    const { container, onRestore, onClose } = await mountDialog();
    readMock.mockResolvedValue('older snapshot');

    const items = Array.from(container.querySelectorAll('.history-item')) as HTMLButtonElement[];
    await act(async () => {
      items[1].click();
    });
    await flush();

    const restoreBtn = container.querySelector('.history-actions .primary-btn') as HTMLButtonElement;
    await act(async () => {
      restoreBtn.click();
    });
    await flush();

    expect(onRestore).toHaveBeenCalledWith('older snapshot');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('saves the selected snapshot as a copy', async () => {
    listMock.mockResolvedValue(entries);
    readMock.mockResolvedValue('title\nold line\nbody');

    const { container, onSaveAs } = await mountDialog();
    const saveAsBtn = container.querySelector('.history-actions .secondary-btn') as HTMLButtonElement;
    await act(async () => {
      saveAsBtn.click();
    });
    await flush();

    expect(onSaveAs).toHaveBeenCalledWith('title\nold line\nbody');
  });

  it('shows empty state and keeps actions disabled when there are no snapshots', async () => {
    listMock.mockResolvedValue([]);

    const { container } = await mountDialog();

    expect(container.textContent).toContain('暂无历史快照');
    const restoreBtn = container.querySelector('.history-actions .primary-btn') as HTMLButtonElement;
    const saveAsBtn = container.querySelector('.history-actions .secondary-btn') as HTMLButtonElement;
    expect(restoreBtn.disabled).toBe(true);
    expect(saveAsBtn.disabled).toBe(true);
  });

  it('prompts for a local document when the tab has no file path', async () => {
    const { container } = await mountDialog({ filePath: null });

    expect(container.textContent).toContain('请先打开一个已保存的本地文档');
    expect(listMock).not.toHaveBeenCalled();
  });

  it('surfaces load failures', async () => {
    listMock.mockRejectedValue(new Error('历史目录不可读'));

    const { container } = await mountDialog();

    expect(container.querySelector('.history-error')?.textContent).toBe('历史目录不可读');
  });
});
