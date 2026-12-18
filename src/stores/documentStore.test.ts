import { describe, expect, it } from 'vitest';
import { useDocumentStore } from './documentStore';

describe('document save state', () => {
  it('applies a save result only to the document that initiated it', () => {
    const store = useDocumentStore.getState();
    const firstTabId = store.createNewTab('first');
    const firstRevision = useDocumentStore.getState().tabs.find((tab) => tab.id === firstTabId)!.revision;

    const secondTabId = useDocumentStore.getState().createNewTab('second');
    useDocumentStore.getState().markTabSaved(
      firstTabId,
      '/notes/first.md',
      'first',
      firstRevision,
      123,
    );

    const tabs = useDocumentStore.getState().tabs;
    expect(tabs.find((tab) => tab.id === firstTabId)).toMatchObject({
      filePath: '/notes/first.md',
      dirty: false,
      lastKnownMtime: 123,
    });
    expect(tabs.find((tab) => tab.id === secondTabId)).toMatchObject({
      filePath: null,
      dirty: false,
    });
  });

  it('keeps a document dirty when it changes while a save is in flight', () => {
    const tabId = useDocumentStore.getState().createNewTab('version one');
    const savedRevision = useDocumentStore.getState().tabs.find((tab) => tab.id === tabId)!.revision;

    useDocumentStore.getState().markActiveDirty(true);
    useDocumentStore.getState().markTabSaved(
      tabId,
      '/notes/versioned.md',
      'version one',
      savedRevision,
      456,
    );

    expect(useDocumentStore.getState().tabs.find((tab) => tab.id === tabId)).toMatchObject({
      filePath: '/notes/versioned.md',
      dirty: true,
      lastKnownMtime: 456,
    });
  });
  it('creates recovered content as a dirty untitled document with a restart-safe unique ID', () => {
    const createRecoveredTab = useDocumentStore.getState().createRecoveredTab;
    const firstRecoveredId = createRecoveredTab('# recovered', 'notes.md');
    const secondRecoveredId = createRecoveredTab('# recovered again', 'notes.md');
    const tabs = useDocumentStore.getState().tabs;
    const tab = tabs.find((item) => item.id === firstRecoveredId)!;

    expect(tab).toMatchObject({
      content: '# recovered',
      filePath: null,
      fileName: '恢复 - notes.md',
      dirty: true,
    });
    expect(firstRecoveredId).toMatch(/^recovered-/);
    expect(secondRecoveredId).toMatch(/^recovered-/);
    expect(secondRecoveredId).not.toBe(firstRecoveredId);
    expect(firstRecoveredId).not.toMatch(/^doc-\\d+$/);
  });

  it('updates live content without changing the editor lifecycle version', () => {
    const tabId = useDocumentStore.getState().createNewTab('before');
    const before = useDocumentStore.getState().tabs.find((tab) => tab.id === tabId)!;

    useDocumentStore.getState().updateTabContent(tabId, 'before plus typed text');

    const after = useDocumentStore.getState().tabs.find((tab) => tab.id === tabId)!;
    expect(after.content).toBe('before plus typed text');
    expect(after.dirty).toBe(true);
    expect(after.revision).toBe(before.revision + 1);
    expect(after.editorVersion).toBe(before.editorVersion);
  });


  it('commits the latest editor content to the previous tab without leaking it into the next tab', () => {
    const firstId = useDocumentStore.getState().createNewTab('first persisted content');
    const secondId = useDocumentStore.getState().createNewTab('second persisted content');

    // Simulate a final editor transaction that has not yet reached the store's
    // regular onChange subscription when the user activates another tab.
    useDocumentStore.getState().switchTab(firstId, 'second content from the final editor transaction');

    const afterFirstSwitch = useDocumentStore.getState();
    expect(afterFirstSwitch.activeTabId).toBe(firstId);
    expect(afterFirstSwitch.tabs.find((tab) => tab.id === firstId)?.content)
      .toBe('first persisted content');
    expect(afterFirstSwitch.tabs.find((tab) => tab.id === secondId)?.content)
      .toBe('second content from the final editor transaction');

    useDocumentStore.getState().switchTab(secondId, 'first content from the final editor transaction');
    const afterReturn = useDocumentStore.getState();
    expect(afterReturn.activeTabId).toBe(secondId);
    expect(afterReturn.tabs.find((tab) => tab.id === firstId)?.content)
      .toBe('first content from the final editor transaction');
    expect(afterReturn.tabs.find((tab) => tab.id === secondId)?.content)
      .toBe('second content from the final editor transaction');
  });

  it('tracks content changes and editor lifecycle independently during mode switches', () => {
    const tabId = useDocumentStore.getState().createNewTab('original markdown');
    const before = useDocumentStore.getState().tabs.find((tab) => tab.id === tabId)!;

    useDocumentStore.getState().setActiveMode('source', 'original markdown');
    const unchanged = useDocumentStore.getState().tabs.find((tab) => tab.id === tabId)!;
    expect(unchanged).toMatchObject({
      content: 'original markdown',
      dirty: false,
      revision: before.revision,
      editorVersion: before.editorVersion + 1,
      mode: 'source',
    });

    useDocumentStore.getState().setActiveMode('wysiwyg', 'normalized markdown');
    const normalized = useDocumentStore.getState().tabs.find((tab) => tab.id === tabId)!;
    expect(normalized).toMatchObject({
      content: 'normalized markdown',
      dirty: true,
      revision: before.revision + 1,
      editorVersion: before.editorVersion + 2,
      mode: 'wysiwyg',
    });

    useDocumentStore.getState().setActiveMode('source', 'normalized markdown');
    const switchedAgain = useDocumentStore.getState().tabs.find((tab) => tab.id === tabId)!;
    expect(switchedAgain).toMatchObject({
      dirty: true,
      revision: normalized.revision,
      editorVersion: normalized.editorVersion + 1,
      mode: 'source',
    });
  });


  it('rebases tabs after a workspace folder is moved and flags changed disk versions', () => {
    const firstId = useDocumentStore.getState().createNewTab('local edit', 'C:\\work-old\\notes.md', 100);
    const secondId = useDocumentStore.getState().createNewTab('unchanged', 'C:\\work-old\\guide.md', 200);
    useDocumentStore.getState().markTabDirty(firstId, true);

    useDocumentStore.getState().rebasePathsAfterWorkspaceMove([
      { tabId: firstId, filePath: 'C:\\work-new\\notes.md', mtime: 150 },
      { tabId: secondId, filePath: 'C:\\work-new\\guide.md', mtime: 200 },
    ]);

    const tabs = useDocumentStore.getState().tabs;
    expect(tabs.find((tab) => tab.id === firstId)).toMatchObject({
      filePath: 'C:\\work-new\\notes.md',
      dirty: true,
      externalModified: true,
      lastKnownMtime: 100,
    });
    expect(tabs.find((tab) => tab.id === secondId)).toMatchObject({
      filePath: 'C:\\work-new\\guide.md',
      externalModified: false,
      lastKnownMtime: 200,
    });
  });

  it('updates every open document path when a parent directory is renamed', () => {
    const store = useDocumentStore.getState();
    const firstId = store.createNewTab('first', 'C:\\notes\\project\\one.md', 1);
    const secondId = useDocumentStore.getState().createNewTab('second', 'C:\\notes\\project\\nested\\two.md', 2);
    const unrelatedId = useDocumentStore.getState().createNewTab('other', 'C:\\notes\\project-old\\three.md', 3);

    useDocumentStore.getState().updatePathAfterRename('C:\\notes\\project', 'C:\\notes\\renamed', true);

    const tabs = useDocumentStore.getState().tabs;
    expect(tabs.find((tab) => tab.id === firstId)?.filePath).toBe('C:\\notes\\renamed\\one.md');
    expect(tabs.find((tab) => tab.id === secondId)?.filePath).toBe('C:\\notes\\renamed\\nested\\two.md');
    expect(tabs.find((tab) => tab.id === unrelatedId)?.filePath).toBe('C:\\notes\\project-old\\three.md');
  });

  it('renames only the exact file path when a file is renamed', () => {
    const store = useDocumentStore.getState();
    const fileId = store.createNewTab('file', '/notes/readme.md', 1);
    const siblingId = useDocumentStore.getState().createNewTab('sibling', '/notes/readme.md.bak', 2);

    useDocumentStore.getState().updatePathAfterRename('/notes/readme.md', '/notes/guide.md');

    const tabs = useDocumentStore.getState().tabs;
    expect(tabs.find((tab) => tab.id === fileId)?.filePath).toBe('/notes/guide.md');
    expect(tabs.find((tab) => tab.id === siblingId)?.filePath).toBe('/notes/readme.md.bak');
  });

});
