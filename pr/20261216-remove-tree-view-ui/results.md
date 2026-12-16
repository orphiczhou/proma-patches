# 结果 — 从 release / pro 界面移除树形视图（proma-tree-view 浮窗）

> 2026-12-16 上午 ｜ 用户指示（转述）：「release 和 pro 两个实例里界面上都有一个树的视图，这个插件已经没什么用了——特别是那个树形视图，请把它从界面上去掉。」
> 执行：主会话 ｜ 设计：`design.md`

## 一句话

两个实例的 `dist/renderer/index.html` 都不再加载 `proma-tree-view.js`（🌳 入口按钮 / 「🌳 任务树」浮窗 / Ctrl+Shift+T 的来源），并删掉了这两个已不再引用的资产文件；`apply-patches.sh` 里对应的两步部署也删了（以后重建不会装回）。`tree-engine.cjs`、`mcp__tree__*` 工具、trees 数据、TAO watcher 等底层能力原封未动。

## 两个实例各自改了什么

| 实例 | dist | 改动 |
|---|---|---|
| **release**（Proma-blue） | `D:/Proma-release/resources/app/dist` | `renderer/index.html` 删掉注入的 2 行（第 33 行 `<link rel="stylesheet" href="./assets/proma-tree-view.css">`、第 37 行 `<script src="./assets/proma-tree-view.js"></script>`）；删 `renderer/assets/proma-tree-view.js`、`proma-tree-view.css` |
| **pro**（Proma-green；dev/white 共用该 dist） | `D:/Proma-dev/resources/app/dist` | 同上（两处文件改动一致，改后两 dist 的 index.html 逐字节相同） |

仓库侧：

| 文件 | 改动 |
|---|---|
| `apply-patches.sh` 步骤 4 | 删除「部署 Tree 面板 UI（proma-tree-view）」（cp js/css + index.html 注入）与「部署 preload promaTreeIpc 桥接」两块，换成一段注释（说明已移除 + 底层保留 + 恢复方法） |
| `CHANGELOG.md` | 新增 `[移除树形视图 UI] - 2026-12-16` 条目 |
| `PATCHES.md` | 一、总览下加注：树形 UI 浮窗 2026-12-16 已从界面移除，底层保留 |
| `pr/20261216-remove-tree-view-ui/` | `design.md` + 本文件 |

## 怎么验证的

| 检查 | 结果 |
|---|---|
| 静态 — index.html | 两 dist `grep proma-tree-view index.html` = **0**（原各 2 行已删）；`<head>` 只剩上游 link，`<body>` 只剩 `<div id="root">` |
| 静态 — 资产 | 两 dist `renderer/assets/proma-tree-view.{js,css}` 已不存在（原各现 50,295 / 14,330 B） |
| 静态 — 未动的东西 | `tree-engine.cjs` md5 `b1951df7ae17…`、`proma-dev-patches.cjs` md5 `e7f83cda290c…`，改前后与仓库一致；`preload.cjs` 的 `promaTreeIpc` 仍在（未改） |
| 静态 — 脚本 | `bash -n apply-patches.sh` 通过；`grep proma-tree-view apply-patches.sh` 只剩注释 |
| **运行时（pro，临时启动）** | 带 `--remote-debugging-port=9334` 启动 Proma-green → 主窗口页（`renderer/index.html`）求值：`[class*="ptv-"]` 元素 **0**、`树形|任务树` 标题 **0**、body 文本不含「任务树」、`performance` 无 proma-tree-view 资源、`script[src]`/`link[href]` 无 tree-view 引用；`typeof window.promaTreeIpc === "object"`（preload 未动）；页面正常渲染（590 字：Proma / Agent 会话 / 新建任务 / 项目 默认工作区 / 能动么…）。查完 `Stop-Process -Name Proma-green -Force`，恢复为未运行 |
| release 无运行时验证 | release 正在运行并承载本会话，**不能重启**；其 dist 与 pro 的改动用 diff 验证一致（同一处 2 行 + 同两个文件删除） |

## 是否需重启生效

- **需要**。`renderer/index.html` 是窗口启动时加载的静态文件；已加载的窗口不会自动重读。
- **release**：正在运行中（本轮未动它）→ **重启 release 生效**（本会话窗口会重新载入，聊天记录不丢）。
- **pro**：本轮开始/结束时都未运行 → **下次启动即为新界面**（已验证过新 dist 启动后的效果）。

## 风险 / 遗留

- **树形浮窗的附带功能消失**：树形可视化、点节点跳转到会话、浮窗里的 watcher 状态/控制入口。TAO watcher 本身（主进程）仍照常运行，`mcp__tree__*` 工具 / `tree-engine.cjs` / trees 数据 / 树形 skill 全部未动。
- **未清的 inert 残留**（有意保留，不产生界面元素）：`preload.cjs` 里追加的 `promaTreeIpc` 桥接对象、`proma-dev-patches.cjs` 里的 `registerTreePanelIpc()` IPC handlers（无 UI 调用就不会触发）。动 preload / 主进程插件风险大于收益，本轮不动。
- **后续重建**：`apply-patches.sh` 已去掉树视图部署步骤，重建不会装回；源文件仍在 `release/tree-system-v0.2.2/patch-l/`（回滚只需把 js/css 拷回 + index.html 注入两行）。
- 树形视图源码 `proma-tree-view.js` 留在仓库与 `release/tree-system-v0.2.2/`，未删除（按用户「界面去掉」的范围）。
