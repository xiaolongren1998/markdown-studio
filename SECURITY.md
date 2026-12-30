# 安全政策

## 支持的版本

| 版本 | 状态 |
|---|---|
| `0.1.2`（预览版，当前公开版本） | ✅ 接收安全问题报告 |
| `0.1.1` / `0.1.0`（预览版） | 建议升级至 0.1.2 |
| `0.1.x` 后续预览版 | 修复随下一次 Release 分发 |
| 稳定版 | 尚未发布 |

项目仍在早期开发阶段，安全修复会随代码更新进入 `main`，并随下一次 Release 分发。应用联网场景与本地数据说明见 [PRIVACY.md](PRIVACY.md)；发布产物校验和与签名状态见 [发布检查清单](developer-docs/发布检查清单.md)。

## 报告漏洞

仓库已开启 **Private vulnerability reporting（私有漏洞报告）**。请直接通过 [报告漏洞](https://github.com/xiaolongren1998/markdown-studio/security/advisories/new) 提交，报告仅对维护者可见；也可从仓库 **Security → Advisories → Report a vulnerability** 进入。若该入口暂不可用，可以先开一个 [Issue](https://github.com/xiaolongren1998/markdown-studio/issues) 仅说明存在安全问题并请求维护者提供私下渠道，不要在公开 Issue 中披露细节。

为了便于定位，报告中建议包含：

- 受影响的版本与操作系统；
- 复现步骤、影响范围，以及可能的修复建议；
- 必要的日志或最小复现样例。

**请勿在公开 Issue 中贴出完整的利用细节、个人文档内容、密钥或凭据。** 我们会在确认问题后评估影响、准备修复，并在修复发布后于 [CHANGELOG.md](CHANGELOG.md) 中记录。报告处理不设固定法律时限承诺：通常会在数个工作日内确认收到并给出初步判断，修复进展会尽量通过私密报告渠道同步。

## 范围与设计

Markdown Studio 是本地优先的桌面应用，不依赖云端账号或在线服务，文档、图片资源与设置都保存在本地磁盘。安全相关的主要实现包括：

- **写入安全**：Rust 后端先写同目录临时文件并 `sync_all`，再安全替换目标；保存时校验 `mtime` 防止覆盖外部改动，另有崩溃恢复快照与退出保护。
- **渲染链路**：Markdown 渲染包含 `rehype-raw` 与 `rehype-sanitize`，Mermaid 图表在独立预览弹窗中查看。
- **网络行为**：应用默认离线可用，不含遥测、账号、广告或自动更新检查。联网仅限以下场景（完整清单见 [PRIVACY.md](PRIVACY.md)）：用户点击外部链接时由系统浏览器打开；可视化/分栏预览中显示的文档远程图片由 WebView 加载；可视化模式粘贴网页图片时由 Rust 下载公开 `http(s)` 图片到本地（拒绝本机/内网/私有地址，20 秒超时、最多 5 次重定向、单张 20 MB 上限）；下载失败会保留原始链接并提示。
- **本地数据与卸载**：设置、恢复快照、本地历史与日志位于 `%APPDATA%\com.markdownstudio.app\`，工作空间事务材料位于 `.markdown-studio-transactions`；卸载不会删除用户文档、图片、工作区或上述配置目录（当前未启用清理用户数据的卸载钩子），清理方式见 [PRIVACY.md](PRIVACY.md)。
- **版本与校验和**：当前预览版未配置代码签名或 GPG 签名；新版本 Release 会附带 `SHA256SUMS.txt` 校验和文件（历史版本以对应 Release 页面为准），发布前检查与验证方法见 [发布检查清单](developer-docs/发布检查清单.md)。
- **依赖安全**：Tauri 2、Rust crates 与 npm 依赖的漏洞报告同样适用上述流程。

第三方依赖的许可证保持其原有条款，项目自身的 Apache-2.0 许可不覆盖它们。
