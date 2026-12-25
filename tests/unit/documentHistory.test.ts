import { describe, expect, it } from 'vitest';
import { computeLineDiff } from '../../src/features/history/lineDiff';
import {
  documentHistoryService,
  reasonLabel,
} from '../../src/services/history-service/documentHistoryService';

describe('computeLineDiff', () => {
  it('marks unchanged, added and removed lines with line numbers', () => {
    const result = computeLineDiff('a\nb\nc', 'a\nx\nc\nd');
    expect(result.truncated).toBe(false);
    expect(result.lines.map((line) => [line.kind, line.text])).toEqual([
      ['same', 'a'],
      ['removed', 'b'],
      ['added', 'x'],
      ['same', 'c'],
      ['added', 'd'],
    ]);
    expect(result.lines[1].oldLine).toBe(2);
    expect(result.lines[1].newLine).toBeNull();
    expect(result.lines[2].oldLine).toBeNull();
    expect(result.lines[2].newLine).toBe(2);
    expect(result.added).toBe(2);
    expect(result.removed).toBe(1);
  });

  it('treats CRLF and LF line endings as equivalent', () => {
    const result = computeLineDiff('a\r\nb\r\n', 'a\nb\n');
    expect(result.added).toBe(0);
    expect(result.removed).toBe(0);
  });

  it('handles empty inputs', () => {
    expect(computeLineDiff('', '').lines).toEqual([]);
    const added = computeLineDiff('', 'one\ntwo');
    expect(added.added).toBe(2);
    expect(added.removed).toBe(0);
  });

  it('falls back to truncated remove/add blocks for very large middle regions', () => {
    const oldText = Array.from({ length: 1200 }, (_, i) => `old-${i}`).join('\n');
    const newText = Array.from({ length: 1200 }, (_, i) => `new-${i}`).join('\n');
    const result = computeLineDiff(oldText, newText);
    expect(result.truncated).toBe(true);
    expect(result.removed).toBe(1200);
    expect(result.added).toBe(1200);
    expect(result.lines[0].kind).toBe('removed');
    expect(result.lines[1200].kind).toBe('added');
  });
});

describe('documentHistoryService', () => {
  it('maps settings to a backend policy', () => {
    const policy = documentHistoryService.policyFromSettings({
      historyEnabled: false,
      historyMaxSnapshots: 12,
      historyMaxDays: 7,
    });
    expect(policy.enabled).toBe(false);
    expect(policy.maxSnapshots).toBe(12);
    expect(policy.maxDays).toBe(7);
    expect(policy.maxFileBytes).toBeGreaterThan(0);
  });

  it('skips capture when disabled, pathless or outside the desktop runtime', async () => {
    const policy = documentHistoryService.policyFromSettings({
      historyEnabled: true,
      historyMaxSnapshots: 10,
      historyMaxDays: 30,
    });
    await expect(documentHistoryService.capture('', 'x', 'save', policy)).resolves.toBeNull();
    await expect(
      documentHistoryService.capture(
        'C:\\docs\\a.md',
        'x',
        'save',
        { ...policy, enabled: false },
      ),
    ).resolves.toBeNull();
    await expect(
      documentHistoryService.capture('C:\\docs\\a.md', 'x', 'save', policy),
    ).resolves.toBeNull();
    await expect(documentHistoryService.list('C:\\docs\\a.md')).resolves.toEqual([]);
  });

  it('labels known and unknown reasons', () => {
    expect(reasonLabel('save')).toBe('保存');
    expect(reasonLabel('external-reload')).toBe('外部重载前');
    expect(reasonLabel('external-change')).toBe('外部修改版本');
    expect(reasonLabel('before-restore')).toBe('恢复前');
    expect(reasonLabel('manual')).toBe('手动');
    expect(reasonLabel('unknown-reason')).toBe('手动');
  });
});
