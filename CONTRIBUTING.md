# 贡献指南

欢迎参与 Markdown Studio 的开发。项目处于早期阶段，Issue、文档改进、测试用例、Bug 修复和功能建议都很有价值。

## 开始之前

先阅读 [README](README.md)、[安装与使用指南](https://xiaolongren1998.github.io/markdown-studio/guide.html) 与 [架构与模块地图](developer-docs/架构与模块地图.md)，准备好 Node.js（建议 22 LTS 及以上）、pnpm（CI 使用 pnpm 12）、Rust 工具链，以及 Tauri 2 所需的系统依赖（Windows 上为 WebView2 与 MSVC 构建工具）。

```bash
git clone https://github.com/xiaolongren1998/markdown-studio.git
cd markdown-studio
pnpm install --frozen-lockfile
pnpm tauri dev
```

## 开发流程

1. 在 [Issues](https://github.com/xiaolongren1998/markdown-studio/issues) 中先确认问题或讨论方案，较大的改动建议先说明思路。
2. 从 `main` 创建自己的分支，保持改动聚焦，避免把无关重构混进同一个 PR。
3. 提交前本地跑通以下检查（与 `.github/workflows/ci.yml` 一致）：

   ```bash
   pnpm install --frozen-lockfile
   pnpm run verify        # typecheck + test + build（等价于依次运行下面三条）
   pnpm run typecheck     # tsc --noEmit
   pnpm test              # Vitest 单元测试与集成测试
   pnpm run build         # tsc && vite build
   cd src-tauri && cargo check --locked
   cd src-tauri && cargo test --locked --no-fail-fast
   cd src-tauri && cargo clippy --all-targets --locked   # 建议运行，见下方告警基线
   ```

   改动编辑器解析、Markdown 兼容性或写入路径时，请同步补充 `tests/fixtures/` 或相应的 Vitest / Rust 单元测试。CI 在 `pull_request`、`main` 分支 push 与手动触发时运行：前端 job 执行安装、类型检查、测试、构建并上传 `dist`，Rust job 在 Windows runner 下载 `dist` 后执行 `cargo check --locked`、`cargo test --locked --no-fail-fast`、`cargo clippy --all-targets --locked` 与（非阻塞的）`cargo fmt --check`；任一阻塞步骤失败时，在 Actions 日志中按步骤名即可定位。

   Rust 质量门禁基线（2026-12-30 本地测量）：`cargo clippy --all-targets -- -D warnings` 有 22 条既有 lint（多为可折叠 `if`、`sort_by_key` 等风格告警），目前 CI 以非阻塞方式运行 clippy（不传 `-D warnings`，只展示告警并拦截编译错误）；`cargo fmt --check` 既有格式差异已于 2026-12-30 通过一次独立 `cargo fmt` 清理（13 个文件，仅格式调整），当前无差异，提交前建议本地执行 `cargo fmt`，CI 步骤仍保持非阻塞提示。新增代码请尽量不要引入新的 clippy 告警，也不要顺手做无关的大范围格式化。
4. 提交信息沿用仓库现有的 Conventional Commits 风格，例如 `docs: ...`、`chore: ...`、`fix: ...`、`feat: ...`，一句话说明改了什么。
5. 发起 Pull Request，写清改动动机、验证方式与影响范围；涉及界面或功能变化时，附上可复现的步骤或必要的说明，并按模板勾选平台、已运行检查与提交前确认。

## 架构与模块划分

公开架构说明、Rust 命令清单、数据安全写路径与双模式数据流见 [架构与模块地图](developer-docs/架构与模块地图.md)；面向公开开发者的文档统一放在 `developer-docs/`，内部规划与设计资料不随仓库公开。日常改动可先按以下入口定位：

- 前端界面：`src/components/`（菜单栏、工具栏、对话框、侧栏、大纲、标签页、状态栏、查找栏、QuickPick 等通用组件）与 `src/features/`（编辑器、源码编辑器、健康检查、排版、历史、图片资源、搜索、主题等功能模块，以及 `src/App.tsx` 的流程编排）。
- 核心纯逻辑：`src/core/`（Markdown 解析/导出/大纲/查找/排版/扩展语法、命令注册表、文档类型），优先写成不依赖 DOM/Tauri 的纯函数并配 `tests/unit/` 单测。
- 服务与状态：`src/services/` 封装 Tauri `invoke` 与本地存储；`src/stores/` 使用 Zustand 管理设置与文档状态；`src/i18n/` 为文案资源层。
- Rust 后端：`src-tauri/src/` 中 `fs_commands.rs`、`image_commands.rs`、`document_history.rs`、`recovery_commands.rs`、`settings.rs`、`pandoc_export.rs`、`workspace_document_move.rs`、`workspace_image_assets.rs` 暴露命令，平台差异集中在 `platform/`。

## 测试编写规范

- 纯逻辑优先放 `tests/unit/*.test.ts`；涉及组件、焦点、键盘或跨模块流程放 `tests/integration/*.test.tsx`；需要 DOM 的文件在首行加 `// @vitest-environment jsdom`。
- 复用现有渲染辅助写法：`react-dom/client` 的 `createRoot` + `act`，测试结束卸载 root 并清理容器；异步流程可 `waitFor` 或等待微任务。
- 涉及 i18n 的断言使用默认 `zh-CN` 文案或资源 key，避免在测试里硬编码第二套翻译；`tests/unit/i18n.test.ts` 会校验中英文 key 完整性。
- 新增行为尽量同时覆盖“正常路径 + 边界/失败路径”；修复 bug 时先补一个能复现问题的测试。
- Rust 侧测试与模块源码同文件 `#[cfg(test)]`，涉及文件写入的测试使用独立临时目录，不依赖真实用户目录。
- 性能相关改动可运行 `pnpm benchmark:editor` / `pnpm benchmark:search` / `pnpm benchmark:features` 或 `pnpm run benchmark:report`（生成汇总并对照预算），并在 PR 中说明测量环境与结果；基准覆盖、预算规则与回归守护清单见 [性能基准与回归](developer-docs/性能基准与回归.md)。

## 新增功能的检查清单

- 新增 Markdown 语法：同时更新 `src/core/markdown/` 解析/导出/预览逻辑、双模式适配（源码高亮与 WYSIWYG 节点或降级策略）、健康检查/告警、模式切换差异预览、HTML/PDF 导出、设置开关（如默认关闭）与 fixtures/测试，并更新 README 已知限制。
- 新增命令或快捷键：在 `src/core/commands/commandRegistry.ts` 注册命令并配置默认快捷键，确保菜单栏/命令面板/右键菜单入口一致，处理输入法组合态与冲突提示，补充快捷键对话框与相关测试。
- 新增设置项：同步 `src/types/settings.ts`、`src-tauri/src/settings.rs` 默认值与前后端校验、`src/stores/settingsStore.ts` 持久化、设置中心界面文案 i18n key、导入导出校验与测试；必要时补充设置迁移说明。
- 新增界面/交互：使用 `src/i18n/locales/zh-CN.ts` 与 `en-US.ts` 的 key；图标按钮提供 `aria-label`/`title`，可交互列表与对话框考虑键盘可达、焦点可见与 `aria-*` 语义；样式优先复用 CSS tokens，不引入 UI 框架或 CDN 依赖。
- 新增平台能力：遵循下方“平台支持与提交要求”，并同步更新 `developer-docs/平台支持与平台抽象.md` 与 `developer-docs/架构与模块地图.md` 中的命令清单。

## AI 辅助代码说明

欢迎使用 AI 编程助手参与贡献，但提交者需要对最终改动负责：

- 请审阅并理解全部生成代码，确保与仓库现有架构、命名和样式约定一致，不引入未讨论的新依赖或无关重构。
- 按本指南实际运行验证命令，不要直接粘贴未经验证的 AI 生成结果或伪造测试结果。
- 在 PR 描述中如实说明验证方式；如改动涉及平台差异、数据写入安全或用户文档内容，请特别核对路径处理、错误处理与隐私内容，避免把个人文档、密钥或凭据带入仓库。

## 平台支持与提交要求

本项目采用 **Windows 优先 / 仅 Windows 官方支持**策略：Windows 10/11 x64（`x86_64-pc-windows-msvc`）是当前唯一官方支持与验证的平台，提供 NSIS/MSI 安装包；macOS/Linux 为**非官方支持，欢迎社区贡献**，未提供安装包、未做真机验证，Rust 侧已做平台隔离并保留可编译实现，Windows 专属能力返回明确不支持错误。完整平台矩阵、审计清单与构建前置条件见 [平台支持与平台抽象](developer-docs/平台支持与平台抽象.md)。

- 平台相关实现统一放在 `src-tauri/src/platform/`（原子替换、路径归一化、文件身份、回收站、PDF 导出、启动参数、后台进程等），业务模块不得新增 `cfg(windows)` / `cfg(unix)` 或直接调用 Windows API；仅测试代码可保留平台测试夹具的 `cfg`。
- 新增平台能力时，需同时提供 Windows 实现与非 Windows 可编译实现（或明确的 unsupported 错误），并补充 Rust 单元测试；Windows 现有构建、测试与安装包行为不得回归。
- Windows 专属依赖必须放在 `Cargo.toml` 的 `[target.'cfg(windows)'.dependencies]` 下；不新增依赖为默认原则，确需新增须先讨论并同步更新 `Cargo.lock`。
- 安装包脚本固定 `x86_64-pc-windows-msvc`；不要声称未验证平台已受支持，也不要在未完成 Windows 验证时修改发布脚本。
- 提交 Issue/PR 时请按仓库模板填写操作系统、版本、平台支持级别、验证方式与已运行的检查；平台相关改动需在 PR 中说明各平台行为差异。

## 代码约定

- 前端为 TypeScript + React，遵循仓库现有的模块划分：`src/core/` 放解析、导出、搜索等核心逻辑，`src/components/` 放界面，`src-tauri/src/` 放 Rust 侧文件与资源命令。
- 样式使用原生 CSS 变量（tokens），不引入新的 UI 框架或 CDN 依赖。
- 依赖变更需同时更新 `pnpm-lock.yaml` 或 `src-tauri/Cargo.lock`，保证 `pnpm install --frozen-lockfile` 与 `cargo check --locked` 可用。
- 新增或调整功能时，同步更新 [README](README.md)、`site/` 下相应页面与 [CHANGELOG.md](CHANGELOG.md)。

## 国际化（i18n）与文案规范

界面文案统一放在 `src/i18n/locales/`，默认语言为 `zh-CN`，已提供 `en-US` 英文语言包；组件通过 `useI18n()` 获取 `t(key, vars?, fallback?)`，纯逻辑模块使用 `getTranslator(language)` 或 `translate(language, key, ...)`。语言选择持久化在 `AppSettings.language`（`zh-CN` / `en-US`），切换后即时生效。

- key 命名：使用 `分类.子项` 点分结构，分类覆盖 `menu.*`、`toolbar.*`、`find.*`、`status.*`、`settings.*`、`crepe.*`、`command.*`、`commandCategory.*`、`commandPalette.*`、`contextMenu.*`、`tabs.*`、`quickOpen.*`、`errors.*`、`common.*` 等；同一分类内按界面区域与语义命名，避免复用过宽的 key。
- 插值：在文案中使用 `{name}` 占位，通过 `t(key, { name: value })` 传入；不要把动态文本拼进 key 或在组件里拼接中文句式。
- 唯一来源：`src/i18n/locales/zh-CN.ts` 是 key 的唯一来源，`TranslationKey` 由它推导；`en-US.ts` 使用 `Record<TranslationKey, string>` 约束，漏写或写错 key 会在类型检查阶段报错，`tests/unit/i18n.test.ts` 也会校验中英文 key 完整性且不允许空值。
- 回退策略：某语言缺少 key 时先回退到 `zh-CN`，再回退到调用方传入的 `fallback`，最后返回 key 本身，保证界面不会出现空白。
- 新增语言：在 `src/i18n/locales/` 新建 `<locale>.ts` 并以 `Record<TranslationKey, string>` 补齐全部 key；在 `src/i18n/index.ts` 的 `DICTIONARIES`、`src/types/settings.ts` 的 `Language` 与 `SUPPORTED_LANGUAGES`（以及 `normalizeLanguage`）中注册；按需在 `src-tauri/src/settings.rs` 更新语言默认值/校验；补充 `tests/unit/i18n.test.ts` 与语言切换测试。
- 新增界面时：直接使用资源 key，不再硬编码中文；Rust 侧面向用户的错误优先返回结构化信息或错误码，由前端映射文案（历史中文错误可逐步迁移）。

## 报告问题

提交 Issue 时建议包含：

- 平台支持级别与操作系统版本（Windows 10/11 x64 为官方支持；macOS/Linux 为非官方支持）、Node.js / pnpm / Rust 版本；
- 复现步骤、预期结果与实际结果；
- 相关的错误提示或日志（**不要粘贴个人文档内容、密钥或凭据**）；
- 如涉及特定 Markdown 文件，尽量提供可复现的最小样例。

## 许可证

本项目采用 [Apache License 2.0](LICENSE)。提交贡献即表示你同意按该许可证授权你的贡献内容。
