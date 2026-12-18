import { X } from 'lucide-react';

interface ShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUTS = [
  { keys: 'Ctrl + N', desc: '新建文档' },
  { keys: 'Ctrl + O', desc: '打开本地 Markdown 文件' },
  { keys: 'Ctrl + S', desc: '保存文档' },
  { keys: 'Ctrl + Z', desc: '撤销（当前编辑器）' },
  { keys: 'Ctrl + Y / Ctrl + Shift + Z', desc: '重做（当前编辑器）' },
  { keys: 'Ctrl + Shift + S', desc: '另存为' },
  { keys: 'Ctrl + B', desc: '加粗选中文本（编辑器内）' },
  { keys: 'Ctrl + I', desc: '斜体选中文本（编辑器内）' },
  { keys: 'Ctrl + K', desc: '插入链接（编辑器内）' },
  { keys: 'Ctrl + F / Ctrl + H', desc: '查找与替换' },
  { keys: 'Ctrl + G / Ctrl + Shift + G', desc: '查找下一个 / 上一个（查找面板打开时）' },
  { keys: 'Ctrl + /', desc: '切换 WYSIWYG / 源码模式' },
  { keys: 'Ctrl + Shift + F', desc: '切换专注模式' },
  { keys: 'Ctrl + Shift + B', desc: '显示 / 隐藏左侧文件栏' },
  { keys: 'Ctrl + Shift + O', desc: '显示 / 隐藏右侧文档大纲' },
];

export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="快捷键与关于"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>Markdown Studio · 快捷键</h3>
          <button type="button" className="panel-close-btn" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <ul className="shortcut-list">
            {SHORTCUTS.map((item) => (
              <li key={item.keys}>
                <span>{item.desc}</span>
                <kbd>{item.keys}</kbd>
              </li>
            ))}
          </ul>
          <p className="about-note">
            Markdown Studio v0.1.0 · 本地优先、Typora 风格双模式 Markdown 编辑器（Phase 1 基础框架）。
          </p>
        </div>
      </div>
    </div>
  );
}
