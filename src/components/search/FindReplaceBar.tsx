import { ChevronDown, ChevronUp, Replace, ReplaceAll, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useI18n } from '../../i18n/useI18n';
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
  const { t } = useI18n();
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
    <div className="find-replace-bar" role="dialog" aria-label={t('find.dialogLabel')}>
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
          placeholder={t('find.placeholder')}
          aria-label={t('find.ariaLabel')}
        />
        <button
          type="button"
          className={`find-opt-btn ${caseSensitive ? 'active' : ''}`}
          onClick={onToggleCaseSensitive}
          title={t('find.caseSensitive')}
          aria-pressed={caseSensitive}
        >
          Aa
        </button>
        <button
          type="button"
          className={`find-opt-btn ${wholeWord ? 'active' : ''}`}
          onClick={onToggleWholeWord}
          title={t('find.wholeWord')}
          aria-pressed={wholeWord}
        >
          ab
        </button>
        <span className="find-count" aria-live="polite" aria-atomic="true">
          {query ? (matchCount > 0 ? `${activeMatchIndex + 1}/${matchCount}` : '0/0') : ''}
        </span>
        <button type="button" className="panel-close-btn" onClick={onPrev} disabled={matchCount === 0} title={t('find.prevTitle')} aria-label={t('find.prevTitle')}>
          <ChevronUp size={14} />
        </button>
        <button type="button" className="panel-close-btn" onClick={onNext} disabled={matchCount === 0} title={t('find.nextTitle')} aria-label={t('find.nextTitle')}>
          <ChevronDown size={14} />
        </button>
        <button type="button" className="panel-close-btn" onClick={onClose} title={t('find.closeTitle')} aria-label={t('find.closeTitle')}>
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
          placeholder={t('find.replacePlaceholder')}
          aria-label={t('find.replaceAriaLabel')}
        />
        <button
          type="button"
          className="find-action-btn"
          onClick={onReplaceOne}
          disabled={matchCount === 0}
          title={t('find.replaceOneTitle')}
        >
          <Replace size={13} />
          <span>{t('find.replaceOne')}</span>
        </button>
        <button
          type="button"
          className="find-action-btn"
          onClick={onReplaceAll}
          disabled={matchCount === 0}
          title={t('find.replaceAllTitle')}
        >
          <ReplaceAll size={13} />
          <span>{t('find.replaceAll')}</span>
        </button>
      </div>
    </div>
  );
}
