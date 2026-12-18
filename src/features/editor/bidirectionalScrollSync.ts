export interface BidirectionalScrollSync {
  sourceScrolled: (progress: number) => void;
  previewScrolled: (progress: number) => void;
  cancel: () => void;
}

interface FrameScheduler {
  request: (callback: FrameRequestCallback) => number;
  cancel: (id: number) => void;
}

type ScrollSide = 'source' | 'preview';

interface PendingScroll {
  side: ScrollSide;
  progress: number;
}

const browserFrameScheduler: FrameScheduler = {
  request: (callback) => globalThis.requestAnimationFrame(callback),
  cancel: (id) => globalThis.cancelAnimationFrame(id),
};

const ECHO_TOLERANCE = 0.003;

function clampProgress(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.max(0, Math.min(1, progress));
}

/** Returns a scroll position normalized to the element's available scroll range. */
export function getScrollProgress(element: HTMLElement): number {
  const range = element.scrollHeight - element.clientHeight;
  if (range <= 0) return 0;
  return clampProgress(element.scrollTop / range);
}

/** Applies a normalized scroll position to an element with a different scroll range. */
export function setScrollProgress(element: HTMLElement, progress: number): void {
  const range = Math.max(0, element.scrollHeight - element.clientHeight);
  element.scrollTop = range * clampProgress(progress);
}

/**
 * Synchronizes the source and preview panes without feeding programmatic scroll
 * events back into the opposite pane. Updates are coalesced to one per frame.
 */
export function createBidirectionalScrollSync(
  scrollSourceTo: (progress: number) => void,
  scrollPreviewTo: (progress: number) => void,
  scheduler: FrameScheduler = browserFrameScheduler,
): BidirectionalScrollSync {
  let pending: PendingScroll | null = null;
  let updateFrame: number | null = null;
  let echo: { side: ScrollSide; progress: number } | null = null;
  let echoFrames: number[] = [];
  let echoGeneration = 0;

  const clearEcho = () => {
    echoGeneration += 1;
    for (const frame of echoFrames) scheduler.cancel(frame);
    echoFrames = [];
    echo = null;
  };

  const clearScheduledUpdate = () => {
    if (updateFrame !== null) scheduler.cancel(updateFrame);
    updateFrame = null;
    pending = null;
  };

  const scheduleEchoExpiry = (generation: number) => {
    const first = scheduler.request(() => {
      if (generation !== echoGeneration || !echo) return;
      const second = scheduler.request(() => {
        if (generation !== echoGeneration) return;
        echoFrames = [];
        echo = null;
        echoGeneration += 1;
      });
      echoFrames = [second];
    });
    echoFrames = [first];
  };

  const receive = (side: ScrollSide, rawProgress: number) => {
    const progress = clampProgress(rawProgress);

    if (echo?.side === side) {
      if (Math.abs(echo.progress - progress) <= ECHO_TOLERANCE) {
        clearEcho();
        return;
      }
      clearEcho();
    }

    pending = { side, progress };
    if (updateFrame !== null) return;

    updateFrame = scheduler.request(() => {
      updateFrame = null;
      const update = pending;
      pending = null;
      if (!update) return;

      const targetSide: ScrollSide = update.side === 'source' ? 'preview' : 'source';
      clearEcho();
      const generation = echoGeneration;
      echo = { side: targetSide, progress: update.progress };
      if (targetSide === 'source') {
        scrollSourceTo(update.progress);
      } else {
        scrollPreviewTo(update.progress);
      }
      if (echo && echoGeneration === generation) {
        scheduleEchoExpiry(generation);
      }
    });
  };

  return {
    sourceScrolled: (progress) => receive('source', progress),
    previewScrolled: (progress) => receive('preview', progress),
    cancel: () => {
      clearScheduledUpdate();
      clearEcho();
    },
  };
}
