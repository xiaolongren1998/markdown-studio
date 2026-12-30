import { useAppDialogStore } from './appDialogStore';
import { useDialogFocusTrap } from '../../utils/focusTrap';

export function AppDialogHost() {
  const request = useAppDialogStore((state) => state.queue[0] ?? null);
  const close = useAppDialogStore((state) => state.close);
  const dialogRef = useDialogFocusTrap(Boolean(request), () => {
    if (!request) return;
    close(request.cancelLabel !== null ? false : true);
  });

  if (!request) return null;

  return (
    <div
      className="modal-backdrop app-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && request.cancelLabel !== null) {
          close(false);
        }
      }}
    >
      <div
        ref={dialogRef}
        className="modal-card app-dialog-card"
        role="alertdialog"
        aria-modal="true"
        aria-label={request.title}
        tabIndex={-1}
      >
        <div className="modal-header">
          <h3>{request.title}</h3>
        </div>
        <div className="modal-body app-dialog-message">
          {request.message.split('\n').map((line, index) => (
            <p key={index}>{line || '\u00a0'}</p>
          ))}
        </div>
        <div className="app-dialog-actions">
          {request.cancelLabel !== null && (
            <button
              type="button"
              className="secondary-btn"
              data-autofocus={request.danger ? 'true' : undefined}
              onClick={() => close(false)}
            >
              {request.cancelLabel}
            </button>
          )}
          <button
            type="button"
            className={request.danger ? 'danger-btn' : 'primary-btn'}
            data-autofocus={!request.danger ? 'true' : undefined}
            onClick={() => close(true)}
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
