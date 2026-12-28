import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMath from 'remark-math';
import remarkStringify from 'remark-stringify';
import type { Root } from 'mdast';
import {
  hasAnyMarkdownExtension,
  markdownExtensionsKey,
  markdownExtensionsRemarkPlugin,
  normalizeMarkdownExtensions,
  type MarkdownExtensionsConfig,
} from './extensions';

export function normalizeMarkdownLineEndings(markdown: string): string {
  return markdown.replace(/\r\n/g, '\n');
}

function createProcessor(config: MarkdownExtensionsConfig) {
  // Registering the plugin unconditionally keeps extension serializers
  // available even when callers forget to pass the same config to serialize();
  // its transformer is a no-op while all extensions are disabled.
  return unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkFrontmatter, ['yaml'])
    .use(remarkMath)
    .use(markdownExtensionsRemarkPlugin(config))
    .use(remarkStringify, {
      bullet: '-',
      emphasis: '*',
      strong: '*',
      fence: '`',
      fences: true,
      listItemIndent: 'one',
    });
}

const processorCache = new Map<string, ReturnType<typeof createProcessor>>();

/**
 * Returns a shared remark processor configured with the enabled optional
 * extension syntaxes. Processors are cached per capability combination.
 */
export function getMarkdownProcessor(
  value?: Partial<MarkdownExtensionsConfig> | null,
): ReturnType<typeof createProcessor> {
  const config = normalizeMarkdownExtensions(value);
  const key = markdownExtensionsKey(config);
  let processor = processorCache.get(key);
  if (!processor) {
    processor = createProcessor(config);
    processorCache.set(key, processor);
  }
  return processor;
}

/**
 * Shared remark pipeline used by the Markdown adapter and standalone
 * analysis modules so syntax support stays consistent across features.
 * Defaults to GFM-only parsing (all optional extensions disabled).
 */
export const markdownProcessor = getMarkdownProcessor();

/** Parse Markdown with the same syntax extensions the editor adapter uses. */
export function parseMarkdownAst(
  markdown: string,
  value?: Partial<MarkdownExtensionsConfig> | null,
): Root {
  const config = normalizeMarkdownExtensions(value);
  const normalized = normalizeMarkdownLineEndings(markdown);
  const processor = getMarkdownProcessor(config);
  const tree = processor.parse(normalized);
  if (hasAnyMarkdownExtension(config)) {
    return processor.runSync(tree, normalized) as Root;
  }
  return tree as Root;
}

/** Serialize an mdast tree back to Markdown using the matching extension config. */
export function serializeMarkdownAst(
  ast: Root,
  value?: Partial<MarkdownExtensionsConfig> | null,
): string {
  const processor = getMarkdownProcessor(value);
  return normalizeMarkdownLineEndings(String(processor.stringify(ast)));
}
