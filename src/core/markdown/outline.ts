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

export interface DocumentStats {
  lines: number;
  characters: number;
  words: number;
}

export interface MarkdownAnalysis {
  stats: DocumentStats;
  outline: OutlineItem[];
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
  let lines = 1;
  let characters = 0;
  let cjkCharacters = 0;
  let latinWords = 0;
  let insideLatinWord = false;
  let inFence = false;
  let lineStart = 0;
  let lineNumber = 1;
  const outline: OutlineItem[] = [];

  const processLine = (lineEnd: number) => {
    if (!includeOutline) return;
    let line = markdown.slice(lineStart, lineEnd);
    if (line.endsWith('\r')) line = line.slice(0, -1);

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
  };

  for (let index = 0; index < markdown.length; index += 1) {
    const code = markdown.charCodeAt(index);
    const isLineFeed = code === 10;
    const isCarriageReturn = code === 13;
    const isCjk = code >= 0x4e00 && code <= 0x9fff;

    if (isLineFeed) {
      lines += 1;
      processLine(index);
      lineStart = index + 1;
      lineNumber += 1;
    }

    if (!isLineFeed && !(isCarriageReturn && markdown.charCodeAt(index + 1) === 10)) {
      characters += 1;
    }

    if (isCjk) {
      cjkCharacters += 1;
      insideLatinWord = false;
    } else if (isWhitespaceCode(code)) {
      insideLatinWord = false;
    } else if (!insideLatinWord) {
      latinWords += 1;
      insideLatinWord = true;
    }
  }

  processLine(markdown.length);

  return {
    stats: {
      lines,
      characters,
      words: cjkCharacters + latinWords,
    },
    outline,
  };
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
  let lines = 1;
  let characters = 0;
  let cjkCharacters = 0;
  let latinWords = 0;
  let insideLatinWord = false;

  // Scan UTF-16 code units directly. Numeric whitespace checks avoid creating
  // one-character strings and running a regular expression for every code unit.
  for (let index = 0; index < markdown.length; index += 1) {
    const code = markdown.charCodeAt(index);
    const isLineFeed = code === 10;
    const isCarriageReturn = code === 13;
    const isCjk = code >= 0x4e00 && code <= 0x9fff;

    if (isLineFeed) {
      lines += 1;
    }

    // The former /\r?\n/g removal excluded LF and its immediately
    // preceding CR, but retained standalone carriage returns.
    if (!isLineFeed && !(isCarriageReturn && markdown.charCodeAt(index + 1) === 10)) {
      characters += 1;
    }

    if (isCjk) {
      cjkCharacters += 1;
      insideLatinWord = false;
    } else if (isWhitespaceCode(code)) {
      insideLatinWord = false;
    } else if (!insideLatinWord) {
      latinWords += 1;
      insideLatinWord = true;
    }
  }

  return {
    lines,
    characters,
    words: cjkCharacters + latinWords,
  };
}
