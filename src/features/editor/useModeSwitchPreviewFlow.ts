import { useCallback, useEffect, useRef, useState } from 'react';
import type { EditorMode } from '../../core/document/types';
import type { MarkdownExtensionsConfig } from '../../core/markdown/extensions';
import {
  analyzeModeSwitchPreview,
  loadModeSwitchPreviewSkip,
  saveModeSwitchPreviewSkip,
  type ModeSwitchPreview,
} from './modeSwitchPreview';
import {
  computeWysiwygTargetMarkdown,
  type WysiwygRoundTripResult,
  type WysiwygRoundTripOptions,
} from './wysiwygRoundTrip';
import { translate } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';

export interface ModeSwitchPreviewDialogState {
  open: boolean;
  loading: boolean;
  preview: ModeSwitchPreview | null;
  skippedLargeDocument: boolean;
  error: string | null;
  targetMode: EditorMode | null;
  originalMarkdown: string;
}

const CLOSED_DIALOG: ModeSwitchPreviewDialogState = {
  open: false,
  loading: false,
  preview: null,
  skippedLargeDocument: false,
  error: null,
  targetMode: null,
  originalMarkdown: '',
};

export const MODE_SWITCH_PREVIEW_LOADING_DELAY_MS = 180;

export interface UseModeSwitchPreviewFlowOptions {
  onCommitSwitch: (targetMode: EditorMode, content: string) => void;
  computeTarget?: (
    markdown: string,
    options?: WysiwygRoundTripOptions,
  ) => Promise<WysiwygRoundTripResult>;
  extensions?: Partial<MarkdownExtensionsConfig> | null;
  loadingDelayMs?: number;
  loadSessionSkip?: () => boolean;
  saveSessionSkip?: (skip: boolean) => void;
}

export interface ModeSwitchPreviewFlow {
  dialog: ModeSwitchPreviewDialogState;
  dontAskAgain: boolean;
  setDontAskAgain: (checked: boolean) => void;
  requestSwitch: (
    targetMode: EditorMode,
    fromMode: EditorMode,
    content: string,
  ) => Promise<boolean>;
  cancel: () => void;
  continueSwitch: () => void;
}

/**
 * Coordinates the pre-switch fidelity preview:
 * - Only source/split -> WYSIWYG transitions are analyzed.
 * - No textual/semantic/risk differences commit the switch directly.
 * - The loading dialog only appears after a short delay to avoid flashing on
 *   fast, difference-free switches.
 */
export function useModeSwitchPreviewFlow(
  options: UseModeSwitchPreviewFlowOptions,
): ModeSwitchPreviewFlow {
  const {
    computeTarget = computeWysiwygTargetMarkdown,
    loadingDelayMs = MODE_SWITCH_PREVIEW_LOADING_DELAY_MS,
    loadSessionSkip = loadModeSwitchPreviewSkip,
    saveSessionSkip = saveModeSwitchPreviewSkip,
  } = options;

  const [dialog, setDialog] = useState<ModeSwitchPreviewDialogState>(CLOSED_DIALOG);
  const [dontAskAgain, setDontAskAgain] = useState(false);
  const skipRef = useRef<boolean>(loadSessionSkip());
  const abortRef = useRef<AbortController | null>(null);
  const loadingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCommitRef = useRef(options.onCommitSwitch);
  const extensionsRef = useRef(options.extensions);
  extensionsRef.current = options.extensions;

  useEffect(() => {
    onCommitRef.current = options.onCommitSwitch;
  }, [options.onCommitSwitch]);

  const clearPending = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    if (loadingTimerRef.current !== null) {
      clearTimeout(loadingTimerRef.current);
      loadingTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearPending, [clearPending]);

  const cancel = useCallback(() => {
    clearPending();
    setDontAskAgain(false);
    setDialog(CLOSED_DIALOG);
  }, [clearPending]);

  const requestSwitch = useCallback(
    async (targetMode: EditorMode, fromMode: EditorMode, content: string): Promise<boolean> => {
      if (targetMode === fromMode) return true;
      if (targetMode !== 'wysiwyg' || fromMode === 'wysiwyg' || skipRef.current) {
        return false;
      }

      clearPending();
      const abortController = new AbortController();
      abortRef.current = abortController;
      const baseState: ModeSwitchPreviewDialogState = {
        open: false,
        loading: true,
        preview: null,
        skippedLargeDocument: false,
        error: null,
        targetMode,
        originalMarkdown: content,
      };
      setDontAskAgain(false);
      setDialog(baseState);

      loadingTimerRef.current = setTimeout(() => {
        loadingTimerRef.current = null;
        if (abortController.signal.aborted) return;
        setDialog((previous) => (
          previous.targetMode === targetMode && previous.originalMarkdown === content
            ? { ...previous, open: true }
            : previous
        ));
      }, loadingDelayMs);

      let result: WysiwygRoundTripResult;
      try {
        result = await computeTarget(content, {
          signal: abortController.signal,
          extensions: extensionsRef.current,
        });
      } catch (error) {
        result = {
          status: 'error',
          message:
            error instanceof Error
              ? error.message
              : translate(useSettingsStore.getState().language, 'modeSwitchDialog.computeFailed'),
        };
      }

      if (loadingTimerRef.current !== null) {
        clearTimeout(loadingTimerRef.current);
        loadingTimerRef.current = null;
      }
      if (abortController.signal.aborted || result.status === 'cancelled') {
        if (abortRef.current === abortController) abortRef.current = null;
        return true;
      }
      if (abortRef.current === abortController) abortRef.current = null;

      if (result.status === 'skipped') {
        setDialog({
          ...baseState,
          open: true,
          loading: false,
          skippedLargeDocument: true,
        });
        return true;
      }
      if (result.status === 'error') {
        setDialog({
          ...baseState,
          open: true,
          loading: false,
          error: result.message,
        });
        return true;
      }

      const preview = analyzeModeSwitchPreview(
        content,
        result.markdown,
        extensionsRef.current,
        useSettingsStore.getState().language,
      );
      if (!preview.changed) {
        setDialog(CLOSED_DIALOG);
        onCommitRef.current(targetMode, content);
        return true;
      }

      setDialog({
        ...baseState,
        open: true,
        loading: false,
        preview,
      });
      return true;
    },
    [clearPending, computeTarget, loadingDelayMs],
  );

  const continueSwitch = useCallback(() => {
    const { targetMode, originalMarkdown } = dialog;
    clearPending();
    if (dontAskAgain) {
      skipRef.current = true;
      saveSessionSkip(true);
    }
    setDontAskAgain(false);
    setDialog(CLOSED_DIALOG);
    if (targetMode) {
      onCommitRef.current(targetMode, originalMarkdown);
    }
  }, [clearPending, dialog, dontAskAgain, saveSessionSkip]);

  return {
    dialog,
    dontAskAgain,
    setDontAskAgain,
    requestSwitch,
    cancel,
    continueSwitch,
  };
}
