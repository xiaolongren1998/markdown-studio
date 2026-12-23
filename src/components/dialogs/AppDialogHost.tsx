import { useEffect } from 'react';
import { useAppDialogStore } from './appDialogStore';

export function AppDialogHost() {
  const request = useAppDialogStore((state) => state.queue[0] ?? null);
  const close = useAppDialogStore((state) => state.close);

  useEffect(() => {
    if (!request) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close(request.cancelLabel !== null ? false : true);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [request, close]);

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
        className="modal-card app-dialog-card"
        role="alertdialog"
        aria-modal="true"
        aria-label={request.title}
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
              autoFocus={request.danger}
              onClick={() => close(false)}
            >
              {request.cancelLabel}
            </button>
          )}
          <button
            type="button"
            className={request.danger ? 'danger-btn' : 'primary-btn'}
            autoFocus={!request.danger}
            onClick={() => close(true)}
          >
            {request.confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
