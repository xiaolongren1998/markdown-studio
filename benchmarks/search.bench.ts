import { test } from 'vitest';
import {
  createFindMatchCounter,
  createFindMatcher,
  findMatches,
} from '../src/core/markdown/search';

const QUERY_SET = ['markdown', 'performance', 'editor', 'not-present'];

let benchmarkSink = 0;

function createMarkdownDocument(lineCount: number): string {
  const lines = new Array<string>(lineCount);

  for (let index = 0; index < lineCount; index += 1) {
    const paragraph = index % 4;
    if (paragraph === 0) {
      lines[index] = `Paragraph ${index}: Markdown Studio keeps document structure readable and searchable.`;
    } else if (paragraph === 1) {
      lines[index] = `Paragraph ${index}: Search performance should remain responsive in long documents.`;
    } else if (paragraph === 2) {
      lines[index] = `Paragraph ${index}: The editor preserves formatting, headings, and source positions.`;
    } else {
      lines[index] = `Paragraph ${index}: Ordinary text is included to represent realistic search misses.`;
    }
  }

  return lines.join('\n');
}

function consume(value: number): void {
  benchmarkSink = (benchmarkSink + value) % 1_000_000_007;
}

test('Source Markdown search scales across document sizes', async ({ bench }) => {
  const documentSizes = [1_000, 10_000, 50_000, 100_000];

  for (const lineCount of documentSizes) {
    const markdown = createMarkdownDocument(lineCount);
    const matcher = createFindMatcher(markdown);
    const counter = createFindMatchCounter(markdown);

    await bench.compare(
      bench(`baseline: lowercase + allocate ranges (${lineCount.toLocaleString()} lines)`, () => {
        let checksum = 0;
        for (const query of QUERY_SET) {
          checksum += findMatches(markdown, query, false).length;
        }
        consume(checksum);
      }),
      bench(`cached range matcher (${lineCount.toLocaleString()} lines)`, () => {
        let checksum = 0;
        for (const query of QUERY_SET) {
          checksum += matcher(query, false).length;
        }
        consume(checksum);
      }),
      bench(`count-only matcher (${lineCount.toLocaleString()} lines)`, () => {
        let checksum = 0;
        for (const query of QUERY_SET) {
          checksum += counter(query, false);
        }
        consume(checksum);
      }),
      {
        time: 200,
        iterations: 5,
      },
    );
  }

  // Keep the sink observable so the measured work cannot be discarded.
  if (benchmarkSink < 0) {
    throw new Error('Unreachable benchmark sink state');
  }
});
