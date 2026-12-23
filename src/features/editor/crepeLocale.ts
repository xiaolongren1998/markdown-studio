import type { BlockEditFeatureConfig } from '@milkdown/crepe/feature/block-edit';
import type { CodeMirrorFeatureConfig } from '@milkdown/crepe/feature/code-mirror';
import type { ImageBlockFeatureConfig } from '@milkdown/crepe/feature/image-block';
import type { LinkTooltipFeatureConfig } from '@milkdown/crepe/feature/link-tooltip';
import type { PlaceholderFeatureConfig } from '@milkdown/crepe/feature/placeholder';
import type { ToolbarFeatureConfig } from '@milkdown/crepe/feature/toolbar';

export const crepeBlockEditLocale: BlockEditFeatureConfig = {
  textGroup: {
    label: '文本',
    text: { label: '正文' },
    h1: { label: '一级标题' },
    h2: { label: '二级标题' },
    h3: { label: '三级标题' },
    h4: { label: '四级标题' },
    h5: { label: '五级标题' },
    h6: { label: '六级标题' },
    quote: { label: '引用' },
    divider: { label: '分割线' },
  },
  listGroup: {
    label: '列表',
    bulletList: { label: '无序列表' },
    orderedList: { label: '有序列表' },
    taskList: { label: '任务列表' },
  },
  advancedGroup: {
    label: '高级',
    image: { label: '图片' },
    codeBlock: { label: '代码块' },
    table: { label: '表格' },
    math: { label: '公式' },
  },
};

export const crepePlaceholderLocale: PlaceholderFeatureConfig = {
  text: '请输入内容...',
};

export const crepeToolbarLocale: ToolbarFeatureConfig = {
  boldLabel: '加粗',
  italicLabel: '斜体',
  strikethroughLabel: '删除线',
  codeLabel: '行内代码',
  latexLabel: '行内公式',
  linkLabel: '链接',
};

export const crepeImageBlockLocale: ImageBlockFeatureConfig = {
  inlineUploadButton: '上传',
  inlineUploadPlaceholderText: '或粘贴链接',
  blockUploadButton: '上传图片',
  blockCaptionPlaceholderText: '输入图片说明',
  blockUploadPlaceholderText: '或粘贴链接',
};

export const crepeCodeMirrorLocale: Omit<CodeMirrorFeatureConfig, 'onCopy'> = {
  searchPlaceholder: '搜索语言',
  noResultText: '无匹配结果',
  copyText: '复制',
  previewToggleText: (previewOnlyMode: boolean) => (previewOnlyMode ? '编辑' : '隐藏'),
  previewLabel: '预览',
  previewLoading: '加载中...',
};

export const crepeLinkTooltipLocale: LinkTooltipFeatureConfig = {
  inputPlaceholder: '粘贴链接...',
};
