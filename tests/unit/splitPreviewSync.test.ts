import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSplitPreviewSyncScheduler } from '../../src/features/editor/splitPreviewSync';

afterEach(() => {
  vi.useRealTimers();
});

describe('split preview sync scheduler', () => {
  it('coalesces rapid edits and publishes only the latest Markdown', () => {
    vi.useFakeTimers();
    const onSync = vi.fn();
    const scheduler = createSplitPreviewSyncScheduler(onSync, 250);

    scheduler.schedule('# first');
    vi.advanceTimersByTime(100);
    scheduler.schedule('# latest');

    vi.advanceTimersByTime(249);
    expect(onSync).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onSync).toHaveBeenCalledTimes(1);
    expect(onSync).toHaveBeenCalledWith('# latest');
  });

  it('cancels pending updates when the document or mode changes', () => {
    vi.useFakeTimers();
    const onSync = vi.fn();
    const scheduler = createSplitPreviewSyncScheduler(onSync, 250);

    scheduler.schedule('# old document');
    scheduler.cancel();
    vi.advanceTimersByTime(250);

    expect(onSync).not.toHaveBeenCalled();
  });

  it('can schedule fresh updates after cancellation', () => {
    vi.useFakeTimers();
    const onSync = vi.fn();
    const scheduler = createSplitPreviewSyncScheduler(onSync, 250);

    scheduler.schedule('# stale');
    scheduler.cancel();
    scheduler.schedule('# current');
    vi.advanceTimersByTime(250);

    expect(onSync).toHaveBeenCalledTimes(1);
    expect(onSync).toHaveBeenCalledWith('# current');
  });
});
