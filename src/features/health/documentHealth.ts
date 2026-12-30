import { auditMarkdownImageAssets } from '../image-assets/imageAssetAudit';
import { markdownAdapter, parseMarkdownAst, type ValidationWarningDetail } from '../../core/markdown/adapter';
import type { MarkdownExtensionsConfig } from '../../core/markdown/extensions';
import { hasFileExtension, resolveDocumentLink } from '../../services/link-service/documentLink';
import { resolveLocalImagePath } from '../../services/image-service/imagePath';
import { translate } from '../../i18n';
import type { Language } from '../../types/settings';

export type DocumentHealthIssueKind =
  | 'broken-link'
  | 'missing-image'
  | 'unused-image'
  | 'markdown-compat';

export type DocumentHealthSeverity = 'error' | 'warning' | 'info';

export interface DocumentHealthIssue {
  id: string;
  kind: DocumentHealthIssueKind;
  severity: DocumentHealthSeverity;
  filePath: string;
  line: number;
  message: string;
  relatedPath: string | null;
  fixHint: string | null;
}

export const DOCUMENT_HEALTH_KIND_LABELS: Record<DocumentHealthIssueKind, string> = {
  'broken-link': '失效链接',
  'missing-image': '缺失图片',
  'unused-image': '未引用图片',
  'markdown-compat': '兼容性提醒',
};

export const DOCUMENT_HEALTH_KIND_ORDER: DocumentHealthIssueKind[] = [
  'broken-link',
  'missing-image',
  'unused-image',
  'markdown-compat',
];

export const DOCUMENT_HEALTH_SEVERITY_LABELS: Record<DocumentHealthSeverity, string> = {
  error: '错误',
  warning: '提醒',
  info: '建议',
};

export function getDocumentHealthKindLabel(
  kind: DocumentHealthIssueKind,
  language: Language = 'zh-CN',
): string {
  if (language === 'zh-CN') return DOCUMENT_HEALTH_KIND_LABELS[kind];
  if (kind === 'broken-link') return translate(language, 'health.kind.broken-link');
  if (kind === 'missing-image') return translate(language, 'health.kind.missing-image');
  if (kind === 'unused-image') return translate(language, 'health.kind.unused-image');
  return translate(language, 'health.kind.markdown-compat');
}

export function getDocumentHealthSeverityLabel(
  severity: DocumentHealthSeverity,
  language: Language = 'zh-CN',
): string {
  if (language === 'zh-CN') return DOCUMENT_HEALTH_SEVERITY_LABELS[severity];
  if (severity === 'error') return translate(language, 'health.severity.error');
  if (severity === 'warning') return translate(language, 'health.severity.warning');
  return translate(language, 'health.severity.info');
}

export const DEFAULT_MAX_HEALTH_ISSUES = 500;
export const DEFAULT_MAX_HEALTH_DOCUMENTS = 200;

export interface DocumentHealthStats {
  scannedDocuments: number;
  skippedLargeDocuments: number;
  skippedUnreadableDocuments: number;
  skippedOverLimitDocuments: number;
  scannedLinks: number;
  scannedImages: number;
  truncated: boolean;
  cancelled: boolean;
}

export interface DocumentHealthReport {
  issues: DocumentHealthIssue[];
  stats: DocumentHealthStats;
}

export interface DocumentHealthFileContext {
  workspacePath?: string | null;
  workspaceFilePaths?: Iterable<string>;
  /** Absolute image paths known to exist (workspace inventory). */
  assetPaths?: string[];
  /** Fallback existence probe for paths not covered by the inventory. */
  fileExists?: (absolutePath: string) => Promise<boolean> | boolean;
}

export interface DocumentHealthAnalysisOptions extends DocumentHealthFileContext {
  signal?: AbortSignal;
  extensions?: Partial<MarkdownExtensionsConfig> | null;
  language?: Language;
}

export interface DocumentHealthAnalysisResult {
  issues: DocumentHealthIssue[];
  scannedLinks: number;
  scannedImages: number;
  cancelled: boolean;
}

export interface MarkdownLinkReference {
  destination: string;
  line: number;
}

export interface WorkspaceImageHealthEntry {
  path: string;
  relativePath?: string;
  referenced: boolean;
}

export interface DocumentHealthDocumentInput {
  filePath: string;
  content: string;
}

export interface AnalyzeWorkspaceHealthInput {
  workspacePath: string;
  documents: DocumentHealthDocumentInput[];
  workspaceFilePaths: string[];
  assets?: WorkspaceImageHealthEntry[];
  fileExists?: (absolutePath: string) => Promise<boolean> | boolean;
  maxIssues?: number;
  signal?: AbortSignal;
  extensions?: Partial<MarkdownExtensionsConfig> | null;
  onProgress?: (processed: number, total: number) => void;
  skippedLargeDocuments?: number;
  skippedUnreadableDocuments?: number;
  skippedOverLimitDocuments?: number;
  cancelled?: boolean;
  language?: Language;
}

interface MarkdownNode {
  type?: string;
  url?: string;
  identifier?: string;
  value?: string;
  position?: { start?: { line?: number } };
  children?: MarkdownNode[];
}

const SEVERITY_RANK: Record<DocumentHealthSeverity, number> = {
  error: 0,
  warning: 1,
  info: 2,
};

const KIND_RANK: Record<DocumentHealthIssueKind, number> = {
  'broken-link': 0,
  'missing-image': 1,
  'unused-image': 2,
  'markdown-compat': 3,
};

function hashIssueValue(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function createIssueId(
  kind: DocumentHealthIssueKind,
  filePath: string,
  line: number,
  relatedPath: string | null,
  message: string,
): string {
  const seed = `${normalizeHealthPath(filePath)}|${line}|${relatedPath ?? ''}|${message}`;
  return `${kind}:${hashIssueValue(seed)}`;
}

/**
 * Normalize a filesystem path for case-insensitive comparisons on Windows,
 * mirroring the rules used by the image asset audit.
 */
export function normalizeHealthPath(path: string): string {
  let slash = path.trim().replace(/\\/g, '/');
  if (/^\/\/\?\/unc\//i.test(slash)) {
    slash = `//${slash.slice(8)}`;
  } else if (/^\/\/\?\/[a-z]:\//i.test(slash)) {
    slash = slash.slice(4);
  }
  const prefix = /^[a-z]:/i.test(slash)
    ? slash.slice(0, 2).toLowerCase()
    : slash.startsWith('/')
      ? '/'
      : '';
  const remainder = prefix ? slash.slice(prefix.length) : slash;
  const segments: string[] = [];
  for (const segment of remainder.split('/')) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (segments.length > 0 && segments[segments.length - 1] !== '..') segments.pop();
      else if (!prefix) segments.push('..');
    } else {
      segments.push(segment);
    }
  }
  const normalized = prefix + (prefix && prefix !== '/' ? '/' : '') + segments.join('/');
  return /^[a-z]:/i.test(normalized) ? normalized.toLowerCase() : normalized;
}

function isPathWithinWorkspace(candidate: string, workspacePath: string): boolean {
  const normalizedCandidate = normalizeHealthPath(candidate);
  const normalizedRoot = normalizeHealthPath(workspacePath);
  if (normalizedCandidate === normalizedRoot) return true;
  const prefix = normalizedRoot.endsWith('/') ? normalizedRoot : `${normalizedRoot}/`;
  return normalizedCandidate.startsWith(prefix);
}

function isRelativeLinkDestination(href: string): boolean {
  let destination = href.trim();
  if (destination.startsWith('<') && destination.endsWith('>')) {
    destination = destination.slice(1, -1);
  }
  const hashIndex = destination.indexOf('#');
  if (hashIndex >= 0) destination = destination.slice(0, hashIndex);
  let decoded = destination.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // Keep the raw value when it contains an invalid percent escape.
  }
  if (!decoded) return false;
  if (/^[a-zA-Z]:[\\/]/.test(decoded)) return false;
  if (/^(?:\\\\|\/\/)/.test(decoded)) return false;
  if (decoded.startsWith('/')) return false;
  return true;
}

function fileNameOf(path: string): string {
  const separator = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return separator >= 0 ? path.slice(separator + 1) : path;
}

/** Collect Markdown link destinations (inline, reference-style and HTML anchors) with line numbers. */
export function collectMarkdownDocumentLinks(markdown: string): MarkdownLinkReference[] {
  const tree = parseMarkdownAst(markdown) as unknown as MarkdownNode;
  const definitions = new Map<string, string>();
  const collectDefinitions = (node: MarkdownNode) => {
    if (node.type === 'definition' && node.identifier && node.url) {
      definitions.set(node.identifier.toLowerCase(), node.url);
    }
    node.children?.forEach(collectDefinitions);
  };
  collectDefinitions(tree);

  const links: MarkdownLinkReference[] = [];
  const walk = (node: MarkdownNode) => {
    if (node.type === 'link' && node.url !== undefined) {
      links.push({ destination: node.url, line: node.position?.start?.line ?? 1 });
    } else if (node.type === 'linkReference' && node.identifier) {
      const destination = definitions.get(node.identifier.toLowerCase());
      if (destination !== undefined) {
        links.push({ destination, line: node.position?.start?.line ?? 1 });
      }
    } else if (node.type === 'html' && node.value) {
      const pattern = /<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
      for (const match of node.value.matchAll(pattern)) {
        const destination = match[1] ?? match[2] ?? match[3];
        if (destination) {
          links.push({ destination, line: node.position?.start?.line ?? 1 });
        }
      }
    }
    node.children?.forEach(walk);
  };

  walk(tree);
  return links;
}

export function analyzeMarkdownCompatibility(
  markdown: string,
  filePath: string,
  extensions?: Partial<MarkdownExtensionsConfig> | null,
  language: Language = 'zh-CN',
): DocumentHealthIssue[] {
  const validation = markdownAdapter.validate(markdown, extensions, language);
  const details: ValidationWarningDetail[] =
    validation.warningDetails.length > 0
      ? validation.warningDetails
      : validation.warnings.map((message) => ({ code: 'parse', message, line: 1 }));

  return details.map((detail) => ({
    id: createIssueId('markdown-compat', filePath, detail.line, null, detail.message),
    kind: 'markdown-compat',
    severity: detail.code === 'parse' ? 'error' : 'warning',
    filePath,
    line: detail.line,
    message: detail.message,
    relatedPath: null,
    fixHint:
      detail.code === 'parse'
        ? translate(language, 'health.fix.parse')
        : detail.code === 'footnote'
          ? translate(language, 'health.fix.footnote')
          : detail.code === 'extension'
            ? translate(language, 'health.fix.extension')
            : translate(language, 'health.fix.compat'),
  }));
}

export function compareHealthIssues(left: DocumentHealthIssue, right: DocumentHealthIssue): number {
  if (SEVERITY_RANK[left.severity] !== SEVERITY_RANK[right.severity]) {
    return SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity];
  }
  const leftPath = normalizeHealthPath(left.filePath);
  const rightPath = normalizeHealthPath(right.filePath);
  if (leftPath !== rightPath) return leftPath < rightPath ? -1 : 1;
  if (left.line !== right.line) return left.line - right.line;
  if (KIND_RANK[left.kind] !== KIND_RANK[right.kind]) {
    return KIND_RANK[left.kind] - KIND_RANK[right.kind];
  }
  if (left.message !== right.message) return left.message < right.message ? -1 : 1;
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

export function dedupeHealthIssues(issues: DocumentHealthIssue[]): DocumentHealthIssue[] {
  const seen = new Set<string>();
  const result: DocumentHealthIssue[] = [];
  for (const issue of issues) {
    if (seen.has(issue.id)) continue;
    seen.add(issue.id);
    result.push(issue);
  }
  return result;
}

export function buildUnusedImageIssues(
  assets: WorkspaceImageHealthEntry[],
  language: Language = 'zh-CN',
): DocumentHealthIssue[] {
  return assets
    .filter((asset) => !asset.referenced)
    .map((asset) => {
      const message = translate(language, 'health.message.unusedImage', {
        path: asset.relativePath ?? asset.path,
      });
      return {
        id: createIssueId('unused-image', asset.path, 0, null, message),
        kind: 'unused-image' as const,
        severity: 'info' as const,
        filePath: asset.path,
        line: 0,
        message,
        relatedPath: null,
        fixHint: translate(language, 'health.fix.unusedImage'),
      };
    });
}

function createDocumentAnalysisContext(options: DocumentHealthAnalysisOptions) {
  const knownFiles = new Set(
    Array.from(options.workspaceFilePaths ?? []).map((path) => normalizeHealthPath(path)),
  );
  const knownAssets = new Set((options.assetPaths ?? []).map((path) => normalizeHealthPath(path)));

  const exists = async (absolutePath: string): Promise<boolean> => {
    const normalized = normalizeHealthPath(absolutePath);
    if (knownFiles.has(normalized) || knownAssets.has(normalized)) return true;
    if (!options.fileExists) return false;
    try {
      return await options.fileExists(absolutePath);
    } catch {
      return false;
    }
  };

  return { exists };
}

/**
 * Analyze one Markdown document for broken local links, missing images and
 * compatibility warnings. Read-only: callers provide file existence checks
 * or a workspace inventory; no filesystem or network access happens here.
 */
export async function analyzeDocumentHealth(
  filePath: string,
  markdown: string,
  options: DocumentHealthAnalysisOptions = {},
): Promise<DocumentHealthAnalysisResult> {
  const language = options.language ?? 'zh-CN';
  const issues: DocumentHealthIssue[] = [];
  const { exists } = createDocumentAnalysisContext(options);
  const normalizedDocumentPath = normalizeHealthPath(filePath);
  const documentDirectory = filePath.replace(/[\\/][^\\/]*$/, '');
  const imageBaseDirectory = documentDirectory || options.workspacePath || '';
  let scannedLinks = 0;
  let scannedImages = 0;
  let cancelled = false;

  const links = collectMarkdownDocumentLinks(markdown);
  for (const link of links) {
    if (options.signal?.aborted) {
      cancelled = true;
      break;
    }
    const resolved = resolveDocumentLink(link.destination, filePath, language);
    if (resolved.kind === 'external') continue;
    scannedLinks += 1;

    if (resolved.kind === 'invalid') {
      const message = translate(language, 'health.message.brokenLink', { reason: resolved.reason });
      issues.push({
        id: createIssueId('broken-link', filePath, link.line, link.destination, message),
        kind: 'broken-link',
        severity: 'warning',
        filePath,
        line: link.line,
        message,
        relatedPath: link.destination,
        fixHint: translate(language, 'health.fix.brokenLink'),
      });
      continue;
    }

    let targetPath = resolved.path;
    if (
      options.workspacePath &&
      isRelativeLinkDestination(link.destination) &&
      !isPathWithinWorkspace(targetPath, options.workspacePath)
    ) {
      const message = translate(language, 'health.message.outsideWorkspace', {
        destination: link.destination,
      });
      issues.push({
        id: createIssueId('broken-link', filePath, link.line, targetPath, message),
        kind: 'broken-link',
        severity: 'warning',
        filePath,
        line: link.line,
        message,
        relatedPath: targetPath,
        fixHint: translate(language, 'health.fix.outsideWorkspace'),
      });
      continue;
    }

    const isSelfReference = normalizeHealthPath(targetPath) === normalizedDocumentPath;
    let targetExists = isSelfReference || (await exists(targetPath));
    if (!targetExists && !hasFileExtension(targetPath)) {
      const withExtension = `${targetPath}.md`;
      if (await exists(withExtension)) {
        targetPath = withExtension;
        targetExists = true;
      }
    }
    if (!targetExists) {
      const message = translate(language, 'health.message.linkMissing', {
        destination: link.destination,
      });
      issues.push({
        id: createIssueId('broken-link', filePath, link.line, targetPath, message),
        kind: 'broken-link',
        severity: 'error',
        filePath,
        line: link.line,
        message,
        relatedPath: targetPath,
        fixHint: translate(language, 'health.fix.linkMissing', { path: targetPath }),
      });
    }
  }

  if (!cancelled) {
    const audit = auditMarkdownImageAssets(markdown, filePath, options.workspacePath ?? imageBaseDirectory, options.assetPaths ?? []);
    scannedImages = audit.references.length;
    for (const reference of audit.missing) {
      if (options.signal?.aborted) {
        cancelled = true;
        break;
      }
      const resolvedImagePath = resolveLocalImagePath(reference.destination, imageBaseDirectory);
      if (resolvedImagePath && (await exists(resolvedImagePath))) continue;
      const message = translate(language, 'health.message.missingImage', {
        destination: reference.destination,
      });
      issues.push({
        id: createIssueId('missing-image', filePath, reference.line, resolvedImagePath ?? reference.destination, message),
        kind: 'missing-image',
        severity: 'error',
        filePath,
        line: reference.line,
        message,
        relatedPath: resolvedImagePath ?? reference.destination,
        fixHint: translate(language, 'health.fix.missingImage'),
      });
    }
  }

  if (!cancelled) {
    issues.push(...analyzeMarkdownCompatibility(markdown, filePath, options.extensions, language));
  }

  return {
    issues: dedupeHealthIssues(issues),
    scannedLinks,
    scannedImages,
    cancelled,
  };
}

export async function analyzeWorkspaceHealth(
  input: AnalyzeWorkspaceHealthInput,
): Promise<DocumentHealthReport> {
  const maxIssues = Math.max(1, input.maxIssues ?? DEFAULT_MAX_HEALTH_ISSUES);
  const issues: DocumentHealthIssue[] = [];
  let scannedDocuments = 0;
  let scannedLinks = 0;
  let scannedImages = 0;
  let cancelledBySignal = false;
  const preCancelled = input.cancelled ?? false;
  let truncated = false;
  const total = input.documents.length;
  const assetPaths = (input.assets ?? []).map((asset) => asset.path);

  for (let index = 0; index < input.documents.length; index += 1) {
    if (input.signal?.aborted) {
      cancelledBySignal = true;
      break;
    }
    const document = input.documents[index];
    const result = await analyzeDocumentHealth(document.filePath, document.content, {
      workspacePath: input.workspacePath,
      workspaceFilePaths: input.workspaceFilePaths,
      assetPaths,
      fileExists: input.fileExists,
      signal: input.signal,
      extensions: input.extensions,
      language: input.language,
    });
    scannedDocuments += 1;
    scannedLinks += result.scannedLinks;
    scannedImages += result.scannedImages;
    issues.push(...result.issues);
    input.onProgress?.(scannedDocuments, total);
    if (result.cancelled) {
      cancelledBySignal = true;
      break;
    }
    if (issues.length >= maxIssues) {
      if (index < input.documents.length - 1) truncated = true;
      break;
    }
  }

  if (!cancelledBySignal && !preCancelled && input.assets) {
    for (const issue of buildUnusedImageIssues(input.assets, input.language)) {
      if (issues.length >= maxIssues) {
        truncated = true;
        break;
      }
      issues.push(issue);
    }
  }

  const deduped = dedupeHealthIssues(issues).sort(compareHealthIssues);
  if (deduped.length > maxIssues) {
    deduped.length = maxIssues;
    truncated = true;
  }

  return {
    issues: deduped,
    stats: {
      scannedDocuments,
      skippedLargeDocuments: input.skippedLargeDocuments ?? 0,
      skippedUnreadableDocuments: input.skippedUnreadableDocuments ?? 0,
      skippedOverLimitDocuments: input.skippedOverLimitDocuments ?? 0,
      scannedLinks,
      scannedImages,
      truncated,
      cancelled: cancelledBySignal || preCancelled,
    },
  };
}

export function formatHealthIssueLocation(
  issue: DocumentHealthIssue,
  language: Language = 'zh-CN',
): string {
  const name = fileNameOf(issue.filePath);
  if (language === 'zh-CN') {
    return issue.line > 0 ? `${name} · 第 ${issue.line} 行` : name;
  }
  return issue.line > 0 ? translate(language, 'health.locationWithLine', { name, line: issue.line }) : name;
}
