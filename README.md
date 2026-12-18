# Markdown Studio

基于 Tauri 2 + React + TypeScript 的本地 Markdown 桌面编辑器，提供源码编辑、所见即所得编辑、工作区文件管理与大纲导航等能力。

## 开发状态

项目处于早期开发阶段，尚未发布稳定版本，功能与 API 仍在迭代。本仓库为公开源码快照，仅包含应用源码与必要的工程配置；正式 README 与使用文档将在后续阶段完善。

## 技术栈

Tauri 2 / Rust 桌面端，React 19 + TypeScript + Vite 前端，CodeMirror 6 与 Milkdown Crepe 编辑器，Vitest 测试，pnpm 管理依赖。

## 本地开发

```bash
pnpm install --frozen-lockfile
pnpm dev
pnpm build
pnpm test
cd src-tauri && cargo check
```

## 许可证

Apache License 2.0，详见 [LICENSE](LICENSE)。
