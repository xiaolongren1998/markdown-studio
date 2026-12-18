import { beforeEach, describe, expect, it } from 'vitest';
import { INITIAL_WELCOME_MARKDOWN, useDocumentStore } from '../../src/stores/documentStore';

describe('useDocumentStore multi-tab lifecycle', () => {
  beforeEach(() => {
    useDocumentStore.setState({
      tabs: [
        {
          id: 'doc-1',
          filePath: null,
          fileName: '未命名.md',
          content: INITIAL_WELCOME_MARKDOWN,
          mode: 'wysiwyg',
          dirty: false,
          revision: 1,
          lastSavedAt: null,
          lastKnownMtime: null,
          lastKnownSize: new TextEncoder().encode(INITIAL_WELCOME_MARKDOWN).byteLength,
          externalModified: false,
        },
      ],
      activeTabId: 'doc-1',
      warnings: [],
      lastError: null,
    });
  });

  it('reuses untouched initial tab when opening a file, and activates existing tab on reopen', () => {
    const store = useDocumentStore.getState();
    const id1 = store.openOrActivateFile('D:/notes/a.md', '# A', 1000);
    expect(id1).toBe('doc-1');
    expect(useDocumentStore.getState().tabs).toHaveLength(1);
    expect(useDocumentStore.getState().tabs[0].fileName).toBe('a.md');
    expect(useDocumentStore.getState().tabs[0].lastKnownSize).toBe(new TextEncoder().encode('# A').byteLength);

    const id2 = store.openOrActivateFile('D:/notes/b.md', '# B', 2000);
    expect(id2).not.toBe('doc-1');
    expect(useDocumentStore.getState().tabs).toHaveLength(2);
    expect(useDocumentStore.getState().activeTabId).toBe(id2);

    // Reopening a.md activates doc-1 without creating a 3rd tab
    const idAgain = store.openOrActivateFile('D:/notes/a.md', '# A', 1000);
    expect(idAgain).toBe('doc-1');
    expect(useDocumentStore.getState().activeTabId).toBe('doc-1');
    expect(useDocumentStore.getState().tabs).toHaveLength(2);
  });

  it('commits outgoing editor content when switching tabs and handles closing last tab', () => {
    const store = useDocumentStore.getState();
    store.openOrActivateFile('D:/notes/a.md', '# A', 1000);
    const idB = store.createNewTab('# B');
    expect(useDocumentStore.getState().activeTabId).toBe(idB);

    store.switchTab('doc-1', '# B modified');
    expect(useDocumentStore.getState().activeTabId).toBe('doc-1');
    expect(useDocumentStore.getState().tabs.find((t) => t.id === idB)?.content).toBe('# B modified');

    store.closeTab('doc-1');
    expect(useDocumentStore.getState().tabs).toHaveLength(1);
    expect(useDocumentStore.getState().activeTabId).toBe(idB);

    store.closeTab(idB);
    expect(useDocumentStore.getState().tabs).toHaveLength(1);
    expect(useDocumentStore.getState().tabs[0].filePath).toBeNull();
  });

  it('does not publish a document update or increment revision when content is unchanged', () => {
    const store = useDocumentStore.getState();
    const beforeState = useDocumentStore.getState();
    const beforeTab = beforeState.tabs[0];
    let notifications = 0;
    const unsubscribe = useDocumentStore.subscribe(() => {
      notifications += 1;
    });

    store.updateTabContent('doc-1', INITIAL_WELCOME_MARKDOWN);

    expect(useDocumentStore.getState()).toBe(beforeState);
    expect(useDocumentStore.getState().tabs[0]).toBe(beforeTab);
    expect(useDocumentStore.getState().tabs[0].revision).toBe(1);
    expect(notifications).toBe(0);

    store.updateTabContent('doc-1', '# Changed');
    const changedState = useDocumentStore.getState();
    expect(changedState.tabs[0].content).toBe('# Changed');
    expect(changedState.tabs[0].dirty).toBe(true);
    expect(changedState.tabs[0].revision).toBe(2);
    expect(notifications).toBe(1);

    unsubscribe();
  });

  it('updates tab path on rename and clears externalModified on reload', () => {
    const store = useDocumentStore.getState();
    store.openOrActivateFile('D:/notes/old.md', '# Old', 1000);
    store.updatePathAfterRename('D:/notes/old.md', 'D:/notes/new.md');
    expect(useDocumentStore.getState().tabs[0].filePath).toBe('D:/notes/new.md');
    expect(useDocumentStore.getState().tabs[0].fileName).toBe('new.md');

    store.setTabExternalModified('doc-1', true);
    expect(useDocumentStore.getState().tabs[0].externalModified).toBe(true);

    store.reloadTabContent('doc-1', '# External', 2000);
    const tab = useDocumentStore.getState().tabs[0];
    expect(tab.content).toBe('# External');
    expect(tab.externalModified).toBe(false);
    expect(tab.lastKnownMtime).toBe(2000);
    expect(tab.lastKnownSize).toBe(new TextEncoder().encode('# External').byteLength);
    expect(tab.dirty).toBe(false);
  });
});
