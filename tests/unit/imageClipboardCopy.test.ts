// @vitest-environment jsdom

import { Schema, Slice, Fragment } from '@milkdown/kit/prose/model';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  collectClipboardImages,
  dataUrlToBlob,
  embedHtmlImageSources,
  restoreMarkdownImageSources,
  writeClipboardWithImage,
} from '../../src/features/editor/imageClipboardCopy';

const schema = new Schema({
  nodes: {
    doc: { content: 'block+' },
    paragraph: { content: 'inline*', group: 'block' },
    'image-block': {
      group: 'block',
      atom: true,
      attrs: { src: { default: '' } },
    },
    image: {
      inline: true,
      group: 'inline',
      atom: true,
      attrs: { src: { default: '' } },
    },
    text: { group: 'inline' },
  },
});

class FakeClipboardItem {
  constructor(readonly items: Record<string, Blob>) {}
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('image clipboard copy helpers', () => {
  it('detects an image block selection as image-only', () => {
    const node = schema.nodes['image-block'].create({ src: './assets/a.png' });
    const slice = new Slice(Fragment.from(node), 0, 0);

    expect(collectClipboardImages(slice)).toEqual({
      hasImages: true,
      imageOnly: true,
      sources: ['./assets/a.png'],
    });
  });

  it('treats text with an inline image as mixed content', () => {
    const paragraph = schema.nodes.paragraph.create(null, [
      schema.text('说明'),
      schema.nodes.image.create({ src: 'https://example.com/a.png' }),
    ]);
    const slice = new Slice(Fragment.from(paragraph), 0, 0);

    expect(collectClipboardImages(slice)).toEqual({
      hasImages: true,
      imageOnly: false,
      sources: ['https://example.com/a.png'],
    });
  });

  it('reports no images for plain text selections', () => {
    const paragraph = schema.nodes.paragraph.create(null, [schema.text('只有文字')]);
    const slice = new Slice(Fragment.from(paragraph), 0, 0);

    expect(collectClipboardImages(slice)).toEqual({
      hasImages: false,
      imageOnly: false,
      sources: [],
    });
  });

  it('embeds data URLs and restores original Markdown destinations', () => {
    const html = [
      '<img data-type="image-block" src="./assets/a.png" alt="示例">',
      '<img src="https://example.com/remote.png">',
    ].join('');
    const dataUrl = 'data:image/png;base64,AAAA';
    const embedded = embedHtmlImageSources(html, new Map([['./assets/a.png', dataUrl]]));
    expect(embedded.embedded).toBe(true);

    const embeddedDoc = new DOMParser().parseFromString(embedded.html, 'text/html');
    const images = Array.from(embeddedDoc.querySelectorAll('img'));
    expect(images[0].getAttribute('src')).toBe(dataUrl);
    expect(images[0].getAttribute('data-markdown-src')).toBe('./assets/a.png');
    expect(images[1].getAttribute('src')).toBe('https://example.com/remote.png');

    const restored = restoreMarkdownImageSources(embedded.html);
    expect(restored.restored).toBe(true);
    const restoredDoc = new DOMParser().parseFromString(restored.html, 'text/html');
    const restoredImage = restoredDoc.querySelector('img[data-type="image-block"]');
    expect(restoredImage?.getAttribute('src')).toBe('./assets/a.png');
    expect(restoredImage?.hasAttribute('data-markdown-src')).toBe(false);
  });

  it('leaves HTML without the marker untouched when restoring', () => {
    const html = '<img src="https://example.com/remote.png">';
    expect(restoreMarkdownImageSources(html)).toEqual({ html, restored: false });
  });

  it('decodes base64 data URLs into blobs', async () => {
    const blob = dataUrlToBlob('data:image/png;base64,AQID');
    expect(blob?.type).toBe('image/png');
    expect(blob ? Array.from(new Uint8Array(await blob.arrayBuffer())) : []).toEqual([1, 2, 3]);
    expect(dataUrlToBlob('not-a-data-url')).toBeNull();
  });

  it('writes html, plain text and image/png together when possible', async () => {
    const write = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    vi.stubGlobal('navigator', { clipboard: { write } });

    const png = new Blob(['png'], { type: 'image/png' });
    const ok = await writeClipboardWithImage({
      html: '<img src="data:image/png;base64,AAAA">',
      plainText: '![](./assets/a.png)',
      png,
      imageOnly: true,
    });

    expect(ok).toBe(true);
    expect(write).toHaveBeenCalledTimes(1);
    const item = write.mock.calls[0][0][0] as FakeClipboardItem;
    expect(Object.keys(item.items).sort()).toEqual(['image/png', 'text/html', 'text/plain']);
    expect(item.items['image/png']).toBe(png);
  });

  it('falls back to image/png alone for image-only copies', async () => {
    const write = vi
      .fn()
      .mockRejectedValueOnce(new Error('mixed representation rejected'))
      .mockResolvedValueOnce(undefined);
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    vi.stubGlobal('navigator', { clipboard: { write } });

    const ok = await writeClipboardWithImage({
      html: '<img src="data:image/png;base64,AAAA">',
      plainText: '',
      png: new Blob(['png'], { type: 'image/png' }),
      imageOnly: true,
    });

    expect(ok).toBe(true);
    expect(write).toHaveBeenCalledTimes(2);
    const fallbackItem = write.mock.calls[1][0][0] as FakeClipboardItem;
    expect(Object.keys(fallbackItem.items)).toEqual(['image/png']);
  });

  it('does not overwrite mixed-content text with an image-only fallback', async () => {
    const write = vi.fn().mockRejectedValue(new Error('rejected'));
    vi.stubGlobal('ClipboardItem', FakeClipboardItem);
    vi.stubGlobal('navigator', { clipboard: { write } });

    const ok = await writeClipboardWithImage({
      html: '<p>文字</p><img src="data:image/png;base64,AAAA">',
      plainText: '文字 ![](./assets/a.png)',
      png: new Blob(['png'], { type: 'image/png' }),
      imageOnly: false,
    });

    expect(ok).toBe(false);
    expect(write).toHaveBeenCalledTimes(1);
  });
});
