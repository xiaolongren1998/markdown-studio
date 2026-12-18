export interface SplitPreviewSyncScheduler {
  schedule: (markdown: string) => void;
  cancel: () => void;
}

/**
 * Coalesces rapid source-editor updates and prevents a pending preview refresh
 * from applying after its owning document or editor mode has changed.
 */
export function createSplitPreviewSyncScheduler(
  onSync: (markdown: string) => void,
  delayMs = 250,
): SplitPreviewSyncScheduler {
  let timer: ReturnType<typeof setTimeout> | null = null;

  const cancel = () => {
    if (timer !== null) {
      globalThis.clearTimeout(timer);
      timer = null;
    }
  };

  return {
    schedule(markdown) {
      cancel();
      timer = globalThis.setTimeout(() => {
        timer = null;
        onSync(markdown);
      }, delayMs);
    },
    cancel,
  };
}
