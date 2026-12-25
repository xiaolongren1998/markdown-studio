// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConflictDiffDialog } from '../../src/components/dialogs/ConflictDiffDialog';
import { fileService } from '../../src/services/file-service/fileService';

vi.mock('../../src/services/file-service/fileService', () => ({
  fileService: {
    readMarkdownFileWithMeta: vi.fn(),
  },
}));

const readMock = vi.mocked(fileService.readMarkdownFileWithMeta);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

beforeEach(() => {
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

async function mountDialog(props: Partial<Parameters<typeof ConflictDiffDialog>[0]> = {}) {
  const container = document.createElement('div');
  document.body.appendChild(container);
  mountedContainers.push(container);
  const root = createRoot(container);
  mountedRoots.push(root);
  const onClose = vi.fn();
  const onReloadDisk = vi.fn();
  const onOverwriteDisk = vi.fn();
  const onSaveAsCopy = vi.fn();
  await act(async () => {
    root.render(
      createElement(ConflictDiffDialog, {
        open: true,
        filePath: 'C:\\docs\\guide.md',
        fileName: 'guide.md',
        localContent: 'title\nexternal line\nbody',
        lastSavedAt: 1_700_000_000_000,
        actions: ['view-diff', 'save-as-copy', 'overwrite-disk', 'reload-disk'],
        onClose,
        onReloadDisk,
        onOverwriteDisk,
        onSaveAsCopy,
        ...props,
      }),
    );
  });
  await flush();
  return { container, onClose, onReloadDisk, onOverwriteDisk, onSaveAsCopy };
}

describe('ConflictDiffDialog', () => {
  it('shows disk metadata and a read-only diff against the editor version', async () => {
    readMock.mockResolvedValue({
      filePath: 'C:\\docs\\guide.md',
      content: 'title\nold disk line\nbody',
      mtime: 1_700_000_060_000,
    });

    const { container } = await mountDialog();

    expect(readMock).toHaveBeenCalledWith('C:\\docs\\guide.md');
    expect(container.textContent).toContain('磁盘版本：');
    expect(container.textContent).toContain('编辑器版本：');
    expect(container.querySelector('.history-diff-summary')?.textContent).toContain('本地新增 +1 / 删除 -1');
    expect(container.querySelector('.history-diff-line.removed')?.textContent).toContain('old disk line');
    expect(container.querySelector('.history-diff-line.added')?.textContent).toContain('external line');
    expect(container.querySelectorAll('textarea')).toHaveLength(0);
  });

  it('dispatches conflict resolution actions from the dialog footer', async () => {
    readMock.mockResolvedValue({
      filePath: 'C:\\docs\\guide.md',
      content: 'disk',
      mtime: 1_700_000_060_000,
    });

    const { container, onClose, onReloadDisk, onOverwriteDisk, onSaveAsCopy } = await mountDialog();
    const buttons = Array.from(container.querySelectorAll('.history-actions button')) as HTMLButtonElement[];
    const clickButton = async (label: string) => {
      const button = buttons.find((item) => item.textContent === label);
      expect(button).toBeTruthy();
      await act(async () => {
        button?.click();
      });
    };

    await clickButton('关闭');
    await clickButton('另存为副本...');
    await clickButton('重新加载磁盘版本');
    await clickButton('覆盖磁盘');

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSaveAsCopy).toHaveBeenCalledTimes(1);
    expect(onReloadDisk).toHaveBeenCalledTimes(1);
    expect(onOverwriteDisk).toHaveBeenCalledTimes(1);
  });

  it('surfaces disk read failures and disables reloading the missing disk version', async () => {
    readMock.mockRejectedValue(new Error('文件不存在'));

    const { container } = await mountDialog();

    expect(container.querySelector('.history-error')?.textContent).toContain('文件不存在');
    const buttons = Array.from(container.querySelectorAll('.history-actions button')) as HTMLButtonElement[];
    const reloadButton = buttons.find((item) => item.textContent === '重新加载磁盘版本') as HTMLButtonElement;
    expect(reloadButton.disabled).toBe(true);
  });

  it('renders nothing while closed and skips loading', async () => {
    readMock.mockResolvedValue({ filePath: 'C:\\docs\\guide.md', content: 'disk', mtime: 1 });

    const { container } = await mountDialog({ open: false });

    expect(container.innerHTML).toBe('');
    expect(readMock).not.toHaveBeenCalled();
  });
});
