import { describe, expect, it } from 'vitest';
import { normalizeNewFileName, validateEntryName } from '../../src/features/workspace/entryName';

describe('validateEntryName', () => {
  it('accepts normal file and folder names', () => {
    expect(validateEntryName('01 产品需求.md')).toBeNull();
    expect(validateEntryName('archive')).toBeNull();
  });

  it('rejects empty, dot-only and invalid characters', () => {
    expect(validateEntryName('   ')).toBe('名称不能为空');
    expect(validateEntryName('.')).toBe('名称不能为 . 或 ..');
    expect(validateEntryName('..')).toBe('名称不能为 . 或 ..');
    expect(validateEntryName('a/b.md')).toContain('不能包含');
    expect(validateEntryName('a:b.md')).toContain('不能包含');
  });

  it('rejects trailing dot or space and Windows reserved names', () => {
    expect(validateEntryName('note.')).toContain('不能以空格或句点结尾');
    expect(validateEntryName('note. ')).toContain('不能以空格或句点结尾');
    expect(validateEntryName('CON.md')).toContain('系统保留名称');
  });
});

describe('normalizeNewFileName', () => {
  it('appends .md when missing', () => {
    expect(normalizeNewFileName('notes')).toBe('notes.md');
    expect(normalizeNewFileName('notes.MD')).toBe('notes.MD');
    expect(normalizeNewFileName('notes.md')).toBe('notes.md');
  });
});
