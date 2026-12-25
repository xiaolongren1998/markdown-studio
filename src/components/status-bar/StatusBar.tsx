import { useState } from 'react';
import type { EditorMode } from '../../core/document/types';
import {
  CJK_READING_CHARS_PER_MINUTE,
  LATIN_READING_WORDS_PER_MINUTE,
  type DocumentStats,
  type SelectionStats,
} from '../../core/markdown/outline';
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
  const [detailsOpen, setDetailsOpen] = useState(false);
  const themeText = theme === 'system' ? 'System' : theme === 'dark' ? 'Dark' : 'Light';
  const hasContent = stats.words > 0;
  const readingSummary = hasContent
    ? `约 ${formatStatNumber(stats.readingMinutes)} 分钟`
    : null;
  const compactStats = [
    `字数 ${formatStatNumber(stats.words)}`,
    `字符 ${formatStatNumber(stats.characters)}`,
    `行 ${formatStatNumber(stats.lines)}`,
    ...(readingSummary ? [readingSummary] : []),
  ].join(' · ');
  const detailedTitle = [
    `字数：${formatStatNumber(stats.words)}（中文字符 ${formatStatNumber(stats.cjkCharacters)} · 英文/拉丁单词 ${formatStatNumber(stats.latinWords)}）`,
    `字符：${formatStatNumber(stats.characters)}（不含空白 ${formatStatNumber(stats.charactersNoSpaces)}）`,
    `行数：${formatStatNumber(stats.lines)}`,
    `段落数：${formatStatNumber(stats.paragraphs)}`,
    `预计阅读：${readingSummary ?? '—'}（中文 ${CJK_READING_CHARS_PER_MINUTE} 字/分钟 · 英文 ${LATIN_READING_WORDS_PER_MINUTE} 词/分钟）`,
  ].join('\n');
  const selectionTitle = selectionStats
    ? `选中：字数 ${formatStatNumber(selectionStats.words)}（中文字符 ${formatStatNumber(selectionStats.cjkCharacters)} · 英文/拉丁单词 ${formatStatNumber(selectionStats.latinWords)}）· 字符 ${formatStatNumber(selectionStats.characters)}`
    : undefined;

  return (
    <footer className="status-bar">
      <div className="status-group status-group-file">
        <span className="status-path" title={filePath ?? fileName}>
          {filePath ?? fileName}
        </span>
        <span className={`save-badge ${dirty ? 'dirty' : 'saved'}`}>
          {dirty ? '未保存' : '已保存'}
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
            已选 {formatStatNumber(selectionStats.words)} 字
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
          title="查看详细统计"
          onClick={() => setDetailsOpen((open) => !open)}
        >
          详细统计
        </button>
        {detailsOpen && (
          <div className="status-details-popover" role="region" aria-label="详细统计">
            <h4>详细统计</h4>
            <dl>
              <div className="status-details-row">
                <dt>总字数</dt>
                <dd>{formatStatNumber(stats.words)}</dd>
              </div>
              <div className="status-details-row">
                <dt>中文字符</dt>
                <dd>{formatStatNumber(stats.cjkCharacters)}</dd>
              </div>
              <div className="status-details-row">
                <dt>英文/拉丁单词</dt>
                <dd>{formatStatNumber(stats.latinWords)}</dd>
              </div>
              <div className="status-details-row">
                <dt>字符数（不含换行）</dt>
                <dd>{formatStatNumber(stats.characters)}</dd>
              </div>
              <div className="status-details-row">
                <dt>字符数（不含空白）</dt>
                <dd>{formatStatNumber(stats.charactersNoSpaces)}</dd>
              </div>
              <div className="status-details-row">
                <dt>行数</dt>
                <dd>{formatStatNumber(stats.lines)}</dd>
              </div>
              <div className="status-details-row">
                <dt>段落数</dt>
                <dd>{formatStatNumber(stats.paragraphs)}</dd>
              </div>
              <div className="status-details-row">
                <dt>预计阅读</dt>
                <dd>{readingSummary ?? '—'}</dd>
              </div>
            </dl>
            <p className="status-details-note">
              规则：中文按 {CJK_READING_CHARS_PER_MINUTE} 字/分钟、英文按{' '}
              {LATIN_READING_WORDS_PER_MINUTE} 词/分钟估算阅读时长；代码块与行内代码计入统计。
            </p>
          </div>
        )}
        <span className="status-meta">{mode === 'wysiwyg' ? '可视化编辑' : 'Markdown 源码'}</span>
        <span className="status-meta">主题：{themeText}</span>
        {showRevision && <span className="status-revision">Rev #{revision}</span>}
      </div>
    </footer>
  );
}
