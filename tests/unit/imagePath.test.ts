import { describe, expect, it } from 'vitest';
import { resolveLocalImagePath } from '../../src/services/image-service/imagePath';

describe('resolveLocalImagePath', () => {
  it.each([
    ['C:\\Notes\\images\\cover.png', 'C:\\Notes', 'C:\\Notes\\images\\cover.png'],
    ['C:/Notes/images/cover.png', 'C:\\Notes', 'C:\\Notes\\images\\cover.png'],
    ['\\\\server\\share\\cover.png', 'C:\\Notes', '\\\\server\\share\\cover.png'],
    ['//server/share/cover.png', 'C:\\Notes', '\\\\server\\share\\cover.png'],
    ['./assets/cover.png', 'C:\\Notes\\docs', 'C:\\Notes\\docs\\assets\\cover.png'],
    ['assets/cover.png', '/home/user/docs', '/home/user/docs/assets/cover.png'],
    ['./assets/a%20b.png', 'C:\\Notes\\docs', 'C:\\Notes\\docs\\assets\\a b.png'],
    ['/home/user/assets/cover.png', 'C:\\Notes', '/home/user/assets/cover.png'],
  ])('resolves %s against %s', (url, baseDir, expected) => {
    expect(resolveLocalImagePath(url, baseDir)).toBe(expected);
  });

  it.each([
    'https://example.com/image.png',
    'http://example.com/image.png',
    'data:image/png;base64,AAAA',
    'blob:https://example.com/id',
    'asset://localhost/image.png',
    'mailto:image@example.com',
  ])('leaves non-local URL untouched: %s', (url) => {
    expect(resolveLocalImagePath(url, 'C:\\Notes')).toBeNull();
  });

  it('does not invent an absolute path when no document or workspace is available', () => {
    expect(resolveLocalImagePath('./assets/cover.png', '')).toBeNull();
  });

  it('keeps a path unchanged when percent encoding is malformed', () => {
    expect(resolveLocalImagePath('./assets/bad%ZZ.png', 'C:\\Notes')).toBe(
      'C:\\Notes\\assets\\bad%ZZ.png',
    );
  });
});
