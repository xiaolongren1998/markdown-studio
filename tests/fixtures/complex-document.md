---
title: Phase 0 综合验证文档
author: Markdown Studio
date: 2026-12-14
tags:
  - markdown
  - test
---

# Markdown Studio 技术验证样本

这是一段包含**粗体**、*斜体*、~~删除线~~、`行内代码` 以及 [外部链接](https://example.com) 的中文混合 English 测试段落。

## 1. 二级标题与嵌套列表

- 第一项
  - 嵌套无序子项 A
  - 嵌套无序子项 B
    1. 深层有序子项 1
    2. 深层有序子项 2
- [x] 已完成任务
- [ ] 待办任务

## 2. 引用与分割线

> 这是一段引用内容。
>
> 支持多段落引用与 **内部格式**。

---

## 3. GFM 表格

| 模块 | 状态 | 说明 |
|---|---|---|
| Milkdown | 验证中 | WYSIWYG 核心 |
| CodeMirror 6 | 验证中 | Markdown 源码 |
| Tauri 2 | 就绪 | 桌面壳与文件读写 |

## 4. 代码块

```typescript
interface MarkdownAdapter {
  parse(markdown: string): Promise<string>;
  serialize(doc: unknown): Promise<string>;
}
```

## 5. 图片引用

![示例图片](./assets/sample.png)

## 6. 数学公式（KaTeX）

行内公式：$E = mc^2$，块级公式：

$$
\int_{-\infty}^{\infty} e^{-x^2} dx = \sqrt{\pi}
$$

## 7. Mermaid 图表

```mermaid
flowchart LR
  A[WYSIWYG] --> B[MarkdownAdapter]
  B --> C[CodeMirror 6]
  C --> B
```

## 8. 原始 HTML（受控保留测试）

<details>
<summary>折叠详情</summary>
这里是一些原始内容。
</details>
