import { translate } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';
import mermaid from 'mermaid';

export interface MermaidBlockItem {
  id: string;
  code: string;
  line: number;
}

export interface MermaidRenderResult {
  svg?: string;
  error?: string;
}

const renderCache = new Map<string, MermaidRenderResult>();
let lastTheme: 'default' | 'dark' | null = null;
let renderSeq = 0;

export function extractMermaidBlocks(markdown: string): MermaidBlockItem[] {
  const lines = markdown.split(/\r?\n/);
  const blocks: MermaidBlockItem[] = [];
  let inMermaid = false;
  let startLine = 0;
  let buffer: string[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!inMermaid && /^\s*```mermaid\s*$/i.test(line)) {
      inMermaid = true;
      startLine = i + 1;
      buffer = [];
      continue;
    }
    if (inMermaid && /^\s*```\s*$/.test(line)) {
      inMermaid = false;
      blocks.push({
        id: `mermaid-${startLine}`,
        code: buffer.join('\n').trim(),
        line: startLine,
      });
      continue;
    }
    if (inMermaid) {
      buffer.push(line);
    }
  }

  return blocks;
}

export async function renderMermaidDiagram(
  code: string,
  theme: 'default' | 'dark' = 'default',
): Promise<MermaidRenderResult> {
  const trimmed = code.trim();
  if (!trimmed) {
    return {
      error: translate(useSettingsStore.getState().language, 'mermaid.error.empty'),
    };
  }

  const cacheKey = `${theme}::${trimmed}`;
  const cached = renderCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  if (lastTheme !== theme) {
    mermaid.initialize({
      startOnLoad: false,
      theme,
      securityLevel: 'strict',
    });
    lastTheme = theme;
  }

  try {
    const id = `ms-mermaid-${++renderSeq}`;
    const { svg } = await mermaid.render(id, trimmed);
    const result: MermaidRenderResult = { svg };
    renderCache.set(cacheKey, result);
    return result;
  } catch (error) {
    const msg =
      error instanceof Error
        ? error.message
        : translate(useSettingsStore.getState().language, 'mermaid.error.renderFailed');
    return { error: msg };
  }
}
