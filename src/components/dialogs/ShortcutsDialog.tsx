import { X } from 'lucide-react';
import { APP_DESCRIPTION, APP_NAME, APP_VERSION } from '../../configs/appInfo';
import {
  COMMANDS,
  getCommandTitle,
  getEffectiveShortcuts,
} from '../../core/commands/commandRegistry';
import { useI18n } from '../../i18n/useI18n';
import { useDialogFocusTrap } from '../../utils/focusTrap';
import { formatShortcutDisplay } from '../../utils/keyboard';
import { useSettingsStore } from '../../stores/settingsStore';

interface ShortcutsDialogProps {
  open: boolean;
  onClose: () => void;
}

export function ShortcutsDialog({ open, onClose }: ShortcutsDialogProps) {
  const { language, t } = useI18n();
  const keybindings = useSettingsStore((state) => state.keybindings);
  const dialogRef = useDialogFocusTrap(open, onClose);

  if (!open) return null;

  const shortcutItems = COMMANDS.flatMap((command) => {
    const keys = getEffectiveShortcuts(command.id, keybindings);
    if (keys.length === 0) return [];
    return [
      {
        id: command.id,
        desc: getCommandTitle(command.id, language),
        keys: keys.map(formatShortcutDisplay).join(' / '),
      },
    ];
  });

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        ref={dialogRef}
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label={t('shortcuts.dialogLabel')}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <h3>{t('shortcuts.title', { appName: APP_NAME })}</h3>
          <button
            type="button"
            className="panel-close-btn"
            onClick={onClose}
            aria-label={t('common.close')}
          >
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
          <p className="about-note">{t('shortcuts.inlineNote')}</p>
          <p className="about-note">
            {t('shortcuts.about', {
              appName: APP_NAME,
              version: APP_VERSION,
              description: t('app.description', undefined, APP_DESCRIPTION),
            })}
          </p>
        </div>
      </div>
    </div>
  );
}
