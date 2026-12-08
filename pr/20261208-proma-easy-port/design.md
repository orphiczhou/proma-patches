# design.md — Proma-Easy 移植核验 + 白色实例（共用 pro profile）

## 背景

`D:/Proma-easy-pilot` 是 GitHub `orphiczhou/Proma-Easy`（基于 ErlichLiu/Proma 开源源码的增强分支，Bun monorepo，README 标 v0.16.44）的本地化部署产物，实测版本 **0.17.139**（Nov 7 构建）。需求：核验 Windows 移植完整性；新增桌面白色实例，profile 与 green pro 共用。

## 移植核验结论（源码级集成，非 sed 补丁）

| 检查项 | 结论 |
|---|---|
| tree MCP 工具 | 已内联进 main.cjs：`tree_init`×8、`mcp__tree`×42、`tree_audit_gate`×5、25+ 个 `tree_*` 工具名 |
| session / remote-session 工具 | 内联（`remote_send_message`×2 等），实测 11 / 13 个 |
| tree 引擎 | **内联打包**为 `require_tree_engine` commonJS 模块（源 `src/main/lib/tree-engine.cjs`），无需独立文件 |
| tree 引擎版本 | ⚠️ 0.17.139 时代（**无 `session_registry`**，即缺 tree-harness 后续加的 V10 会话真实性校验加固） |
| 树面板 UI | ✅ 已打包：「任务树」文案在 renderer bundle，preload 暴露 `proma:get-tree-states`，main 注册 `registerTreeViewIpc` |
| tree 数据路径 | 源码级 `findTreesDir(workspaceSlug)` → `getAgentWorkspacePath(slug)`，跟随 profile，**无硬编码 .proma**（比 sed 补丁干净） |
| Linux 遗留 | 无阻塞项（无 `/bin/sh`、`xdg-open`、`/tmp` 硬编码；`/usr/local/bin`1 次、`/proc`2 次属正常多平台分支） |
| profile 机制 | `getConfigDirName()`：`PROMA_INSTANCE` → `~/.proma-<inst>`（原生，零改动可用） |
| userData 隔离 | 打包版 `PROMA_INSTANCE` → `%APPDATA%\Proma-<inst>`，与 green pro 的 `@proma/electron-pro` 不同 → 可并存 |
| 会话数据兼容 | `agent-sessions.json` version=2 两侧一致，字段集兼容 |

## 共用 profile 的实现

用 **Windows 目录联接（junction）**，不改 asar、不改源码：

```
mklink /J  (等价) New-Item -ItemType Junction `
  C:\Users\sir_c\.proma-easy  ->  C:\Users\sir_c\.proma-pro
```

`start-easy.bat`：`PROMA_INSTANCE=easy` + `PROMA_INSTANCE_NAME=easy` + `PROMA_DEV=1`
→ profile `~/.proma-easy`（穿透到 `.proma-pro`）、userData `%APPDATA%\Proma-easy`、bridge 名 `easy`（不与 `pro` 重名）。

## 关键坑：safeStorage 跨 userData 无法解密（已解决）

现象：easy 首次启动后，共用 profile 的 `channels.json` 里 API Key 解密失败（"系统密钥环状态可能已变化"）。

根因：API Key = Chromium OSCrypt 密文；AES key 存在各 userData 的 `Local State` → `os_crypt.encrypted_key`（DPAPI 加密，绑定 Windows 用户）。userData 不同 → AES key 不同 → 无法解密。

解决：把 pro 的 `encrypted_key` 复制进 easy 的 `Local State`（同 Windows 用户 DPAPI 可解，DPAPI 段 `RFBBUEK` 前缀一致）。实测后 API Key 正常、双向读写兼容（easy 改 Key 用同一把 key 加密，pro 可解）。

固化：`D:/Proma-easy-pilot/sync-easy-keys.ps1`（ASCII，自动备份，检测实例是否运行，幂等）。

## 测试计划

1. 启动 easy → 进程存活、userData 落 `%APPDATA%\Proma-easy`、bridge 19878 报 `instance:easy`。
2. profile 穿透：`.proma-easy` 写入落到 `.proma-pro`；easy `list_sessions` 读到 pro 的会话总数。
3. API Key：key 同步后建会话发消息，模型正常回复。
4. 工具注入：会话内 tree/session/remote-session 数量 + `tree_help` 返回 ok。
5. 并存：green pro 与 easy 同时运行，两 bridge 身份不冲突。
