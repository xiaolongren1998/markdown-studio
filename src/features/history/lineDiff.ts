export type DiffLineKind = 'same' | 'added' | 'removed';

export type DiffLine = {
  kind: DiffLineKind;
  text: string;
  oldLine: number | null;
  newLine: number | null;
};

export type LineDiffResult = {
  lines: DiffLine[];
  added: number;
  removed: number;
  truncated: boolean;
};

const MAX_MIDDLE_CELLS = 400_000;
const MAX_MIDDLE_LINES = 2_000;

function splitLines(text: string): string[] {
  if (!text) return [];
  return text.replace(/\r\n?/g, '\n').split('\n');
}

export function computeLineDiff(previousText: string, nextText: string): LineDiffResult {
  const oldLines = splitLines(previousText);
  const newLines = splitLines(nextText);
  const lines: DiffLine[] = [];
  let added = 0;
  let removed = 0;

  let prefix = 0;
  while (
    prefix < oldLines.length &&
    prefix < newLines.length &&
    oldLines[prefix] === newLines[prefix]
  ) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  for (let index = 0; index < prefix; index += 1) {
    lines.push({ kind: 'same', text: oldLines[index], oldLine: index + 1, newLine: index + 1 });
  }

  const oldMiddle = oldLines.slice(prefix, oldLines.length - suffix);
  const newMiddle = newLines.slice(prefix, newLines.length - suffix);
  const tooLarge =
    oldMiddle.length * newMiddle.length > MAX_MIDDLE_CELLS ||
    oldMiddle.length + newMiddle.length > MAX_MIDDLE_LINES;

  if (tooLarge) {
    for (let index = 0; index < oldMiddle.length; index += 1) {
      lines.push({ kind: 'removed', text: oldMiddle[index], oldLine: prefix + index + 1, newLine: null });
      removed += 1;
    }
    for (let index = 0; index < newMiddle.length; index += 1) {
      lines.push({ kind: 'added', text: newMiddle[index], oldLine: null, newLine: prefix + index + 1 });
      added += 1;
    }
  } else {
    const rows = oldMiddle.length + 1;
    const cols = newMiddle.length + 1;
    const table = new Uint32Array(rows * cols);
    for (let i = oldMiddle.length - 1; i >= 0; i -= 1) {
      for (let j = newMiddle.length - 1; j >= 0; j -= 1) {
        table[i * cols + j] =
          oldMiddle[i] === newMiddle[j]
            ? table[(i + 1) * cols + (j + 1)] + 1
            : Math.max(table[(i + 1) * cols + j], table[i * cols + (j + 1)]);
      }
    }
    let i = 0;
    let j = 0;
    while (i < oldMiddle.length && j < newMiddle.length) {
      if (oldMiddle[i] === newMiddle[j]) {
        lines.push({
          kind: 'same',
          text: oldMiddle[i],
          oldLine: prefix + i + 1,
          newLine: prefix + j + 1,
        });
        i += 1;
        j += 1;
      } else if (table[(i + 1) * cols + j] >= table[i * cols + (j + 1)]) {
        lines.push({ kind: 'removed', text: oldMiddle[i], oldLine: prefix + i + 1, newLine: null });
        removed += 1;
        i += 1;
      } else {
        lines.push({ kind: 'added', text: newMiddle[j], oldLine: null, newLine: prefix + j + 1 });
        added += 1;
        j += 1;
      }
    }
    while (i < oldMiddle.length) {
      lines.push({ kind: 'removed', text: oldMiddle[i], oldLine: prefix + i + 1, newLine: null });
      removed += 1;
      i += 1;
    }
    while (j < newMiddle.length) {
      lines.push({ kind: 'added', text: newMiddle[j], oldLine: null, newLine: prefix + j + 1 });
      added += 1;
      j += 1;
    }
  }

  for (let index = 0; index < suffix; index += 1) {
    const oldIndex = oldLines.length - suffix + index;
    const newIndex = newLines.length - suffix + index;
    lines.push({ kind: 'same', text: oldLines[oldIndex], oldLine: oldIndex + 1, newLine: newIndex + 1 });
  }

  return { lines, added, removed, truncated: tooLarge };
}
