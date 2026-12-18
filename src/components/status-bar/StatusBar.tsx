import type { EditorMode } from '../../core/document/types';
import type { DocumentStats } from '../../core/markdown/outline';
import type { ThemeMode } from '../../types/settings';

interface StatusBarProps {
  filePath: string | null;
  fileName: string;
  dirty: boolean;
  mode: EditorMode;
  theme: ThemeMode;
  revision: number;
  stats: DocumentStats;
}

export function StatusBar({
  filePath,
  fileName,
  dirty,
  mode,
  theme,
  revision,
  stats,
}: StatusBarProps) {
  const themeText = theme === 'system' ? 'System' : theme === 'dark' ? 'Dark' : 'Light';

  return (
    <footer className="status-bar">
      <div className="status-group">
        <span title={filePath ?? fileName}>
          {filePath ?? fileName}
        </span>
        <span className={`save-badge ${dirty ? 'dirty' : 'saved'}`}>
          {dirty ? '未保存' : '已保存'}
        </span>
      </div>

      <div className="status-group">
        <span>字数：{stats.words}</span>
        <span>行数：{stats.lines}</span>
        <span>{mode === 'wysiwyg' ? '可视化编辑' : 'Markdown 源码'}</span>
        <span>主题：{themeText}</span>
        <span>Rev #{revision}</span>
      </div>
    </footer>
  );
}
