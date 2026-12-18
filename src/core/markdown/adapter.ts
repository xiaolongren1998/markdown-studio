import { unified } from 'unified';
import remarkParse from 'remark-parse';
import remarkGfm from 'remark-gfm';
import remarkFrontmatter from 'remark-frontmatter';
import remarkMath from 'remark-math';
import remarkStringify from 'remark-stringify';
import type { Root, RootContent } from 'mdast';

export interface EditorDocument {
  markdown: string;
  ast: Root;
}

export interface ValidationResult {
  valid: boolean;
  warnings: string[];
  specialNodes: string[];
}

export interface MarkdownAdapter {
  parse(markdown: string): Promise<EditorDocument>;
  serialize(document: EditorDocument): Promise<string>;
  validate(markdown: string): ValidationResult;
}

function normalizeLineEndings(markdown: string): string {
  return markdown.replace(/\r\n/g, '\n');
}

function collectNodeTypes(nodes: RootContent[], found: Set<string>): void {
  for (const node of nodes) {
    found.add(node.type);
    if ('children' in node && Array.isArray(node.children)) {
      collectNodeTypes(node.children as RootContent[], found);
    }
  }
}

const processor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkFrontmatter, ['yaml'])
  .use(remarkMath)
  .use(remarkStringify, {
    bullet: '-',
    emphasis: '*',
    strong: '*',
    fence: '`',
    fences: true,
    listItemIndent: 'one',
  });

export class RemarkMarkdownAdapter implements MarkdownAdapter {
  async parse(markdown: string): Promise<EditorDocument> {
    const normalized = normalizeLineEndings(markdown);
    const ast = processor.parse(normalized) as Root;
    return {
      markdown: normalized,
      ast,
    };
  }

  async serialize(document: EditorDocument): Promise<string> {
    if (document.markdown !== undefined) {
      return normalizeLineEndings(document.markdown);
    }
    const serialized = processor.stringify(document.ast);
    return normalizeLineEndings(String(serialized));
  }

  validate(markdown: string): ValidationResult {
    const normalized = normalizeLineEndings(markdown);
    const warnings: string[] = [];
    const specialNodes = new Set<string>();

    try {
      const ast = processor.parse(normalized) as Root;
      const nodeTypes = new Set<string>();
      collectNodeTypes(ast.children, nodeTypes);

      if (nodeTypes.has('yaml')) {
        specialNodes.add('yaml');
        warnings.push('检测到 YAML Front Matter：切换模式时请注意核对元数据保留情况。');
      }
      if (nodeTypes.has('html')) {
        specialNodes.add('html');
        warnings.push('检测到原始 HTML 节点：请确认切回 WYSIWYG 后未被静默丢弃。');
      }
      if (nodeTypes.has('math') || nodeTypes.has('inlineMath')) {
        specialNodes.add('math');
      }
      if (nodeTypes.has('footnoteDefinition') || nodeTypes.has('footnoteReference')) {
        specialNodes.add('footnote');
        warnings.push('检测到脚注语法：请确认当前编辑器内核是否完整保留。');
      }

      return {
        valid: true,
        warnings,
        specialNodes: Array.from(specialNodes),
      };
    } catch (error) {
      return {
        valid: false,
        warnings: [error instanceof Error ? error.message : 'Markdown 解析失败'],
        specialNodes: [],
      };
    }
  }
}

export const markdownAdapter = new RemarkMarkdownAdapter();
