# Markdown Studio

> 本地优先、Typora 风格的双模式 Markdown 桌面编辑器 · Tauri 2 + React + TypeScript

Markdown Studio 把「直接写源码」和「像写文档一样所见即所得」放在同一个窗口里：源码模式基于 CodeMirror 6，可视化模式基于 Milkdown Crepe，两者可随时切换，也可以左右分屏对照。文档、图片资源和工作区文件都保存在本地磁盘，不依赖云端服务。

## 开发状态

- 当前版本 `0.1.1` **预览版**，已提供 Windows x64 安装包（[下载页](https://xiaolongren1998.github.io/markdown-studio/download.html)）；稳定版尚未发布。
- 仓库包含应用源码、测试与必要的工程配置，可直接本地构建与参与开发。
- 当前支持**简体中文（默认）**与 **English** 两种界面语言，可在「设置 → 外观 → 界面语言」即时切换并自动保存；首批迁移范围包括菜单栏、工具栏、查找栏、标签页、状态栏、快捷键与命令面板、编辑器（Crepe）菜单与占位文案等，其余界面仍在逐步迁移。
- 当前打包脚本面向 Windows（`x86_64-pc-windows-msvc`，NSIS / MSI），桌面层使用 Tauri 2。

## 平台支持

本项目采用 **Windows 优先 / 仅 Windows 官方支持**策略，平台差异集中在 `src-tauri/src/platform/`：

| 平台 | 支持级别 | 说明 |
|---|---|---|
| Windows 10/11 x64 | 官方支持 | 本地构建、测试与 NSIS/MSI 安装包验证；全部功能可用 |
| Windows 其他架构 | 非官方支持 | 未验证，不提供安装包 |
| macOS / Linux | 非官方支持，欢迎社区贡献 | Rust 侧已按平台模块隔离并保留可编译实现，PDF 直接保存/系统回收站等 Windows 专属能力返回明确不支持错误；未提供安装包、未做真机验证，不承诺功能完整或编译产物可用 |

平台差异审计、模块归属与新增平台能力约定见 [平台支持与平台抽象](developer-docs/平台支持与平台抽象.md)；Windows 安装包构建步骤见 [Windows 安装包构建](developer-docs/Windows安装包构建.md)。

## 功能

### 编辑与模式

| 能力 | 说明 |
|---|---|
| 三种模式 | 可视化（WYSIWYG）、Markdown 源码、双栏分屏（左侧源码 + 右侧只读预览） |
| 模式切换 | 切换前由 Remark 适配器校验源码语法，保留原始源码不做隐式规范化 |
| 分屏同步 | 预览延迟调度、双向滚动同步、按标题锚点对齐 |
| 标签页 | 多文档标签、未保存修改关闭确认、最近打开记录、上次会话标签页恢复 |
| 查找替换 | 大小写敏感、匹配计数与跳转、单个 / 全部替换，适配源码与可视化两种模式 |
| 辅助模式 | 专注模式、打字机模式（光标居中） |
| 块顺序调整 | 可视化模式下拖拽调整编辑器块顺序 |

### Markdown 与渲染

基于 unified / remark / rehype 流水线，支持 GFM（表格、任务列表、删除线）、YAML Front Matter、行内与块级数学公式（KaTeX）、Mermaid 图表（独立预览弹窗）、围栏代码块、原生 HTML 与混合语法文档。内置文档大纲（标题树，点击跳转）、状态栏行数 / 字符数 / 词数统计，并提供一份覆盖常见语法的验证样本（菜单「文件 → 加载验证样本」）。

### 工作区与文件

打开本地目录作为工作区后，可浏览文件树，新建 / 重命名 / 删除 Markdown 文件与文件夹，按文件内容做工作区全文检索并跳转到对应行；拖入 `.md` / `.markdown` / `.mdown` / `.txt` 文件可直接打开。将 Markdown Studio 设为 `.md` 文件的默认应用后，双击文档会直接打开该文件。侧边栏根目录与工作区设置分离，打开文件时会自动设定侧边栏工作区根目录；编辑器内 `Ctrl` + 点击可打开文档链接与外部链接并定位到标题锚点。侧栏与大纲宽度可拖拽调整，窗口尺寸、位置、最大化状态会被记住。

### 图片与资源

支持插入本地图片、剪贴板粘贴图片、拖入图片、把远程图片下载到本地，统一归入 `assets/` 并写入相对路径；「另存为」时自动复制文档关联的图片资源。工作区图片资产面板提供资产扫描、引用审计、重命名预检与事务恢复、删除与重命名等操作。

### 导出

- **HTML**：独立网页文件，可选浅色 / 深色 / 暖纸主题，可选是否展示 Front Matter 元数据摘要。
- **PDF**：直接保存 PDF 文件（由 Rust 桌面层生成，可内嵌本地图片资源），可选 A4 / Letter、页边距、页眉（标题与日期）。

### 数据安全

这是本项目投入最多的一块，写入路径由 Rust 后端实现：

- **原子写入**：先写同目录唯一临时文件并 `sync_all`，再用 `MoveFileExW`（Windows）/ `rename` 安全替换目标文件。
- **防覆盖**：保存时校验 `mtime`，若磁盘版本已被其他程序修改则拒绝写入并提示；后台每 3 秒轮询已打开文件的元数据变化。
- **自动保存**：可配置延迟的防抖保存，仅对已落盘且未发生外部修改的脏标签生效。
- **崩溃恢复**：每 2 秒为脏标签写入恢复快照；关闭窗口时拦截退出请求，等所有快照落盘后再销毁窗口；下次启动询问是否恢复为独立的未保存文档，不会静默覆盖原文件。
- **会话恢复**：恢复上次打开的文件标签与窗口状态；失效路径给出提示并保留在最近记录中。

### 界面

浅色 / 深色 / 跟随系统三档主题，菜单栏、工具栏、侧栏、大纲面板、状态栏与快捷键对话框，以及 Markdown 语法兼容性 fixtures 与 Vitest 测试套件。

正文最大宽度可在「视图」菜单切换（自适应铺满 / 紧凑 900px / 标准 1200px / 宽松 1600px），可视化与源码模式共用同一设置；可视化模式下的表格宽度随正文区域自适应，长内容自动换行。

全局右键上下文菜单、应用内对话框（替代原生弹窗）、代码块复制状态反馈与侧边栏刷新反馈；编辑器块插入菜单等文案已汉化，代码块、表格、链接、选区工具栏组件样式与动画做了统一优化。

## 快捷键

| 快捷键 | 功能 |
|---|---|
| `Ctrl+N` / `Ctrl+O` / `Ctrl+S` | 新建 / 打开 / 保存 |
| `Ctrl+Shift+S` | 另存为 |
| `Ctrl+Z` / `Ctrl+Y`、`Ctrl+Shift+Z` | 撤销 / 重做 |
| `Ctrl+B` / `Ctrl+I` / `Ctrl+K` | 加粗 / 斜体 / 插入链接（编辑器内） |
| `Ctrl+F` / `Ctrl+H` | 查找与替换 |
| `Ctrl+G` / `Ctrl+Shift+G` | 查找下一个 / 上一个 |
| `Ctrl+/` | 切换可视化 / 源码模式 |
| `Ctrl+Shift+F` | 专注模式 |
| `Ctrl+Shift+B` / `Ctrl+Shift+O` | 显示 / 隐藏文件栏 / 文档大纲 |

## 技术栈

| 层 | 技术 |
|---|---|
| 桌面框架 | Tauri 2（Rust，`protocol-asset`）、`tauri-plugin-dialog` / `opener` |
| 前端 | React 19、TypeScript 6、Vite 8 |
| 编辑器 | CodeMirror 6、Milkdown Crepe 7（ProseMirror） |
| Markdown | unified / remark / rehype、KaTeX、Mermaid |
| 状态与样式 | Zustand、CSS tokens（原生 CSS） |
| 测试 / 基准 | Vitest 5（单元测试 + 集成测试 + benchmark） |
| 包管理 | pnpm |

## 本地开发

环境要求：Node.js（建议 22 LTS 及以上）、pnpm（CI 使用 pnpm 12）、Rust 工具链，以及 Tauri 2 所需的系统依赖（Windows 上为 WebView2 与 MSVC 构建工具）。官方仅验证 Windows 10/11 x64 环境：Rust 需安装 `x86_64-pc-windows-msvc` 目标，安装包构建另需 NSIS（MSI 需 WiX）；macOS/Linux 为社区非官方平台，需自行准备对应 Tauri 系统依赖。

```bash
pnpm install --frozen-lockfile
pnpm dev                 # 仅前端开发服务器
pnpm tauri dev           # 桌面应用开发模式
pnpm run verify          # 本地一键检查：typecheck + test + build
pnpm run typecheck       # tsc --noEmit
pnpm test                # Vitest 单元测试与集成测试
pnpm run build           # tsc && vite build
cd src-tauri && cargo check --locked
cd src-tauri && cargo test --locked --no-fail-fast
cd src-tauri && cargo clippy --all-targets --locked   # 建议运行（现有告警基线见 CONTRIBUTING）
```

CI 在 `.github/workflows/ci.yml` 中按前端与 Rust 两个 Windows job 执行上述检查（前端测试/构建 + Rust `cargo check` / `cargo test` / 非阻塞 clippy 与 rustfmt 提示）；本地完整命令、告警基线、测试编写规范与新增功能检查清单见 [贡献指南](CONTRIBUTING.md)。

打包（Windows）：

```bash
pnpm tauri:build:nsis
pnpm tauri:build:msi
pnpm tauri:build:windows
```

## 项目结构

```
src/                     React 应用：components / features / core / services / stores
src/core/markdown/       适配器、导出器、大纲、搜索、Mermaid 渲染
src-tauri/src/           Rust 后端：文件命令、图片命令、恢复快照、设置、工作区图片资产事务
tests/                   Vitest 测试与 Markdown 兼容性 fixtures
benchmarks/              编辑器流水线、搜索与功能扫描性能基准（baselines.json 为参考预算）
public/                  静态资源
developer-docs/          面向公开开发者的平台、架构与构建文档
```

## 已知限制

Markdown 兼容性由 `tests/fixtures/` 与测试套件覆盖；Front Matter、原生 HTML 等语法目前以源码保留为主，可视化模式下暂无专用可编辑节点。高亮 `==`、上标/下标、定义列表等扩展语法在设置中按需开启、默认全部关闭，启用后导出的 HTML/PDF 不再是纯 GFM（分享/发布前请留意）；Emoji 短代码暂未实现，保持原始文本。非 Windows 平台直接保存 PDF 会返回明确的不支持提示，移入回收站返回 `unsupported`（不会删除文件）。项目仍在迭代，功能与 API 可能调整。

### 源码保真边界

- 未编辑的顶层块在 WYSIWYG 中保持原始 Markdown 字节：换行符（LF、CRLF 及混合行尾）、BOM、文末换行/空行、行尾空格、列表符号与有序列表分隔符、setext 标题、缩进代码块、引用式链接定义、原始 HTML 块、数学公式与 Mermaid 代码块均原样保留。
- 只编辑、删除、插入、拖动或复制某个顶层块时，其余未触碰块保持原样；被移动的未编辑块沿用其原始文本，由块级 diff/相等判定短路避免无关更新触发重写。
- 被编辑的块会由序列化器重新生成，已知差异包括：表格会重新对齐列宽；引用式链接在编辑所在段落后会内联为行内链接并移除独立的链接定义；重复复制 setext 标题时副本会序列化为 ATX 标题（`#`）。顶层块内部的嵌套块（如列表项、引用内段落）随该顶层块整体重新序列化。
- 模式切换前的差异预览继续对原始 HTML、复杂/非法 Front Matter、公式、Mermaid 与脚注等高风险语法提示核对保留情况；列表符号非默认时仅作低风险提示（当前与编辑后都会保留原符号）。

## 隐私与本地数据

- 无账号、无遥测、无广告，默认离线可用；不内置自动更新检查，关于页的仓库/隐私/反馈/Releases 按钮仅在你点击时由系统浏览器打开。
- 当前联网场景仅限：用户点击外部链接；可视化/分栏预览加载文档中引用的远程图片（源码模式不加载）；可视化模式粘贴网页图片时由 Rust 下载公开 `http(s)` 图片到本地 `assets/`（拒绝本机/内网/私有地址，20 秒超时、最多 5 次重定向、单张 20 MB 上限）；完整清单与触发条件见 [PRIVACY.md](PRIVACY.md)。
- 本地数据位于 `%APPDATA%\com.markdownstudio.app\`（`settings.json`、`recovery/`、`history/`、`logs/`）及工作空间 `.markdown-studio-transactions/`；卸载不会删除你的 Markdown 文档、图片、工作区或上述配置目录，清理方式见隐私声明。
- 当前预览版未配置代码签名，也不内置自动更新；发布产物校验和生成/验证方法见 [发布检查清单](developer-docs/发布检查清单.md) 与 [下载与运行](https://xiaolongren1998.github.io/markdown-studio/download.html)。

## 文档

- [安装与使用指南](https://xiaolongren1998.github.io/markdown-studio/guide.html)：环境准备、日常操作与常见问题
- [功能展示](https://xiaolongren1998.github.io/markdown-studio/features.html)、[下载与运行](https://xiaolongren1998.github.io/markdown-studio/download.html)、[更新记录](https://xiaolongren1998.github.io/markdown-studio/changelog.html)、[隐私声明](https://xiaolongren1998.github.io/markdown-studio/privacy.html)
- [平台支持与平台抽象](developer-docs/平台支持与平台抽象.md)、[架构与模块地图](developer-docs/架构与模块地图.md)、[性能基准与回归](developer-docs/性能基准与回归.md)、[Windows 安装包构建](developer-docs/Windows安装包构建.md)、[发布检查清单](developer-docs/发布检查清单.md)
- [隐私声明](PRIVACY.md)、[贡献指南](CONTRIBUTING.md)、[安全政策](SECURITY.md)、[变更日志](CHANGELOG.md)

## 许可证

[Apache License 2.0](LICENSE)。
