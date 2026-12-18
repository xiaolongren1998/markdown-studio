# 变更日志

本文件记录 Markdown Studio 的版本与主要变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。网页版见 [更新记录页](site/changelog.html)。

## [Unreleased]

## [0.1.0] - 开发中（2026-12-18）

### 新增

- 应用源码：React 19 + TypeScript + Vite 8 前端、Tauri 2 / Rust 桌面层，三种编辑模式（可视化 / 源码 / 双栏分屏）。
- Markdown 渲染：GFM、Front Matter、KaTeX 公式、Mermaid 图表、大纲与文档统计。
- 工作区与图片资源：文件树管理、全文检索、图片导入与资产事务。
- 导出：HTML（浅色 / 深色 / 暖纸主题）与 PDF（打印导出）。
- 数据安全：原子写入、`mtime` 防覆盖、自动保存、崩溃恢复快照与会话恢复。
- 工程文件：Apache-2.0 LICENSE、README、`.gitignore`、Vitest 测试与兼容性 fixtures、性能基准。
- 站点与文档：介绍、功能展示、下载、更新记录页面，以及安装与使用指南、贡献指南、安全政策。

### 说明

当前尚未发布正式安装包，功能与 API 仍在迭代。
