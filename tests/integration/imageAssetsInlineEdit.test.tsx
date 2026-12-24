// @vitest-environment jsdom

import { act, createElement, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { renameWorkspaceImageAsset, scanWorkspaceImageAssets, moveWorkspaceImageAssetToTrash, deleteWorkspaceImageAsset } = vi.hoisted(() => ({
  renameWorkspaceImageAsset: vi.fn().mockResolvedValue(undefined),
  moveWorkspaceImageAssetToTrash: vi.fn().mockResolvedValue({ status: 'trashed', path: 'C:\\docs\\assets\\cover.png', errorKind: null, message: null }),
  deleteWorkspaceImageAsset: vi.fn().mockResolvedValue({ status: 'permanent', path: 'C:\\docs\\assets\\cover.png', errorKind: null, message: null }),
  scanWorkspaceImageAssets: vi.fn().mockResolvedValue({
    assets: [
      {
        path: 'C:\\docs\\assets\\cover.png',
        relativePath: 'assets/cover.png',
        fileName: 'cover.png',
        size: 1024,
        modifiedMillis: null,
        referenced: false,
        referenceDocuments: [],
      },
    ],
    scannedDocuments: 1,
    skippedLargeDocuments: 0,
  }),
}));

vi.mock('@tauri-apps/api/core', () => ({
  convertFileSrc: (path: string) => `asset://${path}`,
}));

vi.mock('../../src/services/image-service/imageService', () => ({
  imageService: {
    inspectWorkspaceImageRenameTransactions: vi.fn().mockResolvedValue([]),
    scanWorkspaceImageAssets,
    renameWorkspaceImageAsset,
    moveWorkspaceImageAssetToTrash,
    deleteWorkspaceImageAsset,
  },
}));

import { WorkspaceImageAssetsPanel, type WorkspaceImageAssetsPanelHandle } from '../../src/components/sidebar/WorkspaceImageAssetsPanel';
import { useAppDialogStore } from '../../src/components/dialogs/appDialogStore';

const mountedRoots: Root[] = [];
const mountedContainers: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => {
    for (const root of mountedRoots.splice(0)) root.unmount();
  });
  for (const container of mountedContainers.splice(0)) container.remove();
  renameWorkspaceImageAsset.mockClear();
  moveWorkspaceImageAssetToTrash.mockClear();
  deleteWorkspaceImageAsset.mockClear();
  scanWorkspaceImageAssets.mockClear();
  useAppDialogStore.setState({ queue: [] });
});

describe('WorkspaceImageAssetsPanel inline rename', () => {
  it('renames an unreferenced image in place without a browser prompt', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    await act(async () => {
      root.render(createElement(WorkspaceImageAssetsPanel, {
        workspacePath: 'C:\\docs',
        activeMarkdown: '',
        activeDocumentPath: 'C:\\docs\\index.md',
        openDocuments: [],
        onDocumentsUpdated: vi.fn().mockResolvedValue(undefined),
      }));
    });

    expect(container.textContent).toContain('cover.png');
    await act(async () => {
      (container.querySelector('.image-asset-rename') as HTMLButtonElement).click();
    });
    const input = container.querySelector('.inline-edit-input') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe('cover.png');
    expect(input.selectionEnd).toBe('cover'.length);

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, 'banner.png');
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    expect(renameWorkspaceImageAsset).toHaveBeenCalledWith(
      'C:\\docs',
      'C:\\docs\\assets\\cover.png',
      'banner.png',
    );
  });

  it('exposes context-menu attributes and imperative rename for right-click actions', async () => {
    const handleRef = createRef<WorkspaceImageAssetsPanelHandle | null>();
    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    await act(async () => {
      root.render(createElement(WorkspaceImageAssetsPanel, {
        ref: handleRef,
        workspacePath: 'C:\\docs',
        activeMarkdown: '',
        activeDocumentPath: 'C:\\docs\\index.md',
        openDocuments: [],
        onDocumentsUpdated: vi.fn().mockResolvedValue(undefined),
      }));
    });

    const panel = container.querySelector('.workspace-image-assets') as HTMLElement;
    expect(panel.dataset.contextMenu).toBe('image-panel');
    const asset = container.querySelector('.image-asset-item') as HTMLElement;
    expect(asset.dataset.contextMenu).toBe('image-asset');
    expect(asset.dataset.assetPath).toBe('C:\\docs\\assets\\cover.png');
    expect(asset.dataset.assetName).toBe('cover.png');
    expect(asset.dataset.assetReferenced).toBe('false');

    await act(async () => {
      handleRef.current?.startRename('C:\\docs\\assets\\cover.png');
    });
    const input = container.querySelector('.inline-edit-input') as HTMLInputElement;
    expect(input).not.toBeNull();
    expect(input.value).toBe('cover.png');
  });

  it('moves an unreferenced image to the system recycle bin after confirmation', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    mountedContainers.push(container);
    const root = createRoot(container);
    mountedRoots.push(root);
    await act(async () => {
      root.render(createElement(WorkspaceImageAssetsPanel, {
        workspacePath: 'C:\\docs',
        activeMarkdown: '',
        activeDocumentPath: 'C:\\docs\\index.md',
        openDocuments: [],
        onDocumentsUpdated: vi.fn().mockResolvedValue(undefined),
      }));
    });

    const deleteButton = container.querySelector('.image-asset-delete') as HTMLButtonElement;
    expect(deleteButton).not.toBeNull();
    await act(async () => {
      deleteButton.click();
    });
    const request = useAppDialogStore.getState().queue[0];
    expect(request.title).toBe('移到回收站');
    expect(request.message).toContain('将图片「cover.png」移到系统回收站');

    await act(async () => {
      useAppDialogStore.getState().close(true);
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(moveWorkspaceImageAssetToTrash).toHaveBeenCalledWith('C:\\docs', 'C:\\docs\\assets\\cover.png');
    expect(deleteWorkspaceImageAsset).not.toHaveBeenCalled();
    expect(scanWorkspaceImageAssets).toHaveBeenCalledTimes(2);
  });
});
