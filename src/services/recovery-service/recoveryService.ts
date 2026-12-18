import { invoke } from '@tauri-apps/api/core';

export interface RecoverySnapshot {
  id: string;
  filePath: string | null;
  fileName: string;
  content: string;
  updatedAt: number;
}

const pending = new Map<string, Promise<void>>();

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export const recoveryService = {
  isAvailable(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  },

  async log(level: 'info' | 'warn' | 'error', message: string): Promise<void> {
    const timestamp = new Date().toISOString();
    // Always emit to WebView DevTools; persist the same diagnostic in the app log.
    if (level === 'error') console.error('[Recovery]', message);
    else if (level === 'warn') console.warn('[Recovery]', message);
    else console.info('[Recovery]', message);

    if (!this.isAvailable()) return;
    try {
      await invoke<void>('append_app_log', { level, message: `[Recovery] ${timestamp} ${message}` });
    } catch (error) {
      console.error('[Recovery] Failed to persist diagnostic log:', error);
    }
  },

  async list(): Promise<RecoverySnapshot[]> {
    if (!this.isAvailable()) return [];
    await this.log('info', 'list started');
    try {
      const snapshots = await invoke<RecoverySnapshot[]>('list_recovery_snapshots');
      await this.log('info', `list succeeded; count=${snapshots.length}; ids=${snapshots.map((item) => item.id).join(',') || '(none)'}`);
      return snapshots;
    } catch (error) {
      await this.log('error', `list failed: ${errorMessage(error)}`);
      throw error;
    }
  },

  async save(snapshot: RecoverySnapshot): Promise<void> {
    if (!this.isAvailable()) return;
    const previous = pending.get(snapshot.id) ?? Promise.resolve();
    const current = previous
      .catch(() => undefined)
      .then(async () => {
        await invoke<void>('save_recovery_snapshot', { snapshot });
      });
    pending.set(snapshot.id, current);
    try {
      await current;
    } catch (error) {
      await this.log('error', `save failed; id=${snapshot.id}; name=${snapshot.fileName}; chars=${snapshot.content.length}; error=${errorMessage(error)}`);
      throw error;
    } finally {
      if (pending.get(snapshot.id) === current) pending.delete(snapshot.id);
    }
  },

  async remove(id: string): Promise<void> {
    if (!this.isAvailable()) return;
    const previous = pending.get(id);
    if (previous) {
      try {
        await previous;
      } catch {
        // A failed snapshot write must not prevent cleanup.
      }
    }
    try {
      await invoke<void>('delete_recovery_snapshot', { id });
      await this.log('info', `snapshot deleted; id=${id}`);
    } catch (error) {
      await this.log('error', `snapshot delete failed; id=${id}; error=${errorMessage(error)}`);
      throw error;
    }
  },
};
