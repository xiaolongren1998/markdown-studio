import type { Root, RootContent } from 'mdast';
import {
  analyzeFrontMatter,
  getFrontMatterComplexReasonLabel,
} from './frontMatter';
import { translate } from '../../i18n';
import type { Language } from '../../types/settings';
import { analyzeFootnotes } from './footnote';
import {
  applyMarkdownExtensionsToAst,
  normalizeMarkdownExtensions,
  type MarkdownExtensionsConfig,
} from './extensions';
import {
  getMarkdownProcessor,
  normalizeMarkdownLineEndings,
  parseMarkdownAst,
  serializeMarkdownAst,
} from './markdownProcessor';

export { parseMarkdownAst };

export interface EditorDocument {
  markdown: string;
  ast: Root;
}

export interface ValidationWarningDetail {
  code: 'yaml' | 'html' | 'footnote' | 'parse' | 'extension';
  message: string;
  line: number;
}

export interface ValidationResult {
  valid: boolean;
  warnings: string[];
  specialNodes: string[];
  warningDetails: ValidationWarningDetail[];
}

export interface MarkdownAdapter {
  parse(
    markdown: string,
    extensions?: Partial<MarkdownExtensionsConfig> | null,
  ): Promise<EditorDocument>;
  serialize(
    document: EditorDocument,
    extensions?: Partial<MarkdownExtensionsConfig> | null,
  ): Promise<string>;
  validate(
    markdown: string,
    extensions?: Partial<MarkdownExtensionsConfig> | null,
  ): ValidationResult;
}

function normalizeLineEndings(markdown: string): string {
  return normalizeMarkdownLineEndings(markdown);
}

const HTML_BREAK_TAG_PATTERN = /<br\s*\/?\s*>/gi;
const GENERIC_ANGLE_TAG_PATTERN = /^<([A-Za-z][A-Za-z0-9_$]*)>$/;
const IDENTIFIER_CHAR_PATTERN = /[A-Za-z0-9_$]/;

const HTML_TAG_NAMES = new Set([
  'a', 'abbr', 'acronym', 'address', 'applet', 'area', 'article', 'aside', 'audio',
  'b', 'base', 'basefont', 'bdi', 'bdo', 'bgsound', 'big', 'blink', 'blockquote',
  'body', 'br', 'button', 'canvas', 'caption', 'center', 'cite', 'code', 'col',
  'colgroup', 'data', 'datalist', 'dd', 'del', 'details', 'dfn', 'dialog', 'dir',
  'div', 'dl', 'dt', 'em', 'embed', 'fieldset', 'figcaption', 'figure', 'font',
  'footer', 'form', 'frame', 'frameset', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'head', 'header', 'hgroup', 'hr', 'html', 'i', 'iframe', 'img', 'input', 'ins',
  'isindex', 'kbd', 'keygen', 'label', 'legend', 'li', 'link', 'listing', 'main',
  'map', 'mark', 'marquee', 'menu', 'menuitem', 'meta', 'meter', 'nav', 'nobr',
  'noembed', 'noframes', 'noscript', 'object', 'ol', 'optgroup', 'option', 'output',
  'p', 'param', 'picture', 'plaintext', 'pre', 'progress', 'q', 'rb', 'rp', 'rt',
  'rtc', 'ruby', 's', 'samp', 'script', 'search', 'section', 'select', 'slot',
  'small', 'source', 'spacer', 'span', 'strike', 'strong', 'style', 'sub', 'summary',
  'sup', 'svg', 'table', 'tbody', 'td', 'template', 'textarea', 'tfoot', 'th',
  'thead', 'time', 'title', 'tr', 'track', 'tt', 'u', 'ul', 'var', 'video', 'wbr',
  'xmp',
]);

interface HtmlNodeInfo {
  value: string;
  offset: number;
  line: number;
}

function collectStructure(
  nodes: RootContent[],
  foundTypes: Set<string>,
  htmlNodes: HtmlNodeInfo[],
  yamlNodes: HtmlNodeInfo[],
): void {
  for (const node of nodes) {
    foundTypes.add(node.type);
    if (node.type === 'html' && typeof node.value === 'string') {
      htmlNodes.push({
        value: node.value,
        offset: node.position?.start.offset ?? -1,
        line: node.position?.start.line ?? 1,
      });
    }
    if (node.type === 'yaml' && typeof node.value === 'string') {
      yamlNodes.push({
        value: node.value,
        offset: node.position?.start.offset ?? -1,
        line: node.position?.start.line ?? 1,
      });
    }
    if ('children' in node && Array.isArray(node.children)) {
      collectStructure(node.children as RootContent[], foundTypes, htmlNodes, yamlNodes);
    }
  }
}

/**
 * Milkdown's htmlBreakPlugin converts supported <br> tags into real breaks,
 * so they should not trigger the raw HTML warning.
 */
function isBreakOnlyHtml(value: string): boolean {
  return value.replace(HTML_BREAK_TAG_PATTERN, '').trim() === '';
}

/**
 * TypeScript-like generics (e.g. Promise<string>) are parsed by remark as an
 * inline html node. Treat an attached, bare, non-HTML tag as generic syntax
 * rather than authored raw HTML; real HTML tags, comments and custom elements
 * still produce the warning.
 */
function isGenericAngleBracket(value: string, offset: number, source: string): boolean {
  const match = GENERIC_ANGLE_TAG_PATTERN.exec(value);
  if (!match) return false;
  const tagName = match[1].toLowerCase();
  if (HTML_TAG_NAMES.has(tagName)) return false;
  if (offset <= 0) return false;
  return IDENTIFIER_CHAR_PATTERN.test(source[offset - 1] ?? '');
}

function findFirstRawHtmlNode(htmlNodes: HtmlNodeInfo[], source: string): HtmlNodeInfo | null {
  return htmlNodes.find(({ value, offset }) => {
    if (isBreakOnlyHtml(value)) return false;
    if (isGenericAngleBracket(value, offset, source)) return false;
    return true;
  }) ?? null;
}

export class RemarkMarkdownAdapter implements MarkdownAdapter {
  async parse(
    markdown: string,
    extensions?: Partial<MarkdownExtensionsConfig> | null,
  ): Promise<EditorDocument> {
    const normalized = normalizeLineEndings(markdown);
    const config = normalizeMarkdownExtensions(extensions);
    const ast = parseMarkdownAst(normalized, config);
    return {
      markdown: normalized,
      ast,
    };
  }

  async serialize(
    document: EditorDocument,
    extensions?: Partial<MarkdownExtensionsConfig> | null,
  ): Promise<string> {
    if (document.markdown !== undefined) {
      return normalizeLineEndings(document.markdown);
    }
    const serialized = serializeMarkdownAst(document.ast, extensions);
    return normalizeLineEndings(serialized);
  }

  validate(
    markdown: string,
    extensions?: Partial<MarkdownExtensionsConfig> | null,
    language: Language = 'zh-CN',
  ): ValidationResult {
    const normalized = normalizeLineEndings(markdown);
    const config = normalizeMarkdownExtensions(extensions);
    const warnings: string[] = [];
    const warningDetails: ValidationWarningDetail[] = [];
    const specialNodes = new Set<string>();

    try {
    const ast = getMarkdownProcessor().parse(normalized) as Root;
    const extensionIssues = applyMarkdownExtensionsToAst(ast, config, normalized, language);
      const nodeTypes = new Set<string>();
      const htmlNodes: HtmlNodeInfo[] = [];
      const yamlNodes: HtmlNodeInfo[] = [];
      collectStructure(ast.children, nodeTypes, htmlNodes, yamlNodes);

      for (const issue of extensionIssues) {
        warnings.push(issue.message);
        warningDetails.push({ code: 'extension', message: issue.message, line: issue.line });
      }
      if (
        nodeTypes.has('highlight') ||
        nodeTypes.has('superscript') ||
        nodeTypes.has('subscript') ||
        nodeTypes.has('definitionList')
      ) {
        specialNodes.add('extension');
      }

      if (nodeTypes.has('yaml')) {
        specialNodes.add('yaml');
        const firstYaml = yamlNodes[0];
        const analysis = analyzeFrontMatter(firstYaml?.value ?? '');
        const line = firstYaml?.line ?? 1;
        if (!analysis.valid) {
          const message = translate(language, 'adapter.yamlInvalid', {
            error: analysis.error ?? translate(language, 'modeSwitch.yamlSyntaxError'),
          });
          warnings.push(message);
          warningDetails.push({ code: 'yaml', message, line });
        } else if (!analysis.editable) {
          const reasons = analysis.complexReasons
            .map((reason) => getFrontMatterComplexReasonLabel(reason, language))
            .join(language === 'zh-CN' ? '、' : ', ');
          const message = translate(language, 'adapter.yamlComplex', { reasons });
          warnings.push(message);
          warningDetails.push({ code: 'yaml', message, line });
        }
      }
      const firstRawHtml = findFirstRawHtmlNode(htmlNodes, normalized);
      if (firstRawHtml) {
        specialNodes.add('html');
        const message = translate(language, 'adapter.rawHtml');
        warnings.push(message);
        warningDetails.push({ code: 'html', message, line: firstRawHtml.line });
      }
      if (nodeTypes.has('math') || nodeTypes.has('inlineMath')) {
        specialNodes.add('math');
      }
      const footnoteAnalysis = analyzeFootnotes(normalized, ast);
      if (
        footnoteAnalysis.references.length > 0 ||
        footnoteAnalysis.definitions.length > 0 ||
        footnoteAnalysis.undefinedReferences.length > 0
      ) {
        specialNodes.add('footnote');
        for (const issue of footnoteAnalysis.undefinedReferences) {
          const message = translate(language, 'adapter.footnoteUndefined', {
            label: issue.label,
          });
          warnings.push(message);
          warningDetails.push({ code: 'footnote', message, line: issue.line });
        }
        for (const issue of footnoteAnalysis.unreferencedDefinitions) {
          const message = translate(language, 'adapter.footnoteUnreferenced', {
            label: issue.label,
          });
          warnings.push(message);
          warningDetails.push({ code: 'footnote', message, line: issue.line });
        }
      }

      return {
        valid: true,
        warnings,
        specialNodes: Array.from(specialNodes),
        warningDetails,
      };
    } catch (error) {
      const message =
        error instanceof Error ? error.message : translate(language, 'adapter.parseFailed');
      return {
        valid: false,
        warnings: [message],
        specialNodes: [],
        warningDetails: [{ code: 'parse', message, line: 1 }],
      };
    }
  }
}

export const markdownAdapter = new RemarkMarkdownAdapter();
