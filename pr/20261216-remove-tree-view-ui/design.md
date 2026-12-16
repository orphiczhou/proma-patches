# 设计 — 从 release / pro 界面移除树形视图（proma-tree-view 浮窗）

> 日期：2026-12-16 ｜ 用户指示（转述）：现在 release 和 pro 两个实例里界面上都有一个树的视图（树形工作视图插件/入口），没什么用了，特别是那个树形视图，把它从界面上去掉。
> 范围：只移除**界面入口与视图**；底层树数据与能力不动。

## 1. 定位：树形视图是什么、挂在哪

树形视图 = 早期的「补丁 L (v0.17) 树形 UI 面板」，现为 **renderer 注入的浮动面板**，不是上游功能、不在 React bundle 里：

| 组件 | 位置 | 作用 |
|---|---|---|
| `proma-tree-view.js`（50KB） | `dist/renderer/assets/`，由 `index.html` 末尾 `<script src="./assets/proma-tree-view.js"></script>` 加载 | 自包含 IIFE：MutationObserver 在项目行注入 **🌳 入口按钮**（+ fallback 悬浮按钮）；点击打开可拖拽的**「🌳 任务树」浮窗**；**Ctrl+Shift+T** 快捷键；调 `window.promaTreeIpc` |
| `proma-tree-view.css`（14KB） | 同上，`index.html` `<link rel="stylesheet" href="./assets/proma-tree-view.css">` | 浮窗样式（ptv-*） |
| `window.promaTreeIpc` | `dist/preload.cjs` 末尾追加的 snippet（`proma-tree-preload-snippet.js`） | 暴露 IPC：`proma:get-tree-states` / `proma:tree-view-ready` / `proma:dom-dump` / `proma:navigate-to-session` / watcher 控制通道 |
| `registerTreePanelIpc()` | `proma-dev-patches.cjs`（主进程，`apply-patches.sh` 部署的插件文件） | 上面那些 IPC 的 handler：扫描 trees 目录、点击节点跳转会话、DOM dump |
| 注入步骤 | `apply-patches.sh` 步骤 4「部署 Tree 面板 UI」+「部署 preload promaTreeIpc 桥接」 | 每次重建 `cp` 两个资产 + `sed` 往 `index.html` 的 `</head>`/`</body>` 前注入两行 + `preload.cjs` 追加 |

`index.html` 注入实样（两个实例原本各 2 行，第 33 / 37 行）：

```html
  <link rel="stylesheet" href="./assets/proma-tree-view.css">
  ...
  <script src="./assets/proma-tree-view.js"></script>
```

**能去掉界面就走哪里**：入口按钮（🌳）、浮窗、快捷键全在 `proma-tree-view.js` 里，由 `index.html` 的 `<script>` 触发。所以「不加载这个脚本」= 入口和视图全消失。无需改 React bundle / main.cjs。

## 2. 最小改动方案与涉及文件

| # | 文件 | 改动 |
|---|---|---|
| 1 | `D:/Proma-release/resources/app/dist/renderer/index.html` | 删掉注入的两行：`proma-tree-view.css` 的 `<link>`、`proma-tree-view.js` 的 `<script>` |
| 2 | `D:/Proma-release/resources/app/dist/renderer/assets/proma-tree-view.js`、`.css` | 删除（不再被加载） |
| 3 | `D:/Proma-dev/resources/app/dist/renderer/index.html`（pro 的 dist；dev/white 共用同一 dist） | 同 1 |
| 4 | `D:/Proma-dev/resources/app/dist/renderer/assets/proma-tree-view.js`、`.css` | 同 2 |
| 5 | 仓库 `apply-patches.sh` 步骤 4 | 删掉「部署 Tree 面板 UI（proma-tree-view）」（cp 两文件 + index.html 注入）与「部署 preload promaTreeIpc 桥接」两块，换成一段注释说明（含恢复方法）。此后重建**不会再**把树形视图装回界面 |
| 6 | 仓库 `CHANGELOG.md` / `PATCHES.md` / `pr/20261216-remove-tree-view-ui/` | 记录（本档案 + 结果） |

**不动（保留的底层数据与能力）**：

- `dist/tree-engine.cjs`、`proma-dev-patches.cjs` 里的 `mcp__tree__*` 工具（buildTreeTable）、trees 数据目录、TAO watcher、树形 skill 等 —— 全部原样。
- `dist/preload.cjs` 里已追加的 `promaTreeIpc` 桥接（**保留**：无 UI 调用即 inert；动 preload 风险大于收益）。
- `proma-dev-patches.cjs` 的 `registerTreePanelIpc()` 块（**保留**：只注册了 IPC handler，无 UI 调用就没人触发；不动它 = 不改主进程插件文件，降低风险）。
- `release/tree-system-v0.2.2/patch-l/proma-tree-view.{js,css}` 源文件与 `proma-tree-preload-snippet.js`（**保留**：随时可恢复，或未来想做成上游 React 组件时参考）。

## 3. 为什么这样改（取舍）

- **只从 index.html 断掉加载**是最小的：🌳 入口按钮、浮窗、Ctrl+Shift+T 全由该脚本自注入；不加载它，界面立刻干净；不需要改 React bundle（改 bundle 风险大、要重打包）。
- 删掉两个资产文件而不是留着：`index.html` 已不引用，留着只是死文件；源在仓库可恢复。
- 保留 preload snippet 与 IPC block（inert）：它们不产生任何界面元素；删除需要改 `preload.cjs`（语法风险）与 `proma-dev-patches.cjs`（刚从 W2 改动、且它的 IPC 属于「底层能力」），收益≈0。
- `apply-patches.sh` 必须一起改：不然下次重建 `apply-patches.sh` 会把两行注入回来（`sed` 是幂等的，只要执行就会装回界面）。

## 4. 生效条件

`dist/renderer/index.html` 是 Electron 窗口启动时加载的静态文件：**运行中的实例需重启（或重载窗口）才读新 index.html**。

- **release**：当前正在运行（本会话宿主）→ 文件已改，**重启后生效**（本轮不能重启它）。
- **pro**：本轮开始时未运行 → 下次启动即新界面（本轮用带调试端口的临时启动验证过）。

## 5. 验证计划

| 层 | 内容 |
|---|---|
| 静态 | 两 dist `index.html` 无 `proma-tree-view` 引用（grep 0）；`assets/proma-tree-view.{js,css}` 已删；两 dist index.html 一致；`tree-engine.cjs`、`proma-dev-patches.cjs` md5 未变；`bash -n apply-patches.sh` |
| 运行时（pro） | 带 `--remote-debugging-port=9334` 临时启动 → 主窗口 DOM：`[class*="ptv-"]` 0、无「任务树」文字、无 proma-tree-view 的 script/link/resource 资源、`typeof window.promaTreeIpc === "object"`（preload 未动）、页面正常（body 文本 590 字）；`Stop-Process` 关闭 |
| 不适用 | release 无法重启（会话宿主）→ 与 pro 的 dist 改动逐字节一致（diff 验证） |

## 6. 风险 / 遗留

- **树形浮窗原有附带功能消失**：树形可视化、点节点跳转会话、浮窗里的 watcher 状态/控制入口。watcher 本身（主进程）仍在跑；`mcp__tree__*` 工具、tree-engine 数据不受影响。
- preload 的 `promaTreeIpc` 对象、`registerTreePanelIpc` IPC handlers 还在（inert 死代码），未清。
- 以后如重建：已改 apply-patches.sh，不会再装回树形视图（源文件仍在仓库，可手动恢复）。
- 恢复方法（如需）：把 `release/tree-system-v0.2.2/patch-l/proma-tree-view.{js,css}` cp 回 `dist/renderer/assets/`，index.html 注入 two lines（css 到 `</head>` 前、js 到 `</body>` 前）；preload 已有桥接（如重建过则需追加 snippet）。
