import { beforeEach, describe, expect, it, vi } from 'vitest';
import { documentHealthService } from '../../src/services/health-service/documentHealthService';
import { fileService } from '../../src/services/file-service/fileService';
import { imageService } from '../../src/services/image-service/imageService';

vi.mock('../../src/services/file-service/fileService', () => ({
  fileService: {
    isDesktop: vi.fn(),
    listWorkspaceTree: vi.fn(),
    getFileMetadataStrict: vi.fn(),
    readMarkdownFile: vi.fn(),
  },
}));

vi.mock('../../src/services/image-service/imageService', () => ({
  imageService: {
    scanWorkspaceImageAssets: vi.fn(),
  },
}));

const isDesktopMock = vi.mocked(fileService.isDesktop);
const listWorkspaceTreeMock = vi.mocked(fileService.listWorkspaceTree);
const getFileMetadataStrictMock = vi.mocked(fileService.getFileMetadataStrict);
const readMarkdownFileMock = vi.mocked(fileService.readMarkdownFile);
const scanWorkspaceImageAssetsMock = vi.mocked(imageService.scanWorkspaceImageAssets);

const tree = [
  { name: 'a.md', path: 'C:/ws/a.md', isDir: false },
  { name: 'b.md', path: 'C:/ws/b.md', isDir: false },
  { name: 'huge.md', path: 'C:/ws/huge.md', isDir: false },
  {
    name: 'assets',
    path: 'C:/ws/assets',
    isDir: true,
    children: [
      { name: 'used.png', path: 'C:/ws/assets/used.png', isDir: false },
      { name: 'unused.png', path: 'C:/ws/assets/unused.png', isDir: false },
    ],
  },
];

const imageScan = {
  assets: [
    {
      path: 'C:/ws/assets/used.png',
      relativePath: 'assets/used.png',
      fileName: 'used.png',
      size: 10,
      modifiedMillis: null,
      referenced: true,
      referenceDocuments: ['a.md'],
    },
    {
      path: 'C:/ws/assets/unused.png',
      relativePath: 'assets/unused.png',
      fileName: 'unused.png',
      size: 10,
      modifiedMillis: null,
      referenced: false,
      referenceDocuments: [],
    },
  ],
  scannedDocuments: 2,
  skippedLargeDocuments: 0,
};

beforeEach(() => {
  vi.clearAllMocks();
  isDesktopMock.mockReturnValue(true);
});

describe('documentHealthService', () => {
  it('scans a workspace asynchronously, prefers open document content and reports skipped large files', async () => {
    listWorkspaceTreeMock.mockResolvedValue(tree);
    scanWorkspaceImageAssetsMock.mockResolvedValue(imageScan);
    getFileMetadataStrictMock.mockImplementation(async (path: string) => {
      if (path === 'C:/ws/a.md') return { mtime: 1, size: 10 };
      if (path === 'C:/ws/b.md') return { mtime: 1, size: 10 };
      if (path === 'C:/ws/huge.md') return { mtime: 1, size: 6 * 1024 * 1024 };
      return null;
    });
    readMarkdownFileMock.mockResolvedValue('![img](assets/missing.png)\n');

    const progress: Array<[number, number]> = [];
    const report = await documentHealthService.scanWorkspace({
      workspacePath: 'C:/ws',
      openDocuments: [{ path: 'C:/ws/a.md', content: '[broken](missing.md)\n' }],
      onProgress: (processed, total) => progress.push([processed, total]),
    });

    expect(listWorkspaceTreeMock).toHaveBeenCalledWith('C:/ws');
    expect(readMarkdownFileMock).toHaveBeenCalledTimes(1);
    expect(readMarkdownFileMock).toHaveBeenCalledWith('C:/ws/b.md');
    expect(readMarkdownFileMock).not.toHaveBeenCalledWith('C:/ws/a.md');

    const kinds = report.issues.map((issue) => issue.kind);
    expect(kinds).toContain('broken-link');
    expect(kinds).toContain('missing-image');
    expect(kinds).toContain('unused-image');
    const unused = report.issues.find((issue) => issue.kind === 'unused-image');
    expect(unused?.filePath).toBe('C:/ws/assets/unused.png');
    expect(report.stats.scannedDocuments).toBe(2);
    expect(report.stats.skippedLargeDocuments).toBe(1);
    expect(progress.length).toBeGreaterThan(0);
    expect(progress[progress.length - 1]).toEqual([3, 3]);
  });

  it('returns partial results marked cancelled when the scan is aborted', async () => {
    listWorkspaceTreeMock.mockResolvedValue(tree);
    scanWorkspaceImageAssetsMock.mockResolvedValue(imageScan);
    getFileMetadataStrictMock.mockImplementation(async (path: string) =>
      path === 'C:/ws/a.md' || path === 'C:/ws/b.md' || path === 'C:/ws/huge.md'
        ? { mtime: 1, size: 10 }
        : null,
    );
    readMarkdownFileMock.mockResolvedValue('[missing](missing.md)\n');

    const controller = new AbortController();
    const report = await documentHealthService.scanWorkspace({
      workspacePath: 'C:/ws',
      signal: controller.signal,
      onProgress: (processed) => {
        if (processed === 1) controller.abort();
      },
    });

    expect(report.stats.cancelled).toBe(true);
    expect(report.stats.scannedDocuments).toBe(1);
    expect(report.issues.some((issue) => issue.kind === 'broken-link')).toBe(true);
  });

  it('surfaces workspace scan failures with a readable message', async () => {
    listWorkspaceTreeMock.mockResolvedValue(tree);
    scanWorkspaceImageAssetsMock.mockRejectedValue(new Error('检测到未完成的图片重命名事务'));

    await expect(
      documentHealthService.scanWorkspace({ workspacePath: 'C:/ws' }),
    ).rejects.toThrow('检测到未完成的图片重命名事务');
  });

  it('scans the active document using on-disk existence checks', async () => {
    getFileMetadataStrictMock.mockImplementation(async (path: string) =>
      path === 'C:/ws/docs/exists.md' ? { mtime: 1, size: 1 } : null,
    );

    const report = await documentHealthService.scanDocument({
      filePath: 'C:/ws/docs/a.md',
      markdown: '[ok](exists.md)\n[missing](missing.md)\n![img](gone.png)',
      workspacePath: 'C:/ws',
    });

    expect(getFileMetadataStrictMock).toHaveBeenCalledWith('C:/ws/docs/exists.md');
    expect(getFileMetadataStrictMock).toHaveBeenCalledWith('C:/ws/docs/gone.png');
    const kinds = report.issues.map((issue) => issue.kind);
    expect(kinds.filter((kind) => kind === 'broken-link')).toHaveLength(1);
    expect(kinds.filter((kind) => kind === 'missing-image')).toHaveLength(1);
    expect(report.stats.scannedDocuments).toBe(1);
  });

  it('rejects unsaved documents and non-desktop environments', async () => {
    await expect(
      documentHealthService.scanDocument({ filePath: null, markdown: '# draft', workspacePath: null }),
    ).rejects.toThrow('当前文档尚未保存到磁盘');

    isDesktopMock.mockReturnValue(false);
    await expect(
      documentHealthService.scanWorkspace({ workspacePath: 'C:/ws' }),
    ).rejects.toThrow('仅 Tauri 桌面端支持扫描工作区健康状态');
  });
});
