import { invoke } from '@tauri-apps/api/core';
import { DEFAULT_HISTORY_MAX_FILE_BYTES } from '../../types/settings';
import { translate, type TranslationKey } from '../../i18n';
import type { Language } from '../../types/settings';

export type DocumentHistoryReason =
  | 'save'
  | 'external-reload'
  | 'external-change'
  | 'before-restore'
  | 'manual';

export type DocumentHistoryPolicy = {
  enabled: boolean;
  maxSnapshots: number;
  maxDays: number;
  maxFileBytes: number;
};

export type DocumentHistoryEntry = {
  id: string;
  documentKey: string;
  filePath: string;
  fileName: string;
  createdAt: number;
  sizeBytes: number;
  contentHash: string;
  reason: string;
};

export const DOCUMENT_HISTORY_REASON_LABELS: Record<DocumentHistoryReason, string> = {
  save: '保存',
  'external-reload': '外部重载前',
  'external-change': '外部修改版本',
  'before-restore': '恢复前',
  manual: '手动',
};

const HISTORY_REASON_KEYS: Record<DocumentHistoryReason, TranslationKey> = {
  save: 'historyReason.save',
  'external-reload': 'historyReason.external-reload',
  'external-change': 'historyReason.external-change',
  'before-restore': 'historyReason.before-restore',
  manual: 'historyReason.manual',
};

export function reasonLabel(reason: string, language: Language = 'zh-CN'): string {
  if (language === 'zh-CN') {
    return DOCUMENT_HISTORY_REASON_LABELS[reason as DocumentHistoryReason] ?? '手动';
  }
  const key = HISTORY_REASON_KEYS[reason as DocumentHistoryReason] ?? 'historyReason.manual';
  return translate(language, key);
}

export const documentHistoryService = {
  isAvailable(): boolean {
    return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
  },

  policyFromSettings(settings: {
    historyEnabled: boolean;
    historyMaxSnapshots: number;
    historyMaxDays: number;
  }): DocumentHistoryPolicy {
    return {
      enabled: settings.historyEnabled,
      maxSnapshots: settings.historyMaxSnapshots,
      maxDays: settings.historyMaxDays,
      maxFileBytes: DEFAULT_HISTORY_MAX_FILE_BYTES,
    };
  },

  /** Non-blocking: history failures never interrupt saving or recovery. */
  async capture(
    filePath: string,
    content: string,
    reason: DocumentHistoryReason,
    policy: DocumentHistoryPolicy,
  ): Promise<DocumentHistoryEntry | null> {
    if (!this.isAvailable() || !policy.enabled || !filePath) return null;
    try {
      return await invoke<DocumentHistoryEntry | null>('create_document_history_snapshot', {
        filePath,
        content,
        reason,
        policy,
      });
    } catch (error) {
      console.warn('[DocumentHistory] capture failed:', error);
      return null;
    }
  },

  async list(filePath: string): Promise<DocumentHistoryEntry[]> {
    if (!this.isAvailable() || !filePath) return [];
    return invoke<DocumentHistoryEntry[]>('list_document_history', { filePath });
  },

  async read(id: string): Promise<string> {
    return invoke<string>('read_document_history_snapshot', { id });
  },
};
