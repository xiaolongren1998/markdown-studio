import { describe, expect, it } from 'vitest';
import { auditMarkdownImageAssets } from '../../src/features/image-assets/imageAssetAudit';

describe('auditMarkdownImageAssets', () => {
  const doc = 'C:/notes/readme.md';
  const files = [
    'C:/notes/assets/cover.png',
    'C:/notes/assets/unused.webp',
    'C:/notes/images/diagram.svg',
  ];

  it('detects missing local images and keeps line numbers', () => {
    const result = auditMarkdownImageAssets(
      '# Title\n\n![cover](./assets/cover.png)\n![lost](./assets/missing.png)',
      doc,
      'C:/notes',
      files,
    );

    expect(result.missing).toEqual([{ destination: './assets/missing.png', line: 4 }]);
    expect(result.unusedAssets).toEqual(['C:/notes/assets/unused.webp']);
  });

  it('recognizes reference-style and HTML image syntax', () => {
    const result = auditMarkdownImageAssets(
      '![cover][hero]\n\n<img src="./assets/cover.png" />\n\n[hero]: ./assets/cover.png',
      doc,
      'C:/notes',
      files,
    );

    expect(result.missing).toHaveLength(0);
    expect(result.references).toHaveLength(2);
  });

  it('separates remote and data URLs from local missing files', () => {
    const result = auditMarkdownImageAssets(
      '![remote](https://example.com/a.png)\n![inline](data:image/png;base64,abc)',
      doc,
      'C:/notes',
      files,
    );

    expect(result.externalReferences).toHaveLength(2);
    expect(result.missing).toHaveLength(0);
  });

  it('handles percent-encoded paths and Windows separators', () => {
    const result = auditMarkdownImageAssets(
      '![diagram](.\\images\\diagram%2Esvg)',
      doc,
      'C:/notes',
      files,
    );

    expect(result.missing).toHaveLength(0);
  });
  it('matches Windows extended-length paths returned by filesystem canonicalization', () => {
    const result = auditMarkdownImageAssets(
      '![cover](./assets/cover.png)',
      'C:/notes/readme.md',
      'C:/notes',
      [String.raw`\\?\C:\notes\assets\cover.png`],
    );

    expect(result.missing).toHaveLength(0);
  });

});
