# 补丁清单（权威）

> 基线：Proma 商业版 **0.25.62**（2026-12-27 升级；0.23.62 / 0.25.6 的补丁 R/S/T/V 已做多版本候选兼容）。最后核验：2026-12-27。
> 执行入口：`apply-patches.sh`（当前 v0.26）。本文档与脚本实际行为逐条对齐。

---

## 一、总览

| 状态 | 数量 | 补丁 |
|---|---|---|
| **生效** | 14 | B / P / Q / E / I / J / K / L / R / S / T / **V** / **W** / 3 |
| **废弃** | 7 | A / C / D / F / G / H / **U** |

分三组：

| 组 | 补丁 | 作用 |
|---|---|---|
| 运行内核 | **B** / **P** / **Q** | API 桥接、pi 工具注入、collaboration 注入条件 |
| 实例隔离 | **E** / **I** / **J** / **K** / **L** / **3** | userData、AUMID、profile、图标（托盘 + 窗口按实例选色）、更新检查 |
| 渠道与协作 | **R** / **S** / **T** / **V** / **W** | OpenCode Go 恢复、官方渠道可关、子会话显示、**BOT 渠道解绑**、**BOT 会话指挥** |

> 补丁 U（跨渠道委派）在 0.25.6 **退役**：上游已原生实现 `delegate_agent` 的 `channelId/channelName/modelId`。见第五节。
>
> **2026-12-16**：树形体系（tree harness + TAO watcher）**整体下线移除**：① 上午先移除界面上的树形视图（`proma-tree-view.js/.css` + index.html 注入 + preload `promaTreeIpc` 桥接）；② 随后从 `proma-dev-patches.cjs` 删除 tree 相关代码（`buildTreeTable`/`mcp__tree__*`、`__proma_createTreeMcpServer__`、treeEngine/callTreeState、create_session 旁路守卫、`registerTreePanelIpc` IPC handlers、`__proma_getMcpServers__` 的 treeServer、`__proma_getPiCustomTools__` 的 tree 渲染）与整个 TAO watcher（含 `proma:watcher-*` IPC）；③ 实例 dist 删 `tree-engine.cjs`、清 preload 的 `promaTreeIpc`；④ `apply-patches.sh` 删 `cp tree-engine.cjs` 与树面板部署步骤；⑤ repo 删源文件（`tree-engine.cjs*`、`.tree-engine-secret`、`proma-tree-preload-snippet.js`、`release/tree-system-v*`、`tao-engine/`、`scripts/tree-analyze.cjs`、`skills/tree-*`）。**不再保留为可恢复补丁**（git 历史可查）；见 `pr/20261216-remove-tree-harness/`。

---

## 二、运行内核补丁

### 补丁 B — API 桥接 + 插件加载

- **作用**：在 `init_index();` 之后把 12 个主进程 API 挂到 `global.__proma__`，并 `require("./proma-dev-patches.cjs")` 加载插件。
- **锚点**：`^init_index();$`（行首行尾）
- **实现**：`sed` 单行注入
- **校验**：`grep 'global.__proma__='` + `grep 'require("./proma-dev-patches.cjs")'`
- **失败后果**：**P0 地基丢失** —— `mcp__session__*` / `mcp__remote-session__*` 全部不可用。

### 补丁 P — pi 运行时 customTools 注入

- **作用**：pi IIFE 内 `buildPiBuiltinTools` 之后，调 `global.__proma_getPiCustomTools__` 把 session / remote-session 两组工具注入为 customTools（2026-12-16 树形体系下线后不含 tree 组）。
- **锚点**：`          piBuiltinTools = builtinMcpResult.tools;`（10 空格缩进，0.23.62 唯一）
- **实现**：`sed` 注入，`agentRuntime: void 0`（0.23.62 pi IIFE 已无该变量，简写属性会 ReferenceError）
- **失败后果**：pi 会话失去三组 MCP 工具。

### 补丁 Q — Pi collaboration 注入条件对齐 Claude

- **作用**：给 pi 路径补 `delegationDepth` 检查，避免 depth>0 的子会话看到 collaboration 工具但一调用就 throw。
- **锚点**：`triggeredBy !== "delegation";`（带分号，Pi 独有特征）
- **实现**：`sed` 扩为 `triggeredBy !== "delegation" && (ctx.sessionMeta?.delegationDepth ?? 0) === 0;`

---

## 三、实例隔离补丁

| 补丁 | 作用 | 锚点 / 实现 |
|---|---|---|
| **E** | userData 隔离：`!app.isPackaged` 时也走隔离分支 | `sed` 加 `\|\| process.env.PROMA_INSTANCE_ISOLATED === "1"` |
| **I** | 禁用更新检查 | `function initAutoUpdater(mainWindow2) {` 后注入 `return;` |
| **J** | AppUserModelId 按实例隔离（修 `$$` bug → 单 `$`） | 插入 `app.setAppUserModelId(\`com.proma.${NAME}\`)` |
| **K** | userData 路径动态化（适配 minified 单行） | 单行字符串替换为 `electron-{NAME}` |
| **L** | 独立 profile 通用标识 | `PROMA_INDEPENDENT_PROFILE=1` → `.proma-<INSTANCE_NAME>` |
| **3** | 托盘图标颜色化 | `iconTemplate.png` → `{dev:白, pro:绿, release:蓝}` 映射 |

> **profile 根路径规则**（补丁 L + patches.cjs 共 4 处统一）：隔离实例 → `~/.proma-<INSTANCE>/`；非隔离 → `~/.proma/`。不要写裸 `_treeInst ? .proma-<inst>` 分支。

---

## 四、渠道与协作补丁（2026-12-08/09 新增，12-15 适配 0.25.6）

这一组解决三个用户可见问题。全部为**独立脚本**、幂等、锚点唯一才动手。

> **0.25.6 锚点适配（v0.24）**：40 个锚点中 26 个原样存活；6 个因压缩变量改名（S1 `id→id2`、R10 `moe→Aoe`、S2a `cs→is`、T1 `Ute→sne`、T2 `LC→DC`、T4 `SWe→tQe`/`In→Bn`）改为**双版本候选**；补丁 U 的 7 个因上游原生实现而退役。
> **0.25.62 锚点适配（v0.26，2026-12-27）**：又一批压缩变量改名（S1 `id2→id3`、R10 `Aoe→Doe`、S2a `is→rs`、T1 `sne→fne`、T2 `DC→BC`、T4 `tQe/Bn→gQe/Vn`、V 锚点表 `identity3→identity4`/`id2→id3`、BotWindow `So/pn/js/vr/hn→pi/qn/Ls/zr/Fn` 与渠道变量 `a→o`）全部改为多版本候选；V 锚点表双版本（`bot-channel-anchors-0256.json` / `-02562.json`，脚本按 main.cjs 特征自动选表）；`version_ge` 改纯 bash 比较（PowerShell 宿主后台 `sort` 解析到 System32 `sort.exe` 导致版本误判 → V/W 静默跳过，已修复）。P/Q/B/E/I/J/K/L/3/W 锚点原样命中。
> **新增的上游行为**：0.25.6 的 `REMOVED_VOLCENGINE_PLAN_PROVIDERS` 会在加载时直接删除 doubao / ark-coding-plan 存量渠道（上游行为，与补丁无关）。

### 补丁 R — 恢复 OpenCode Go 渠道（19 处中的 16 处）

商业版**主动移除**了 `opencode-go-openai`，共 9 类封禁点：

| 封禁点 | 后果 | 对应补丁 |
|---|---|---|
| `isCommercialChannelAllowed` 黑名单 + `baseUrl === 默认值` 校验 | 加载时 `purgeChannels` **直接删除**存量渠道 | R4 |
| `readConfig` 每次读盘强制把官方渠道 `enabled` 改回 true | 官方渠道关不掉 | S3 |
| `createChannel`/`updateChannel` 的 `assertCommercialChannelAllowed` | 保存被拒 | R4 附带放行 |
| `buildModel` 直接 throw「渠道已停用」 | **会话里**报停用 | R3 |
| `normalizePiApi` 缺分支 | 协议误判成 `anthropic-messages` | R1 |
| `candidatePiProviders` 缺分支 | 模型目录查不到 | R2 |
| `fetchModels` 缺分支 | 拉模型报「不支持的供应商」 | R6 |
| `testChannelDirect` 缺分支 | 测试报「不支持的供应商」 | R8 |
| `PROVIDER_DEFAULT_URLS` 该 provider 是**空串** | UI 地址空白 → 测试/拉模型按钮点了**静默无反应** | R7 |
| renderer 供应商下拉 `nfn` 删了它 | 「添加供应商」选不到 | R5 |
| renderer 默认地址表 `moe` 空串 | 表单地址空白 | R9 |
| renderer 表单 `baseUrl` 初始化不回退 | 已存空地址渠道持续失效 | R10 |
| `decryptKey` 不 trim | **API Key 前导空格** → 会话 401 | R11a/R11b |
| **原版与 release 共用 `~/.proma`**：原版（无补丁 R）每次 readConfig 都 purge 掉 OpenCode Go（**连 apiKey**） | 「一打开 release 渠道就没了」（实锤在原版 `electron/logs/main.log`） | **R12a/b/c 自愈**（见下） |

**补丁 R12 — OpenCode Go 渠道自愈（v0.26，2026-12-27）**：release 侧在本实例 userData 下维护一份快照（含加密 apiKey——safeStorage 密文绑 userData，放 profile 目录会被另一 userData 的实例解不开），main.cjs 三处钩子：`readConfig` 渠道缺失且有快照 → 补回并落盘（heal）；`writeConfig` 渠道在场 → 更新快照（capture，用户填完 key 立即留底）；`deleteChannel` 用户主动删 → 删快照（forget，不再复活）。同 id 渠道被用户改成别的 provider → 删快照不复活。钩子本体 `proma-dev-patches.cjs` 的 `__promaOpenCodeSelfHeal__`，开关 `PROMA_OPENCODE_SELFHEAL=0`，冒烟 `assets/smoke-opencode-selfheal.cjs`（30 项）。首次引导用 `assets/restore-release-opencode.cjs` 补条目（key 留空，需在 release 渠道设置里粘一次）。端到端实测：隔离 verify 实例启动捕获 → 模拟原版 purge → 重启后渠道 + key 自动补回。

**关键认知**：
- `dist/agent-runtime.cjs` 是**独立打包**（utility 进程，会话真正构建模型的地方），与 `main.cjs` 各有一份 `buildModel`。**R1/R2/R3 必须两个文件都打**，否则「配置页测试通、会话报停用」。
- API Key 前导空格：配置页测试走 Node `http`（会 trim 头值），会话走 pi SDK 的 `fetch`（**不 trim**）→ `Bearer  oc_sk_…` 双空格 → 服务端 token 解析为空 → 401。

### 补丁 S — Proma 官方渠道可关闭（3 处）

| 补丁 | 位置 | 内容 |
|---|---|---|
| S1 | `updateChannel` | `enabled: id === OFFICIAL ? true : …` → 尊重传入值 |
| S2a | renderer 卡片 | `s = i \|\| e.enabled` → `s = e.enabled`（官方不再恒显已启用） |
| S2b | renderer 开关 | 去掉渲染条件里的 `!i &&`（官方卡片显示开关） |
| S3 | `readConfig` | 移除每次读盘强制 `enabled = true` 并写盘 |

> **这条最容易漏**：只改 S1 会「关了又变回来」，因为 `readConfig` 每次读盘都改回去。

### 补丁 T — 子会话在侧栏完全不显示（4 处，仅渲染层）

商业版把「是否子会话」硬绑 `sourceDelegationId`：

```js
Ute(e)  = !!e.parentSessionId && !!e.sourceDelegationId
LC(e,t) = filter(parentSessionId===t && !!e.sourceDelegationId)
```

但库里大量会话只有 `parentSessionId`（实测 pro 553/873、release 198/992）→ 既当不了 root 也挂不上父 → **消失**。

| 补丁 | 内容 |
|---|---|
| T1 | `Ute` → 有 `parentSessionId` 即视为子会话 |
| T2 | `LC` → 收集子会话不再要求 `sourceDelegationId` |
| T3 | `KLt` → 子孙集合放宽（级联删除/祖先递归） |
| T4 | `SWe` → 子会话图标判定放宽 |

**为什么安全**：侧栏分组 `Hte` 里有 `r.has(o.parentSessionId)`，父不在同一批可见会话时自动当 root 显示，不会二次消失。改前务必确认孤儿数（父不存在的会话）为 0。

**红线**：只改渲染层。`sourceDelegationId` 在**主进程** `nanju-router-gate.ts` 是 W19 项目写权限豁免依据，绝不能在主进程放宽。

### 补丁 U — 跨渠道委派（7 处，仅 main.cjs）

原实现双重锁父会话渠道：

```js
assertEnabledModelForChannel({ channelId: ctx.channelId, ... })  // 校验
createAgentSession(title, ctx.channelId, ...)                     // 创建
```

| 补丁 | 内容 |
|---|---|
| U1/U2 | `delegateItemType` 与单数 `delegate_agent` schema 加 `channelId` 可选参数 |
| U3 | `startDelegation` 支持渠道覆盖；**跨渠道且未传 modelId 时取该渠道第一个启用模型** |
| U4 | `record.channelId` 用目标渠道 ← 决定 API Key 从哪个渠道解析 |
| U5 | `list_available_agent_models` 描述放宽为「所有已启用渠道」 |
| U6 | 返回 `availableChannels`（全渠道 + 各自启用模型） |
| U7 | 父渠道不可用时不抛错，仍能列出其他渠道 |

**关键链路**（改一处即切渠道）：
```
record.channelId → launchDelegation → runAgentHeadless → orchestrator.sendMessage → decryptApiKey(channelId)
```

**关键设计**：跨渠道且未传 `modelId` 时**绝不**沿用父会话 `modelId` —— 否则拿 A 渠道模型名去 B 渠道请求，必然 401/404。

**用法**：`delegate_agent({ task, channelId, modelId })`；不传 `channelId` 则继承父渠道（原行为不变）。

> **0.25.6 起退役**（v0.24，2026-12-15）：上游原生实现了同样的能力——`delegate_agent` / `delegate_agents` 已带可选 `channelId`、`channelName`、`modelId`（`resolveDelegationRoute`），`list_available_agent_models` 接受 `query.channelId/channelName`。补丁 U 的 7 个锚点在新版全部消失，`apply-patches.sh` 按目标版本判断：**≥ 0.25 跳过，< 0.25 仍打**（脚本文件保留）。差异：原生跨渠道**必须同时传 `modelId`**（补丁 U 是自动取该渠道第一个启用模型）。

---

## 四之二、补丁 V — BOT 渠道解绑（23 处：main.cjs 16 + 渲染层 7）

**背景（0.25.6 新功能）**：Proma Bot 不走普通 Agent 的模型链路（`channels.json → createAgentSession → buildModel`），而是用独立的「模型路由」`BotModelRoute`：

```
{provider:"proma"}                                  官方（登录 systemKey → api.proma.cool）
{provider:"openai-codex",channelId,modelId,speed}  ChatGPT 订阅（仅特定登录账号可用）
```

`canConfigureBotModels()` 对普通用户恒 false → 路由被改写成官方 → 套餐/积分门禁（「使用 Bot 需要 Standard 或以上套餐」）。
**所以补丁 R（渠道层）对 Bot 完全无效**——R 只让 OpenCode 渠道存在于 channels.json，Bot 从不读它。

脚本：`assets/patch-bot-channel-unlock.cjs`（锚点表 `bot-channel-anchors-0256.json` 由 `gen-bot-anchors.cjs` 从原版逐字节抽取；冒烟 `smoke-bot-channel-unlock.cjs`）。

### 方案：新增第三种路由形态「用户渠道」

`{ provider:<渠道provider>, channelId, modelId }`（无 speed/accountKey）。
判定：`__promaIsBotChannelRoute(route)`；会话构建 `__promaBuildBotChannelModel` **复用 channel-manager 的 `buildModel` + `decryptApiKey`**（与普通 Agent 会话同源，OpenCode 协议头天然支持）。

| # | 位置 | 改法 |
|---|---|---|
| V0 | `bot-model-route.ts` 前 | 注入 `__promaIsBotChannelRoute` / `__promaIsBotBypassRoute` / `__promaBuildBotChannelModel` |
| V1 | `canConfigureBotModels` | 首行 `if (PROMA_BOT_CHANNEL_UNLOCK !== "0") return getAuthState().isAuthenticated`（一处放开 6 处引用） |
| V2 | `botModels` host | `allowed: () => canConfigureBotModels()`；`channels` 追加用户渠道（带 `__promaUserChannel`） |
| V3 | `parseBotModelRoute` | 放行 `{provider,channelId,modelId}`（覆盖 readSelection/bind/task-store） |
| V4 | `botModelChannels` | 下拉列表包含用户渠道的启用模型 |
| V5 | `validate3` | 用户渠道路由：交叉校验「路由 provider == 渠道 provider」后返回，跳过 codex 账号校验 |
| V6 | `openHostedPiSession` | 三分支：codex / **用户渠道** / 官方 |
| V7 | `safeFetch` origin | 用户渠道取该渠道 baseUrl 的 origin；无 baseUrl 保持原值（fail-closed，不放宽校验） |
| V9a–e | 积分门禁 ×5 | `runBotChat` / `authorizeReport` / `routines.execute` / `taskAction` / `quota.blocked`：用户渠道与 codex 同样跳过 |
| V10 | `sameBotModelRoute` | 用户渠道按 channelId+modelId 比较 |
| **V11** | `BOT_IPC.create` | 新建 Bot 时用户渠道路由也传 `initialize`（否则 `store.create` 不写 selection.json，新 Bot 回落官方）——审计 M-A |
| V12 | `select` 的「同模型」判定 | 用户渠道按 channelId+modelId 比（否则同渠道内切模型不更新「上一模型」）；codex / 官方分支原文不动 |
| W1–W3 | `BotWindow-*.js` | `js()` speed 可选 / `vr()` 无 speed 不显示速度 / `So()` 唯一渠道是用户渠道时自动选其第一个模型（上游会误判成 codex 路由） |
| **W4–W7** | `BotWindow-*.js` | **真机实测补漏**：上游把选项写死成 codex 路由（`r({provider:"openai-codex",…speed})`）、选中态写死 `openai-codex`、分组标题写死「ChatGPT (Codex) ·」、底部说明写死「Codex 使用 ChatGPT 订阅」→ 改为按渠道的 `provider` 分流。不改这 4 处，点 OpenCode 的模型会报「ChatGPT 订阅登录已失效」 |

> 编号说明：本节表格里的 W1–W7 是**补丁 V 的渲染层子项**（BotWindow 的 7 处），与下面的「补丁 W」无关；补丁 W 的两处记作 W-a / W-b。

### 不动的东西

- **Bot 窗口的登录门禁**（`请先登录 Proma，再打开 Bot`）：Bot 身份、会话目录 `~/.proma<bots>/users/<hash>/…`、`assertActive2` 账号复核全绑登录账号，去掉会连锁失效。**Bot 仍需登录 Proma Cloud**，只是不再消耗其套餐/积分。
- 官方路由（`provider:"proma"`）任何行为（切回「Proma 官方」照常工作，套餐提示照常显示）。
- `agent-runtime.cjs`（Bot 代码全在 main.cjs，runtime 零门禁）。

### 开关与回退

- 运行时：`PROMA_BOT_CHANNEL_UNLOCK=0` → V1 回到上游行为（Bot 只能用官方）。
- 部署：`apply-patches.sh` 里补丁 V **失败即终止**（`exit 1`）——它是本次升级的主要目的，不允许「没打上却报安装完成」。此时实例目录是步骤 1 重建出的未打补丁原版，勿在此状态启动。
- 门控：仅目标版本 ≥ 0.25 调用（0.23.62 也有 `BotWindow-*.js`，不能靠文件存在判断）。

### 实测（2026-12-15，pro 实例 0.25.6）

- Bot 模型下拉列出 OpenCode Go（8 个模型）+ ZLM / DeepSeek / MiMo
- 选中 `deepseek-v4.1-flash` → 发「只回复两个字：收到」→ **5 秒内回复「收到」**，无套餐/积分拦截
- 落盘证据：`selection.json` = `{provider:"opencode-go-openai",channelId:567d11c9…,modelId:"deepseek-v4.1-flash"}`；会话 jsonl 的 `provider: proma-opencode-go-openai-bot-567d11c9…`、`api: openai-completions`
- 回归：切回「Proma 官方」正常；OpenCode ↔ 官方来回切换正常

### 已知边界

- 上游文案「使用 ChatGPT (Codex) 渠道…」在无 codex 渠道的账号下，Bot 设置损坏提示里仍可能出现（不影响功能）。
- 例行任务/汇报走用户渠道时**同样跳过**套餐门禁（V9 的设计取舍：这些路由就是用户自己的 key）。

---

## 四之三、补丁 W — Bot 会话指挥（2 处 main.cjs + patches.cjs 钩子）

**背景**：Bot 的 pi 会话用的是精简工具集（`openHostedPiSession` 里 `customTools = [...deps.customTools, ...guarded]`），补丁 P 注入的三组工具走的是普通 Agent 会话的路径，进不了 Bot。用户让 Bot「用 remote session 指挥其他会话」时，它只能照实回答「工具清单里没有」。

脚本：`assets/patch-bot-session-tools.cjs`（main.cjs 2 处）；工具本体与限速在 `proma-dev-patches.cjs` 的 `__proma_getPiSessionTools__` / `__proma_botSessionGuidance__`；冒烟 `assets/smoke-bot-session-tools.cjs`（57 项）与 `assets/smoke-bot-archive-ownership.cjs`（31 项，补丁 W2）。

| # | 位置 | 改法 |
|---|---|---|
| W-a | `openHostedPiSession` | **仅主对话**（`purpose === "main"`）：`customTools` 追加 Bot 专用的 session / remote-session 工具，**并把工具名加进 `tools` 白名单**（pi SDK 的 `allowedToolNames` 是白名单匹配器，不进白名单的 customTool 不激活——真机踩出：注入成功但 Bot 看不到） |
| W-b | `systemPromptOverride` | 主对话的系统提示词追加 `<proma-session-commanding>`：先查再派、id 从返回里取、只发给用户点名的会话、建会话/发消息/归档有限额、不能 fork（W2 起可 archive）、ok:false 如实转述 |

**设计取舍（改 Bot 能力前必读）**：

- **只渲染 session + remote-session 两组（白名单 20 个工具，W2 加入两个 archive）**，不含 tree（Bot 不在任务树里）。不交给 Bot 的 4 个：`fork_session`、`remote_fork_session`（复制他人全部上下文）、`get_my_session_id`、`remote_get_my_session_id`（Bot 外部语义下恒 null）。用白名单而非黑名单：上游新增工具不会自动进 Bot。
- **调用方按「外部 / 远程」语义**（钩子不传 `sessionId` → `assertOwnership` 走 R6）：`send_message` 放行并审计，fork 拒绝。**W2（2026-12-16）起 Bot 的 archive 放行**（`callerKind='bot'` → `W2-bot-archive`；见「四之四、补丁 W2」）。Bot 能联网、提示注入面大，仍不给它 fork 任意会话的权力。
- **仅主对话注入**：后台任务 / 例行会话（`organizer` / `supervisor`）的 `agentId` 是任务 ID——既不该握有指挥权，也会让按 Bot 维度的限速每换一个任务就换一把新钥匙；`subagent` 同理不注入。注意「主对话」指 `purpose === "main"`，**其中包括**飞书 / 钉钉等 IM 桥接进来的消息、定时提醒、任务报告回合——它们都走 main。指引里要求 Bot「由提醒、例行汇报或 IM 消息触发的回合，不要主动使用这些工具，除非用户在那条消息里明确要求」。
- **三套滚动窗口限额**（按 Bot 维度 `bot:<ownerId>:<agentId>`，进程内存、重启归零；本实例与跨实例共用，防「远程指向本机自己」绕过；被拒不记账；第三套「归档」为 W2 新增）：

  | 动作 | 1 分钟 | 10 分钟 | 24 小时 | 覆盖工具 |
  |---|---|---|---|---|
  | 建会话 | 8 | 20 | 50 | `create_session` / `remote_create_session` |
  | 发消息 | 20 | 60 | 200 | `send_message` / `remote_send_message` |
  | 归档 | 10 | 30 | 100 | `archive_session` / `remote_archive_session` |

  上游 `checkCreateSessionBudget` 对无 caller 不生效（首行 `if (!sourceSid) return null`）。发消息才是真正的成本口——每条都会触发对方会话完整跑一轮。
- **落盘审计**：每次建会话 / 发消息 / 归档（W2）追加一行到 `<profile>/bot-session-tools.jsonl`（`ts / bot / tool / session_id / instance / title / message_chars / archived / ok / error`，不记消息正文；best-effort 不阻断）。上游 `logOwnership` 只打标准输出、不落盘，而 Bot 发出的消息在对方会话里显示为普通用户消息——没有这份记录就无从追溯。
- 开关：`PROMA_BOT_SESSION_TOOLS=0` → 工具与指引都不生效（对已打开的会话需重开）。部署门控：目标版本 ≥ 0.25 调用，**失败即终止**（与补丁 V 同口径）。

**⚠️ 使用时请清楚这一点**：0.25.6 的会话权限检查对工具调用是无条件放行的，所以**任何会话收到 Bot 的消息都会直接执行**，不存在「高权限 / 低权限会话」的区分。这是用户要的能力本身（「指挥这些会话」），补丁 W 没有扩大单条消息的权限，但新增了一条信任边界：**吃网页内容的 LLM → 本机任意会话**。Bot 的系统提示里写了「只给用户点名的会话发消息、对方会话收到消息就会直接执行」。要收回这个能力：设 `PROMA_BOT_SESSION_TOOLS=0` 后重启实例。

**实测（2026-12-15，pro / 0.25.6）**：主对话注入 18 个工具；`list_channels` → `list_workspaces` → `create_session`（OpenCode / 指定标题 / 默认工作区）→ `send_message(wait=true)` → 30 秒拿到对方回复；续发正常；`remote_list_sessions(instance=pro)` 经远程通道返回 6 个会话；`bot-session-tools.jsonl` 逐条落盘。实例侧核对：被指挥的会话确为 OpenCode Go / deepseek-v4.1-flash，消息内容一致。

**一个容易误判的现象**：修复前已经跟 Bot 聊过「没有这个工具」的旧对话，模型会沿用旧结论、连试都不试（实测一个 Bot 连续两轮坚称工具未挂载，而同进程里全新 Bot 一次跑通）。验证或日常使用时，遇到 Bot 说「没有工具」，先开一个新对话再判断。

---

## 四之四、补丁 W2 — Bot 可归档会话（2026-12-16，仅 proma-dev-patches.cjs）

**背景**：用户裁决「Bot 要能自主建立和归档会话（不能分叉或归档）」。补丁 W 原先按外部语义把 archive 与 fork 一并拒掉。W2 放开 **archive**，**fork 仍拒**（fork 复制他人全部上下文）。归档只是 `updateAgentSessionMeta(session_id, { archived })`：不删会话、不删内容，`archived:false` 即恢复——可逆。

| # | 位置 | 改法 |
|---|---|---|
| W2-a | `assertOwnership(sourceSid, targetSid, action, callerKind)` | 新增可选第 4 参 `callerKind`；**只在 `!sourceSid`（外部）分支**：`action === 'archive' && callerKind === 'bot'` → `allow:true, rule:'W2-bot-archive', audit:true`。R1–R7、fork、send 全不动 |
| W2-b | `createToolHandlers(sourceSessionId, callerKind)` | archive handler 的 `_archKind = callerKind \|\| (!sourceSessionId && args._callerKind === 'bot' ? 'bot' : undefined)`；**`_callerKind` 只在无源会话（bridge）采信** |
| W2-c | `buildSessionTable(ctx)` | `createToolHandlers(ctx.sessionId, ctx.callerKind)`（既有调用方 `ctx.callerKind` 缺省 → 行为不变） |
| W2-d | `buildRemoteSessionTable(callerKind)` → `createRemoteToolHandlers(callerKind)` | `remote_archive_session` 在 `callerKind === 'bot'` 时转发 `{...args, _callerKind:'bot'}` 给目标实例 bridge |
| W2-e | Bot 钩子 `__proma_getPiSessionTools__` | `buildSessionTable({ callerKind: 'bot' })`、`buildRemoteSessionTable('bot')`；白名单 18 → 20（加 `archive_session`、`remote_archive_session`）；`BOT_SESSION_BUDGET_KIND` 加 archive |
| W2-f | 限额 / 审计 / 指引 | 新增 `BOT_SESSION_ARCHIVE_WINDOWS`（10/分钟、30/10 分钟、100/24 小时，与建会话/发消息独立）；审计行加 `archived`；指引改为「可以用 archive_session 归档会话（archived:false 可恢复，不删除内容和消息记录；自己建的会话用完可自行归档，归档用户已有的会话前先说明要归档哪些），不能 fork 会话」 |

**边界（如实声明）**：

- HTTP bridge 本就只绑 127.0.0.1、无鉴权（本机任何进程可 POST），且已对本机开放 `send_message`（危害高于归档）。`_callerKind:'bot'` 是**断言不是凭据**——只在这条既有的本机信任面上给 archive 加放行；兜底靠归档独立限额 + 落盘审计。
- 有 `sourceSessionId` 的普通 Agent 传 `_callerKind` 无效（`!sourceSessionId` 门控）；`callerKind` 也不参与 R1–R7。
- 不加「运行中会话保护」：上游 archive 就是置标记，不查运行态，本补丁不扩行为面。
- 跨实例归档要求**目标实例也装了 W2**（旧实例的 bridge 会把 `_callerKind` 当未知字段、仍按 R6 拒）。

**实测（2026-12-16 00:49，pro / 0.25.6，新 Bot「归档测试」）**：`create_session`（OpenCode Go / deepseek-v4.1-flash / 标题「W2归档验证」，ok）→ `archive_session`（`archived:true`，ok）→ `remote_archive_session(instance=pro, archived:false)`（ok，跨 bridge 自转发）→ `agent-sessions.json` 该会话 `archived:false`；bridge 直连无 `_callerKind` 与伪造 `someone` 均 `R6-external-deny`。测试会话与测试 Bot 已删。

---

## 五、废弃补丁（勿复活）

| 补丁 | 废弃原因 |
|---|---|
| **A** | 0.23.x 移除 claude 运行时（纯 pi）。锚点落在 pi IIFE 且作用域无 `sdk`，注入会 ReferenceError；功能已由 P 覆盖 |
| **C** | 上游 v0.15.7 渲染层已 `sessionMeta` 优先 + IPC 透传；插件走 `getAgentSessionMeta` 独立链路 |
| **D** | `DEEPSEEK_SUBAGENT_MODEL_ID` 是幽灵常量（全仓 0 命中）；`main.cjs` 里的 `deepseek-v4-flash` 是频道模型注册表，`sed` 会改坏渠道配置 |
| **F** | 上游 v0.15.7 已原生实现 `sdkSessionId` 跨内核/频道清理 |
| **G** | 上游 v0.15.7 已无条件覆盖 `CLAUDE_CONFIG_DIR`（fork 0/3 → 3/3） |
| **H** | 上游 v0.15.7 已原生实现（同 F） |

---

## 六、独立补丁脚本

```bash
# 补丁 R/S（19 处：main 11 + agent-runtime 3 + renderer 5）
node assets/patch-opencode-and-official.cjs <main.cjs> [renderer-assets-dir] [agent-runtime.cjs]
#   agent-runtime.cjs 省略时自动探测 main.cjs 同目录
#   PROMA_SKIP_S_OFFICIAL=1  跳过补丁 S

# 补丁 T（4 处，仅渲染层）
node assets/patch-delegated-child-visibility.cjs <renderer-assets-dir>
#   PROMA_SKIP_T=1  跳过

# 补丁 W（2 处 main.cjs；工具本体在 proma-dev-patches.cjs；锚点 0.25.6/0.25.62 通用）
node assets/patch-bot-session-tools.cjs <main.cjs>
#   运行时冒烟：node assets/smoke-bot-session-tools.cjs <proma-dev-patches.cjs> [<main.cjs>]（42 项）
#   运行时开关：PROMA_BOT_SESSION_TOOLS=0 → Bot 回到上游工具集

# 补丁 V（23 处：main.cjs 16 + renderer BotWindow 7；锚点表 0256/02562 双版本自动选）
node assets/patch-bot-channel-unlock.cjs <main.cjs> <renderer-assets-dir>
#   锚点表：assets/bot-channel-anchors-0256.json（gen-bot-anchors.cjs 生成）
#   运行时冒烟：node assets/smoke-bot-channel-unlock.cjs <main.cjs> [<BotWindow-*.js>]
#              main 38 项 + 渲染层 16 项（So/pn/js/vr 实际执行 + W4–W7 落点）
#   运行时开关：PROMA_BOT_CHANNEL_UNLOCK=0 → Bot 只能用官方

# 补丁 U（7 处，仅 main.cjs）—— 0.25.6 起退役，仅 < 0.25 调用
node assets/patch-cross-channel-delegation.cjs <main.cjs>
#   PROMA_SKIP_U=1  跳过
```

**部署注意**：`main.cjs` 与 `agent-runtime.cjs` 在 `D:/Proma-dev/resources/app/dist/` 与 `D:/Proma-release/resources/app/dist/` **两处独立**，都要 cp。renderer 同理。

---

## 七、补丁开发规范

1. **锚点必须唯一**：脚本统计 `split(from).length - 1 === 1`，否则报错退出并打印明细，**绝不静默放过**。
2. **幂等**：每处带 marker，已打过则跳过；「删除型」补丁额外支持 `absentIsApplied`（锚点已消失视为已应用）。
3. **多行替换不用 `sed`**：用 Node 精确字符串替换。`main.cjs` 是 minified 单行，`sed` 的 `\n` / `&&` / `\\&` 极易出错（补丁 F 就因此破坏过语法）。
4. **改完必须 `node --check`**；渲染层 bundle 可拷成 `.mjs` 后 `node --check`。
5. **同函数内定位**：锚点短且可能在别处重名时（如 `case "qwen-token-plan": case "custom":`），先唯一定位函数签名再在函数体内替换。
6. **升级上游后必须重跑**：锚点对不上会明确报「出现 0 次」，不会静默失效。
7. **上游改名用「双版本候选」**（v0.24）：压缩变量名每版都会变（`Ute→sne`、`moe→Aoe`、`cs→is`…）。锚点先试旧版串，0 次再试新版串，全部拿不到唯一才失败——脚本对两个版本都幂等，回滚到旧版备份时仍可用。
8. **锚点从原文件逐字节抽取，不手写**：多行/缩进/`\u` 转义靠人写必错（本次踩了 4 次）。用 `gen-bot-anchors.cjs` 这类生成器从原版 main.cjs 抽，并断言 `count === 1`。
9. **`node --check` 不够，必须跑行为冒烟**：本次冒烟抓出两个语法合法但行为错误的 bug——①注入的 `const own` 与 esbuild 顶层 `function own` 撞名（ReferenceError）；②用 `lastIndexOf("\n}")` 找函数尾，实际截到了 `flatMap` 回调的闭合，导致函数提前闭合、用户渠道逻辑变成函数外悬空语句。静态检查和语法检查都测不出。
10. **静态验证之后必须真机验证**：补丁 V 的 W4–W7 是真机点选 OpenCode 模型时才暴露的（渲染层把选项写死成 codex 路由，静态看主进程一切正常）。
11. **独立审计后再修一轮**：审计在 54 项断言全绿的基础上仍找出 1 个 major——`BOT_IPC.create` 只给 codex 路由传 `initialize`，「新建 Bot 时选用户渠道」被静默丢弃。同一个功能有多条入口路径（选中已有 Bot / 新建 Bot / 例行任务 / 汇报）时，逐条入口走查，别只验主路径。
12. **给受限会话加工具，要同时进 `customTools` 和 `tools` 白名单**：pi SDK 的 `tools` 是白名单匹配器。只进 customTools 时日志显示「注入成功」，但模型看不到——静态检查与钩子冒烟都测不出，只有真机对话才暴露。
13. **版本门控必须 fail-closed**（v0.26，2026-12-27）：V / W / U 退役判定统一走 `require_ge`——目标版本 ≥ 0.25 却没进分支 = 终止部署，不再「静默跳过」。起因：后台 PowerShell 宿主把 `sort` 解析到 `System32\sort.exe`，`version_ge` 误判 → V/W 被跳过、U 照打报 7 处失败，脚本却一路跑到「安装完成」。两条规则：①部署脚本不依赖外部排序工具（纯 bash 逐段比较）；②**自检不能调用被检查的函数本身**（误判分支里再用 `version_ge` 判 ≥0.24 会被同一个坏函数骗过），直接拆版本号数字段；旧版 / 空值 / 脏值仍合法跳过。用故障注入（恒 false 的 `version_ge` × 9 种版本串）验证。
14. **与原版共用 profile 的实例，渠道要能自愈**（补丁 R12）：原版每读一次配置就 purge 掉 OpenCode Go（连 apiKey），release 自身放行也没用。排查先看**原版**的 `electron/logs/main.log`（release 自己的日志里什么都没有，容易被误导成「没人删」）。自愈快照放**本实例 userData**（密文绑 userData），用户主动删渠道必须清快照，同 id 改 provider 视为有意。验证必须端到端：隔离 verify 实例起 → 捕获 → 手改 channels.json 模拟 purge → 再起补回；杀验证进程按 PID（`Start-Process -PassThru`），**绝不按路径杀 `Proma-blue`**（当前会话宿主就是 release）。
15. **别 `source` 部署脚本来取函数**：`apply-patches.sh` 没有 main 守卫，`source` 即执行（2026-12-27 一次「取 version_ge」把 pro 真实重建了一遍）。取函数用 `sed -n '/^fn() {/,/^}/p'` + `eval`；验退出码用子 shell，别在管道后读 `$?`。完整复盘见 `pr/20261227-v02562-upgrade/retro.md`。
