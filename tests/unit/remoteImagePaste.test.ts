// @vitest-environment jsdom

import { describe, expect, it } from 'vitest';
import {
  extractRemoteImageSources,
  replaceHtmlImageSources,
} from '../../src/features/editor/remoteImagePaste';

describe('remote image clipboard helpers', () => {
  it('collects unique HTTP(S) image sources from copied webpage HTML', () => {
    const html = [
      '<p>网页文字</p>',
      '<img src="https://th.bing.com/image?a=1&amp;b=2" alt="Bing image">',
      '<img src="https://th.bing.com/image?a=1&amp;b=2" alt="duplicate">',
      '<img src="http://images.example.com/other.jpg">',
      '<img src="./assets/local.png">',
      '<img src="data:image/png;base64,AAAA">',
    ].join('');

    expect(extractRemoteImageSources(html)).toEqual([
      'https://th.bing.com/image?a=1&b=2',
      'http://images.example.com/other.jpg',
    ]);
  });

  it('replaces imported image URLs while preserving other pasted HTML', () => {
    const html = '<p>说明文字</p><img src="https://images.example.com/a.png" alt="示例图片">';
    const rewritten = replaceHtmlImageSources(
      html,
      new Map([['https://images.example.com/a.png', './assets/web-image.png']]),
    );

    const parsed = new DOMParser().parseFromString(rewritten, 'text/html');
    expect(parsed.querySelector('p')?.textContent).toBe('说明文字');
    expect(parsed.querySelector('img')?.getAttribute('src')).toBe('./assets/web-image.png');
    expect(parsed.querySelector('img')?.getAttribute('alt')).toBe('示例图片');
  });

  it('returns the original HTML unchanged when no import succeeded', () => {
    const html = '<img src="https://images.example.com/a.png">';
    expect(replaceHtmlImageSources(html, new Map())).toBe(html);
  });
});
