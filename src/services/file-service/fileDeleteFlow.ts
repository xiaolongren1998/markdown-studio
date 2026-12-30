import type { ConfirmDialogOptions } from '../../components/dialogs/appDialogStore';
import type { EntryDeleteOutcome } from './fileService';
import { translate } from '../../i18n';
import type { Language } from '../../types/settings';

export interface DeleteEntryFlowInput {
  name: string;
  path: string;
  isDir: boolean;
  /** Overrides the default 文件 / 文件夹 wording (for example 图片). */
  kindLabel?: string;
  affectedTabCount: number;
  dirtyTabCount: number;
  language?: Language;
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
  const language = input.language ?? 'zh-CN';
  const kindLabel =
    input.kindLabel ??
    translate(language, input.isDir ? 'fileDelete.kindFolder' : 'fileDelete.kindFile');
  const tabNotice =
    input.affectedTabCount > 0
      ? translate(language, 'fileDelete.tabNotice', {
          count: input.affectedTabCount,
          dirty: input.dirtyTabCount,
        })
      : '';

  const confirmed = await deps.confirm({
    title: translate(language, 'fileDelete.titleTrash'),
    message: translate(language, 'fileDelete.messageTrash', {
      kind: kindLabel,
      name: input.name,
      notice: tabNotice,
    }),
    confirmLabel: translate(language, 'fileDelete.titleTrash'),
    danger: true,
  });
  if (!confirmed) return { status: 'cancelled' };

  let outcome: EntryDeleteOutcome;
  try {
    outcome = await deps.moveToTrash(input.path);
  } catch (error) {
    if (deps.isBlockingError?.(error)) {
      return {
        status: 'failed',
        message: describeError(error, translate(language, 'fileDelete.failedDelete')),
      };
    }
    outcome = {
      status: 'failed',
      path: input.path,
      errorKind: 'failed',
      message: describeError(error, translate(language, 'fileDelete.failedUnknownTrash')),
    };
  }

  if (outcome.status === 'trashed') return { status: 'trashed' };
  if (outcome.status === 'permanent') return { status: 'permanent' };

  const reason = outcome.message?.trim() || translate(language, 'fileDelete.trashUnavailable');
  const confirmPermanent = await deps.confirm({
    title: translate(language, 'fileDelete.titlePermanent'),
    message: translate(language, 'fileDelete.messagePermanent', {
      kind: kindLabel,
      name: input.name,
      reason,
      notice: tabNotice,
    }),
    confirmLabel: translate(language, 'fileDelete.confirmPermanent'),
    cancelLabel: translate(language, 'fileDelete.cancel'),
    danger: true,
  });
  if (!confirmPermanent) return { status: 'cancelled' };

  try {
    await deps.deletePermanently(input.path);
    return { status: 'permanent' };
  } catch (error) {
    return {
      status: 'failed',
      message: describeError(error, translate(language, 'fileDelete.failedPermanent')),
    };
  }
}
