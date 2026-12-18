import { describe, expect, it, vi } from 'vitest';
import {
  createBidirectionalScrollSync,
  getScrollProgress,
  setScrollProgress,
} from '../../src/features/editor/bidirectionalScrollSync';

function createFrameScheduler() {
  let nextId = 0;
  const frames = new Map<number, FrameRequestCallback>();

  return {
    request: (callback: FrameRequestCallback) => {
      const id = ++nextId;
      frames.set(id, callback);
      return id;
    },
    cancel: (id: number) => {
      frames.delete(id);
    },
    flushFrame: () => {
      const current = [...frames.values()];
      frames.clear();
      current.forEach((callback) => callback(0));
    },
    flushAll: () => {
      let count = 0;
      while (frames.size > 0 && count < 20) {
        count += 1;
        const current = [...frames.values()];
        frames.clear();
        current.forEach((callback) => callback(0));
      }
      if (frames.size > 0) throw new Error('Animation frame queue did not settle');
    },
  };
}

describe('bidirectional split-pane scroll sync', () => {
  it('coalesces rapid source scroll events into the latest preview position', () => {
    const scheduler = createFrameScheduler();
    const scrollSourceTo = vi.fn();
    const scrollPreviewTo = vi.fn();
    const sync = createBidirectionalScrollSync(scrollSourceTo, scrollPreviewTo, scheduler);

    sync.sourceScrolled(0.12);
    sync.sourceScrolled(0.36);
    sync.sourceScrolled(0.74);

    expect(scrollPreviewTo).not.toHaveBeenCalled();
    scheduler.flushFrame();

    expect(scrollPreviewTo).toHaveBeenCalledTimes(1);
    expect(scrollPreviewTo).toHaveBeenCalledWith(0.74);
    expect(scrollSourceTo).not.toHaveBeenCalled();
  });

  it('does not feed a programmatic preview scroll back to the source', () => {
    const scheduler = createFrameScheduler();
    let sync: ReturnType<typeof createBidirectionalScrollSync>;
    const scrollSourceTo = vi.fn((progress: number) => sync.sourceScrolled(progress));
    const scrollPreviewTo = vi.fn((progress: number) => sync.previewScrolled(progress));
    sync = createBidirectionalScrollSync(scrollSourceTo, scrollPreviewTo, scheduler);

    sync.sourceScrolled(0.42);
    scheduler.flushFrame();

    expect(scrollPreviewTo).toHaveBeenCalledWith(0.42);
    expect(scrollSourceTo).not.toHaveBeenCalled();
  });

  it('supports reverse preview-to-source synchronization', () => {
    const scheduler = createFrameScheduler();
    let sync: ReturnType<typeof createBidirectionalScrollSync>;
    const scrollSourceTo = vi.fn((progress: number) => sync.sourceScrolled(progress));
    const scrollPreviewTo = vi.fn((progress: number) => sync.previewScrolled(progress));
    sync = createBidirectionalScrollSync(scrollSourceTo, scrollPreviewTo, scheduler);

    sync.previewScrolled(0.63);
    scheduler.flushFrame();

    expect(scrollSourceTo).toHaveBeenCalledWith(0.63);
    expect(scrollPreviewTo).not.toHaveBeenCalled();
  });

  it('allows a genuine reverse scroll after ignoring the programmatic echo', () => {
    const scheduler = createFrameScheduler();
    let sync: ReturnType<typeof createBidirectionalScrollSync>;
    const scrollSourceTo = vi.fn((progress: number) => sync.sourceScrolled(progress));
    const scrollPreviewTo = vi.fn((progress: number) => sync.previewScrolled(progress));
    sync = createBidirectionalScrollSync(scrollSourceTo, scrollPreviewTo, scheduler);

    sync.sourceScrolled(0.2);
    scheduler.flushFrame();
    scheduler.flushAll();

    sync.previewScrolled(0.81);
    scheduler.flushFrame();

    expect(scrollSourceTo).toHaveBeenLastCalledWith(0.81);
  });

  it('cancels pending updates when the active document or mode changes', () => {
    const scheduler = createFrameScheduler();
    const scrollPreviewTo = vi.fn();
    const sync = createBidirectionalScrollSync(vi.fn(), scrollPreviewTo, scheduler);

    sync.sourceScrolled(0.5);
    sync.cancel();
    scheduler.flushAll();

    expect(scrollPreviewTo).not.toHaveBeenCalled();
  });

  it('normalizes positions and safely handles panes without overflow', () => {
    const element = {
      scrollHeight: 1000,
      clientHeight: 200,
      scrollTop: 400,
    } as HTMLElement;

    expect(getScrollProgress(element)).toBe(0.5);
    setScrollProgress(element, 0.75);
    expect(element.scrollTop).toBe(600);

    setScrollProgress(element, Number.NaN);
    expect(element.scrollTop).toBe(0);

    Object.defineProperties(element, {
      scrollHeight: { configurable: true, value: 100 },
      clientHeight: { configurable: true, value: 100 },
    });
    expect(getScrollProgress(element)).toBe(0);
    setScrollProgress(element, 0.8);
    expect(element.scrollTop).toBe(0);
  });
});
