import { describe, expect, it } from 'vitest';
import { hasFileExtension, resolveDocumentLink } from '../../src/services/link-service/documentLink';

const SOURCE = 'D:\\notes\\docs\\README.md';

describe('resolveDocumentLink local destinations', () => {
  it('resolves a sibling markdown file against the document directory', () => {
    expect(resolveDocumentLink('05_开发计划.md', SOURCE)).toEqual({
      kind: 'local',
      path: 'D:\\notes\\docs\\05_开发计划.md',
      anchor: null,
    });
  });

  it('resolves a nested path and normalizes ./ segments', () => {
    expect(resolveDocumentLink('./sub/guide.md', SOURCE)).toEqual({
      kind: 'local',
      path: 'D:\\notes\\docs\\sub\\guide.md',
      anchor: null,
    });
  });

  it('resolves parent directory segments', () => {
    expect(resolveDocumentLink('../drafts/plan.md', SOURCE)).toEqual({
      kind: 'local',
      path: 'D:\\notes\\drafts\\plan.md',
      anchor: null,
    });
  });

  it('does not walk past a Windows drive root', () => {
    expect(resolveDocumentLink('..\\..\\..\\top.md', 'C:\\docs\\README.md')).toEqual({
      kind: 'local',
      path: 'C:\\top.md',
      anchor: null,
    });
  });

  it('decodes percent-encoded Chinese names and spaces', () => {
    expect(resolveDocumentLink('01_%E4%BA%A7%E5%93%81%E9%9C%80%E6%B1%82%E6%96%87%E6%A1%A3_PRD.md', SOURCE)).toEqual({
      kind: 'local',
      path: 'D:\\notes\\docs\\01_产品需求文档_PRD.md',
      anchor: null,
    });
    expect(resolveDocumentLink('my%20notes.md', SOURCE)).toEqual({
      kind: 'local',
      path: 'D:\\notes\\docs\\my notes.md',
      anchor: null,
    });
  });

  it('supports angle-bracket destinations with spaces', () => {
    expect(resolveDocumentLink('<my notes.md>', SOURCE)).toEqual({
      kind: 'local',
      path: 'D:\\notes\\docs\\my notes.md',
      anchor: null,
    });
  });

  it('keeps absolute Windows paths written with forward slashes', () => {
    expect(resolveDocumentLink('D:/notes/guide.md', SOURCE)).toEqual({
      kind: 'local',
      path: 'D:\\notes\\guide.md',
      anchor: null,
    });
  });

  it('supports forward-slash source documents', () => {
    expect(resolveDocumentLink('guide.md', 'D:/notes/README.md')).toEqual({
      kind: 'local',
      path: 'D:/notes/guide.md',
      anchor: null,
    });
  });

  it('keeps a bare name as a local candidate', () => {
    expect(resolveDocumentLink('guide', SOURCE)).toEqual({
      kind: 'local',
      path: 'D:\\notes\\docs\\guide',
      anchor: null,
    });
  });

  it('extracts a heading anchor', () => {
    expect(resolveDocumentLink('05_开发计划.md#V2.0-相对V1.0的主要变化', SOURCE)).toEqual({
      kind: 'local',
      path: 'D:\\notes\\docs\\05_开发计划.md',
      anchor: 'V2.0-相对V1.0的主要变化',
    });
  });

  it('treats a hash-only destination as an anchor in the current document', () => {
    expect(resolveDocumentLink('#section-one', SOURCE)).toEqual({
      kind: 'local',
      path: SOURCE,
      anchor: 'section-one',
    });
  });

  it('rejects a relative destination when the document is unsaved', () => {
    expect(resolveDocumentLink('guide.md', null)).toEqual({
      kind: 'invalid',
      reason: '相对链接需要当前文档已保存到磁盘',
    });
  });

  it('rejects non-document extensions', () => {
    expect(resolveDocumentLink('image.png', SOURCE)).toEqual({
      kind: 'invalid',
      reason: '不支持的链接类型：D:\\notes\\docs\\image.png',
    });
  });
});

describe('hasFileExtension', () => {
  it('detects extensions only in the last path segment', () => {
    expect(hasFileExtension('D:\\notes\\docs\\guide')).toBe(false);
    expect(hasFileExtension('D:\\notes.v2\\docs\\guide')).toBe(false);
    expect(hasFileExtension('D:\\notes\\docs\\guide.md')).toBe(true);
    expect(hasFileExtension('guide.md')).toBe(true);
  });
});

describe('resolveDocumentLink external and invalid destinations', () => {
  it('classifies http(s), mailto and tel as external', () => {
    expect(resolveDocumentLink('https://example.com/a?b=1', SOURCE)).toEqual({
      kind: 'external',
      url: 'https://example.com/a?b=1',
      anchor: null,
    });
    expect(resolveDocumentLink('mailto:someone@example.com', SOURCE)).toEqual({
      kind: 'external',
      url: 'mailto:someone@example.com',
      anchor: null,
    });
  });

  it('keeps an external anchor for callers that need it', () => {
    expect(resolveDocumentLink('https://example.com/docs#intro', SOURCE)).toEqual({
      kind: 'external',
      url: 'https://example.com/docs',
      anchor: 'intro',
    });
  });

  it('rejects unsupported protocols', () => {
    expect(resolveDocumentLink('javascript:alert(1)', SOURCE)).toEqual({
      kind: 'invalid',
      reason: '不支持的链接协议：javascript:',
    });
  });

  it('rejects an empty destination', () => {
    expect(resolveDocumentLink('   ', SOURCE)).toEqual({
      kind: 'invalid',
      reason: '链接地址为空',
    });
  });
});
