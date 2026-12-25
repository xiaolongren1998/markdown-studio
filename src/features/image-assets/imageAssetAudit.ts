import { unified } from 'unified';
import remarkParse from 'remark-parse';

export interface ImageReference {
  destination: string;
  line: number;
}

export interface ImageAssetAuditResult {
  references: ImageReference[];
  missing: ImageReference[];
  unusedAssets: string[];
  externalReferences: ImageReference[];
}

type MarkdownNode = {
  type?: string;
  url?: string;
  identifier?: string;
  value?: string;
  position?: { start?: { line?: number } };
  children?: MarkdownNode[];
};

function normalizePath(path: string): string {
  let slash = path.replace(/\\/g, '/');
  // Rust canonicalize() may return Windows extended-length paths (//?/C:/...),
  // while document paths from the UI commonly use ordinary drive paths.
  if (/^\/\/\?\/unc\//i.test(slash)) {
    slash = `//${slash.slice(8)}`;
  } else if (/^\/\/\?\/[a-z]:\//i.test(slash)) {
    slash = slash.slice(4);
  }
  const prefix = /^[a-z]:/i.test(slash) ? slash.slice(0, 2).toLowerCase() : slash.startsWith('/') ? '/' : '';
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

export function isExternalDestination(value: string): boolean {
  return /^(?:https?:|data:|blob:|asset:|mailto:|tel:|#)/i.test(value.trim());
}

function collectReferences(markdown: string): ImageReference[] {
  const tree = unified().use(remarkParse).parse(markdown) as unknown as MarkdownNode;
  const definitions = new Map<string, string>();
  const references: ImageReference[] = [];

  const collectDefinitions = (node: MarkdownNode) => {
    if (node.type === 'definition' && node.identifier && node.url) {
      definitions.set(node.identifier.toLowerCase(), node.url);
    }
    node.children?.forEach(collectDefinitions);
  };
  collectDefinitions(tree);

  const walk = (node: MarkdownNode) => {
    if (node.type === 'image' && node.url) {
      references.push({ destination: node.url, line: node.position?.start?.line ?? 1 });
    } else if (node.type === 'imageReference' && node.identifier) {
      const destination = definitions.get(node.identifier.toLowerCase());
      if (destination) references.push({ destination, line: node.position?.start?.line ?? 1 });
    } else if (node.type === 'html' && node.value) {
      const pattern = /<img\b[^>]*?\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
      for (const match of node.value.matchAll(pattern)) {
        const destination = match[1] ?? match[2] ?? match[3];
        if (destination) references.push({ destination, line: node.position?.start?.line ?? 1 });
      }
    }
    node.children?.forEach(walk);
  };

  walk(tree);
  return references;
}

/**
 * Compare local Markdown image references with a caller-provided inventory of
 * image files. The inventory should contain absolute paths from the workspace
 * tree; this function performs no filesystem access.
 */
export function auditMarkdownImageAssets(
  markdown: string,
  documentPath: string,
  workspacePath: string,
  assetFilePaths: string[],
): ImageAssetAuditResult {
  const references = collectReferences(markdown);
  const externalReferences = references.filter((item) => isExternalDestination(item.destination));
  const localReferences = references.filter((item) => !isExternalDestination(item.destination));
  const documentDirectory = documentPath.replace(/[\\/][^\\/]*$/, '');
  const baseDirectory = documentDirectory || workspacePath;
  const knownFiles = new Set(assetFilePaths.map(normalizePath));
  const referencedFiles = new Set<string>();

  const missing = localReferences.filter((item) => {
    let destination = item.destination.trim();
    try {
      destination = decodeURIComponent(destination);
    } catch {
      // Keep malformed percent-encoded paths unchanged for diagnosis.
    }
    const absolute = /^[a-z]:[\\/]/i.test(destination) || destination.startsWith('\\\\') || destination.startsWith('/');
    const resolved = absolute
      ? destination
      : `${baseDirectory.replace(/[\\/]+$/, '')}/${destination.replace(/^\.\//, '')}`;
    const normalized = normalizePath(resolved);
    referencedFiles.add(normalized);
    return !knownFiles.has(normalized);
  });

  const unusedAssets = assetFilePaths.filter((path) => {
    const normalized = normalizePath(path);
    const inAssetsDirectory = normalized.split('/').some((segment) => segment.toLowerCase() === 'assets');
    return inAssetsDirectory && !referencedFiles.has(normalized);
  });

  return { references, missing, unusedAssets, externalReferences };
}
