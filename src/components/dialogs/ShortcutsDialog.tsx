import { X } from 'lucide-react';
import { APP_DESCRIPTION, APP_NAME, APP_VERSION } from '../../configs/appInfo';
import { COMMANDS, getEffectiveShortcuts } from '../../core/commands/commandRegistry';
import { formatShortcutDisplay } from '../../utils/keyboard';
import { useSettingsStore } from '../../stores/settingsStore';

interface ShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
}

export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  const keybindings = useSettingsStore((state) => state.keybindings);

  if (!open) return null;

  const shortcutItems = COMMANDS.flatMap((command) => {
    const keys = getEffectiveShortcuts(command.id, keybindings);
    if (keys.length === 0) return [];
    return [
      {
        id: command.id,
        desc: command.title,
        keys: keys.map(formatShortcutDisplay).join(' / '),
      },
    ];
  });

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
          <h3>{APP_NAME} · 快捷键</h3>
          <button type="button" className="panel-close-btn" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="modal-body">
          <ul className="shortcut-list">
            {shortcutItems.map((item) => (
              <li key={item.id}>
                <span>{item.desc}</span>
                <kbd>{item.keys}</kbd>
              </li>
            ))}
          </ul>
          <p className="about-note">
            编辑器内：Ctrl + B 加粗 / Ctrl + I 斜体 / Ctrl + K 插入链接。全局快捷键可在“设置 &gt; 快捷键”中自定义。
          </p>
          <p className="about-note">
            {APP_NAME} v{APP_VERSION} · {APP_DESCRIPTION}。
          </p>
        </div>
      </div>
    </div>
  );
}
