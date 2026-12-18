import type { FileTreeNode } from '../../services/file-service/fileService';

export interface FileTreeSearchResult {
  nodes: FileTreeNode[];
  matchingFiles: number;
  matchingDirectories: number;
}

export function searchFileTree(nodes: FileTreeNode[], query: string): FileTreeSearchResult {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  if (!normalizedQuery) {
    return {
      nodes,
      matchingFiles: 0,
      matchingDirectories: 0,
    };
  }

  let matchingFiles = 0;
  let matchingDirectories = 0;

  const filter = (entries: FileTreeNode[]): FileTreeNode[] => {
    const result: FileTreeNode[] = [];

    for (const node of entries) {
      const nameMatches = node.name.toLocaleLowerCase().includes(normalizedQuery);
      if (node.isDir) {
        const children = filter(node.children ?? []);
        if (nameMatches) matchingDirectories += 1;
        if (nameMatches || children.length > 0) {
          result.push({ ...node, children });
        }
      } else if (nameMatches) {
        matchingFiles += 1;
        result.push(node);
      }
    }

    return result;
  };

  return {
    nodes: filter(nodes),
    matchingFiles,
    matchingDirectories,
  };
}

export function getFileTreeNameMatch(name: string, query: string): {
  before: string;
  match: string;
  after: string;
} | null {
  const normalizedQuery = query.trim();
  if (!normalizedQuery) return null;

  const index = name.toLocaleLowerCase().indexOf(normalizedQuery.toLocaleLowerCase());
  if (index < 0) return null;

  return {
    before: name.slice(0, index),
    match: name.slice(index, index + normalizedQuery.length),
    after: name.slice(index + normalizedQuery.length),
  };
}

export function getFileTreeAncestorDirectories(
  nodes: FileTreeNode[],
  targetFilePath: string,
): string[] {
  const normalize = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '').toLocaleLowerCase();
  const target = normalize(targetFilePath);

  const visit = (entries: FileTreeNode[], ancestors: string[]): string[] | null => {
    for (const node of entries) {
      if (node.isDir) {
        const nested = visit(node.children ?? [], [...ancestors, node.path]);
        if (nested) return nested;
      } else if (normalize(node.path) === target) {
        return ancestors;
      }
    }
    return null;
  };

  return visit(nodes, []) ?? [];
}
