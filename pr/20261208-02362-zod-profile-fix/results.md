# results.md — 0.23.62 环境修复实施与验证（2026-12-08 17:10-17:35）

## 实施

1. **zod 补入**：zod 4.4.3 从 0.15.7 官方包复制到 `D:/Proma-dev/resources/app/node_modules/zod` 与 `D:/Proma-release/resources/app/node_modules/zod`；`assets/vendor/zod` 入仓；`apply-patches.sh` 升至 v0.19（解包后自动补 zod，缺源告警）。
2. **profile 路径统一**：`proma-dev-patches.cjs` 4 处 base 计算统一为 `(isIsolated && _treeInst) ? ~/.proma-<INSTANCE>/… : ~/.proma/…`；`isIsolated` 追加 `PROMA_INDEPENDENT_PROFILE === "1"`；移除 release 字符串特判。源文件与两处部署（dev/release dist）md5 一致 `5c4ef24251cbcdf952e5d727368a1184`。

## 验证

| 项 | 结果 |
|---|---|
| dist 上下文 `require('zod')`（dev/release） | PASS（v4.4.3，z.object/toJSONSchema 均为 function） |
| patches.cjs `node --check`（源 + 两处部署） | PASS |
| 4 种实例 base 解析（release/pro/dev/无变量） | 全部命中预期目录（见 design 表格） |
| `bash -n apply-patches.sh` | PASS |
| release bridge 19877 `list_channels` / `list_workspaces` | 正常（共享 ~/.proma 数据链完整） |
| tree 面板 UI 资产（proma-tree-view.js/css + index.html 注入 + preload promaTreeIpc×2） | 均在 |

## 生效状态与边界

- 修复已在**磁盘**生效；运行中的 release（started 17:08:44）与 pro（started 16:0x）内存里仍是旧 patches.cjs，**需重启**才加载新逻辑：release 关原版后重开蓝色；pro 重开绿色。
- 重启后验证点：新会话工具列表应出现 `mcp__tree__*` / `mcp__session__*` / `mcp__remote-session__*`；tree 面板 workspace 列表应显示 ~/.proma 下的真实工作区（修复前 release 会显示 ~/.proma-release 的空壳 default）。
- `~/.proma-release/` 历史遗留目录未删除（含空 .context/trees），修复后不再被读取，可由用户择机清理。

## 环境核验备忘（release 实例）

- 进程：Proma-blue ×8（D:\Proma-release）、Proma-green ×8（D:\Proma-dev）；原版未运行。
- bridge：19876=pro / 19877=release。
- userData：release 与正式版共用 `@proma/electron`（同锁，不可同时开）；pro 用 `@proma/electron-pro`（可与 release 并存）。
- 本会话：channel 56ecefd2…（deepseek-flash）、sdkSessionId 01a2549f…、数据在 ~/.proma。
