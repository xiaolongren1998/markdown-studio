// @vitest-environment jsdom

import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(),
}));
vi.mock('@tauri-apps/plugin-dialog', () => ({
  open: vi.fn(),
  save: vi.fn(),
}));

import { invoke } from '@tauri-apps/api/core';
import { fileService } from '../../src/services/file-service/fileService';

const invokeMock = vi.mocked(invoke);

describe('fileService force overwrite', () => {
  beforeEach(() => {
    invokeMock.mockReset();
    (window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__ = {};
    invokeMock.mockImplementation(async (command: string) => {
      if (command === 'get_file_mtime') return 1234;
      return undefined;
    });
  });

  it('passes force=false for normal saves and force=true for confirmed overwrites', async () => {
    await fileService.saveMarkdownFile('C:\\docs\\a.md', 'normal', 1000);
    expect(invokeMock).toHaveBeenCalledWith('write_markdown_file', {
      path: 'C:\\docs\\a.md',
      content: 'normal',
      expectedMtime: 1000,
      force: false,
    });

    invokeMock.mockClear();
    await fileService.forceOverwriteMarkdownFile('C:\\docs\\a.md', 'local wins');
    expect(invokeMock).toHaveBeenCalledWith('write_markdown_file', {
      path: 'C:\\docs\\a.md',
      content: 'local wins',
      expectedMtime: null,
      force: true,
    });
  });
});
