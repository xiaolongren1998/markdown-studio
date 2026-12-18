import { describe, expect, it } from 'vitest';
import { getFileTreeAncestorDirectories, getFileTreeNameMatch, searchFileTree } from '../../src/features/workspace/fileTreeSearch';
import type { FileTreeNode } from '../../src/services/file-service/fileService';

const tree: FileTreeNode[] = [
  {
    name: 'Notes',
    path: 'C:/docs/Notes',
    isDir: true,
    children: [
      { name: 'Meeting.md', path: 'C:/docs/Notes/Meeting.md', isDir: false },
      {
        name: 'Research',
        path: 'C:/docs/Notes/Research',
        isDir: true,
        children: [
          { name: 'Architecture.MD', path: 'C:/docs/Notes/Research/Architecture.MD', isDir: false },
        ],
      },
    ],
  },
  { name: 'README.md', path: 'C:/docs/README.md', isDir: false },
  { name: 'assets', path: 'C:/docs/assets', isDir: true, children: [] },
];

describe('searchFileTree', () => {
  it('keeps matching files and their ancestor directories', () => {
    const result = searchFileTree(tree, 'architecture');

    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].name).toBe('Notes');
    expect(result.nodes[0].children?.[0].name).toBe('Research');
    expect(result.nodes[0].children?.[0].children?.[0].name).toBe('Architecture.MD');
    expect(result.matchingFiles).toBe(1);
    expect(result.matchingDirectories).toBe(0);
  });

  it('counts matching directories independently and keeps their matching descendants only', () => {
    const result = searchFileTree(tree, 'notes');

    expect(result.nodes).toHaveLength(1);
    expect(result.nodes[0].name).toBe('Notes');
    expect(result.nodes[0].children).toEqual([]);
    expect(result.matchingFiles).toBe(0);
    expect(result.matchingDirectories).toBe(1);
  });

  it('matches file names case-insensitively and trims surrounding whitespace', () => {
    const result = searchFileTree(tree, '  README  ');

    expect(result.nodes.map((node) => node.name)).toEqual(['README.md']);
    expect(result.matchingFiles).toBe(1);
  });

  it('returns the original tree and zero counts for an empty query', () => {
    const result = searchFileTree(tree, '   ');

    expect(result.nodes).toBe(tree);
    expect(result.matchingFiles).toBe(0);
    expect(result.matchingDirectories).toBe(0);
  });
});

describe('getFileTreeNameMatch', () => {
  it('returns the matching segment while preserving the original letter case', () => {
    expect(getFileTreeNameMatch('Architecture.MD', 'arch')).toEqual({
      before: '',
      match: 'Arch',
      after: 'itecture.MD',
    });
  });

  it('returns null when there is no match', () => {
    expect(getFileTreeNameMatch('README.md', 'guide')).toBeNull();
  });
});

describe('getFileTreeAncestorDirectories', () => {
  it('returns all parent directories for a nested active file', () => {
    expect(getFileTreeAncestorDirectories(tree, 'c:\\docs\\notes\\research\\architecture.md')).toEqual([
      'C:/docs/Notes',
      'C:/docs/Notes/Research',
    ]);
  });

  it('returns an empty list for files outside the current tree', () => {
    expect(getFileTreeAncestorDirectories(tree, 'C:/elsewhere/missing.md')).toEqual([]);
  });
});
