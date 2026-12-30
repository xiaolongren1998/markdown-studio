import type { BlockEditFeatureConfig } from '@milkdown/crepe/feature/block-edit';
import type { CodeMirrorFeatureConfig } from '@milkdown/crepe/feature/code-mirror';
import type { ImageBlockFeatureConfig } from '@milkdown/crepe/feature/image-block';
import type { LinkTooltipFeatureConfig } from '@milkdown/crepe/feature/link-tooltip';
import type { PlaceholderFeatureConfig } from '@milkdown/crepe/feature/placeholder';
import type { ToolbarFeatureConfig } from '@milkdown/crepe/feature/toolbar';
import { getTranslator } from '../../i18n';
import type { Language } from '../../types/settings';

export interface CrepeLocales {
  blockEdit: BlockEditFeatureConfig;
  placeholder: PlaceholderFeatureConfig;
  toolbar: ToolbarFeatureConfig;
  imageBlock: ImageBlockFeatureConfig;
  codeMirror: Omit<CodeMirrorFeatureConfig, 'onCopy'>;
  linkTooltip: LinkTooltipFeatureConfig;
}

export function createCrepeLocales(language: Language | string = 'zh-CN'): CrepeLocales {
  const t = getTranslator(language);
  return {
    blockEdit: {
      textGroup: {
        label: t('crepe.group.text'),
        text: { label: t('crepe.block.paragraph') },
        h1: { label: t('crepe.block.h1') },
        h2: { label: t('crepe.block.h2') },
        h3: { label: t('crepe.block.h3') },
        h4: { label: t('crepe.block.h4') },
        h5: { label: t('crepe.block.h5') },
        h6: { label: t('crepe.block.h6') },
        quote: { label: t('crepe.block.quote') },
        divider: { label: t('crepe.block.divider') },
      },
      listGroup: {
        label: t('crepe.group.list'),
        bulletList: { label: t('crepe.block.bulletList') },
        orderedList: { label: t('crepe.block.orderedList') },
        taskList: { label: t('crepe.block.taskList') },
      },
      advancedGroup: {
        label: t('crepe.group.advanced'),
        image: { label: t('crepe.block.image') },
        codeBlock: { label: t('crepe.block.codeBlock') },
        table: { label: t('crepe.block.table') },
        math: { label: t('crepe.block.math') },
      },
    },
    placeholder: {
      text: t('crepe.placeholder'),
    },
    toolbar: {
      boldLabel: t('crepe.toolbar.bold'),
      italicLabel: t('crepe.toolbar.italic'),
      strikethroughLabel: t('crepe.toolbar.strikethrough'),
      codeLabel: t('crepe.toolbar.code'),
      latexLabel: t('crepe.toolbar.latex'),
      linkLabel: t('crepe.toolbar.link'),
    },
    imageBlock: {
      inlineUploadButton: t('crepe.image.upload'),
      inlineUploadPlaceholderText: t('crepe.image.uploadPlaceholder'),
      blockUploadButton: t('crepe.image.blockUpload'),
      blockCaptionPlaceholderText: t('crepe.image.caption'),
      blockUploadPlaceholderText: t('crepe.image.blockUploadPlaceholder'),
    },
    codeMirror: {
      searchPlaceholder: t('crepe.code.searchPlaceholder'),
      noResultText: t('crepe.code.noResult'),
      copyText: t('crepe.code.copy'),
      previewToggleText: (previewOnlyMode: boolean) =>
        previewOnlyMode ? t('crepe.code.edit') : t('crepe.code.hide'),
      previewLabel: t('crepe.code.preview'),
      previewLoading: t('crepe.code.loading'),
    },
    linkTooltip: {
      inputPlaceholder: t('crepe.link.placeholder'),
    },
  };
}

const defaultLocales = createCrepeLocales('zh-CN');

export const crepeBlockEditLocale: BlockEditFeatureConfig = defaultLocales.blockEdit;
export const crepePlaceholderLocale: PlaceholderFeatureConfig = defaultLocales.placeholder;
export const crepeToolbarLocale: ToolbarFeatureConfig = defaultLocales.toolbar;
export const crepeImageBlockLocale: ImageBlockFeatureConfig = defaultLocales.imageBlock;
export const crepeCodeMirrorLocale: Omit<CodeMirrorFeatureConfig, 'onCopy'> =
  defaultLocales.codeMirror;
export const crepeLinkTooltipLocale: LinkTooltipFeatureConfig = defaultLocales.linkTooltip;
