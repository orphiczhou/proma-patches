# results.md — 副本同步重建至 0.23.62 实施 + 验证结果

## 实施（2026-12-08 15:47-16:20）

- apply-patches.sh v0.18（补丁 A 退役 + 补丁 P 锚点适配）+ restart-{pro,dev}.ps1 清理失效 claude.exe 引用。
- 0.15.7 备份保护：`D:/Proma-dev-backup-0157-20261208`（原 dev backup）、`D:/Proma-release-old-0157-20261208`（原 release 整目录，未删除）。
- `apply-patches-multi.sh --target=dev --rebuild`：一次重建成功；补丁 P 首轮未命中（0.23.62 缩进 10 空格，误按旧版 12 空格），修正脚本后对部署版增量 sed 补刀，脚本同步修正（未来 rebuild 一次命中）。
- `apply-patches-multi.sh --target=release --rebuild`：修正后脚本一次重建成功，8 补丁全命中。
- exe 三色染色（rcedit，pro.ico/release.ico 沿用 assets/ico 已生成文件）、start-{dev,pro,release}.bat 重建、tree-view UI + preload 桥接 + index.html 注入完成。

## 验证结果

| 项 | 结果 |
|---|---|
| 8 补丁标记（B/E/I/J/K/3/L/P/Q）grep | dev PASS / release PASS（A 退役为预期 0 命中） |
| node --check（main.cjs / preload.cjs / patches / mcp-server / tree-engine） | 全 PASS |
| dev 与 release main.cjs md5 | 一致 `12e152934435d924f73f9dcc21c9957f` |
| app package.json version | 0.23.62 |
| pro 实测启动（restart-pro.ps1） | Proma-green 3 进程运行 |
| bridge（插件加载证据） | 127.0.0.1:19876 LISTENING |
| GET /get_instance_info | `{"instance":"pro","proma_dev":false,"port":19876}` |
| POST /list_channels | 返回 proma-official（启用）+ MiniMax-CodingPlan 等完整渠道 — API 桥接 + ~/.proma-pro profile 数据正常 |
| tree-engine 模块 require | OK（dispatch/run/setTreesRoot/getTreesRoot/... 导出正常） |
| bridge tree_help 404 | 预期（bridge handlers 仅信息类工具；tree 走 MCP/customTools 协议） |
| pro profile workspace/skills | 结构未变（agent-workspaces/default/），tree-commander/worker/auditor/iterative-development 四件套完好 |

## 部署状态

- **dev（D:/Proma-dev）**：0.23.62 重建完成，pro 已实测通过（bridge + API + 实例身份）。
- **release（D:/Proma-release）**：0.23.62 重建完成，静态验证全通过；**未启动实测**——release 与原版共用 ~/.proma（start-release.bat 设计如此），原版 D:/Proma 正在运行会撞单实例锁。用户关闭原版后双击桌面 Proma-Release.lnk 即为蓝色 release。
- 桌面快捷方式：Proma.lnk（原版）/ Proma-Release.lnk（蓝，指向新目录）/ **Proma-Pro.lnk（绿，新建，→ start-pro.bat，图标 Proma-green.exe）**。白色 dev 实例保留 exe 但桌面无快捷方式（用户要求桌面副本仅蓝+绿两个）。

## 待用户验证（启动后肉眼确认）

1. release：关原版 → Proma-Release.lnk → 窗口/托盘为蓝色图标，Agent 会话可用。
2. pro：Proma-Pro.lnk → 新建 Agent 会话（pi 渠道）→ 工具列表应出现 mcp__session__* / mcp__remote-session__* / mcp__tree__*（补丁 P 注入）。
3. Tree 面板 UI（proma-tree-view）渲染正常。

## 已知边界

- 0.23.x 已移除 claude 运行时：claude 渠道不再可用（上游行为），全部渠道走 pi 运行时。
- renderer hydration 守卫补丁在 0.23.62 无锚点，未打（脚本容错跳过）；若多实例出现 hydration 告警再适配。
- 旧 0.15.7 目录两处备份保留在 D:/Proma-dev-backup-0157-20261208 与 D:/Proma-release-old-0157-20261208，验证稳定后可删（各约 1-2GB）。
- 回滚：mv 回旧目录即可（重建未动 profile：~/.proma、~/.proma-pro、~/.proma-dev 全部未触碰）。
