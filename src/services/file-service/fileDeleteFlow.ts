import type { ConfirmDialogOptions } from '../../components/dialogs/appDialogStore';
import type { EntryDeleteOutcome } from './fileService';

export interface DeleteEntryFlowInput {
  name: string;
  path: string;
  isDir: boolean;
  /** Overrides the default 文件 / 文件夹 wording (for example 图片). */
  kindLabel?: string;
  affectedTabCount: number;
  dirtyTabCount: number;
}

export interface DeleteEntryFlowDeps {
  confirm: (options: ConfirmDialogOptions) => Promise<boolean>;
  moveToTrash: (path: string) => Promise<EntryDeleteOutcome>;
  deletePermanently: (path: string) => Promise<unknown>;
  /**
   * Errors thrown by moveToTrash that must abort with an error instead of
   * offering permanent deletion (for example reference or path validation).
   */
  isBlockingError?: (error: unknown) => boolean;
}

function describeError(error: unknown, fallback: string): string {
  if (error instanceof Error) {
    return error.message || fallback;
  }
  if (typeof error === 'string' && error.trim()) {
    return error.trim();
  }
  return fallback;
}

export type DeleteEntryFlowResult =
  | { status: 'cancelled' }
  | { status: 'trashed' }
  | { status: 'permanent' }
  | { status: 'failed'; message: string };

export async function runDeleteEntryFlow(
  input: DeleteEntryFlowInput,
  deps: DeleteEntryFlowDeps,
): Promise<DeleteEntryFlowResult> {
  const kindLabel = input.kindLabel ?? (input.isDir ? '文件夹' : '文件');
  const tabNotice =
    input.affectedTabCount > 0
      ? `\n\n将同时关闭 ${input.affectedTabCount} 个已打开的文档，其中 ${input.dirtyTabCount} 个存在未保存修改。`
      : '';

  const confirmed = await deps.confirm({
    title: '移到回收站',
    message: `确定要将${kindLabel}「${input.name}」移到系统回收站吗？稍后可在系统回收站中还原。${tabNotice}`,
    confirmLabel: '移到回收站',
    danger: true,
  });
  if (!confirmed) return { status: 'cancelled' };

  let outcome: EntryDeleteOutcome;
  try {
    outcome = await deps.moveToTrash(input.path);
  } catch (error) {
    if (deps.isBlockingError?.(error)) {
      return { status: 'failed', message: describeError(error, '无法删除该项目') };
    }
    outcome = {
      status: 'failed',
      path: input.path,
      errorKind: 'failed',
      message: describeError(error, '移入回收站时发生未知错误'),
    };
  }

  if (outcome.status === 'trashed') return { status: 'trashed' };
  if (outcome.status === 'permanent') return { status: 'permanent' };

  const reason = outcome.message?.trim() || '系统回收站不可用或移入失败';
  const confirmPermanent = await deps.confirm({
    title: '无法移到回收站',
    message: `无法将${kindLabel}「${input.name}」移到回收站：${reason}\n\n文件目前仍保留在原位置。是否改为永久删除？永久删除后无法从回收站还原。${tabNotice}`,
    confirmLabel: '永久删除',
    cancelLabel: '取消',
    danger: true,
  });
  if (!confirmPermanent) return { status: 'cancelled' };

  try {
    await deps.deletePermanently(input.path);
    return { status: 'permanent' };
  } catch (error) {
    return {
      status: 'failed',
      message: describeError(error, '永久删除失败'),
    };
  }
}
