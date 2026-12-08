# design.md — 0.23.62 环境修复：zod 缺失 + profile 路径规则统一

## 背景

副本重建到 0.23.62 后，在 release 实例（Proma-blue，bridge 19877）实测环境时发现两个静默缺陷。

## 缺陷 A：zod 依赖缺失 → pi 会话三组工具全部消失（P0）

现象：release/pro 会话工具列表无 `mcp__tree__*` / `mcp__session__*` / `mcp__remote-session__*`；bridge 正常（说明补丁 B/patches.cjs 已加载）。

根因链：
1. 0.23.62 上游**移除 zod 依赖**（app/node_modules 无 zod、asar 内无 zod、package.json 无 zod），改用自带 `@earendil-works/pi-schema`（v1.8.0，API 为 `obj/str/bool`，非 zod 兼容层）。
2. `proma-dev-patches.cjs` 的 `__proma_getPiCustomTools__` 与 `__proma_getMcpServers__` 首行 `require("zod")`，失败即 `return []` / undefined（静默）。
3. 从 `app/dist` 上下文实测 `require('zod')` → MODULE_NOT_FOUND。
4. 0.15.7 官方包含 zod 4.4.3（旧 release app/node_modules 可验证），补丁正是在该版本上验证的。

修复：
- 将 zod 4.4.3（取自 0.15.7 官方包）复制进 `D:/Proma-dev/resources/app/node_modules/zod` 与 `D:/Proma-release/resources/app/node_modules/zod`；dist 上下文 require 验证 OK（z.object/toJSONSchema 均为 function）。
- 固化：`assets/vendor/zod`（5.3MB，入 git）+ `apply-patches.sh` v0.19 在解包/合并原生模块后自动补入（缺源时显式告警）。

## 缺陷 B：profile 根路径 release 特例只修了 1/4（P1）

现象：tree 面板 workspace 发现、create_session 旁路守卫在 release 下错查 `~/.proma-release/agent-workspaces`（该目录是历史绕过遗留，含一个空的 `.context/trees`），真实数据在 `~/.proma/agent-workspaces`。

根因：`proma-dev-patches.cjs` 有 4 处 profile 根计算，仅 `findTreesDirForWorkspace`（macp4 修复）特判 `_treeInst !== 'release'`；其余 3 处（findCallerTreesForBypassGuard / discoverAllWorkspacesWithTrees / discoverWorkspaces）仍按 `_treeInst ? .proma-<inst>`。

修复（统一规则，4 处对齐）：
- `isIsolated` 定义追加 `PROMA_INDEPENDENT_PROFILE === "1"`（与补丁 L 的 profile 规则一致）。
- base 统一为：`(isIsolated && _treeInst) ? ~/.proma-<INSTANCE>/agent-workspaces : ~/.proma/agent-workspaces`。
- 移除 release 字符串特判（泛化：非隔离实例一律回退 ~/.proma）。

验证（模拟 4 种环境）：
| env | 解析结果 |
|---|---|
| PROMA_INSTANCE_NAME=release | ~/.proma/agent-workspaces ✓ |
| pro + ISOLATED=1 + INDEPENDENT_PROFILE=1 | ~/.proma-pro/agent-workspaces ✓ |
| dev + ISOLATED=1 + INDEPENDENT_PROFILE=1 | ~/.proma-dev/agent-workspaces ✓ |
| 无实例变量（正式版） | ~/.proma/agent-workspaces ✓ |

## 环境事实核验（release 实例）

- 运行进程：Proma-blue.exe ×8 @ D:\Proma-release；Proma-green.exe ×8 @ D:\Proma-dev；原版 Proma.exe 未运行。
- bridge：19876=pro、19877=release（两实例并存）；release 的 list_channels/list_workspaces 正常（共享 ~/.proma 数据）。
- userData：release 沿用 `@proma/electron`（17:10 有写入）→ 与原版同 userData 同锁，**不可同时运行**；pro 用 `@proma/electron-pro`（独立锁，可与 release 并存）。
- 部署产物：dev/release main.cjs md5 一致 `12e152…`；patches.cjs 修复后 md5 一致 `5c4ef2…`；版本 0.23.62；tree 面板 UI（proma-tree-view.js/css）+ index.html 注入 + preload promaTreeIpc 均在。

## 生效条件

patches.cjs 修改需**重启进程**才生效：release（关原版后重开 blue）与 pro（重开 green）各重启一次；重启后新会话应出现 mcp__tree__*/mcp__session__*/mcp__remote-session__*。
