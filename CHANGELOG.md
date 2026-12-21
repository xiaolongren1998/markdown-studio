# 变更日志

本文件记录 Markdown Studio 的版本与主要变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。网页版见 [更新记录页](https://xiaolongren1998.github.io/markdown-studio/changelog.html)。

## [Unreleased]

## [0.1.0] - 2026-12-21（预览版）

### 新增

- 正文最大宽度：「视图」菜单提供自适应铺满 / 紧凑 (900px) / 标准 (1200px) / 宽松 (1600px) 四档，可视化与源码模式共用，设置持久化。
- 表格布局：可视化模式下的表格宽度随正文区域自适应，单元格内容与行内代码自动换行。
- 应用源码：React 19 + TypeScript + Vite 8 前端、Tauri 2 / Rust 桌面层，三种编辑模式（可视化 / 源码 / 双栏分屏）。
- Markdown 渲染：GFM、Front Matter、KaTeX 公式、Mermaid 图表、大纲与文档统计。
- 工作区与图片资源：文件树管理、全文检索、图片导入与资产事务。
- 导出：HTML（浅色 / 深色 / 暖纸主题）与 PDF（打印导出）。
- 数据安全：原子写入、`mtime` 防覆盖、自动保存、崩溃恢复快照与会话恢复。
- 工程文件：Apache-2.0 LICENSE、README、`.gitignore`、Vitest 测试与兼容性 fixtures、性能基准。
- 站点与文档：介绍、功能展示、下载、更新记录页面，以及安装与使用指南、贡献指南、安全政策。
- 发布与部署：v0.1.0 预览版 Release（NSIS / MSI 安装包）、GitHub Pages 站点上线与 Actions 自动部署工作流。

### 修复

- 文件关联启动：读取 Windows「打开方式 / 双击 .md」传入的命令行文档路径，打开当前双击的文件而不是上次会话的活动文档。
- 启动优先级：命令行传入的文档优先于会话恢复的活动标签；路径按大小写与斜杠归一化，避免同一文档重复打开标签。
- 新增命令行参数过滤的 Rust 回归测试。

### 说明

首个可安装版本，已提供 Windows x64 NSIS / MSI 安装包；功能与 API 仍在迭代，稳定版尚未发布。
