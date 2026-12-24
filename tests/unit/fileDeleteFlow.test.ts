import { describe, expect, it, vi } from 'vitest';
import { runDeleteEntryFlow } from '../../src/services/file-service/fileDeleteFlow';
import type { EntryDeleteOutcome } from '../../src/services/file-service/fileService';

function createDeps(overrides?: {
  confirmResults?: boolean[];
  moveResult?: EntryDeleteOutcome | Error;
  permanentError?: Error;
}) {
  const confirmResults = overrides?.confirmResults ?? [true];
  let confirmIndex = 0;
  const confirm = vi.fn(async () => confirmResults[Math.min(confirmIndex++, confirmResults.length - 1)]);
  const moveToTrash = vi.fn(async (path: string): Promise<EntryDeleteOutcome> => {
    if (overrides?.moveResult instanceof Error) throw overrides.moveResult;
    return (
      overrides?.moveResult ?? {
        status: 'trashed',
        path,
        errorKind: null,
        message: null,
      }
    );
  });
  const deletePermanently = vi.fn(async (path: string) => {
    if (overrides?.permanentError) throw overrides.permanentError;
    return { status: 'permanent', path, errorKind: null, message: null };
  });
  return { confirm, moveToTrash, deletePermanently };
}

const baseInput = {
  name: 'notes.md',
  path: 'D:\\workspace\\notes.md',
  isDir: false,
  affectedTabCount: 2,
  dirtyTabCount: 1,
};

describe('runDeleteEntryFlow', () => {
  it('stops without touching the file when the first confirmation is cancelled', async () => {
    const deps = createDeps({ confirmResults: [false] });
    const result = await runDeleteEntryFlow(baseInput, deps);

    expect(result).toEqual({ status: 'cancelled' });
    expect(deps.confirm).toHaveBeenCalledTimes(1);
    expect(deps.moveToTrash).not.toHaveBeenCalled();
    expect(deps.deletePermanently).not.toHaveBeenCalled();
  });

  it('moves the entry to the recycle bin and describes open dirty tabs', async () => {
    const deps = createDeps();
    const result = await runDeleteEntryFlow(baseInput, deps);

    expect(result).toEqual({ status: 'trashed' });
    expect(deps.moveToTrash).toHaveBeenCalledWith(baseInput.path);
    expect(deps.deletePermanently).not.toHaveBeenCalled();
    const options = deps.confirm.mock.calls[0][0];
    expect(options.title).toBe('移到回收站');
    expect(options.confirmLabel).toBe('移到回收站');
    expect(options.message).toContain('系统回收站');
    expect(options.message).toContain('将同时关闭 2 个已打开的文档，其中 1 个存在未保存修改');
  });

  it('defaults to cancelling permanent deletion when the recycle bin fails', async () => {
    const deps = createDeps({
      confirmResults: [true, false],
      moveResult: {
        status: 'failed',
        path: baseInput.path,
        errorKind: 'unsupported',
        message: '当前驱动器或网络位置不支持系统回收站，文件未被删除。',
      },
    });
    const result = await runDeleteEntryFlow(baseInput, deps);

    expect(result).toEqual({ status: 'cancelled' });
    expect(deps.confirm).toHaveBeenCalledTimes(2);
    expect(deps.deletePermanently).not.toHaveBeenCalled();
    const fallback = deps.confirm.mock.calls[1][0];
    expect(fallback.title).toBe('无法移到回收站');
    expect(fallback.confirmLabel).toBe('永久删除');
    expect(fallback.cancelLabel).toBe('取消');
    expect(fallback.danger).toBe(true);
    expect(fallback.message).toContain('当前驱动器或网络位置不支持系统回收站');
    expect(fallback.message).toContain('是否改为永久删除');
  });

  it('permanently deletes only after the user explicitly confirms the fallback', async () => {
    const deps = createDeps({
      confirmResults: [true, true],
      moveResult: {
        status: 'failed',
        path: baseInput.path,
        errorKind: 'permission',
        message: '移入回收站失败：没有访问权限（错误码 5），文件未被删除。',
      },
    });
    const result = await runDeleteEntryFlow(baseInput, deps);

    expect(result).toEqual({ status: 'permanent' });
    expect(deps.deletePermanently).toHaveBeenCalledWith(baseInput.path);
  });

  it('treats a thrown recycle bin error as a failure and still asks before permanent deletion', async () => {
    const deps = createDeps({
      confirmResults: [true, false],
      moveResult: new Error('invoke rejected'),
    });
    const result = await runDeleteEntryFlow(baseInput, deps);

    expect(result).toEqual({ status: 'cancelled' });
    expect(deps.deletePermanently).not.toHaveBeenCalled();
    expect(deps.confirm.mock.calls[1][0].message).toContain('invoke rejected');
  });

  it('uses a custom kind label for image assets', async () => {
    const deps = createDeps();
    const result = await runDeleteEntryFlow(
      { ...baseInput, name: 'unused.png', isDir: false, kindLabel: '图片', affectedTabCount: 0, dirtyTabCount: 0 },
      deps,
    );

    expect(result).toEqual({ status: 'trashed' });
    const options = deps.confirm.mock.calls[0][0];
    expect(options.message).toContain('将图片「unused.png」移到系统回收站');
    expect(options.message).not.toContain('将关闭');
  });

  it('aborts without offering permanent deletion for blocking errors', async () => {
    const deps = createDeps({
      confirmResults: [true, true],
      moveResult: new Error('图片仍可能被 Markdown 文档引用，已阻止删除'),
    });
    const result = await runDeleteEntryFlow(
      { ...baseInput, name: 'used.png', isDir: false, kindLabel: '图片' },
      { ...deps, isBlockingError: () => true },
    );

    expect(result).toEqual({ status: 'failed', message: '图片仍可能被 Markdown 文档引用，已阻止删除' });
    expect(deps.confirm).toHaveBeenCalledTimes(1);
    expect(deps.deletePermanently).not.toHaveBeenCalled();
  });

  it('reports an error when permanent deletion itself fails', async () => {
    const deps = createDeps({
      confirmResults: [true, true],
      moveResult: {
        status: 'failed',
        path: baseInput.path,
        errorKind: 'permission',
        message: '没有访问权限',
      },
      permanentError: new Error('删除文件失败: 拒绝访问'),
    });
    const result = await runDeleteEntryFlow(baseInput, deps);

    expect(result).toEqual({ status: 'failed', message: '删除文件失败: 拒绝访问' });
  });
});
