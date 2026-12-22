import { create } from 'zustand';

export interface ConfirmDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  /** Pass null to hide the cancel button (alert-style dialog). */
  cancelLabel?: string | null;
  danger?: boolean;
}

export interface AlertDialogOptions {
  title: string;
  message: string;
  confirmLabel?: string;
}

interface DialogRequest {
  title: string;
  message: string;
  confirmLabel: string;
  /** null renders an alert-style dialog with no cancel action. */
  cancelLabel: string | null;
  danger: boolean;
  resolve: (value: boolean) => void;
}

interface AppDialogState {
  queue: DialogRequest[];
  confirm: (options: ConfirmDialogOptions) => Promise<boolean>;
  alert: (options: AlertDialogOptions) => Promise<void>;
  close: (result: boolean) => void;
}

export const useAppDialogStore = create<AppDialogState>((set, get) => ({
  queue: [],
  confirm: (options) => new Promise<boolean>((resolve) => {
    set((state) => ({
      queue: [
        ...state.queue,
        {
          title: options.title,
          message: options.message,
          confirmLabel: options.confirmLabel ?? '确定',
          cancelLabel: options.cancelLabel === undefined ? '取消' : options.cancelLabel,
          danger: options.danger ?? false,
          resolve,
        },
      ],
    }));
  }),
  alert: (options) => get().confirm({
    title: options.title,
    message: options.message,
    confirmLabel: options.confirmLabel ?? '知道了',
    cancelLabel: null,
  }).then(() => undefined),
  close: (result) => {
    const [current, ...rest] = get().queue;
    if (!current) return;
    current.resolve(result);
    set({ queue: rest });
  },
}));

export const appDialog = {
  confirm: (options: ConfirmDialogOptions) => useAppDialogStore.getState().confirm(options),
  alert: (options: AlertDialogOptions) => useAppDialogStore.getState().alert(options),
};
