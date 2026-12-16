# 设计 — 树形体系（tree harness）+ TAO watcher 彻底下线

> 日期：2026-12-16 上午 ｜ 用户原话（转述）：「TAO watcher 那个和相关的这个 tree，这几个都可以把它给去掉了，这个目前看没什么太大意义。把它从那个 PRO patch 里也把它这个终结掉了，就是这个里面的这个 tree，这个 tree harness 这块没有意义。」
> 前置：上午已先移除界面上的树形视图 UI（`pr/20261216-remove-tree-view-ui/`），当时保留底层。本轮把底层一并移除，不再保留为可恢复补丁。

## 0. 范围与「不影响其它补丁」说明

**移除（tree harness + TAO watcher 全链）**

| 层 | 内容 |
|---|---|
| 插件代码 `proma-dev-patches.cjs` | `buildTreeTable`（`mcp__tree__*` 30 工具）、`__proma_createTreeMcpServer__`、`treeEngine`/`callTreeState`/`findTreesDirForWorkspace`（含 `setSessionVerifier`）、`findCallerTreesForBypassGuard` + create_session 的 max_sessions 旁路预检/register-session、`__proma_getMcpServers__` 里的 treeServer、`__proma_getPiCustomTools__` 的 tree 渲染、`registerTreePanelIpc` IPC handlers（`proma:get-tree-states` / `tree-view-ready` / `dom-dump` / `navigate-to-session`）、整个 **TAO Watcher** 块（`TAOWatcherManager`、规则引擎、`proma:watcher-*` IPC、定时器） |
| 实例 dist | `dist/tree-engine.cjs` 删除；`dist/preload.cjs` 去掉追加的 `promaTreeIpc` 桥接；`dist/proma-dev-patches.cjs` 同步新版 |
| `apply-patches.sh` | 删 `cp "$SCRIPT_DIR/tree-engine.cjs"`；树面板部署两步（上一轮已删）；清理相关注释 |
| repo 源文件（git rm） | `tree-engine.cjs` + 12 个 `.bak-*`、`.tree-engine-secret`、`proma-tree-preload-snippet.js`、`release/tree-system-v0.2.1/`、`release/tree-system-v0.2.2/`（含 patch-l：树视图 js/css/引擎副本/tao 规则）、`tao-engine/`、`scripts/tree-analyze.cjs`、`skills/tree-{auditor,commander,iterative-development,worker}`、repo `.context/trees/`（135 个树数据，经 junction 连带） |
| 数据 / profile | 两 profile 的 `.context/trees`（~/.proma 15 处 + ~/.proma-pro 1 处，+ repo/.context/trees、legacy archive）→ 先备份 `D:/_proma-backup-20261216/` 再删；`~/.proma/.../tao-engine` dom-dump 删；`~/.proma-pro/default-skills/tree-*`（启动时会重新注入）+ 两 profile 工作区 `skills/tree-*` 顶层目录 → 备份后删 |

**不动 / 不影响**

- **补丁 B / P / Q / E / I / J / K / L / R / S / T / V / W（含 W2）**：`apply-patches.sh` 的锚点注入、渠道、Bot、实例隔离全不碰。`__proma_getPiCustomTools__` 仍由补丁 P 调用，只是返回的工具少 tree 组（session + remote-session 两组）。
- **session / remote-session MCP 工具**、HTTP bridge、ownership（R1–R7）、Bot 工具（W/W2）、`delegationDepth`/`parentSessionId` 等：保留（它们不是 tree 专属）。
- 主进程 `main.cjs` **零改动**（本轮没碰它，也没有为 tree 打的锚点）。
- `proma-mcp-server.cjs` 无 tree 引用、未动。
- 历史文档/档案（`ARCHITECTURE.md`、`pr/` 旧档案、`.context/` 其他文档）不改写；`proma-dev-wiki.md` 中历史描述保留。
- workspace「Tree测试工作区1/2」（`~/.proma` 里两个工作区）未删除（只是 workspace 名，不含功能依赖）。

## 1. 改动明细

### 1.1 `proma-dev-patches.cjs`（205,781B/3812 行 → 107,144B/1934 行，md5 `e42bb08c876addb1b199c64aba731977`）

按块切除（脚本断言唯一匹配 + 片段内容）：

| # | 切除块 | 说明 |
|---|---|---|
| R1 | `buildTreeTable(ctx)` + 上方注释 | 30 个 `mcp__tree__*` 工具表全部移除 |
| R2 | `findCallerTreesForBypassGuard`（+上方 Sprint5 注释） | 依赖 tree-engine 的 session→tree 反查 |
| R3 | create_session 的 max_sessions 旁路预检块（`_pendingBypassRegister` 等） | 依赖 tree-engine `session-count` |
| R4 | create_session 成功后 `register-session` 旁路登记块 | 依赖 tree-engine |
| R5 | 「Tree 体系 MCP Server」整段：`require("./tree-engine.cjs")`、`setSessionVerifier`、`findTreesDirForWorkspace`、`callTreeState`、`global.__proma_createTreeMcpServer__` 及 log | |
| R6 | `__proma_getMcpServers__` 里 treeServer 的创建/合并 | 改为 `return { session, "remote-session": remoteServer }` |
| R7/R8 | `__proma_getPiCustomTools__` 上方注释 + tree 渲染 try/catch + 日志措辞 | 两组工具（session/remote-session），日志从 `session/remote-session/tree` 改 `session/remote-session` |
| R9 | `(function registerTreePanelIpc(){...})();` 整块 | `proma:get-tree-states` / `proma:tree-view-ready` / `proma:dom-dump` / `proma:navigate-to-session` |
| R10 | 从「补丁 M (v0.18): TAO Watcher」到 EOF 全部 | `TAOWatcherManager`、规则函数（C02…R06/W01…）、`proma:watcher-*` IPC、`registerQuitHandler` 等 |

保留：`renderClaude`、`renderPi`、`buildSessionTable`、`buildRemoteSessionTable`、`createToolHandlers`、`createRemoteToolHandlers`、`createSessionMcpServer`/`createRemoteSessionMcpServer`、`createExternalHttpBridge`、Bot W/W2 全部、`__proma_getMcpServers__`（仅 session/remote-session）。

### 1.2 两个实例 dist

同一套（release：`D:/Proma-release/resources/app/dist`；pro：`D:/Proma-dev/resources/app/dist`，dev/白共用）：

- `proma-dev-patches.cjs` ← 仓库新版（md5 `e42bb08c876addb1b199c64aba731977`，两 dist 一致）
- `tree-engine.cjs` 删除
- `preload.cjs`：截掉末尾追加的「补丁 L (v0.17): 树形 UI 面板 IPC 桥接」snippet（`promaTreeIpc`），保留上游内容与 `exposeInMainWorld("electronAPI", ...)`；`node --check` 通过（md5 `875449c391f2a868ffa258ffbacaffbd` 两 dist 一致）
- （上午已做）`renderer/index.html` 无 proma-tree-view 引用、`renderer/assets/proma-tree-view.{js,css}` 已删 —— 保持

### 1.3 `apply-patches.sh`

- 删 `cp "$SCRIPT_DIR/tree-engine.cjs" "$PROMA_DEV/resources/app/dist/"`
- 上一轮的「树形视图已移除」注释块改写为「树形体系整体下线」说明
- 头部注释去 `mcp__tree__*` 残留；末尾 tree skill 手动部署注释段替换为下线说明
- `bash -n` 通过

### 1.4 repo 源文件

`git rm` 94 个文件：`tree-engine.cjs`、`proma-tree-preload-snippet.js`、`release/tree-system-v0.2.1/**`、`release/tree-system-v0.2.2/**`、`scripts/tree-analyze.cjs`、`skills/tree-*`（33+…）；`rm` 未跟踪：`tree-engine.cjs.bak-*`（12）、`.tree-engine-secret`、`tao-engine/`；另有 `.context/trees/**`（88 个跟踪文件，经 junction 连带删除，已备份）。

### 1.5 数据备份与删除

- 备份：`D:/_proma-backup-20261216/trees-and-tao/`（19 个 trees 目录 + 1 个 tao-engine 目录，manifest.json 记录 src/files/bytes；约 331MB）+ `workspace-tree-skills/`（14 + 6 个 tree-* skill 目录，2.2MB）。合计 `D:/_proma-backup-20261216` 334MB。
- 删除：见 §0 表。恢复：把备份目录拷回原位即可（不建议，除非要考古）。

## 2. 验证计划

1. `node --check` 插件 + 冒烟：`smoke-bot-session-tools`（57）、`smoke-bot-archive-ownership`（31）、`smoke-bot-channel-unlock`（38）。
2. 静态 grep：`proma-dev-patches.cjs` 无功能性 tree/watcher 引用；`apply-patches.sh` 无 tree 部署；两 dist md5 一致、`template-engine` 无、`preload` 无 `promaTreeIpc`。
3. 运行时：pro 带 `--remote-debugging-port=9334` 启动 + stdout 重定向：日志无 tree/watcher 行、无 `ERROR`；bridge `/list_channels` `/list_sessions` 正常；主窗口加载正常；查完关闭 pro。
4. 数据：备份前后文件数/字节校验通过；原地无残留 trees/tao。
