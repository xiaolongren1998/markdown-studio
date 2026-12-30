import { Crepe } from '@milkdown/crepe';
import { uploadConfig } from '@milkdown/kit/plugin/upload';
import { htmlBreakPlugin } from './htmlBreaks';
import { frontMatterRemarkPlugin, frontMatterSchema } from './frontMatter/frontMatterExtension';
import { installMarkdownExtensions } from './extensions/markdownExtensionsExtension';
import {
  markdownExtensionsKey,
  type MarkdownExtensionsConfig,
} from '../../core/markdown/extensions';
import { MODE_SWITCH_PREVIEW_MAX_CHARS } from './modeSwitchPreview';
import { translate } from '../../i18n';
import { useSettingsStore } from '../../stores/settingsStore';

export type WysiwygRoundTripResult =
  | { status: 'ok'; markdown: string }
  | { status: 'skipped'; reason: 'too-large' }
  | { status: 'cancelled' }
  | { status: 'error'; message: string };

export interface WysiwygRoundTripOptions {
  signal?: AbortSignal;
  maxChars?: number;
  extensions?: Partial<MarkdownExtensionsConfig> | null;
}

let cachedRoundTrip: { source: string; extensionsKey: string; markdown: string } | null = null;

export function clearWysiwygRoundTripCache(): void {
  cachedRoundTrip = null;
}

function createHiddenRoot(): HTMLElement {
  const root = document.createElement('div');
  root.setAttribute('data-mode-switch-preview-root', 'true');
  root.setAttribute('aria-hidden', 'true');
  root.style.position = 'fixed';
  root.style.left = '-10000px';
  root.style.top = '0';
  root.style.width = '720px';
  root.style.visibility = 'hidden';
  root.style.pointerEvents = 'none';
  root.style.zIndex = '-1';
  document.body.appendChild(root);
  return root;
}

function createAbortRace(signal: AbortSignal): {
  promise: Promise<'cancelled'>;
  dispose: () => void;
} {
  let listener: (() => void) | null = null;
  const promise = new Promise<'cancelled'>((resolve) => {
    if (signal.aborted) {
      resolve('cancelled');
      return;
    }
    listener = () => resolve('cancelled');
    signal.addEventListener('abort', listener, { once: true });
  });
  return {
    promise,
    dispose: () => {
      if (listener) signal.removeEventListener('abort', listener);
    },
  };
}

/**
 * Computes the Markdown that Milkdown Crepe will serialize for the given source
 * without mounting the visible editor. Mirrors the production Crepe setup
 * (source preservation, tables, HTML line breaks) so the preview reflects the
 * actual mode switch outcome.
 */
export async function computeWysiwygTargetMarkdown(
  markdown: string,
  options: WysiwygRoundTripOptions = {},
): Promise<WysiwygRoundTripResult> {
  const maxChars = options.maxChars ?? MODE_SWITCH_PREVIEW_MAX_CHARS;
  const extensionsKey = markdownExtensionsKey(options.extensions);
  if (markdown.length > maxChars) {
    return { status: 'skipped', reason: 'too-large' };
  }
  if (options.signal?.aborted) {
    return { status: 'cancelled' };
  }
  if (
    cachedRoundTrip &&
    cachedRoundTrip.source === markdown &&
    cachedRoundTrip.extensionsKey === extensionsKey
  ) {
    return { status: 'ok', markdown: cachedRoundTrip.markdown };
  }
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return {
      status: 'error',
      message: translate(useSettingsStore.getState().language, 'modeSwitchDialog.unsupported'),
    };
  }

  let root: HTMLElement | null = null;
  let crepe: Crepe | null = null;
  let cleanupStarted = false;

  const cleanup = async (): Promise<void> => {
    if (cleanupStarted) return;
    cleanupStarted = true;
    try {
      if (crepe) await crepe.destroy();
    } catch {
      // The editor may not have finished initializing when cancelled.
    }
    try {
      root?.remove();
    } catch {
      // Detached roots are already cleaned up by the DOM.
    }
  };

  try {
    // Yield once so a loading indicator can paint before Crepe initializes.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (options.signal?.aborted) {
      return { status: 'cancelled' };
    }

    root = createHiddenRoot();
    const instance = new Crepe({
      root,
      defaultValue: markdown,
      preserveSource: true,
      features: {
        [Crepe.Feature.Table]: true,
      },
      featureConfigs: {
        [Crepe.Feature.Table]: {
          selectCellOnClick: false,
        },
      },
    });
    crepe = instance;
    instance.editor.use(htmlBreakPlugin);
    // Front Matter must round-trip through the same node schema as the visible
    // editor; the hidden preview instance skips the card NodeView.
    instance.editor.use(frontMatterRemarkPlugin);
    instance.editor.use(frontMatterSchema);
    installMarkdownExtensions(instance.editor, options.extensions);
    instance.editor.config((ctx) => {
      ctx.update(uploadConfig.key, (previous) => ({
        ...previous,
        enableHtmlFileUploader: true,
      }));
    });

    const createPromise = instance.create();
    if (options.signal) {
      const abort = createAbortRace(options.signal);
      try {
        const outcome = await Promise.race([
          createPromise.then(() => 'created' as const),
          abort.promise,
        ]);
        if (outcome === 'cancelled') {
          void createPromise
            .finally(() => {
              void cleanup();
            })
            .catch(() => undefined);
          return { status: 'cancelled' };
        }
      } finally {
        abort.dispose();
      }
    } else {
      await createPromise;
    }

    if (options.signal?.aborted) {
      await cleanup();
      return { status: 'cancelled' };
    }

    const targetMarkdown = instance.getMarkdown();
    cachedRoundTrip = { source: markdown, extensionsKey, markdown: targetMarkdown };
    await cleanup();
    return { status: 'ok', markdown: targetMarkdown };
  } catch (error) {
    await cleanup();
    if (options.signal?.aborted) {
      return { status: 'cancelled' };
    }
    return {
      status: 'error',
      message:
        error instanceof Error
          ? error.message
          : translate(useSettingsStore.getState().language, 'modeSwitchDialog.computeFailed'),
    };
  }
}
