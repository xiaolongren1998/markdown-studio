import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/useI18n';

interface InlineEditInputProps {
  value: string;
  /** Select only the stem of a file name so typing replaces the base name, not its extension. */
  selectBaseName?: boolean;
  ariaLabel?: string;
  onCommit: (nextValue: string) => void;
  onCancel: () => void;
}

export function InlineEditInput({
  value,
  selectBaseName = false,
  ariaLabel,
  onCommit,
  onCancel,
}: InlineEditInputProps) {
  const { t } = useI18n();
  const resolvedAriaLabel = ariaLabel ?? t('common.inlineEditDefaultAria');
  const [draft, setDraft] = useState(value);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const settledRef = useRef(false);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    const dot = selectBaseName ? value.lastIndexOf('.') : -1;
    input.setSelectionRange(0, dot > 0 ? dot : value.length);
  }, [selectBaseName, value]);

  const commit = () => {
    if (settledRef.current) return;
    settledRef.current = true;
    onCommit(draft.trim());
  };

  const cancel = () => {
    if (settledRef.current) return;
    settledRef.current = true;
    onCancel();
  };

  return (
    <input
      ref={inputRef}
      className="inline-edit-input"
      type="text"
      value={draft}
      aria-label={resolvedAriaLabel}
      onChange={(event) => setDraft(event.target.value)}
      onClick={(event) => event.stopPropagation()}
      onMouseDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === 'Enter') {
          event.preventDefault();
          commit();
        } else if (event.key === 'Escape') {
          event.preventDefault();
          cancel();
        }
      }}
      onBlur={commit}
    />
  );
}
