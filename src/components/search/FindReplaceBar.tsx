import { ChevronDown, ChevronUp, Replace, ReplaceAll, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { createCompositionTracker, isImeComposition } from '../../utils/keyboard';

interface FindReplaceBarProps {
  open: boolean;
  query: string;
  replacement: string;
  caseSensitive: boolean;
  wholeWord: boolean;
  matchCount: number;
  activeMatchIndex: number;
  onQueryChange: (val: string) => void;
  onReplacementChange: (val: string) => void;
  onToggleCaseSensitive: () => void;
  onToggleWholeWord: () => void;
  onNext: () => void;
  onPrev: () => void;
  onReplaceOne: () => void;
  onReplaceAll: () => void;
  onClose: () => void;
}

export function FindReplaceBar({
  open,
  query,
  replacement,
  caseSensitive,
  wholeWord,
  matchCount,
  activeMatchIndex,
  onQueryChange,
  onReplacementChange,
  onToggleCaseSensitive,
  onToggleWholeWord,
  onNext,
  onPrev,
  onReplaceOne,
  onReplaceAll,
  onClose,
}: FindReplaceBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const compositionTrackerRef = useRef(createCompositionTracker());

  useEffect(() => {
    if (open) {
      compositionTrackerRef.current.reset();
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [open]);

  if (!open) return null;

  return (
    <div className="find-replace-bar" role="dialog" aria-label="查找和替换">
      <div className="find-row">
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          onCompositionStart={() => compositionTrackerRef.current.handleStart()}
          onCompositionEnd={() => compositionTrackerRef.current.handleEnd()}
          onKeyDown={(e) => {
            if (isImeComposition(e.nativeEvent) || compositionTrackerRef.current.isComposing()) {
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              if (e.shiftKey) onPrev();
              else onNext();
            } else if (e.key === 'Escape') {
              onClose();
            }
          }}
          placeholder="查找..."
          aria-label="查找文本"
        />
        <button
          type="button"
          className={`find-opt-btn ${caseSensitive ? 'active' : ''}`}
          onClick={onToggleCaseSensitive}
          title="区分大小写"
          aria-pressed={caseSensitive}
        >
          Aa
        </button>
        <button
          type="button"
          className={`find-opt-btn ${wholeWord ? 'active' : ''}`}
          onClick={onToggleWholeWord}
          title="全字匹配"
          aria-pressed={wholeWord}
        >
          ab
        </button>
        <span className="find-count" aria-live="polite" aria-atomic="true">
          {query ? (matchCount > 0 ? `${activeMatchIndex + 1}/${matchCount}` : '0/0') : ''}
        </span>
        <button type="button" className="panel-close-btn" onClick={onPrev} disabled={matchCount === 0} title="上一个 (Shift+Enter / Ctrl+Shift+G)">
          <ChevronUp size={14} />
        </button>
        <button type="button" className="panel-close-btn" onClick={onNext} disabled={matchCount === 0} title="下一个 (Enter / Ctrl+G)">
          <ChevronDown size={14} />
        </button>
        <button type="button" className="panel-close-btn" onClick={onClose} title="关闭 (Esc)">
          <X size={14} />
        </button>
      </div>

      <div className="find-row">
        <input
          type="text"
          value={replacement}
          onChange={(e) => onReplacementChange(e.target.value)}
          onCompositionStart={() => compositionTrackerRef.current.handleStart()}
          onCompositionEnd={() => compositionTrackerRef.current.handleEnd()}
          onKeyDown={(e) => {
            if (isImeComposition(e.nativeEvent) || compositionTrackerRef.current.isComposing()) {
              return;
            }
            if (e.key === 'Enter') {
              e.preventDefault();
              onReplaceOne();
            } else if (e.key === 'Escape') {
              onClose();
            }
          }}
          placeholder="替换为..."
          aria-label="替换文本"
        />
        <button
          type="button"
          className="find-action-btn"
          onClick={onReplaceOne}
          disabled={matchCount === 0}
          title="替换当前"
        >
          <Replace size={13} />
          <span>替换</span>
        </button>
        <button
          type="button"
          className="find-action-btn"
          onClick={onReplaceAll}
          disabled={matchCount === 0}
          title="全部替换"
        >
          <ReplaceAll size={13} />
          <span>全部</span>
        </button>
      </div>
    </div>
  );
}
