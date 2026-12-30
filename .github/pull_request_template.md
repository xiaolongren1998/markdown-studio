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

- [ ] `pnpm install --frozen-lockfile`
- [ ] `pnpm run typecheck`
- [ ] `pnpm test`
- [ ] `pnpm run build`
- [ ] `cd src-tauri && cargo check --locked`
- [ ] `cd src-tauri && cargo test --locked --no-fail-fast`
- [ ] `cd src-tauri && cargo clippy --all-targets --locked`（现有告警基线见 CONTRIBUTING，非强制清零）
- [ ] 其他（请注明）：

## 平台相关改动检查（如涉及）

- [ ] 平台差异实现位于 `src-tauri/src/platform/`，业务模块未新增 `cfg(windows)` / Windows API 判断
- [ ] 已提供 Windows 实现，以及非 Windows 可编译实现或明确的 unsupported 错误
- [ ] Windows 现有测试与行为未回归
- [ ] 已更新 `developer-docs/平台支持与平台抽象.md` 中的清单（如新增平台能力或依赖）
- [ ] 非 Windows 能力差异已在 PR 描述中说明

## 截图或补充说明（可选）

<!-- 界面变更请附截图或录屏；并说明已验证的鼠标交互与键盘可达性（如适用）。 -->

## 提交前确认

- [ ] 我已阅读 `CONTRIBUTING.md`，改动聚焦且未混入无关重构
- [ ] 涉及界面文案时已使用 `src/i18n/locales/` 的 key，未硬编码中文
- [ ] 涉及新增文件或日志内容已移除个人文档、密钥与凭据
