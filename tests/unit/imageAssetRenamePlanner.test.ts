import { describe, expect, it } from 'vitest';
import { planMarkdownImageReferenceRename } from '../../src/features/image-assets/imageAssetRenamePlanner';

describe('planMarkdownImageReferenceRename', () => {
  it('rewrites inline Markdown image destinations and preserves surrounding syntax', () => {
    const markdown = '# Images\n\n![cover](./assets/cover.png)\n';
    const result = planMarkdownImageReferenceRename(
      markdown,
      'C:/Notes/readme.md',
      'C:/Notes/assets/cover.png',
      'C:/Notes/assets/hero-cover.png',
    );

    expect(result.updatedMarkdown).toBe('# Images\n\n![cover](assets/hero-cover.png)\n');
    expect(result.edits).toHaveLength(1);
    expect(result.edits[0].syntax).toBe('markdown');
    expect(result.edits[0].line).toBe(3);
    expect(result.skippedReferences).toBe(0);
  });

  it('rewrites a shared reference definition once for reference-style images', () => {
    const markdown = '![one][hero]\n![two][hero]\n\n[hero]: assets/cover.png "Cover"';
    const result = planMarkdownImageReferenceRename(
      markdown,
      'C:/Notes/readme.md',
      'C:/Notes/assets/cover.png',
      'C:/Notes/assets/new cover.png',
    );

    expect(result.updatedMarkdown).toContain('[hero]: assets/new%20cover.png "Cover"');
    expect(result.edits).toHaveLength(1);
    expect(result.edits[0].syntax).toBe('definition');
  });

  it('rewrites local HTML img src while preserving quote style and attributes', () => {
    const markdown = '<img class="hero" src="./assets/cover.png" alt="cover">';
    const result = planMarkdownImageReferenceRename(
      markdown,
      'C:/Notes/readme.md',
      'C:/Notes/assets/cover.png',
      'C:/Notes/assets/new.png',
    );

    expect(result.updatedMarkdown).toBe('<img class="hero" src="assets/new.png" alt="cover">');
    expect(result.edits[0].syntax).toBe('html');
  });

  it('does not touch remote URLs, unrelated images, or case-mismatched POSIX paths', () => {
    const markdown = [
      '![remote](https://example.com/cover.png)',
      '![other](./assets/other.png)',
      '![case](./assets/Cover.png)',
    ].join('\n');
    const result = planMarkdownImageReferenceRename(
      markdown,
      '/notes/readme.md',
      '/notes/assets/cover.png',
      '/notes/assets/new.png',
    );

    expect(result.updatedMarkdown).toBe(markdown);
    expect(result.edits).toHaveLength(0);
  });

  it('resolves Windows extended-length paths and preserves the new filename case', () => {
    const result = planMarkdownImageReferenceRename(
      '![cover](./assets/cover.png)',
      String.raw`C:\Notes\readme.md`,
      String.raw`\\?\C:\Notes\assets\cover.png`,
      String.raw`C:\Notes\assets\NewCover.PNG`,
    );

    expect(result.updatedMarkdown).toBe('![cover](assets/NewCover.PNG)');
  });
});
