function isWhitespaceCode(code: number): boolean {
  return (
    (code >= 0x0009 && code <= 0x000d) ||
    code === 0x0020 ||
    code === 0x00a0 ||
    code === 0x1680 ||
    (code >= 0x2000 && code <= 0x200a) ||
    code === 0x2028 ||
    code === 0x2029 ||
    code === 0x202f ||
    code === 0x205f ||
    code === 0x3000 ||
    code === 0xfeff
  );
}

export interface OutlineItem {
  id: string;
  level: number;
  text: string;
  line: number;
}

/**
 * Counting rules shared by every statistics surface:
 * - `lines` counts LF line breaks + 1 (empty document is 1 line).
 * - `characters` counts every UTF-16 code unit except CRLF/LF line breaks
 *   (spaces and Chinese punctuation are included).
 * - `charactersNoSpaces` excludes whitespace code points as well.
 * - `cjkCharacters` counts CJK Unified Ideographs (U+4E00-U+9FFF); CJK
 *   punctuation is not a CJK character.
 * - `latinWords` counts contiguous runs of non-whitespace, non-CJK code
 *   units, so Latin words, numbers, underscores, hyphens and CJK-adjacent
 *   punctuation form tokens split only by whitespace or CJK ideographs.
 * - `words` keeps the legacy definition: `cjkCharacters + latinWords`.
 * - `paragraphs` counts non-blank line blocks separated by blank lines.
 * - Code fences and inline code are included; Markdown syntax is not stripped.
 */
export interface DocumentStats {
  lines: number;
  characters: number;
  words: number;
  charactersNoSpaces: number;
  cjkCharacters: number;
  latinWords: number;
  paragraphs: number;
  readingMinutes: number;
}

export interface SelectionStats {
  characters: number;
  charactersNoSpaces: number;
  words: number;
  cjkCharacters: number;
  latinWords: number;
}

export interface MarkdownAnalysis {
  stats: DocumentStats;
  outline: OutlineItem[];
}

export const CJK_READING_CHARS_PER_MINUTE = 400;
export const LATIN_READING_WORDS_PER_MINUTE = 220;

export const EMPTY_DOCUMENT_STATS: DocumentStats = {
  lines: 0,
  characters: 0,
  words: 0,
  charactersNoSpaces: 0,
  cjkCharacters: 0,
  latinWords: 0,
  paragraphs: 0,
  readingMinutes: 0,
};

export function estimateReadingMinutes(cjkCharacters: number, latinWords: number): number {
  const minutes =
    cjkCharacters / CJK_READING_CHARS_PER_MINUTE +
    latinWords / LATIN_READING_WORDS_PER_MINUTE;
  if (!Number.isFinite(minutes) || minutes <= 0) return 0;
  return Math.max(1, Math.round(minutes));
}

function scanMarkdown(
  markdown: string,
  onLine?: (line: string, lineNumber: number) => void,
): DocumentStats {
  let lines = 1;
  let characters = 0;
  let charactersNoSpaces = 0;
  let cjkCharacters = 0;
  let latinWords = 0;
  let paragraphs = 0;
  let insideLatinWord = false;
  let inParagraph = false;
  let lineHasContent = false;
  let lineStart = 0;
  let lineNumber = 1;

  const finishLine = (lineEnd: number) => {
    if (lineHasContent) {
      if (!inParagraph) {
        paragraphs += 1;
        inParagraph = true;
      }
    } else {
      inParagraph = false;
    }
    lineHasContent = false;
    if (onLine) {
      let line = markdown.slice(lineStart, lineEnd);
      if (line.endsWith('\r')) line = line.slice(0, -1);
      onLine(line, lineNumber);
    }
    lineStart = lineEnd + 1;
    lineNumber += 1;
  };

  // Scan UTF-16 code units directly. Numeric whitespace checks avoid creating
  // one-character strings and running a regular expression for every code unit.
  for (let index = 0; index < markdown.length; index += 1) {
    const code = markdown.charCodeAt(index);
    const isLineFeed = code === 10;
    const isCarriageReturn = code === 13;
    const isCjk = code >= 0x4e00 && code <= 0x9fff;
    const isWhitespace = isWhitespaceCode(code);

    if (isLineFeed) {
      lines += 1;
      finishLine(index);
    }

    // The former /\r?\n/g removal excluded LF and its immediately
    // preceding CR, but retained standalone carriage returns.
    if (!isLineFeed && !(isCarriageReturn && markdown.charCodeAt(index + 1) === 10)) {
      characters += 1;
      if (!isWhitespace) {
        charactersNoSpaces += 1;
        lineHasContent = true;
      }
    }

    if (isCjk) {
      cjkCharacters += 1;
      insideLatinWord = false;
    } else if (isWhitespace) {
      insideLatinWord = false;
    } else if (!insideLatinWord) {
      latinWords += 1;
      insideLatinWord = true;
    }
  }

  finishLine(markdown.length);

  return {
    lines,
    characters,
    words: cjkCharacters + latinWords,
    charactersNoSpaces,
    cjkCharacters,
    latinWords,
    paragraphs,
    readingMinutes: estimateReadingMinutes(cjkCharacters, latinWords),
  };
}

/**
 * Computes document statistics and (optionally) its heading outline in one
 * linear pass. This avoids splitting a large Markdown document into an
 * intermediate array and scanning the same content separately for each panel.
 */
export function analyzeMarkdown(
  markdown: string,
  includeOutline = true,
): MarkdownAnalysis {
  const outline: OutlineItem[] = [];
  let inFence = false;

  const stats = scanMarkdown(
    markdown,
    includeOutline
      ? (line, lineNumber) => {
          if (/^\s*(```|~~~)/.test(line)) {
            inFence = !inFence;
            return;
          }
          if (inFence) return;

          const match = /^ {0,3}(#{1,6})\s+(.+?)\s*#*$/.exec(line);
          if (match) {
            outline.push({
              id: `h-${lineNumber}-${match[1].length}`,
              level: match[1].length,
              text: match[2].trim(),
              line: lineNumber,
            });
          }
        }
      : undefined,
  );

  return { stats, outline };
}

export function extractOutline(markdown: string): OutlineItem[] {
  const lines = markdown.split(/\r?\n/);
  const items: OutlineItem[] = [];
  let inFence = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const match = /^ {0,3}(#{1,6})\s+(.+?)\s*#*$/.exec(line);
    if (match) {
      items.push({
        id: `h-${i + 1}-${match[1].length}`,
        level: match[1].length,
        text: match[2].trim(),
        line: i + 1,
      });
    }
  }

  return items;
}

export function computeDocumentStats(markdown: string): DocumentStats {
  return scanMarkdown(markdown);
}

export function computeSelectionStats(text: string): SelectionStats {
  const stats = scanMarkdown(text);
  return {
    characters: stats.characters,
    charactersNoSpaces: stats.charactersNoSpaces,
    words: stats.words,
    cjkCharacters: stats.cjkCharacters,
    latinWords: stats.latinWords,
  };
}
