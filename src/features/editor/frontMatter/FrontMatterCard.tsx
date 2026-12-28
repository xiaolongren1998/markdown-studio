import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Code2, FileText, Plus, Trash2 } from 'lucide-react';
import {
  FRONT_MATTER_COMPLEX_REASON_LABELS,
  addFrontMatterEntry,
  analyzeFrontMatter,
  removeFrontMatterEntry,
  renameFrontMatterEntry,
  replaceFrontMatterRaw,
  suggestFrontMatterKey,
  updateFrontMatterEntry,
  type FrontMatterAnalysis,
  type FrontMatterEntry,
  type FrontMatterFieldValue,
  type FrontMatterValueType,
} from '../../../core/markdown/frontMatter';

export const FRONT_MATTER_FIELD_COMMIT_DELAY_MS = 300;

const TYPE_LABELS: Record<FrontMatterValueType, string> = {
  string: '文本',
  number: '数字',
  boolean: '布尔',
  date: '日期',
  list: '列表',
};

export interface FrontMatterCardProps {
  raw: string;
  readOnly: boolean;
  onChange: (nextRaw: string) => void;
}

function entryToInputText(entry: FrontMatterEntry): string {
  if (entry.type === 'list') return (entry.value as string[]).join('\n');
  if (typeof entry.value === 'boolean') return entry.value ? 'true' : 'false';
  return String(entry.value);
}

function entryToDisplayText(entry: FrontMatterEntry): string {
  if (entry.type === 'boolean') return entry.value === true ? 'true' : 'false';
  if (entry.type === 'list') return (entry.value as string[]).join(', ');
  return String(entry.value);
}

function summarize(analysis: FrontMatterAnalysis): string {
  if (!analysis.valid) return 'YAML 语法错误';
  if (!analysis.editable) return '只读 · 原始 YAML';
  const titleEntry = analysis.entries.find((entry) => entry.key === 'title');
  if (titleEntry && typeof titleEntry.value === 'string' && titleEntry.value.trim() !== '') {
    return `${analysis.entries.length} 个字段 · ${titleEntry.value}`;
  }
  return `${analysis.entries.length} 个字段`;
}

function removeKeys<T>(record: Record<string, T>, keys: string[]): Record<string, T> {
  let changed = false;
  const next: Record<string, T> = { ...record };
  for (const key of keys) {
    if (key in next) {
      delete next[key];
      changed = true;
    }
  }
  return changed ? next : record;
}

export function FrontMatterCard({ raw, readOnly, onChange }: FrontMatterCardProps) {
  const [localRaw, setLocalRaw] = useState(raw);
  const localRawRef = useRef(raw);
  const latestRawRef = useRef(raw);
  const rootRef = useRef<HTMLElement | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [rawMode, setRawMode] = useState(false);
  const [rawDraft, setRawDraft] = useState(raw);
  const [rawError, setRawError] = useState<string | null>(null);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const pendingRef = useRef(new Map<string, FrontMatterFieldValue>());
  const timersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const canEdit = !readOnly;

  const applyLocalRaw = useCallback(
    (next: string, emit: boolean) => {
      localRawRef.current = next;
      latestRawRef.current = next;
      setLocalRaw(next);
      if (emit) onChange(next);
    },
    [onChange],
  );

  useEffect(() => {
    if (raw === localRawRef.current) return;
    applyLocalRaw(raw, false);
    setDraftValues({});
    setFieldErrors({});
    setActionError(null);
    setRawDraft(raw);
    setRawError(null);
    pendingRef.current.clear();
    for (const timer of timersRef.current.values()) clearTimeout(timer);
    timersRef.current.clear();
  }, [raw, applyLocalRaw]);

  useEffect(
    () => () => {
      for (const timer of timersRef.current.values()) clearTimeout(timer);
      timersRef.current.clear();
      pendingRef.current.clear();
    },
    [],
  );

  const analysis = useMemo(() => analyzeFrontMatter(localRaw), [localRaw]);
  const editable = analysis.valid && analysis.editable;

  const clearDraft = useCallback((key: string) => {
    setDraftValues((prev) => removeKeys(prev, [key]));
  }, []);

  const cancelFieldCommit = useCallback((key: string) => {
    pendingRef.current.delete(key);
    const timer = timersRef.current.get(key);
    if (timer !== undefined) {
      clearTimeout(timer);
      timersRef.current.delete(key);
    }
  }, []);

  const runFieldCommit = useCallback(
    (key: string) => {
      const pending = pendingRef.current.get(key);
      if (pending === undefined) return;
      pendingRef.current.delete(key);
      const timer = timersRef.current.get(key);
      if (timer !== undefined) {
        clearTimeout(timer);
        timersRef.current.delete(key);
      }
      const result = updateFrontMatterEntry(latestRawRef.current, key, pending);
      if (!result.ok) {
        setFieldErrors((prev) => ({ ...prev, [key]: result.error }));
        return;
      }
      setFieldErrors((prev) => removeKeys(prev, [key]));
      clearDraft(key);
      if (result.raw !== latestRawRef.current) applyLocalRaw(result.raw, true);
    },
    [applyLocalRaw, clearDraft],
  );

  const scheduleFieldCommit = useCallback(
    (key: string, value: FrontMatterFieldValue) => {
      pendingRef.current.set(key, value);
      const existing = timersRef.current.get(key);
      if (existing !== undefined) clearTimeout(existing);
      timersRef.current.set(key, setTimeout(() => runFieldCommit(key), FRONT_MATTER_FIELD_COMMIT_DELAY_MS));
    },
    [runFieldCommit],
  );

  const flushFieldCommit = useCallback(
    (key: string) => {
      if (pendingRef.current.has(key)) runFieldCommit(key);
    },
    [runFieldCommit],
  );

  const flushAllFieldCommits = useCallback(() => {
    for (const key of Array.from(pendingRef.current.keys())) runFieldCommit(key);
  }, [runFieldCommit]);

  const handleBooleanChange = (key: string, value: boolean) => {
    cancelFieldCommit(key);
    const result = updateFrontMatterEntry(latestRawRef.current, key, value);
    if (!result.ok) {
      setFieldErrors((prev) => ({ ...prev, [key]: result.error }));
      return;
    }
    setFieldErrors((prev) => removeKeys(prev, [key]));
    clearDraft(key);
    applyLocalRaw(result.raw, true);
  };

  const handleKeyRename = (entry: FrontMatterEntry, input: HTMLInputElement) => {
    const nextKey = input.value.trim();
    if (nextKey === entry.key) {
      input.value = entry.key;
      setFieldErrors((prev) => removeKeys(prev, [entry.key]));
      return;
    }
    flushFieldCommit(entry.key);
    const result = renameFrontMatterEntry(latestRawRef.current, entry.key, nextKey);
    if (!result.ok) {
      setFieldErrors((prev) => ({ ...prev, [entry.key]: result.error }));
      input.value = entry.key;
      return;
    }
    setFieldErrors((prev) => removeKeys(prev, [entry.key, nextKey]));
    clearDraft(entry.key);
    applyLocalRaw(result.raw, true);
  };

  const handleDelete = (key: string) => {
    cancelFieldCommit(key);
    const result = removeFrontMatterEntry(latestRawRef.current, key);
    if (!result.ok) {
      setActionError(result.error);
      return;
    }
    setActionError(null);
    setFieldErrors((prev) => removeKeys(prev, [key]));
    clearDraft(key);
    if (result.raw !== latestRawRef.current) applyLocalRaw(result.raw, true);
  };

  const handleAdd = () => {
    const key = suggestFrontMatterKey(analyzeFrontMatter(latestRawRef.current));
    const result = addFrontMatterEntry(latestRawRef.current, key, '');
    if (!result.ok) {
      setActionError(result.error);
      return;
    }
    setActionError(null);
    applyLocalRaw(result.raw, true);
    requestAnimationFrame(() => {
      const input = rootRef.current?.querySelector<HTMLInputElement>(
        `[data-front-matter-field="${key}"] .front-matter-value-input`,
      );
      input?.focus();
    });
  };

  const enterRawMode = () => {
    flushAllFieldCommits();
    setRawDraft(latestRawRef.current);
    setRawError(null);
    setActionError(null);
    setRawMode(true);
  };

  const exitRawMode = () => {
    setRawDraft(latestRawRef.current);
    setRawError(null);
    setRawMode(false);
  };

  const commitRawDraft = (): boolean => {
    const result = replaceFrontMatterRaw(latestRawRef.current, rawDraft);
    if (!result.ok) {
      setRawError(result.error);
      return false;
    }
    setRawError(null);
    if (result.raw !== latestRawRef.current) applyLocalRaw(result.raw, true);
    setRawDraft(result.raw);
    setRawMode(false);
    return true;
  };

  const renderFieldRow = (entry: FrontMatterEntry) => {
    if (readOnly) {
      return (
        <div className="front-matter-field is-readonly" key={entry.key} data-front-matter-field={entry.key}>
          <div className="front-matter-field-main">
            <span className="front-matter-field-key">{entry.key}</span>
            <span className={`front-matter-type-badge type-${entry.type}`} data-front-matter-type={entry.type}>
              {TYPE_LABELS[entry.type]}
            </span>
            <span className="front-matter-field-value">{entryToDisplayText(entry)}</span>
          </div>
        </div>
      );
    }

    const error = fieldErrors[entry.key];
    const inputValue = draftValues[entry.key] ?? entryToInputText(entry);

    return (
      <div className="front-matter-field" key={entry.key} data-front-matter-field={entry.key}>
        <div className="front-matter-field-main">
          <input
            className="front-matter-key-input"
            key={`key-${entry.key}`}
            defaultValue={entry.key}
            aria-label={`字段名 ${entry.key}`}
            spellCheck={false}
            onBlur={(event) => handleKeyRename(entry, event.currentTarget)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                event.currentTarget.blur();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                event.currentTarget.value = entry.key;
                event.currentTarget.blur();
              }
            }}
          />
          <span className={`front-matter-type-badge type-${entry.type}`} data-front-matter-type={entry.type}>
            {TYPE_LABELS[entry.type]}
          </span>
          {entry.type === 'boolean' ? (
            <select
              className="front-matter-value-input front-matter-boolean-select"
              aria-label={`字段值 ${entry.key}`}
              value={entry.value === true ? 'true' : 'false'}
              onChange={(event) => handleBooleanChange(entry.key, event.target.value === 'true')}
            >
              <option value="true">true</option>
              <option value="false">false</option>
            </select>
          ) : entry.type === 'list' ? (
            <textarea
              className="front-matter-value-input front-matter-list-input"
              aria-label={`字段值 ${entry.key}`}
              value={inputValue}
              rows={Math.min(8, Math.max(2, inputValue.split('\n').length))}
              spellCheck={false}
              onChange={(event) => {
                const text = event.target.value;
                setDraftValues((prev) => ({ ...prev, [entry.key]: text }));
                scheduleFieldCommit(
                  entry.key,
                  text
                    .split('\n')
                    .map((line) => line.trim())
                    .filter((line) => line !== ''),
                );
              }}
              onBlur={() => flushFieldCommit(entry.key)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  cancelFieldCommit(entry.key);
                  clearDraft(entry.key);
                } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                  event.preventDefault();
                  flushFieldCommit(entry.key);
                }
              }}
            />
          ) : (
            <input
              type="text"
              className="front-matter-value-input"
              aria-label={`字段值 ${entry.key}`}
              value={inputValue}
              spellCheck={false}
              onChange={(event) => {
                const text = event.target.value;
                setDraftValues((prev) => ({ ...prev, [entry.key]: text }));
                scheduleFieldCommit(entry.key, text);
              }}
              onBlur={() => flushFieldCommit(entry.key)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  cancelFieldCommit(entry.key);
                  clearDraft(entry.key);
                } else if (event.key === 'Enter') {
                  event.preventDefault();
                  flushFieldCommit(entry.key);
                }
              }}
            />
          )}
          <button
            type="button"
            className="front-matter-icon-button"
            aria-label={`删除字段 ${entry.key}`}
            title="删除字段"
            onClick={() => handleDelete(entry.key)}
          >
            <Trash2 size={13} aria-hidden="true" />
          </button>
        </div>
        {error && (
          <div className="front-matter-field-error" role="alert">
            {error}
          </div>
        )}
      </div>
    );
  };

  const rawEditing = rawMode && canEdit;

  return (
    <section
      ref={rootRef}
      className={`front-matter-card${collapsed ? ' is-collapsed' : ''}${readOnly ? ' is-readonly' : ''}`}
      aria-label="Front Matter 元数据"
    >
      <div className="front-matter-header">
        <button
          type="button"
          className="front-matter-toggle"
          aria-expanded={!collapsed}
          aria-label={collapsed ? '展开 Front Matter' : '折叠 Front Matter'}
          onClick={() => setCollapsed((value) => !value)}
        >
          {collapsed ? (
            <ChevronRight size={14} aria-hidden="true" />
          ) : (
            <ChevronDown size={14} aria-hidden="true" />
          )}
          <FileText size={14} aria-hidden="true" />
          <span className="front-matter-title">Front Matter</span>
          <span className="front-matter-summary">{summarize(analysis)}</span>
        </button>
        {canEdit && (
          <div className="front-matter-header-actions">
            <button
              type="button"
              className="front-matter-action-button"
              onClick={rawMode ? exitRawMode : enterRawMode}
              aria-pressed={rawMode}
            >
              <Code2 size={13} aria-hidden="true" />
              <span>
                {editable ? (rawMode ? '字段视图' : '原始 YAML') : rawMode ? '完成' : '编辑原始 YAML'}
              </span>
            </button>
          </div>
        )}
      </div>

      {!collapsed && (
        <div className="front-matter-body">
          {!analysis.valid && !rawEditing && (
            <div className="front-matter-notice is-error" role="alert">
              {analysis.error ?? 'YAML 语法无效'}
            </div>
          )}
          {analysis.valid && !analysis.editable && !rawEditing && (
            <div className="front-matter-notice">
              包含无法安全结构化的内容（
              {analysis.complexReasons.map((reason) => FRONT_MATTER_COMPLEX_REASON_LABELS[reason]).join('、')}
              ），已保留原始 YAML 并禁用字段编辑。
              {canEdit ? '可切换到原始 YAML 编辑，校验通过后再应用。' : ''}
            </div>
          )}

          {rawEditing ? (
            <div className="front-matter-raw-editor">
              <textarea
                className="front-matter-raw-textarea"
                aria-label="原始 YAML 内容"
                data-front-matter-raw-input="true"
                value={rawDraft}
                spellCheck={false}
                rows={Math.min(18, Math.max(4, rawDraft.split('\n').length + 1))}
                onChange={(event) => setRawDraft(event.target.value)}
                onBlur={() => {
                  commitRawDraft();
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    exitRawMode();
                  } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault();
                    commitRawDraft();
                  }
                }}
              />
              {rawError && (
                <div className="front-matter-error" role="alert" data-front-matter-raw-error="true">
                  {rawError}
                </div>
              )}
              <div className="front-matter-raw-hint">
                失焦或按 Ctrl/Cmd+Enter 校验并应用，Esc 取消；非法 YAML 不会写入文档。
              </div>
            </div>
          ) : editable ? (
            <>
              <div className="front-matter-fields">{analysis.entries.map(renderFieldRow)}</div>
              {canEdit && (
                <div className="front-matter-footer">
                  <button
                    type="button"
                    className="front-matter-add-button"
                    data-front-matter-add="true"
                    onClick={handleAdd}
                  >
                    <Plus size={13} aria-hidden="true" />
                    <span>添加字段</span>
                  </button>
                  {actionError && (
                    <span className="front-matter-error" role="alert">
                      {actionError}
                    </span>
                  )}
                </div>
              )}
            </>
          ) : (
            <pre className="front-matter-raw-preview" data-front-matter-raw-preview="true">
              {localRaw || '（空）'}
            </pre>
          )}
        </div>
      )}
    </section>
  );
}
