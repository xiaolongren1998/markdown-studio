import { useState } from 'react';
import type { EditorMode } from '../../core/document/types';
import {
  CJK_READING_CHARS_PER_MINUTE,
  LATIN_READING_WORDS_PER_MINUTE,
  type DocumentStats,
  type SelectionStats,
} from '../../core/markdown/outline';
import { useI18n } from '../../i18n/useI18n';
import type { ThemeMode } from '../../types/settings';

export function formatStatNumber(value: number): string {
  const safe = Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  return String(safe).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

interface StatusBarProps {
  filePath: string | null;
  fileName: string;
  dirty: boolean;
  mode: EditorMode;
  theme: ThemeMode;
  revision: number;
  stats: DocumentStats;
  selectionStats?: SelectionStats | null;
  showRevision?: boolean;
}

export function StatusBar({
  filePath,
  fileName,
  dirty,
  mode,
  theme,
  revision,
  stats,
  selectionStats = null,
  showRevision = false,
}: StatusBarProps) {
  const { t } = useI18n();
  const [detailsOpen, setDetailsOpen] = useState(false);
  const themeText =
    theme === 'system'
      ? t('status.themeSystem')
      : theme === 'dark'
        ? t('status.themeDark')
        : t('status.themeLight');
  const hasContent = stats.words > 0;
  const readingSummary = hasContent
    ? t('status.readingAbout', { minutes: formatStatNumber(stats.readingMinutes) })
    : null;
  const compactStats = [
    t('status.words', { count: formatStatNumber(stats.words) }),
    t('status.characters', { count: formatStatNumber(stats.characters) }),
    t('status.lines', { count: formatStatNumber(stats.lines) }),
    ...(readingSummary ? [readingSummary] : []),
  ].join(' · ');
  const readingText = readingSummary ?? '—';
  const detailedTitle = t('status.detailsTitleText', {
    words: formatStatNumber(stats.words),
    cjk: formatStatNumber(stats.cjkCharacters),
    latin: formatStatNumber(stats.latinWords),
    characters: formatStatNumber(stats.characters),
    noSpaces: formatStatNumber(stats.charactersNoSpaces),
    lines: formatStatNumber(stats.lines),
    paragraphs: formatStatNumber(stats.paragraphs),
    reading: readingText,
    cjkRate: CJK_READING_CHARS_PER_MINUTE,
    latinRate: LATIN_READING_WORDS_PER_MINUTE,
  });
  const selectionTitle = selectionStats
    ? t('status.selectionTitle', {
        words: formatStatNumber(selectionStats.words),
        cjk: formatStatNumber(selectionStats.cjkCharacters),
        latin: formatStatNumber(selectionStats.latinWords),
        characters: formatStatNumber(selectionStats.characters),
      })
    : undefined;

  return (
    <footer className="status-bar">
      <div className="status-group status-group-file">
        <span className="status-path" title={filePath ?? fileName}>
          {filePath ?? fileName}
        </span>
        <span
          className={`save-badge ${dirty ? 'dirty' : 'saved'}`}
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          {dirty ? t('status.unsaved') : t('status.saved')}
        </span>
      </div>

      <div
        className="status-group status-group-metrics"
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            setDetailsOpen(false);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && detailsOpen) {
            event.stopPropagation();
            setDetailsOpen(false);
          }
        }}
      >
        {selectionStats && (
          <span className="status-selection" title={selectionTitle}>
            {t('status.selectionLabel', { count: formatStatNumber(selectionStats.words) })}
          </span>
        )}
        <span className="status-metrics" title={detailedTitle}>
          {compactStats}
        </span>
        <button
          type="button"
          className="status-details-toggle"
          aria-expanded={detailsOpen}
          aria-haspopup="true"
          aria-controls="status-details-popover"
          title={t('status.detailsTitle')}
          onClick={() => setDetailsOpen((open) => !open)}
        >
          {t('status.detailsButton')}
        </button>
        {detailsOpen && (
          <div
            id="status-details-popover"
            className="status-details-popover"
            role="region"
            aria-label={t('status.detailsAria')}
          >
            <h4>{t('status.detailsButton')}</h4>
            <dl>
              <div className="status-details-row">
                <dt>{t('status.totalWords')}</dt>
                <dd>{formatStatNumber(stats.words)}</dd>
              </div>
              <div className="status-details-row">
                <dt>{t('status.cjkChars')}</dt>
                <dd>{formatStatNumber(stats.cjkCharacters)}</dd>
              </div>
              <div className="status-details-row">
                <dt>{t('status.latinWords')}</dt>
                <dd>{formatStatNumber(stats.latinWords)}</dd>
              </div>
              <div className="status-details-row">
                <dt>{t('status.charsNoNewline')}</dt>
                <dd>{formatStatNumber(stats.characters)}</dd>
              </div>
              <div className="status-details-row">
                <dt>{t('status.charsNoSpaces')}</dt>
                <dd>{formatStatNumber(stats.charactersNoSpaces)}</dd>
              </div>
              <div className="status-details-row">
                <dt>{t('status.linesLabel')}</dt>
                <dd>{formatStatNumber(stats.lines)}</dd>
              </div>
              <div className="status-details-row">
                <dt>{t('status.paragraphs')}</dt>
                <dd>{formatStatNumber(stats.paragraphs)}</dd>
              </div>
              <div className="status-details-row">
                <dt>{t('status.reading')}</dt>
                <dd>{readingText}</dd>
              </div>
            </dl>
            <p className="status-details-note">
              {t('status.readingRule', {
                cjkRate: CJK_READING_CHARS_PER_MINUTE,
                latinRate: LATIN_READING_WORDS_PER_MINUTE,
              })}
            </p>
          </div>
        )}
        <span className="status-meta">
          {mode === 'wysiwyg' ? t('status.modeWysiwyg') : t('status.modeSource')}
        </span>
        <span className="status-meta">{t('status.theme', { theme: themeText })}</span>
        {showRevision && <span className="status-revision">Rev #{revision}</span>}
      </div>
    </footer>
  );
}
