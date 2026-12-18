export type EditorMode = 'wysiwyg' | 'source' | 'split';

export interface DocumentState {
  id: string;
  filePath: string | null;
  fileName: string;
  mode: EditorMode;
  dirty: boolean;
  revision: number;
  editorVersion: number;
  lastSavedAt: number | null;
}
