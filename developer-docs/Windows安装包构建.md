# Windows 安装包构建

## 1. 目标与范围

本文说明如何为 Markdown Studio 构建可重复的 Windows x64 安装包：

- NSIS：主要交付格式，生成 `.exe` 安装程序。
- MSI：可选交付格式，生成 `.msi` 安装程序。
- 构建目标固定为 `x86_64-pc-windows-msvc`，避免在非预期架构的 Windows 环境中生成不同产物。
- 当前不包含代码签名、自动发布、自动更新，也不修改应用运行时权限和文件访问策略。

## 2. 构建脚本

在根目录 `package.json` 提供三个脚本：

| 命令 | 作用 |
| --- | --- |
| `pnpm tauri:build:nsis` | 只构建 Windows x64 NSIS 安装包 |
| `pnpm tauri:build:msi` | 只构建 Windows x64 MSI 安装包 |
| `pnpm tauri:build:windows` | 同时构建 NSIS 与 MSI |

脚本使用 Tauri CLI 的 `--target` 和 `--bundles` 参数显式指定目标。`src-tauri/tauri.conf.json` 的 `bundle.targets` 保持不变，不依赖其 `all` 值决定实际交付格式。

## 3. Windows x64 构建环境

建议在 Windows 10/11 x64 主机上构建。准备以下环境：

1. Node.js 与 pnpm：版本应满足仓库依赖要求。
2. Rust stable 工具链，并安装 MSVC 目标：
   ```powershell
   rustup toolchain install stable
   rustup default stable
   rustup target add x86_64-pc-windows-msvc
   ```
3. Visual Studio 2022 Build Tools 或 Visual Studio，安装 **Desktop development with C++** 工作负载及 Windows SDK。
4. WebView2 Runtime：Windows 10/11 通常已具备；在干净测试机上仍需确认运行时存在。
5. NSIS：构建 NSIS 安装包前安装 NSIS，并确保其可执行文件目录已加入 PATH。
6. WiX Toolset：仅在构建 MSI 时需要。按 Tauri 2 当前构建工具要求安装 WiX，并确保工具可被构建进程发现。

构建前检查：

```powershell
node --version
pnpm --version
rustc -vV
rustup target list --installed
where.exe makensis
```

其中 `rustc -vV` 的 host 应为 `x86_64-pc-windows-msvc`。如果只构建 NSIS，可暂不安装 WiX。

## 4. 安装依赖与构建

在仓库根目录执行：

```powershell
pnpm install --frozen-lockfile
```

只构建 NSIS（推荐的首要验证路径）：

```powershell
pnpm tauri:build:nsis
```

只构建 MSI：

```powershell
pnpm tauri:build:msi
```

同时构建两种格式：

```powershell
pnpm tauri:build:windows
```

构建脚本会先执行 Tauri 配置中的 `beforeBuildCommand`（即 `pnpm build`），然后构建 Rust Release 程序并生成指定安装包。

## 5. 预期产物位置

Tauri 的默认 bundle 输出目录位于 `src-tauri/target/release/bundle`：

- NSIS：`src-tauri/target/release/bundle/nsis/*.exe`
- MSI：`src-tauri/target/release/bundle/msi/*.msi`

检查产物：

```powershell
Get-ChildItem .\src-tauri\target\release\bundle\nsis
Get-ChildItem .\src-tauri\target\release\bundle\msi
```

记录安装包 SHA-256：

```powershell
Get-ChildItem .\src-tauri\target\release\bundle\nsis\*.exe, .\src-tauri\target\release\bundle\msi\*.msi -ErrorAction SilentlyContinue |
  Get-FileHash -Algorithm SHA256
```

某种格式未构建时，对应目录不存在属于正常情况。

### 5.1 发布校验和文件

发布时把安装包与校验和文件一起上传到 GitHub Release。可在仓库根目录生成 `SHA256SUMS.txt`（每行格式 `<sha256>  <文件名>`，小写十六进制）：

```powershell
New-Item -ItemType Directory -Force -Path .\release | Out-Null
pnpm release:checksums --out .\release\SHA256SUMS.txt `
  .\src-tauri\target\release\bundle\nsis `
  .\src-tauri\target\release\bundle\msi
```

脚本位于 `scripts/release/generate-checksums.mjs`，也支持传入单个文件或 bundle 目录（目录只收集顶层的 `.exe` / `.msi`；某种格式未构建时请去掉对应目录参数）。用户下载后可用 PowerShell 校验：

```powershell
# 单个文件
Get-FileHash -Algorithm SHA256 .\Markdown.Studio_0.1.2_x64-setup.exe

# 批量核对（SHA256SUMS.txt 与安装包放在同一目录）
Get-Content .\SHA256SUMS.txt | ForEach-Object {
  $expected, $name = $_ -split '\s+', 2
  $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $name.Trim()).Hash.ToLowerInvariant()
  if ($actual -ne $expected.ToLowerInvariant()) { throw "校验失败：$name" }
  "OK  $name"
}
```

当前预览版未配置代码签名证书，也不提供 GPG 签名；Release Notes 与下载页需如实注明“未签名”，不要伪造签名文件。完整发布前检查见 [发布检查清单](发布检查清单.md)。

## 6. 安装包验收清单

首次构建成功不等于安装包验收完成。请在真实 Windows 环境按以下项目逐项验证：

### 6.1 安装与启动

- [ ] 安装程序文件名包含正确产品名与版本号（与 `package.json` 中的版本一致）。
- [ ] 安装器显示的应用名称、应用图标正确。
- [ ] 普通用户权限下按预期完成安装；如安装器要求管理员权限，记录其触发原因。
- [ ] 从开始菜单或桌面快捷方式启动成功。
- [ ] 未安装 Node.js、pnpm、Rust、Visual Studio 的干净环境仍可启动应用。
- [ ] 无控制台窗口意外弹出。

### 6.2 核心功能回归

- [ ] 新建、打开、编辑、保存 Markdown 文件。
- [ ] 打开包含相对路径图片的 Markdown，图片正常显示。
- [ ] 图片资源导入、重命名及引用更新流程正常。
- [ ] 工作空间文件树、全文搜索和文件监控正常。
- [ ] 关闭并重新启动应用，最近文件与标签会话恢复正常。

### 6.3 数据与升级安全

应用设置、恢复快照、日志使用 Tauri 应用配置目录；事务日志位于工作空间的 `.markdown-studio-transactions`。安装器不得将这些数据放在应用安装目录，也不得在升级或卸载时擅自清理这些数据。

- [ ] 安装后确认设置、恢复快照和日志位于用户应用数据目录。
- [ ] 覆盖安装同一版本或后续版本后，设置和会话数据仍存在。
- [ ] 有未恢复事务时，不因安装/升级而删除工作空间事务材料。
- [ ] 卸载后按明确的数据保留策略验证用户数据；在策略确定前，不启用清理用户数据的卸载钩子。
- [ ] 验证卸载不会删除用户的 Markdown 文档、图片或工作空间目录。

## 7. 当前未纳入的发布事项

以下事项不应通过猜测填入配置：

- 发布者/作者的正式名称。
- Copyright 文案、许可证标识与法律声明。
- 代码签名证书、时间戳服务及签名密钥。
- 自动更新端点、发布渠道与更新签名公钥。
- 卸载时是否提供“保留/删除用户数据”选项。

确认上述信息后，再单独实施发布元数据、签名和更新机制。

## 8. 验收边界

构建脚本只负责生成安装包，不代表安装、覆盖升级或卸载测试已通过。请在真实 Windows x64 环境按第 6 节逐项验证，并记录构建产物与 SHA-256。

建议先执行 NSIS 构建并核对完整输出与产物清单；确认 NSIS 通过后，再单独验证 MSI 和安装生命周期。
