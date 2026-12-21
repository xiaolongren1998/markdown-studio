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

## 报告问题

提交 Issue 时建议包含：

- 操作系统与版本、Node.js / pnpm / Rust 版本；
- 复现步骤、预期结果与实际结果；
- 相关的错误提示或日志（**不要粘贴个人文档内容、密钥或凭据**）；
- 如涉及特定 Markdown 文件，尽量提供可复现的最小样例。

## 许可证

本项目采用 [Apache License 2.0](LICENSE)。提交贡献即表示你同意按该许可证授权你的贡献内容。
