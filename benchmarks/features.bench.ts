import { test } from 'vitest';
import { analyzeTypography } from '../src/core/markdown/typography';
import { analyzeWorkspaceHealth } from '../src/features/health/documentHealth';
import { computeLineDiff } from '../src/features/history/lineDiff';
import type { DocumentHistoryEntry } from '../src/services/history-service/documentHistoryService';

let benchmarkSink = 0;

function consume(value: number): void {
  benchmarkSink = (benchmarkSink + value) % 1_000_000_007;
}

/**
 * Deterministic mixed-language Markdown sample with headings, links, images,
 * CJK/Latin adjacency and punctuation patterns so typography, health and
 * history benchmarks exercise realistic work without random input.
 */
function createFeatureSample(lineCount: number): string {
  const lines = new Array<string>(lineCount);
  for (let index = 0; index < lineCount; index += 1) {
    const slot = index % 10;
    if (slot === 0) {
      lines[index] = `## 第 ${index / 10 + 1} 节 Markdown性能与文档健康检查基准`;
    } else if (slot === 1) {
      lines[index] = `段落${index}:中文与English混排,以及半角标点测试,用于排版体检扫描。`;
    } else if (slot === 2) {
      lines[index] = `Paragraph ${index}: [内部链接](./section-${index}.md) 和 [缺失链接](./missing-${index}.md)。`;
    } else if (slot === 3) {
      lines[index] = `图片引用 ![示意图](./assets/image-${index % 5}.png) 保留在正文中。`;
    } else if (slot === 4) {
      lines[index] = `普通正文${index}：保持稳定的段落长度，避免生成器本身成为主要开销。`;
    } else if (slot === 5) {
      lines[index] = `- 列表项 ${index}：支持任务列表、行内代码 \`const value = ${index};\` 与链接文本。`;
    } else if (slot === 6) {
      lines[index] = `> 引用 ${index}：基准测试只使用合成数据，不包含任何用户文档。`;
    } else {
      lines[index] = `Paragraph ${index}: Markdown Studio keeps document structure readable and searchable.`;
    }
  }
  return lines.join('\n');
}

function createHistoryEntries(count: number): DocumentHistoryEntry[] {
  const entries: DocumentHistoryEntry[] = new Array(count);
  for (let index = 0; index < count; index += 1) {
    entries[index] = {
      id: `snapshot-${index}`,
      documentKey: `c:/workspace/docs/sample-${index % 20}.md`,
      filePath: `C:/workspace/docs/sample-${index % 20}.md`,
      fileName: `sample-${index % 20}.md`,
      createdAt: 1_700_000_000_000 + index * 1000,
      sizeBytes: 4800 + (index % 7) * 320,
      contentHash: `hash-${(index * 2654435761) >>> 0}`,
      reason: index % 2 === 0 ? 'save' : 'manual',
    };
  }
  return entries;
}

test('Feature scan costs across document sizes', async ({ bench }) => {
  for (const lineCount of [200, 1_000]) {
    const markdown = createFeatureSample(lineCount);
    const edited = `${markdown}\n\nParagraph ${lineCount}: appended change for diff baseline.`;
    const workspaceFiles = Array.from(
      { length: 20 },
      (_, index) => `C:/workspace/docs/sample-${index}.md`,
    );
    const historyEntries = createHistoryEntries(200);

    await bench(`typography scan (${lineCount.toLocaleString()} lines)`, { time: 150, iterations: 3 }, () => {
      const result = analyzeTypography(markdown);
      consume(result.issues.length);
    }).run();

    await bench(`workspace health scan (${lineCount.toLocaleString()} lines)`, { time: 150, iterations: 3 }, async () => {
      const report = await analyzeWorkspaceHealth({
        workspacePath: 'C:/workspace',
        documents: [{ filePath: 'C:/workspace/docs/large.md', content: markdown }],
        workspaceFilePaths: workspaceFiles,
        fileExists: () => true,
      });
      consume(report.issues.length + report.scannedLinks + report.scannedImages);
    }).run();

    await bench(`history line diff (${lineCount.toLocaleString()} lines)`, { time: 150, iterations: 3 }, () => {
      const diff = computeLineDiff(markdown, edited);
      consume(diff.lines.length + diff.added + diff.removed);
    }).run();

    await bench(`history index serialization (200 entries / ${lineCount.toLocaleString()} lines)`, { time: 150, iterations: 3 }, () => {
      consume(JSON.stringify(historyEntries).length);
    }).run();
  }

  if (benchmarkSink < 0) {
    throw new Error('Unreachable benchmark sink state');
  }
});
