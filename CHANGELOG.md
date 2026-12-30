# 变更日志

本文件记录 Markdown Studio 的版本与主要变更，格式参考 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)。网页版见 [更新记录页](https://xiaolongren1998.github.io/markdown-studio/changelog.html)。

## [Unreleased]

### 工程与文档

- 平台差异集中到 `src-tauri/src/platform/`，新增 [平台支持与平台抽象](developer-docs/平台支持与平台抽象.md)、Issue/PR 模板与 Windows 官方支持策略说明。
- 无障碍与键盘可达性：新增统一对话框焦点陷阱/还原、菜单栏/工具栏/上下文菜单/标签页/文件树键盘导航与 ARIA、图标按钮可读标签、统一 `:focus-visible` 焦点环、全局 `prefers-reduced-motion` 降级，并调整默认浅色对比度达到 WCAG AA。
- 新增 `.github/workflows/ci.yml`（前端类型检查/测试/构建与 Rust check/test/clippy 门禁）、`developer-docs/架构与模块地图.md`，`package.json` 增加 `typecheck` / `verify` 脚本，完善贡献指南与模板。
- 性能回归基线：新增 `benchmarks/features.bench.ts`（排版体检、工作区健康检查、历史 diff 与索引序列化）、`benchmarks/baselines.json`、`scripts/perf/` 汇总与预算校验脚本、`pnpm run benchmark:report` 与独立的手动/定时工作流 `.github/workflows/perf.yml`，并公开 [性能基准与回归](developer-docs/性能基准与回归.md)。
- 修复设置中心「快捷键」搜索框在列表溢出时被压缩高度的问题。
- 新增公开隐私声明 [PRIVACY.md](PRIVACY.md) 与站点隐私页面 `site/privacy.html`（站点导航与页脚增加入口），明确无账号/无遥测/无广告/默认离线，并列出全部联网场景（用户点击外链、可视化/分栏预览加载文档远程图片、可视化粘贴网页图片下载、本机 Pandoc 程序）、本地数据目录（`settings.json`、`recovery/`、`history/`、`logs/`、工作空间 `.markdown-studio-transactions/`）与清理/卸载说明。
- 新增 [发布检查清单](developer-docs/发布检查清单.md) 与 `scripts/release/generate-checksums.mjs`（`pnpm release:checksums` 生成 `SHA256SUMS.txt`），补充下载页与 Windows 安装包构建文档的校验和验证方法；明确当前预览版未配置代码签名、不内置自动更新。
- 关于页使用真实版本与许可证并新增隐私声明、问题反馈与 Releases 入口（仅用户点击时打开系统浏览器）；同步更新 `SECURITY.md`（支持版本、报告响应预期、网络与本地数据说明）、`README.md`，新增版本一致性与关于页链接测试。

## [0.1.1] - 2026-12-23（预览版）

### 新增

- **PDF 直接导出**：由 Rust 桌面层生成 PDF 文件并保存，替代系统打印流程；本地图片资源内嵌进导出结果。
- **全局右键上下文菜单**：编辑器、标签页与侧边栏共用菜单模型，支持复制等剪贴板操作。
- **应用内对话框**：替换原生弹窗，新增内联重命名输入与图片资源菜单。
- **块拖拽排序**：可视化模式下可拖拽调整编辑器块顺序。
- **Ctrl + 点击链接**：打开文档链接与外部链接并定位标题锚点，源码与可视化模式均支持。
- **侧边栏设置拆分**：新增 `sidebarRoot` 设置与工作区设置分离，打开文件时自动设定侧边栏工作区根目录。
- **复制状态反馈**：代码块复制按钮显示复制结果。

### 优化

- 汉化编辑器块插入菜单等界面文案；优化编辑器选区工具栏样式与动画。
- 优化代码块、表格、链接等编辑器组件样式。
- 侧边栏刷新目录增加旋转反馈并放大按钮尺寸。

### 修复

- 警告状态随标签页切换刷新，并减少原生 HTML 误报（`<br>`、TypeScript 泛型尖括号不再被判定为原始 HTML）。

### 工程与测试

- 新增 `pdf_export.rs` 等模块与 `base64` / `webview2-com` / `windows-core` 三个 Rust 依赖。
- 补充块拖拽、上下文菜单、应用内对话框、文档链接、复制反馈、汉化与导出等方向的单元与集成测试。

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
