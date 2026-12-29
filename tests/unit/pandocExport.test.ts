import { describe, expect, it } from 'vitest';
import {
  PANDOC_FORMATS,
  PANDOC_HIGHLIGHT_LIMITATION_NOTE,
  PANDOC_MIN_VERSION,
  PANDOC_PATH_MAX_LENGTH,
  buildPandocInstallGuide,
  buildPandocSuggestedFileName,
  formatPandocDetectionMessage,
  getPandocFormatInfo,
  isPandocExportFormat,
  isPandocVersionSupported,
  normalizePandocExtensionOptions,
  parsePandocVersionOutput,
  sanitizePandocPath,
  validatePandocPathInput,
  type PandocDetection,
} from '../../src/core/markdown/pandocExport';
import { pandocExportService } from '../../src/services/export-service/pandocExportService';

function detection(overrides: Partial<PandocDetection> = {}): PandocDetection {
  return {
    available: true,
    path: 'C:\\Program Files\\Pandoc\\pandoc.exe',
    version: '3.1.2',
    supported: true,
    source: 'custom',
    error: null,
    ...overrides,
  };
}

describe('pandocExport', () => {
  it('describes supported pandoc formats and suggested file names', () => {
    expect(PANDOC_FORMATS.map((format) => format.id)).toEqual(['docx', 'epub', 'latex']);
    expect(isPandocExportFormat('docx')).toBe(true);
    expect(isPandocExportFormat('epub')).toBe(true);
    expect(isPandocExportFormat('latex')).toBe(true);
    expect(isPandocExportFormat('html')).toBe(false);
    expect(isPandocExportFormat('pdf')).toBe(false);
    expect(getPandocFormatInfo('docx')).toMatchObject({
      extension: 'docx',
      supportsCss: false,
      supportsTemplate: true,
    });
    expect(getPandocFormatInfo('epub')).toMatchObject({
      extension: 'epub',
      supportsCss: true,
      supportsTemplate: true,
    });
    expect(getPandocFormatInfo('latex').extension).toBe('tex');
    expect(buildPandocSuggestedFileName('测试 文档.md', 'docx')).toBe('测试 文档.docx');
    expect(buildPandocSuggestedFileName('notes.markdown', 'epub')).toBe('notes.epub');
    expect(buildPandocSuggestedFileName('   ', 'latex')).toBe('   .tex');
    expect(buildPandocSuggestedFileName('', 'latex')).toBe('document.tex');
  });

  it('validates and sanitizes pandoc executable paths', () => {
    expect(validatePandocPathInput('   ')).toEqual({ ok: true, path: '' });
    expect(validatePandocPathInput('  C:\\Program Files\\Pandoc\\pandoc.exe ')).toEqual({
      ok: true,
      path: 'C:\\Program Files\\Pandoc\\pandoc.exe',
    });
    expect(validatePandocPathInput('\\\\server\\share\\pandoc.exe').ok).toBe(true);
    expect(validatePandocPathInput('/usr/local/bin/pandoc').ok).toBe(true);

    const relative = validatePandocPathInput('pandoc.exe');
    expect(relative).toEqual({
      ok: false,
      error: '请输入 Pandoc 可执行文件的完整路径（例如 C:\\Program Files\\Pandoc\\pandoc.exe）',
    });
    expect(validatePandocPathInput('C:\\Pandoc\\bad\nname.exe')).toEqual({
      ok: false,
      error: 'Pandoc 路径不能包含换行或控制字符',
    });
    expect(validatePandocPathInput(`C:\\${'x'.repeat(PANDOC_PATH_MAX_LENGTH)}`).ok).toBe(false);

    expect(sanitizePandocPath('  C:\\Tools\\pandoc.exe  ')).toBe('C:\\Tools\\pandoc.exe');
    expect(sanitizePandocPath('C:\\Tools\u0000\\pandoc.exe')).toBe('C:\\Tools\\pandoc.exe');
    expect(sanitizePandocPath(42)).toBe('');
    expect(sanitizePandocPath(`C:\\${'x'.repeat(PANDOC_PATH_MAX_LENGTH + 10)}`)).toHaveLength(
      PANDOC_PATH_MAX_LENGTH,
    );
  });

  it('parses version output and enforces the minimum supported version', () => {
    expect(parsePandocVersionOutput('pandoc 3.1.2\nFeatures: +server')).toBe('3.1.2');
    expect(parsePandocVersionOutput('pandoc.exe 2.19.2.1\r\n')).toBe('2.19.2.1');
    expect(parsePandocVersionOutput('noise\npandoc 3.0')).toBe('3.0');
    expect(parsePandocVersionOutput('pandoc unknown')).toBeNull();
    expect(parsePandocVersionOutput('')).toBeNull();

    expect(PANDOC_MIN_VERSION).toBe('2.11');
    expect(isPandocVersionSupported('2.11')).toBe(true);
    expect(isPandocVersionSupported('3.1.2')).toBe(true);
    expect(isPandocVersionSupported('2.9.2.1')).toBe(false);
    expect(isPandocVersionSupported('1.19.2.4')).toBe(false);
    expect(isPandocVersionSupported(null)).toBe(false);
    expect(isPandocVersionSupported('invalid')).toBe(false);
  });

  it('formats detection summaries for ready, missing and outdated states', () => {
    expect(formatPandocDetectionMessage(detection())).toBe(
      'Pandoc 3.1.2 已就绪（自定义路径：C:\\Program Files\\Pandoc\\pandoc.exe）',
    );
    expect(formatPandocDetectionMessage(detection({ source: 'path', path: '/usr/bin/pandoc' }))).toBe(
      'Pandoc 3.1.2 已就绪（系统 PATH：/usr/bin/pandoc）',
    );
    expect(
      formatPandocDetectionMessage(
        detection({ available: false, supported: false, error: '未检测到 Pandoc' }),
      ),
    ).toBe('未检测到 Pandoc');
    expect(
      formatPandocDetectionMessage(
        detection({
          version: '2.9.2',
          supported: false,
          error: 'Pandoc 版本过旧（2.9.2），需要 2.11 或更高版本',
        }),
      ),
    ).toContain('版本过旧');
  });

  it('provides installation guidance and extension mapping', () => {
    const guide = buildPandocInstallGuide();
    expect(guide).toContain('winget install --id JohnMacFarlane.Pandoc');
    expect(guide).toContain('brew install pandoc');
    expect(guide).toContain('https://pandoc.org/installing.html');
    expect(guide).toContain(PANDOC_MIN_VERSION);
    expect(PANDOC_HIGHLIGHT_LIMITATION_NOTE).toContain('==文本==');

    expect(
      normalizePandocExtensionOptions({
        highlight: true,
        superscript: true,
        definitionList: true,
      }),
    ).toEqual({
      highlight: true,
      superscript: true,
      subscript: false,
      definitionList: true,
    });
    expect(normalizePandocExtensionOptions(null)).toEqual({
      highlight: false,
      superscript: false,
      subscript: false,
      definitionList: false,
    });
  });

  it('reports pandoc unavailable outside the desktop runtime', async () => {
    const missing = await pandocExportService.detectPandoc('');
    expect(missing.available).toBe(false);
    expect(missing.supported).toBe(false);
    expect(missing.error).toContain('仅桌面应用支持检测本地 Pandoc');

    const invalidPath = await pandocExportService.detectPandoc('pandoc.exe');
    expect(invalidPath.available).toBe(false);
    expect(invalidPath.error).toContain('完整路径');

    await expect(
      pandocExportService.exportPandoc({
        markdown: '# Title',
        defaultFileName: 'note.md',
        format: 'docx',
        title: 'note',
      }),
    ).rejects.toThrow('仅桌面应用支持 Pandoc 导出');
    await expect(pandocExportService.cancelActiveExport()).resolves.toBe(false);
  });
});
