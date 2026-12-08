# results.md — Proma-Easy 移植核验 + 白色实例实施结果（2026-12-08 17:20-17:40）

## 一、移植核验结论：**基本完好，可用**

Proma-Easy 走的是**源码级集成**（不是 sed 补丁），移植质量优于 tree-harness 方案：

| 能力 | 状态 | 证据 |
|---|---|---|
| tree MCP 工具 | ✅ 可用 | 实测 31 个；`tree_help(how_to_init)` 返回 `ok:true` |
| session 工具 | ✅ 可用 | 实测 11 个 |
| remote-session 工具 | ✅ 可用 | 实测 13 个 |
| tree 引擎 | ✅ 内联打包 | `require_tree_engine` commonJS 模块在 main.cjs 内，非独立文件 |
| 树面板 UI | ✅ 已打包 | renderer 有「任务树」文案，preload 有 `proma:get-tree-states`，main 有 `registerTreeViewIpc` |
| tree 数据路径 | ✅ 干净 | `findTreesDir` → `getAgentWorkspacePath`，跟随 profile，无硬编码 |
| Linux 遗留 | ✅ 无阻塞 | 无 `/bin/sh`、`xdg-open`、`/tmp` 硬编码 |
| 会话数据兼容 | ✅ | `agent-sessions.json` version=2 一致 |

**唯一差距**：easy 的 tree 引擎是 0.17.139 时代版本，**无 `session_registry`**，即缺少 tree-harness 后来加的 V10 会话真实性校验（`assertMcpEntrySessionId` / 借身份防护）。功能可用，但审计链路的防伪能力弱于 dev/release 的 tree-engine.cjs。

## 二、白色实例（共用 pro profile）实施

### 架构

```
D:\Proma-easy-pilot\start-easy.bat
  PROMA_INSTANCE=easy      -> profile  ~/.proma-easy   (Junction -> ~/.proma-pro)
  PROMA_INSTANCE_NAME=easy -> bridge   instance "easy" (port 19878)
  PROMA_DEV=1              -> 关闭自动更新
  userData                 = %APPDATA%\Proma-easy      (独立单实例锁)
```

零代码改动，靠 Windows 目录联接实现 profile 共用。

### 关键坑与解决：safeStorage 跨 userData 解密失败

- 现象：首次启动后建会话报「渠道『DeepSeek官方』解密 API Key 失败（系统密钥环状态可能已变化）」。
- 根因：API Key 是 Chromium OSCrypt 密文，AES key 在各 userData 的 `Local State` → `os_crypt.encrypted_key`（DPAPI 加密）。userData 不同 → key 不同。
- 解决：复制 pro 的 `encrypted_key` 到 easy 的 `Local State`（同 Windows 用户 DPAPI 可解）。实测后 API Key 正常、会话可回复。
- 固化：`D:\Proma-easy-pilot\sync-easy-keys.ps1`（ASCII、自动备份、拒跑于运行中、幂等）。重跑场景：pro 重置/重装、easy 报解密失败、userData 重建。

### 验证结果

| 项 | 结果 |
|---|---|
| 进程 | Proma-white ×7-8 存活 |
| userData | `%APPDATA%\Proma-easy` 已创建 |
| bridge | 19878 `{"instance":"easy","proma_dev":true}` |
| profile 穿透 | `.proma-easy` 写入落到 `.proma-pro`（junction 实测 PASS） |
| 会话共用 | easy `list_sessions` 读到 pro 的会话（total 5，含 pro 侧新建的） |
| API Key | key 同步后模型正常回复（DeepSeek官方渠道） |
| 工具注入 | tree 31 / session 11 / remote-session 13，`tree_help ok:true` |
| 工作目录 | `~/.proma-easy/agent-workspaces/default/workspace-files`（穿透 pro） |
| **并存** | blue(release) ×8 + green(pro) ×8 + white(easy) ×7 三实例同时运行，bridge 19877/19876/19878 身份互不冲突 |

### 桌面快捷方式（最终 4 个）

| 快捷方式 | 目标 | 图标 |
|---|---|---|
| Proma.lnk | D:\Proma\Proma.exe（原版 0.23.62） | 原版 |
| Proma-Release.lnk | D:\Proma-release\start-release.bat | 蓝 Proma-blue.exe |
| Proma-Pro.lnk | D:\Proma-dev\start-pro.bat | 绿 Proma-green.exe |
| **Proma-Easy.lnk** | D:\Proma-easy-pilot\start-easy.bat | **白 Proma-white.exe** |

## 三、共用 profile 的注意事项（必须知晓）

1. **并发写风险**：easy 与 green pro 同时运行时，两者都写 `~/.proma-pro/agent-sessions.json`（全量 JSON 覆写）。同时改动会话/工作区可能互相覆盖。建议：同一时刻只在一个实例里做结构性改动（新建/删除会话、改工作区）。
2. **key 同步是单向手动的**：若在 green pro 里重置/重装了 Key，需重跑 `sync-easy-keys.ps1`。
3. **tree 引擎版本差**：easy 的 tree 工具是 0.17.139 引擎（无 session_registry 加固）。同一 workspace 的 trees 数据若被两个引擎交替写，字段兼容但审计校验宽松度不同。
4. **版本落后**：easy 0.17.139 vs 原版/dev/release 0.23.62。长期建议跟随 Proma-Easy 上游更新（源码仓 `orphiczhou/Proma-Easy`，需 bun 重建）。
