# design.md — 副本同步重建至 0.23.62（apply-patches.sh v0.18）

## 根因

D:/Proma-dev 与 D:/Proma-release 停在 0.15.7（2026-11-07 重建），原版 D:/Proma 已升至 0.23.62（2026-12-04 更新）。跨 8 个 minor 版本，需 --rebuild 全量重建并重新适配补丁锚点。

期间 dev 目录被改为 asar-only 形态（resources/app.asar，无解包 app/），与 AGENTS.md 标准形态（app/dist 部署）偏离，本次重建一并纠正。

## 0.23.62 架构变化（锚点核验结论）

| 项 | 结论 |
|---|---|
| claude 运行时 | **上游已移除**（claude-agent-sdk 痕迹 0、claude.exe 不存在、CLAUDE_CODE_EXECPATH 无引用），纯 pi 架构 |
| 补丁 A（claude MCP 钩子） | 锚点 `const dynamicCtx = buildDynamicContext({` 仍在（212162）但落入 pi IIFE，作用域无 sdk 变量 → 注入会 ReferenceError，且与补丁 P 重复 → **退役** |
| 补丁 P（pi customTools） | 锚点变为 `piBuiltinTools = builtinMcpResult.tools;`（212153，**10 空格**缩进，旧版 12）；piSdk 在锚点前 2 行（212105 `const piSdk = await import("@earendil-works/pi-coding-agent")`）；agentRuntime 变量已不存在 → 注入 ctx 改 `agentRuntime: void 0`（简写属性引用未定义标识符会 ReferenceError） |
| 补丁 Q | 锚点在（210359），上游加了 `!!ctx.workspaceId &&` 前缀，sed 追加 delegationDepth 检查语义兼容 |
| 补丁 B | 锚点 `^init_index();$` 顶格在（323939）；导出的 12 个 API 全部仍为顶层 function 声明 |
| 补丁 E/I/J/K/L/3 | 锚点全部在（isPackaged×3 / initAutoUpdater 232328 / requestSingleInstanceLock / "@proma/electron-dev" / getConfigDirName 8951 / iconTemplate.png） |
| renderer 补丁 E | hydration 守卫 `if(qe.has(e))return qe;` 在 0.23.62 renderer 无匹配 → 自动跳过（脚本已有容错） |
| 上游新增 | pi customTools 组装含原生 `extensions.piCustomTools ?? []` 扩展点（212351），本补丁走 push 形态不冲突 |

## 改动点

1. `apply-patches.sh` v0.17 → v0.18：补丁 A 退役；补丁 P 锚点/缩进/agentRuntime 适配；头尾注释更新。
2. `restart-pro.ps1` / `restart-dev.ps1`：删除失效的 `CLAUDE_CONFIG_DIR` / `CLAUDE_CODE_EXECPATH` env（0.23.62 无 claude.exe，路径不存在）。
3. 备份保护：`D:/Proma-dev/backup-0.15.7.0-*` 移出为 `D:/Proma-dev-backup-0157-20261208`；旧 release 目录改名 `D:/Proma-release-old-0157-20261208`（未删除，验证通过后由用户决定去留）。
4. 执行 `apply-patches-multi.sh --target=dev --rebuild` + `--target=release --rebuild`（两目录当时均无进程，当前会话宿主是原版 D:/Proma，kill-by-path 安全）。

## 测试计划

1. 静态：8 补丁标记 grep + node --check（main/preload/patches/mcp-server/tree-engine）+ dev/release main.cjs md5 一致 + 版本号 0.23.62。
2. 运行时（pro 实测）：restart-pro.ps1 启动 Proma-green → 进程存活 + bridge 19876 监听（=插件加载成功）→ GET /get_instance_info 返回 instance:pro → POST /list_channels 返回渠道（API 桥接 + profile 数据正常）。
3. tree-engine：node require 模块加载 OK（bridge 起即证明 patches→tree-engine require 链活）。
4. release：不启动实测（与原版共用 ~/.proma，原版正在运行会撞单实例锁），静态验证通过后由用户手动启动。
5. tree 工具注入（补丁 P）在 pi 会话内的实际出现：留待 pro 下次真实会话验证（锚点上下文变量已逐一核验存在）。
