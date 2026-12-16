# 结果 — 树形体系（tree harness）+ TAO watcher 彻底下线

> 2026-12-16 上午 ｜ 用户原话（转述）：「TAO watcher 那个和相关的这个 tree，这几个都可以把它给去掉了… 从那个 PRO patch 里也把它终结掉了，tree harness 这块没有意义。」
> 设计：`design.md` ｜ 前置：`pr/20261216-remove-tree-view-ui/`（上午已移 UI）

## 一句话

tree harness + TAO watcher 全部从 proma-patches 下线：插件代码从 3812 行删到 1934 行（`mcp__tree__*` 30 工具 / tree-engine / 旁路守卫 / Tree 面板 IPC / TAO watcher / preload 桥接 全部删除），两实例 dist 删 `tree-engine.cjs`、清 preload `promaTreeIpc`，`apply-patches.sh` 不再部署任何 tree 组件，repo 源文件（tree-engine / tree-system / tao-engine / tree skills 等）删除。session / remote-session / Bot W、W2 / 渠道 / 隔离补丁全部不受影响（冒烟 57+31+38 全过，pro 启动日志零 tree/watcher 行、零 ERROR）。

## 两个实例各改了什么（release & pro 相同）

| 文件（`dist/` 下） | 改动 |
|---|---|
| `proma-dev-patches.cjs` | 替换为新版：md5 `e42bb08c876addb1b199c64aba731977`（从 205,781B/3812 行 → 107,144B/1934 行）。删除 buildTreeTable/mcp__tree__*、treeEngine/callTreeState、create_session 旁路守卫、__proma_createTreeMcpServer__、__proma_getMcpServers__ 的 treeServer、__proma_getPiCustomTools__ 的 tree 渲染、registerTreePanelIpc、整个 TAO watcher |
| `tree-engine.cjs` | **删除** |
| `preload.cjs` | 删掉末尾追加的「补丁 L 树形 UI 面板 IPC 桥接」snippet（`promaTreeIpc`，约 1.7KB）→ md5 `875449c391f2a868ffa258ffbacaffbd`（两 dist 一致）；`node --check` OK |
| `renderer/index.html` + `renderer/assets/proma-tree-view.*` | 上午已改/删；本轮确认保持（无 tree-view 引用、文件不存在） |

- 路径：release `D:/Proma-release/resources/app/dist`；pro `D:/Proma-dev/resources/app/dist`（dev/白 共用）。两处改后 md5 完全一致。
- `main.cjs` **没动**（无 tree 锚点；补丁 P 的钩子仍调用 `__proma_getPiCustomTools__`，只是返回工具少 tree 组，变成 session+remote-session 两组）。
- `proma-mcp-server.cjs` 未动。

## 仓库改了什么（commit 见下）

| 文件 | 改动 |
|---|---|
| `proma-dev-patches.cjs` | −1890 行左右（按 R1–R10 切：buildTreeTable、findCallerTreesForBypassGuard、旁路预检/登记、tree MCP server 段、getMcpServers treeServer、getPiCustomTools tree 渲染、registerTreePanelIpc、TAO watcher 到 EOF） |
| `apply-patches.sh` | 删 `cp tree-engine.cjs`、树面板部署步骤（上轮）、树相关注释（含末尾 tree skill 段）；`bash -n` 通过 |
| 删除 94 个跟踪文件（`git rm`） | `tree-engine.cjs`、`release/tree-system-v0.2.1/**`、`release/tree-system-v0.2.2/**`、`proma-tree-preload-snippet.js`、`scripts/tree-analyze.cjs`、`skills/tree-{auditor,commander,iterative-development,worker}/**` + 删未跟踪的 `tree-engine.cjs.bak-*`×12、`.tree-engine-secret`、`tao-engine/` + `.context/trees/**`（88 个，经 junction 连带，已备份） |
| `CHANGELOG.md` / `PATCHES.md` | 新增「[移除树形体系 + TAO watcher]」条目；总览注更新为整体下线；补丁 P 说明改两组工具 |
| `pr/20261216-remove-tree-harness/` | `design.md` + 本文件 |

## 数据 / 残留处理

- 备份：`D:/_proma-backup-20261216/`（334MB）= `trees-and-tao/`（19 个 trees 目录 + manifest，含 ~/.proma 15 处、~/.proma-pro 1 处、repo .context、legacy archive；约 331MB）+ `workspace-tree-skills/`（两 profile 工作区级 tree-* skill 与 ~/.proma-pro/default-skills/tree-*）。
- 删除：两 profile 的 `.context/trees`、`~/.proma/agent-workspaces/proma/workspace-files/tao-engine/` 的 dom-dump、两 profile 工作区级 `skills/tree-*`（14 个）、`~/.proma-pro/default-skills/tree-*`（4 个——启动时会重新注入工作区的源头）。
- 注意：`~/.proma/agent-workspaces/proma/workspace-files/proma-patches` junction 指向仓库 → 清树数据时连带删了 repo `.context/trees`（Git 跟踪的 88 个文件，已备份并在 commit 中删除）。属预期内的树数据清理。

## 验证

| 项 | 结果 |
|---|---|
| `node --check proma-dev-patches.cjs` / `preload.cjs` / `bash -n apply-patches.sh` | 全过 |
| 冒烟 `smoke-bot-session-tools.cjs` | **57/57**（含 main.cjs 落点） |
| 冒烟 `smoke-bot-archive-ownership.cjs` | **31/31** |
| 冒烟 `smoke-bot-channel-unlock.cjs` | **38/38** |
| grep `proma-dev-patches.cjs` | `treeEngine/buildTreeTable/callTreeState/findTreesDirForWorkspace/__proma_createTreeMcpServer__/TAOWatcherManager/registerTreePanelIpc/proma:watcher-*/proma:get-tree-states` 均 0 处命中；残余仅注释文字 20 处 |
| 两 dist md5 | 插件 `e42bb08c…`、preload `875449c3…`、index.html `161994c1…` 均 release=pro |
| dist 残留 | `tree-engine.cjs` 不存在；`preload.cjs` 无 `promaTreeIpc`；renderer 无 proma-tree-view |
| 运行时（pro，`--remote-debugging-port=9334` + stdout 重定向） | 第 1 次：插件起 bridge、无 ERROR，但日志出现「已注入新默认 Skill: default/tree-*」→ 发现 `~/.proma-pro/default-skills/tree-*` 会重新注入 → 清除后再启动：**stdout tree/watcher 命中 0、无 ERROR**；`[proma-dev-patches] Agent session management MCP tools loaded (12 tools…)`、`External MCP HTTP bridge: http://127.0.0.1:19877 (instance: pro)`；CDP 主窗口正常（「能动么」）；bridge POST `/list_channels` 返回渠道、`/list_sessions` 返回 5 个会话（count=2 条 limit=2）→ 关闭 pro（0 进程） |
| 删除后核对 | 两 profile 无 trees 目录、无 tao-engine；`~/.proma-pro/default-skills`、工作区 `skills/` 无 tree-*；备份 manifest 校验文件数/字节一致 |

## 是否需重启

- **release**：仍在运行（本会话宿主，本轮未重启）→ **重启后生效**（加载新版插件/preload；index.html 上午的改动也在重启后生效）。当前 release 进程里旧的 tree 代码还在（未重启前「不生效」）。
- **pro**：本轮两次启动验证都是新代码，验证后已关闭 → 下次启动即新状态。

## 遗留

- **release 未重启**：需要用户重启 release 才能看到 tree/TAO 彻底消失（重启会重开会话窗口，聊天记录不丢）。
- **历史文件未动**：`.context/` 里大量 tree 文档、`pr/` 旧档案、repo `.context` 其它文档、`proma-dev-wiki.md`、`~/.proma/.../_archive/legacy-workspace-20260708/tree-engine.cjs` 等存档副本仍在（只读历史；不影响功能）。
- **profile 会话历史**：各会话 `.context`、`agent-sessions/*.jsonl` 里的 tree 提及是历史记录，未清。
- **`__proma_getMcpServers__`（claude 时代钩子，0.25.6 无调用方）保留了 session/remote-session 版本**；`createSessionMcpServer`/`renderClaude` 等死代码路径未清（与 tree 无关，不动降低风险）。
- **备份 334MB** 留在 `D:/_proma-backup-20261216/`，确认不需要可删。
- 用户 profile 里 `workspace`「Tree测试工作区1/2」（~/.proma）只是名字，未删；若想清可另说。
- `tests/` 里以 tree-engine 为目标的测试脚本（`tests/verify-instance.cjs` 等）留在仓库（历史测试，不可运行因为引擎已删），未清理。
