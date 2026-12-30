# 贡献指南

欢迎参与 Markdown Studio 的开发。项目处于早期阶段，Issue、文档改进、测试用例、Bug 修复和功能建议都很有价值。

## 开始之前

先阅读 [README](README.md) 与 [安装与使用指南](https://xiaolongren1998.github.io/markdown-studio/guide.html)，准备好 Node.js（建议 18+）、pnpm、Rust 工具链，以及 Tauri 2 所需的系统依赖（Windows 上为 WebView2 与 MSVC 构建工具）。

```bash
git clone https://github.com/xiaolongren1998/markdown-studio.git
cd markdown-studio
pnpm install --frozen-lockfile
pnpm tauri dev
```

## 开发流程

1. 在 [Issues](https://github.com/xiaolongren1998/markdown-studio/issues) 中先确认问题或讨论方案，较大的改动建议先说明思路。
2. 从 `main` 创建自己的分支，保持改动聚焦，避免把无关重构混进同一个 PR。
3. 提交前本地跑通以下检查：

   ```bash
   pnpm build          # tsc && vite build
   pnpm test           # Vitest 单元测试与集成测试
   cd src-tauri && cargo check
   ```

   改动编辑器解析、Markdown 兼容性或写入路径时，请同步补充 `tests/fixtures/` 或相应的 Vitest / Rust 单元测试。
4. 提交信息沿用仓库现有的 Conventional Commits 风格，例如 `docs: ...`、`chore: ...`、`fix: ...`、`feat: ...`，一句话说明改了什么。
5. 发起 Pull Request，写清改动动机、验证方式与影响范围；涉及界面或功能变化时，附上可复现的步骤或必要的说明。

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

- 操作系统与版本、Node.js / pnpm / Rust 版本；
- 复现步骤、预期结果与实际结果；
- 相关的错误提示或日志（**不要粘贴个人文档内容、密钥或凭据**）；
- 如涉及特定 Markdown 文件，尽量提供可复现的最小样例。

## 许可证

本项目采用 [Apache License 2.0](LICENSE)。提交贡献即表示你同意按该许可证授权你的贡献内容。
