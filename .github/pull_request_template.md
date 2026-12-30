## 改动说明

<!-- 说明改动动机、实现方式与影响范围。 -->

## 平台与验证

- 验证平台（必填）：
  - [ ] Windows 10/11 x64（官方支持）
  - [ ] macOS（非官方，请注明版本与验证范围）
  - [ ] Linux（非官方，请注明发行版与验证范围）
  - [ ] 仅代码审查/未运行
- 操作系统与版本：
- Node.js / pnpm / Rust 版本（如适用）：

## 已运行的检查

- [ ] `pnpm build`
- [ ] `pnpm test`
- [ ] `cd src-tauri && cargo test --no-fail-fast`
- [ ] `cd src-tauri && cargo check`（非 Windows 贡献者请注明目标平台）
- [ ] 其他（请注明）：

## 平台相关改动检查（如涉及）

- [ ] 平台差异实现位于 `src-tauri/src/platform/`，业务模块未新增 `cfg(windows)` / Windows API 判断
- [ ] 已提供 Windows 实现，以及非 Windows 可编译实现或明确的 unsupported 错误
- [ ] Windows 现有测试与行为未回归
- [ ] 已更新 `docs/平台支持与平台抽象.md` 中的清单（如新增平台能力或依赖）
- [ ] 非 Windows 能力差异已在 PR 描述中说明

## 截图或补充说明（可选）
