import { Text } from '@codemirror/state';
import { test } from 'vitest';
import { computeDocumentStats, extractOutline } from '../src/core/markdown/outline';
import {
  createFindMatchCounter,
  createFindMatcher,
} from '../src/core/markdown/search';

const QUERY_SET = ['markdown', 'performance', 'editor', 'not-present'];
let benchmarkSink = 0;

function createMarkdownDocument(lineCount: number): string {
  const lines = new Array<string>(lineCount);
  for (let index = 0; index < lineCount; index += 1) {
    if (index % 100 === 0) {
      lines[index] = `## Section ${index / 100}: Markdown Studio performance and editor pipeline benchmark.`;
    } else {
      lines[index] = `Paragraph ${index}: ordinary Markdown content with searchable editor text and metadata.`;
    }
  }
  return lines.join('\n');
}

function consume(value: number): void {
  benchmarkSink = (benchmarkSink + value) % 1_000_000_007;
}

test('Source editor pipeline costs across document sizes', async ({ bench }) => {
  for (const lineCount of [1_000, 10_000, 50_000, 100_000]) {
    const markdown = createMarkdownDocument(lineCount);
    const sourceDoc = Text.of(markdown.split('\n'));
    const matcher = createFindMatcher(markdown);
    const counter = createFindMatchCounter(markdown);

    await bench(`CodeMirror full-document serialization (${lineCount.toLocaleString()} lines)`, { time: 200, iterations: 5 }, () => {
      consume(sourceDoc.toString().length);
    }).run();

    await bench(`document statistics (${lineCount.toLocaleString()} lines)`, { time: 200, iterations: 5 }, () => {
      const stats = computeDocumentStats(markdown);
      consume(stats.characters + stats.words + stats.lines + stats.paragraphs + stats.readingMinutes);
    }).run();

    await bench(`outline extraction (${lineCount.toLocaleString()} lines)`, { time: 200, iterations: 5 }, () => {
      consume(extractOutline(markdown).length);
    }).run();

    await bench(`cached find range matcher (${lineCount.toLocaleString()} lines)`, { time: 200, iterations: 5 }, () => {
      let count = 0;
      for (const query of QUERY_SET) count += matcher(query, false).length;
      consume(count);
    }).run();

    await bench(`cached find counter (${lineCount.toLocaleString()} lines)`, { time: 200, iterations: 5 }, () => {
      let count = 0;
      for (const query of QUERY_SET) count += counter(query, false);
      consume(count);
    }).run();
  }

  if (benchmarkSink < 0) {
    throw new Error('Unreachable benchmark sink state');
  }
});
