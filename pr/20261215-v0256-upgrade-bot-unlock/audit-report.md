# 审计报告 — 0.25.6 升级 + 补丁 V（BOT 渠道解绑）

> 2026-12-15 ｜ 审计员：独立只读审计（未参与设计/实现，上一任因 429 中断，本报告从零开始）
> 任务书：`C:/Users/sir_c/.proma/agent-workspaces/proma/eedaba80-aff1-4b2e-8dba-21a97cd8f1d7/audit-brief-0256.md`
> 对象：`D:/Codes/proma-patches` 工作区未提交改动（分支 `release-0.13.16-hardening`）+ 已部署的 `D:/Proma-dev`、`D:/Proma-release`（0.25.6）

## 0. Verdict：**pass-with-notes**

- **Blocker：0**。没有安全放行任意 URL、没有破坏官方路由或登录门禁、主进程 `sourceDelegationId` 零改动、profile 修复有效、主会话的所有声明都有磁盘证据支撑。
- **Major：1**（M-A：创建新 Bot 时选用户渠道被静默丢弃 —— V9 漏掉的第 6 处 `openai-codex` 判定，一行可修）。
- **Minor：6**（M-B 安全面硬化、M-C 版本探测失败时静默跳过 V、M-D V 失败文案/临时目录、M-E design.md 与实现漂移、M-F 创建对话框 UX、M-G 路由 provider 未与渠道交叉校验）。
- **能否作为后续基线：可以**。两实例 dist 与「原版 + 当前脚本」逐字节可复现（独立重建后 md5 一致），R/S/T 对 0.23.62 回归与改造前逐字节一致，V 幂等且 22/22 唯一锚定。建议先修 M-A（一行）再提交；下次真实重建是 profile 修复的首次实跑，盯日志。

## 1. 方法与边界

- 全程只读；仓库零写入（唯一写入为本报告）；未运行 `apply-patches.sh` / `apply-patches-multi.sh` 本体；未启停任何 Proma 进程。
- 所有试跑在 `C:/Users/sir_c/AppData/Local/Temp/audit0256/`：原版 0.25.6 来自 `…/Temp/proma-new/app/`（`package.json` = 0.25.6，main.cjs sha256 前缀 `1d2f7531682845c9`）；原版 0.23.62 复用实施者从 `app.asar.disabled` 抽出的 `…/Temp/v024-pristine-02362/`（已独立核验：零补丁标记、`opencode-go-openai` 停用引用 main 3 / runtime 1 / renderer 5，与上游 0.23.62 一致）；「改造前脚本」取 `git show HEAD:`（与 `…/Temp/v024-orig-scripts/` 逐字节相同）。
- 读含 apiKey 的 JSON 只报长度与是否一致，本报告不含任何 key 值或密文片段。

## 2. 逐维度结论

### A. 补丁 V 的正确性与安全性

| # | 结论 | 证据 |
|---|---|---|
| **A1** 锚点唯一性 | ✅ 通过 | 原版 main.cjs：`bot-channel-anchors-0256.json` 的 14 个锚点 + V0 锚点 `// src/main/lib/bot/bot-model-route.ts` 各 count=1（node `split` 计数）；原版 `BotWindow-4duDNWg_.js`：W1–W7 七个锚点各 count=1。原版中 `__promaIsBotChannelRoute` / `__promaIsBotBypassRoute` / `__promaBuildBotChannelModel` / `__promaOwn` / `__pua` / `__instIcon` / `__promaCh` / `PROMA_BOT_CHANNEL_UNLOCK` 均为 0 次。 |
| **A2** 干净副本试跑 | ✅ 通过 | 原版拷贝跑 `patch-bot-channel-unlock.cjs`：`applied=22 skipped=0 failures=0`；再跑：`applied=0 skipped=22 failures=0`，main.cjs / BotWindow sha256 前后相同；`node --check` main.cjs ✓、BotWindow（拷为 .mjs）✓；`smoke-bot-channel-unlock.cjs` **36/36**（对临时副本与两实例部署产物各跑一次，均 36/36）。 |
| **A3-a** `__promaBuildBotChannelModel` 是否真复用 channel-manager | ✅ 是 | 注入体（补丁后 L32637–32651）：`buildModel(sdk, {provider: channel.provider, channelId, channelName, baseUrl, apiKey: decryptApiKey(channel.id), model: route.modelId, sessionId: "bot-"+channel.id})`，不自己拼请求。`buildModel`（L17726）实际读取 `input.provider / sessionId / apiKey / model / baseUrl / channelName / agentTurnId`；前六项全部传入，`agentTurnId` 仅用于 `X-Proma-Agent-Turn-Id` 头（官方路由提示），用户渠道不传等价于普通会话未配置。`decryptApiKey`（L18543）→ `decryptKey(channel.apiKey)`（含补丁 R11 trim）。返回 `{modelRuntime, model}` 与 `openHostedPiSession` L42753 的解构一致。 |
| **A3-b** **V7/V7b safeFetch origin —— 安全评级：低（当前不可达，建议硬化）** | ⚠ 见 M-B | 补丁后 L42733–42737：`let origin2 = codex ? "https://chatgpt.com" : new URL(host4.baseUrl).origin; if (__promaIsBotChannelRoute(route)) { origin2 = 渠道.baseUrl ? new URL(...).origin : void 0 }`；V7b L42742：`if (origin2 !== void 0 && target.origin !== origin2 || target.username || target.password) throw`。**`origin2 === void 0` 的触发条件**：仅当路由是用户渠道 **且** 该渠道 `baseUrl` 为空/缺失。**后果**：`safeFetch` 对该路由放行任意 origin（仍拒绝带用户名密码的 URL）。**但是否可达**：`safeFetch` 在 `openHostedPiSession` 内只被 L42752 的 `buildBotCodexModel(..., safeFetch)` 与 `buildOfficialBotModel(..., safeFetch)` 消费（函数内 `safeFetch` 引用仅 L42739 定义 + L42752 两处），而 V6 三分支把用户渠道路由送入 `__promaBuildBotChannelModel(sdk, route)`，**不传 safeFetch**；用户渠道的请求由 channel-manager `buildModel` 直连渠道 baseUrl（与普通 Agent 会话完全相同，本就不经 safeFetch）。因此「void 0 → 放行任意 origin」在当前构建里是**死代码**，不构成可利用的任意 URL 放行。风险点在于它依赖「V6 分流永不变」这一隐含不变量，属于纵深防御削弱。 |
| **A3-c** V9 五处门禁 + 第 6 处 | ⚠ 见 M-A | 五处（L40940 runBotChat / L64127 authorizeReport / L64157 routines.execute / L64370 taskAction / L59594 quota.blocked）均改为 `__promaIsBotBypassRoute`，用户渠道不再被套餐/积分拦截。`pinOfficialBotModel()` 仅两处调用（L40947、L64159），都在 bypass 分支之后，用户渠道不会被改写回官方。grep 全文 78 行 `openai-codex` 逐个分类：bot 路由区 21 处中 **20 处行为正确**（含 L42730 codex 校验、L42809 onQuota 订阅、L42830 codexFailure、L56308/L57184 错误包装 —— 均为 codex 专属或无害），**1 处遗漏：L64331 `BOT_IPC.create`**（见 M-A）。其余 57 处为 channel-manager / 渲染层 / 模型注册表的 codex 通用代码，与 Bot 门禁无关。 |
| **A3-d** 不该动的边界 | ✅ 均未动 | ① 登录门禁：`BOT_IPC.openWindow` L64205 `if (!getAuthState().isAuthenticated) throw "请先登录 Proma，再打开 Bot。"` 原版与部署件各恰好 1 处；渲染层 `H()` 首行 `if(!t)throw new Error("请先登录 Proma。")` 未动。② 官方路由：`buildOfficialBotModel`（2197 字符）、`buildBotCodexModel`（2115）、`botPiRetry`（3572）函数体与原版 **IDENTICAL**；`canConfigureBotModels` 原逻辑保留为 `PROMA_BOT_CHANNEL_UNLOCK=0` 回退。③ `agent-runtime.cjs`：V 脚本只写 main.cjs 与 BotWindow，V-only 试跑后 runtime 与原版 `cmp` 相同。④ 原版 vs V-only 全文件 `diff`：main.cjs 仅 **16 个 hunk**（+53/−12 行），全部对应 V0–V10；`sourceDelegationId` 11 处原样（见 C11）。 |
| **A4** 渲染层 `a.provider` 来源 | ✅ 主进程给的 | V4 `botModelChannels` 对用户渠道条目输出 `{ id, name, provider: c2.provider, models }`（codex 条目不带 provider）；`botModelChannels` 被 `view2()` 调用 → `botModels.state()` → `BOT_IPC.getModelState` → 渲染层 `v.state.channels` → `Io()` 的 `a.provider`。W3/W4/W5/W6/W7 全部依赖该字段，链路闭合。 |
| **A5** 撞名 | ✅ 无冲突 | 补丁后 main.cjs 声明数：`__promaIsBotChannelRoute` 1、`__promaIsBotBypassRoute` 1、`__promaBuildBotChannelModel` 1、`__promaCh` 1；`__promaOwn` 2 处声明但分属 `botModelChannels()`（L32688）与 `channels()`（L32845）两个函数作用域，合法无冲突；`__promaUserChannel` 是属性名非变量。BotWindow `const __pua` 1 处（在 `.map` 回调内）。`__instIcon` 仅出现在图标补丁（部署件 4 引用 / 1 声明）。原版中这些名字均为 0 次。 |

### B. apply-patches.sh v0.24

| # | 结论 | 证据 |
|---|---|---|
| **B6** 门控与失败处理 | ✅ 正确（两处小瑕疵见 M-C/M-D） | `APP_VERSION` 取自 `$TMPDIR/app/package.json`；`version_ge` 用 `sort -V`。V 块：`if node …; then … else … exit 1; fi`，在 `set -e` 下不被吞。失败时实例目录状态：`apply-patches-multi.sh --rebuild` 先 `rm -rf` 目标再调本脚本，步骤 1 已复制并解包原版、补 zod、初始化 profile，补丁在 `$TMPDIR` 尚未部署 → 「实例目录已被重建为未打补丁的原版（步骤 1 已完成），勿在此状态启动」**属实**。 |
| **B7** **profile 覆盖修复（事故点）** | ✅ 临时 HOME 实测通过 | 从脚本逐字抽出 `for _p in dev pro … done` 块 + 尾随提示行，`HOME` 指向临时目录跑四场景：① pro 已有自定义 `channels.json` → sha256 前后相同（**字节不变**），缺失的 `user-profile.json` 从 `~/.proma` 初始化；② dev 缺 `channels.json` → 从 `~/.proma` 初始化且 `cmp` 相同；③ 重跑 → 五个文件摘要完全一致（幂等）；④ 三处都没有文件 → 不创建、不崩溃、`REACHED-NEXT-STEP`。该块只碰 `~/.proma-{dev,pro}`，从不写 `~/.proma`。**注意**：两份重建日志（19:25 / 19:29）都仍有旧文案「已同步 channels/user-profile 到 ~/.proma-dev + ~/.proma-pro」→ 部署实例是**修复前**脚本建的；修复（脚本 mtime 19:37）尚未在真实重建中实跑，仅由隔离测试覆盖。 |
| **B8** 窗口图标段 | ✅ 正确 | `node -e '…'` JS 体内无单引号，bash 单引号内 `\"` 对 JS 是合法转义；`process.argv[1]` 取路径正确。部署件核对：`getIconPath2` 的 win32 分支 `/* proma-patch:window-icon-by-instance */` 恰好 1 处，`const __instIcon` 1 处，仅 `pro`/`release` 分支到 `icon-<实例>.ico`，其余回落 `return join(resourcesDir, "icon.ico")`（原句保留 1 次）；锚点在原版 count=1；`node --check` 通过；`icon-{dev,pro,release}.ico` + `icon.ico` 四件在位；mac 分支 `.icns` 未动。 |
| **B9** 补丁 U 退役 | ✅ 行为与文档一致（见 M-C） | `version_ge 0.25.6 0.25` → 跳过 U、打 V；`0.23.62` → 跳过 V、打 U（本次独立复跑：U 未测，V 对 0.23.62 原版 `failures=22 exit 1` 且文件未改，证实「不能靠 BotWindow 存在判断」）。`APP_VERSION="0"`：`version_ge "0" 0.25` 为假 → U 照打（锚点 0 次会显式报失败）、V 跳过 —— 保守方向，但见 M-C。 |

### C. R/S/T 双版本锚点

| # | 结论 | 证据 |
|---|---|---|
| **C10** 双版本 + 幂等 | ✅ 全部通过 | 原版 0.25.6 拷贝：R/S **应用 19 / 失败 0**，T **应用 4 / 失败 0**；重跑全跳过、四产物摘要不变。原版 0.23.62 拷贝：R/S **19/0**，T **4/0**；重跑全跳过、摘要不变。**NEW 脚本输出 vs ORIGINAL（git HEAD）脚本输出在 0.23.62 上逐字节相同**（main / agent-runtime / index-DkRldrfi.js `cmp` 均 IDENTICAL），且 sha256 前缀与实施纪要基线一致（`2ef12a22` / `52407cb6` / `101e7e87`）。 |
| **C11** T 的文件定位与 W19 红线 | ✅ 通过 | 原版 0.25.6 主包里 `function LC(e,t){const n=JSON.stringify(e)…` 是 YAML 序列化函数（count=1）；T 脚本改用 `isRelevant()`（含任一候选的完整锚点串或 marker 才处理），T2 走 `DC` 候选，部署件里 YAML `LC` 原样（count=1）。T 脚本唯一的 `writeFileSync` 目标是 `index-*.js`，从不触碰 main.cjs。**主进程 `sourceDelegationId`**：原版 11 处 = 部署件 11 处；原版 vs 部署件全文件 diff 的 40 个 hunk 中含 `sourceDelegationId` 的行 **0** 条。渲染层放宽后残留 16 处只读用法，与 0.23.62 行为一致。 |

### D. 部署产物

| # | 结论 | 证据 |
|---|---|---|
| **D12** 单实例完整性 | ✅ 两实例均通过 | `resources/app/package.json` = 0.25.6；`node_modules/zod` 4.4.3 与 `assets/vendor/zod` 逐字节相同；`node --check` main.cjs / agent-runtime.cjs / index-B5yXCvJP.js / BotWindow / preload.cjs 全过；代表性标记：B(E) bridge 1、E 3 处、I 1、J 1、K 1、L 1、P 1（钩子内 2 引用）、Q 1、补丁 3 一处、R3 main/runtime 各 1、[补丁 S] 2（S1+S3）、R11 1、renderer 仅 index-B5yXCvJP.js 含 opencode-go、R10/S2a 各 1、T1/T2/T3/T4 各 1、V0–V10 各 1（`__promaIsBotBypassRoute(` 6 = 1 定义 + 5 使用）、W1–W7 各 1、图标 marker 1、登录门禁 1、U 标记 0、hydration 守卫 0。插件三件套（proma-dev-patches / proma-mcp-server / tree-engine）与仓库根 **逐字节相同**；`proma-tree-view.js/.css` 与 `release/tree-system-v0.2.2/patch-l/` 逐字节相同；`index.html` 含 link+script；`preload.cjs` 含 `promaTreeIpc`；`app.asar.disabled` 在、`app.asar` 不在。 |
| **D13** 两实例一致 + **可复现性** | ✅ 通过 | md5：main.cjs `f81d75384bcb`、agent-runtime `762dcfc12ba8`、BotWindow `312bd1effb4a`、index `af96e0954531` —— 两实例完全相同。**独立重建**：从原版 0.25.6 出发，逐字重放脚本里的 sed（P/Q/B/E/I/J/K/L/3）→ R/S → V → T → 部署 cp → hydration sed → 步骤 4.6 图标块（原样执行），产物 main.cjs / agent-runtime.cjs / index / BotWindow 与 `D:/Proma-dev` 部署件 **四文件全部 IDENTICAL**（agent-runtime sha256 前缀 `ccaf761c` 与实施纪要一致）。 |

### E. 声明核验（磁盘证据）

| # | 结论 | 证据 |
|---|---|---|
| **E14** 「Bot 走 OpenCode 对话成功」 | ✅ 成立 | `~/.proma-pro/users/5b13…a976/bots/agent/bot_022ce729/model/selection.json`（mtime 19:47:45）：`{"current":{"provider":"opencode-go-openai","channelId":"567d11c9-…","modelId":"deepseek-v4.1-flash"},"previous":{"provider":"proma"}}`。会话 `bots/sessions/bot_022ce729/2026-12-15T11-46-54-282Z_01a27986….jsonl`（6 行）：L2 `model_change` provider=`proma-opencode-go-openai-bot-567d11c9-…` model=`deepseek-v4.1-flash`；L5 user 11:46:54.391Z「只回复两个字：收到」；L6 assistant 11:46:57.965Z（**+3.6s**）provider 同上、`api: openai-completions`、`stopReason: stop`、content「收到」、usage input 7015 / output 3。provider 命名 = `buildModel` 的 `proma-${provider}-${sessionId}`（sessionId=`bot-<channelId>`），api 与补丁 R1 映射一致 → 确为经 channel-manager `buildModel` 走 OpenCode 渠道。jsonl 中「套餐 / 积分 / blocked」0 次。「下拉 8 个模型」：该渠道 `models` 37 个，启用且未封锁 8 个，含 `deepseek-v4.1-flash`。 |
| **E15** 「pro 渠道配置已完整恢复」 | ✅ 成立 | 备份 `D:/_proma-backup-20261215/profile-.proma-pro/channels.json`（v13，6 渠道）vs 现役 `~/.proma-pro/channels.json`（v14，6 渠道）：proma-official / minimax / zhipu-coding / deepseek / xiaomi / opencode-go-openai(567d11c9，baseUrl `https://opencode.ai/zen/go/v1`) 六渠道 id/name/provider/enabled/baseUrl **全部一致**，apiKey 六项**长度相同且逐项相等**（eq=true）。v13→v14 差异：渠道对象新增 `officialCatalogOwner` / `officialCatalogSource` 两个字段，顶层键不变 → 属 0.25.6 schema 迁移，与 CHANGELOG 描述一致。`user-profile.json` 与备份逐字节相同。 |
| **E16** 「共享 profile 未被触碰」 | ✅ 成立 | `~/.proma/channels.json`：5 渠道（proma/minimax/zhipu-coding/deepseek/xiaomi），mtime **18:20:26**，早于 pro 验证时段（19:46–19:47）；`~/.proma-verify` 不存在。事故铁证复核：`~/.proma-dev/channels.json` mtime **19:28:55.06**、5 渠道（= 原版那份），落在 release 重建窗口内，与 results.md 所述完全吻合；pro 的 channels.json 现为 19:35（恢复时间）。 |

### F. 文档

| # | 结论 | 证据 |
|---|---|---|
| **F17** PATCHES.md / CHANGELOG | ✅ 一致（一处设计文档漂移见 M-E） | PATCHES.md：生效 13（B/P/Q/E/I/J/K/L/R/S/T/**V**/3）、废弃 7（+**U**），与脚本行为逐条对得上（≥0.25 跳 U 打 V；<0.25 反之）；V 章节的 V1/V2 描述（`isAuthenticated` / `canConfigureBotModels()`）与**实际脚本**一致。CHANGELOG 对数据事故的描述与磁盘证据一致、未淡化：明确写出「无条件 cp」「OpenCode Go 渠道丢失」「从备份恢复 6/6」，两份重建日志的旧文案可佐证。 |

## 3. 发现清单

### Major

**M-A · 创建新 Bot 时选择的用户渠道模型被静默丢弃（V9 漏掉的第 6 处 codex 判定）**
- 位置：部署件 main.cjs L64330–64331 `BOT_IPC.create`：`const route = choice === void 0 ? void 0 : botModels.bind(owner, choice); return mainBotService.create(owner, input, route?.provider === "openai-codex" ? (dir) => botModels.initialize(dir, route) : void 0);`
- 触发路径（已从渲染层代码确认）：「创建新 Bot」对话框 `nc()` 带模型选择器 `bn`（列出「Proma 官方」+ V4 的渠道/模型），提交时 `promaBots.create(t, input, w)` 把所选 `choice` 传给主进程。用户渠道 `choice` 会通过 `bind`/`validate3`，但因 provider 不是 `openai-codex`，`initialize` 回调不传 → `store.create` L35109 `if (!initialize2) return catalog.create(...)` → 不写 `selection.json` → 新 Bot 回落到官方路由（用户以为选了 OpenCode，实际走官方，可能再撞「需要 Standard 套餐」—— 正是本补丁要消除的东西）。
- 现有验证只覆盖「已有 Bot 上切换模型」（selection.json 的 `previous: {provider: proma}` 证实主会话是创建后再切的），未覆盖创建时选择。
- 影响：功能缺口，非安全问题；workaround 是创建后再切一次模型。
- **修复（一行，建议作为 V11 锚点）**：`route?.provider === "openai-codex"` → `route && route.provider !== "proma"`（或 `__promaIsBotBypassRoute(route)`）。需同步更新 PATCHES.md 的 V9 行（「×6」）并加冒烟断言。

### Minor

**M-B · V7b 在 `origin2 === void 0` 时放行任意 origin —— 纵深防御削弱（风险评级：低）**
- 当前不可达（见 A3-b），但把「拒绝」改成了「允许」，依赖 V6 分流这一隐含不变量。
- 建议：去掉 V7b；V7 在用户渠道无 baseUrl 时把 `origin2` 设为永不匹配的哨兵（如 `"https://proma-patch.invalid"`）或直接 `throw`。这样 `safeFetch` 保持 fail-closed 且不影响用户渠道（它本就不经 safeFetch）。

**M-C · `APP_VERSION` 取不到时静默跳过 V**
- `APP_VERSION="0"` → `version_ge "0" 0.25` 假 → V 以「跳过（目标版本 0 < 0.25）」继续，U 失败也只是 `|| echo`，脚本仍会打印「安装完成」→ 在真实 ≥0.25 目标上会**无 V 却报完成**，绕过了指挥官「V 失败即终止」的意图。触发概率低（asar 必含 package.json；正则要求 `"version": "x.y.z"` 带空格）。
- 建议：`APP_VERSION` 为 `0` 时直接 `exit 1`（版本已是最硬的门控，取不到就不该猜）。

**M-D · V 失败文案在「主进程成功、渲染层失败」子情形不准确；临时目录泄漏**
- `patch-bot-channel-unlock.cjs` 在 main 15/15 时已写回 `$TMPDIR/main-patched.cjs`，随后 W1–W7 失败才 exit 1；`apply-patches.sh` 的提示「main.cjs 未写回」在该子情形不实（部署无后果，因 cp 在步骤 4）。另外 `exit 1` 跳过步骤 6 的 `rm -rf "$TMPDIR"`。
- 建议：文案改为「未部署」；`trap 'rm -rf "$TMPDIR"' EXIT`。

**M-E · design.md 与实现漂移**
- design §3.1：V1 `return true`、V2 `allowed: () => true`、「V8 不打」、渲染层 3 处（18 处）；实际：V1 `return getAuthState().isAuthenticated`、V2 `allowed: () => canConfigureBotModels()`（**比设计更保守，是好事**）、新增 V7b、渲染层 7 处（22 处）。PATCHES.md/CHANGELOG 已按实现写，仅 design.md 未回写。
- 建议：在 design.md 追加「实现裁决」小节记录偏离与理由，避免下次有人按 design 复核时误判。

**M-F · 创建对话框 UX 回归**
- V1/V2 之后 `botModels.state()` 对所有已登录用户非 null → `nc()` 的可提交条件变成 `!!w && js(...)`；W3 又禁止唯一用户渠道触发自动选型 → 用户必须先打开选择器点一个（哪怕是「Proma 官方」）才能提交，0.25.6 原版普通用户无需此步；无 codex 且无启用用户渠道的账号同样要点一次「Proma 官方」。与 M-A 同一处代码，修 M-A 时可一并评估是否给用户渠道也做自动选型。

**M-G · 路由 `provider` 未与渠道 `provider` 交叉校验（加固建议）**
- V3 只要求 `provider ∉ {proma, openai-codex}` + `isId`；`validate3` 只核对 channelId/modelId 在列表中；`__promaBuildBotChannelModel` 用的是 `channel.provider`（忽略 `route.provider`）。伪造 `provider` 字符串只能影响显示/比较，不能越权用别的渠道（仍限本人已启用渠道），非漏洞。
- 建议：`__promaBuildBotChannelModel` 加一句 `if (channel.provider !== route.provider) throw …`。

### 信息项（无需处理）
- `select()` L32770 的 `sameModel` 只对 codex 比较 channelId+modelId，其余只比 provider：用户渠道下切换同 provider 的不同模型不刷新 `previous`（与官方路由行为一致，「切回上一模型」指向不变）。V10 的 `sameBotModelRoute` 已正确用于 `join`/`steer`（L59603/L59758）。
- L42809 `onQuota` 订阅对用户渠道仍安装：仅当错误文本含 `proma_quota_exceeded` 才触发 `onQuota("model")`，HTTP 402 / `insufficient_quota` 只把错误改写为通用「模型服务拒绝了请求」，可接受。
- `assertActive2`（L42724）对用户渠道照常执行：信号中止 + 登录身份/revision 复核，账号切换即中止会话。

## 4. 对「能否作为后续基线」的判断

**可以**，理由：(1) 部署件 = 原版 + 当前脚本的确定性输出（四文件逐字节复现），不存在「手工热补丁与脚本不一致」的隐患（W4–W7 虽在重建后补入，但与当前脚本输出一致）；(2) R/S/T 对 0.23.62 与改造前逐字节等价，回滚到旧备份仍可用；(3) V 锚点 22/22 唯一、幂等、冒烟 36/36，失败路径 `exit 1` 不静默；(4) 安全边界（登录门禁 / 官方路由 / agent-runtime / 主进程 sourceDelegationId）均有逐字节证据未动；(5) 主会话全部关键声明有磁盘证据。

**提交前建议**：修 M-A（一行 + PATCHES.md 的 V9 行 + 一条冒烟断言），顺手处理 M-C（两行）。M-B/M-D/M-E/M-G 可放入下轮。**下次真实重建**是 profile 修复（B7）的首次实跑：确认日志出现「~/.proma-pro/channels.json 已存在，保留不覆盖」且不再出现「已同步 channels/user-profile」；重建后用 `smoke-bot-channel-unlock.cjs` 对两实例 main.cjs 各跑一次并与本报告 §D 的 md5 对照。

## 附录：关键命令与中间值

```text
原版 0.25.6 main.cjs sha256 前缀  1d2f7531682845c9
V-only（临时副本）main.cjs sha256  6a1d5727b5767c05 ；BotWindow fa52c18aa21fa5f1
V on 0.25.6：applied=22 failures=0 → 再跑 skipped=22 → node --check OK → smoke 36/36
V on 0.23.62 原版：applied=0 failures=22 exit=1，文件未改
R/S+T on 0.25.6 原版：19/0 + 4/0；重跑 0+19跳过 / 0+4跳过；摘要不变
R/S+T on 0.23.62 原版：19/0 + 4/0；NEW==ORIGINAL（HEAD）逐字节相同
  sha256 前缀 main 2ef12a222c496073 / runtime 52407cb66351e46d / index 101e7e87bc256ed6
部署件（两实例相同）md5：main f81d75384bcb / runtime 762dcfc12ba8 / BotWindow 312bd1effb4a / index af96e0954531
独立重建（sed 重放 + R/S + V + T + 4.6 图标块）→ 与 D:/Proma-dev 四文件 cmp IDENTICAL
原版 vs 部署件 main.cjs diff：40 hunk，含 sourceDelegationId 的行 0；sourceDelegationId 11 = 11
profile 修复四场景：字节不变 ✓ / 初始化 ✓ / 幂等 ✓ / 空环境不崩 ✓
重建日志：rebuild-dev 19:25、rebuild-release 19:29 均含旧文案「已同步 channels/user-profile …」（修复前脚本）
修复脚本 mtime 19:37；~/.proma-dev/channels.json mtime 19:28:55.06（事故铁证）
selection.json 19:47:45 = opencode-go-openai / 567d11c9 / deepseek-v4.1-flash；jsonl 19:46:54→19:46:57 回复「收到」
channels.json：备份 v13 6 渠道 = 现役 v14 6 渠道（六字段一致，apiKey 长度相同且相等）
~/.proma/channels.json 5 渠道 mtime 18:20:26；~/.proma-verify 不存在
临时产物：C:/Users/sir_c/AppData/Local/Temp/audit0256/（可删）
```

---

# 增量复核（修订后）

> 2026-12-15 22:05–22:20 ｜ 同一审计员，只读增量审计。对象 = 仓库未提交改动（V 脚本 23 处 / 锚点表 / 冒烟 / `apply-patches.sh` M-C·M-D / 文档）+ 两实例部署件 + `D:/_proma-backup-20261215/trial-instance`（只读参考）。
> 硬约束遵守：pro 实例运行中且用户正在 Bot 窗口对话 —— 未启停任何进程、未运行 `apply-patches.sh`（含指向临时目录）、未连接 9334/9335、未做界面自动化；试跑全部在 `$TEMP/audit0256-r2/` 的文件拷贝上；`trial-instance` 只读未动。

## R0. 最终 verdict：**pass-with-notes**（可提交入库作为基线）

- Blocker **0**；Major **0**（上轮 M-A 已闭环，见 R1）；Minor **2 新增**（N-1 / N-2，均非阻断）；上轮 6 个 minor 中 5 个已处理，1 个降为信息项。
- 结论：**可以提交入库作为后续基线**。两实例 `main.cjs` / `BotWindow-*.js` 与 `trial-instance` 逐字节相同，其余 dist 文件与上轮记录的 md5 一致（未被改动）；从原版重放 sed + R/S + V + T + 图标块得到的四个文件与两实例部署件 **逐字节相同**（可复现性保持）。

## R1. M-A 闭环（新建 Bot 选用户渠道是否真落盘）——✅ 闭环

| 环节 | 部署件证据 | 结论 |
|---|---|---|
| `BOT_IPC.create`（V11） | L64336–64337：`const route = choice === void 0 ? void 0 : botModels.bind(owner, choice); return mainBotService.create(owner, input, __promaIsBotBypassRoute(route) ? (dir) => botModels.initialize(dir, route) : void 0);` | 用户渠道 → `__promaIsBotChannelRoute` → true → 传 `initialize`。`choice === undefined` / `{provider:"proma"}` 时 `__promaIsBotBypassRoute` 为 false → `void 0`（与上游一致，官方新 Bot 不写 selection.json）。 |
| `bind` → `validate3`（V5） | L32725–32739：先按 channelId/modelId 在 `botModelChannels` 里找到 model（找不到抛 `unavailable2`），再 `__promaIsBotChannelRoute(route)` 分支：`__promaChEntry = botModelChannels(host4.channels()).find(id)`，`provider` 不等抛 `unavailable2`，否则 `return route` | 路由 provider 与渠道 provider 交叉校验生效（M-G）。 |
| `mainBotService.create` | L59710–59711 原样：`{ bot: store.create(ownerId, input, initialize2), preview }` | 未动。 |
| `store.create` | L35112–35121 原样：有 `initialize2` 时 `staged.create` → `initialize2(botDirs(accountRoot(ownerId), bot.id).agentDir)` → `storage.write` | `botDirs(...).agentDir` 与 `store.dirs(owner, bot).agentDir`（L35207–35210）同一函数 → `route()` 读的就是这个目录。 |
| `botModels.initialize` → `save` | L32761 `initialize(dir, current2) { save(dir, { current: current2 }); }`；L32753–32756 `save` 先 `mkdirSync(dirname, {recursive:true, mode:448})` 再 `writePrivateFileAtomic` | 新 Bot 的 `agentDir/model/` 不存在也能落盘。 |
| 首轮对话路由来源 | `startChat` L64234 `route = canConfigureBotModels() ? botModels.route(owner, dir) : void 0` → `route()` L32764–32768 `readSelection(dir).current` → `validate3` → **原样返回存储的用户渠道路由**；`runBotChat` L40940 `__promaIsBotBypassRoute(route)` → `run2(route)` 不经 `pinOfficial` | 四个 `startChat` 调用者（用户消息 L64367 / introduce L64466 / 远程 send L64266 / remind L64301）全部经此链，**没有任何路径让新 Bot 首轮回落官方**。 |
| 自我介绍 | 渲染层 `needsIntroduction && Ql(j,N) → Ft → promaBots.introduce(botId)`（不带路由参数）→ 主进程 `BOT_IPC.introduce` 走 `startChat` → 同一条路由链 | 新 Bot 的自我介绍也走 selection.json 里的用户渠道。 |
| `readSelection` 兜底 | L32709–32718：`selection.json` 不存在且 `agentDir/model` 也不存在 → `{current: official}` → 官方；`agentDir` 存在但 `model/` 缺失 → `null` → `route()` 抛 `invalid` | 前者是「未选模型/选了官方」的正常路径；后者只在手工删 `model/` 时出现，与补丁无关。 |

- 走查结论：**V11 把上游「只给 codex 传 initialize」的单点判定扩成 bypass 判定后，链路 `create → bind/validate3 → store.create → initialize2 → botModels.initialize → save → selection.json` 对用户渠道完整闭合**；之后每一轮（含 introduce）都从 selection.json 读回同一用户渠道。实机未操作（用户正在用 Bot），results.md 已如实标注 ⚠️。
- 渲染层配合：创建框 `nc()` 的 `So(v.state)` 自动选型（W3）只在「**恰好一个渠道且它是用户渠道**」时生效；有 ≥2 个渠道时仍需手选（与上游 codex 用户行为一致）。`I`（可提交）= `!!w && js(v.state, w)`，手选或自动选后即可提交。

## R2. 修订文本审读

| 项 | 结论 | 证据 |
|---|---|---|
| V5 | ✅ 正确 | 如 R1；`__promaChEntry` 作用域在 `if` 块内，声明 1 次（引用 3 次）；原版中该名字 0 次。codex 路由不进入该分支（`__promaIsBotChannelRoute` 为 false），`accountId`/`assertCodexAccount`/`accountKey` 原文不动。 |
| V7 + V7b 移除 | ✅ fail-closed 恢复 | L42739–42743：`let origin2 = …; if (__promaIsBotChannelRoute(route)) { const __promaCh = getChannelById(route.channelId); if (__promaCh?.baseUrl) origin2 = new URL(__promaCh.baseUrl).origin; }`；L42748 `if (target.origin !== origin2 || target.username || target.password) throw …` **与原版字面相同**（两实例各 count=1；`origin2 !== void 0 &&` 残留 0）。无 baseUrl 时 `origin2` 保持官方 host 的 origin → 跨 origin 仍被拒。 |
| V11 | ✅ 正确 | R1。`__promaIsBotBypassRoute(undefined)` → `undefined?.provider === "openai-codex"` → false，不抛错。 |
| V12 | ✅ 语义正确、无回归 | 抽出部署件 L32776 的表达式与上游原表达式在同一组输入上对比：10 组中 9 组**结果相同**（官方↔官方、官方↔codex、codex↔codex 同模型/换速度 全部 parity）；唯一差异是「用户渠道→同渠道不同模型」：新 = false（`previous` 更新为旧模型），上游逻辑 = true（`previous` 不更新，切回上一模型失效）—— 这正是 V12 要修的。`old` 为 `undefined` 时（`readSelection` 返回 null 的情形）`__promaIsBotChannelRoute(undefined)` 为 false、`old?.current.provider` 短路为 `undefined` → 走 `undefined === current2.provider` → false，不抛错。 |
| W3 | ✅ 正确 | `function So({channels:t}){const s=t.length===1?t[0]:void 0;if(s&&s.provider)return s.models.length?{provider:s.provider,channelId:s.id,modelId:s.models[0].id}:void 0;const r=…find(hn);if(s&&r)return{provider:"openai-codex",…}}`。codex 条目（V4 不带 `provider`）→ `s.provider` 为 `undefined` → 走上游分支，astra 自动选型不变（冒烟「单 codex → 仍选 astra」）。多渠道 → `undefined`。 |
| 撞名 | ✅ 无 | 部署件声明数：`__promaChEntry` 1、`__promaCh` 1、`__promaOwn` 2（两个函数作用域）、`__promaIsBotBypassRoute` 1、`__promaIsBotChannelRoute` 1、`__promaBuildBotChannelModel` 1；BotWindow `__pua` 1；原版中全部 0 次。 |
| 官方 / codex 行为 | ✅ 未动 | `buildOfficialBotModel`（2197）、`buildBotCodexModel`（2115）、`botPiRetry`（3572）、`openPiSession`（95）、`desktopHost`（1949）函数体与原版 IDENTICAL；登录门禁 1 处原样；原版 vs 部署件 main.cjs diff 41 hunk，含 `sourceDelegationId` 的行 0（11 = 11）。 |
| 锚点表 | ✅ 可复现 | 15 个 main 锚点（V1–V7 / V9a–e / V10–V12，无 V7b）在原版各 count=1；用 `gen-bot-anchors.cjs` 对原版重新生成，与仓库 JSON **逐字节相同**。 |

## R3. 试跑（`$TEMP/audit0256-r2/v`，原版拷贝）

- V run #1：`applied=23 skipped=0 failures=0`（main 16 + W1–W7）；run #2：`applied=0 skipped=23 failures=0`，main.cjs / BotWindow sha256 前后相同。
- `node --check` main.cjs ✓、BotWindow ✓；两实例部署件 main.cjs `node --check` ✓。
- 冒烟：main + BotWindow **54/54**（临时副本）；main-only **38/38**；两实例部署件各 **54/54**。
- 断言有效性：① 补丁后 main + **原版** BotWindow → `pass=46 fail=8`（前置 W3 / So / js / vr / W4–W7 全 FAIL）exit 1；② **上轮 22 处版本**的 main + BotWindow → `pass=47 fail=7`（V5 / V11 / V12 / V7 / V7-fail-closed / W3 全 FAIL）exit 1；③ 原版 main → `cut()` 找不到补丁后函数体即抛错 exit 1（主进程部分是「补丁后断言」，对原版不产出逐项 FAIL，但退出码正确）。
- V 对 0.23.62 原版：上轮已证 `failures exit 1 且文件未改`，本轮锚点新增 V11/V12 仍为 0.25.6 文本，行为不变（apply-patches.sh 的 `< 0.25` 门控不调用它）。

## R4. apply-patches.sh 片段（stub 测试，未跑整脚本）

| 项 | 结论 | 证据 |
|---|---|---|
| M-C 版本守卫 | ✅ 正确 | 逐字抽出 `APP_VERSION=` / `version_ge` / 守卫块，用临时 `package.json` 测四路径：真实 0.25.6 → `目标版本: 0.25.6` 继续；无 version 字段 / 文件不存在 / `"version":"0.25.6"`（正则要求冒号后有空格）→ 三行 `!!!` + `exit 1`。`version_ge` 边界：0.25.6/1.0/0.25/0.250 ≥ 0.25 → true；0.24.9/0.23.62 → false。守卫位于步骤 2 末尾、任何补丁之前，`exit 1` 时 `$TMPDIR/main-patched.cjs` 刚拷贝、未打补丁、未部署。 |
| M-D 失败文案 | ✅ 如实 | 文案改为「main.cjs / 渲染层可能只改了一半」。实测子情形：main 16/16 成功、渲染层 W1 锚点破坏 → 脚本 `applied=22 failures=1 exit 1` 且 **main.cjs 已写回** → 新文案准确；上轮「main.cjs 未写回」的不实描述已消除。 |
| 仍开放（信息项） | — | `exit 1` 路径不清理 `$TMPDIR`（脚本无 `trap`，`rm -rf "$TMPDIR"` 只在步骤 6）；V 失败时 `$TMPDIR` 会残留一个 `proma-patch-<pid>` 目录（临时目录，无副作用）。补丁 V 输出打印 `$TMPDIR/main-patched.cjs` 绝对路径（deploy-trial.log L75）—— 本机临时路径，非缺陷。 |

## R5. 部署件一致性与可复现性

| 项 | 结论 | 证据 |
|---|---|---|
| 热替换文件 vs trial-instance | ✅ 逐字节相同 | `main.cjs` md5 `551574184b12`（dev = release = trial）；`BotWindow-4duDNWg_.js` md5 `4c99888cfdc1`（dev = release = trial）。 |
| 其余 dist 文件未动 | ✅ | `agent-runtime.cjs` `762dcfc12ba8`、`index-B5yXCvJP.js` `af96e0954531` —— 与上轮记录相同；preload / preview-runtime / terminal-runtime / directory-watch-worker / html-package-worker / 插件三件套 / index.html / tree-view js+css / icon.ico 与 trial 逐一 md5 相同；`renderer/assets` 780 = 780 文件，`diff -rq` 无差异；dist 顶层清单相同。 |
| 从原版重放 | ✅ 逐字节复现 | `$TEMP/audit0256-r2/recon`：原版 → 逐字重放脚本中 9 条 sed（P/Q/B/E/I/J/K/L/3）→ R/S 19/0 → V 23/0 → T 4/0 → 部署 cp → hydration sed → 步骤 4.6 图标块原样执行 → 与 `D:/Proma-dev`、`D:/Proma-release` 的 main.cjs / agent-runtime.cjs / index / BotWindow 四文件 **全部 IDENTICAL**；trial-instance 的 main.cjs / BotWindow 也与重放产物相同。 |
| 语法 / 冒烟 | ✅ | 两实例 main.cjs `node --check` ✓；冒烟 54/54 × 2。 |

## R6. profile 修复的真实运行证据

- `deploy-trial.log`（21:59）：「已存在，保留不覆盖」**4 条**（dev/pro × channels.json/user-profile.json），「已同步 channels/user-profile」（旧行为）**0 条**，「已从 ~/.proma 初始化」0 条（文件都已存在，符合预期）。
- 三个 `channels.json` md5 前 12 位：pro `6ba3aa5546c5`（mtime 19:35，恢复时间）、dev `871cc598149c`（19:28:55，事故时刻，内容 = 原版那份）、`.proma` `871cc598149c`（18:20:26）—— **与给定值一致**，部署后未被改写；pro 仍 v14 / 6 渠道 / OpenCode enabled / key 长度 112。
- `user-profile.json` 三份 md5 相同（`0ae04c1235a6`，仅 userName/avatar）；pro 的 mtime 22:01:45 晚于部署（21:59:39），是运行中的 pro 实例自己写的，内容未变。
- 结论：**上轮「修复尚未在真实重建中实跑」的保留意见已解除**——完整部署链真实运行一次，四个文件全部保留。

## R7. 文档一致性

| 文档 | 结论 | 证据 |
|---|---|---|
| PATCHES.md | ✅ 对齐 | 「23 处：main.cjs 16 + 渲染层 7」两处一致；表内 V5/V7/V11/V12/W3 描述与脚本实际替换文本逐条相符；V7b 不再出现；规范第 11 条如实记录「54 项断言全绿仍找出 1 个 major」。 |
| CHANGELOG.md | ✅ | V 条目更新为 23 处并写明审计后补漏 V11 / V5 / V12 / W3。 |
| design.md §8 | ✅ | 「实施后修订」逐条列出与 §3 原设计的差异（V1/V2 更保守、V7b 移除、18→23、渲染层、部署方式），与实现一致（M-E 闭环）。 |
| results.md | ✅ 如实、无过度宣称 | 「实机验证的当前状态」把 **新建 Bot 选 OpenCode（V11）** 与 **同渠道切模型后切回上一模型（V12）** 明确标为 ⚠️「仅代码走查 + 落点断言，未做实机操作」并给出验法；对 21:58 pro 退出 / 调试端口 9334 的说明与时间线自洽（selection.json 与会话 jsonl 仍为 OpenCode 路由，用户 22:04 的对话走 `proma-opencode-go-openai-bot-…` / `openai-completions`，19 行无套餐/积分拦截）。 |
| 一处历史表述 | 信息 | results.md 的 release 隔离验证段仍写「补丁 V 22 处全在位」—— 那是第二次部署**之前**的验证记录（当时确为 22 处），后文已说明「第二次部署后未再启动 release」。不算错误，但建议改为「（当时 22 处）」以免误读。 |

## R8. 上轮 minor 状态

| 上轮 | 状态 | 证据 |
|---|---|---|
| M-A（major）新建 Bot 丢路由 | ✅ 已修（V11） | R1。 |
| M-B V7b 放行 | ✅ 已修 | V7b 移除，safeFetch 字面恢复原版（R2）。 |
| M-C 版本取不到静默跳过 | ✅ 已修 | 四路径 stub 测试 exit 1（R4）。 |
| M-D 失败文案 | ✅ 已修 | 文案如实；`$TMPDIR` 残留降为信息项。 |
| M-E design 漂移 | ✅ 已修 | §8。 |
| M-F 创建框 UX | ✅ 已修 | W3 自动选型（R2）；≥2 渠道仍需手选属上游行为。 |
| M-G provider 交叉校验 | ✅ 已修 | V5。 |

## R9. 新增问题

**Minor**

- **N-1 · `smoke-bot-channel-unlock.cjs` 对原版 main.cjs 是「抛错」而非「逐项 FAIL」**。`cut("function botModelChannels(channels) {", "return [...codex, ...__promaOwn];\n}")` 在原版上 `end not found` 直接 throw，退出码虽为 1，但日志里没有任何 FAIL 行 —— 若有人把它当作「打没打上」的检测器，输出不直观。建议：`cut()` 找不到时记一条 `t("前置：补丁 V 已打", false)` 再继续，或显式打印「文件未打补丁 V」。非阻断。
- **N-2 · results.md 历史段落「补丁 V 22 处全在位」未标注时点**（见 R7）。建议改为「（第二次部署前，22 处）」。非阻断。

**信息项（无需处理）**
- V12 的 `previous` 现在对用户渠道也随模型切换更新；「切回上一模型」在 OpenCode A ↔ OpenCode B ↔ 官方 三步后的指向与 codex 路由一致（上一次不同的模型）。
- 用户渠道下 `select()` 的 `sameModel` 判定改为 `sameBotModelRoute`，与 `join`/`steer`（L59609 / L59764）用的同一函数 —— 语义同源，不是另一套比较逻辑。
- `apply-patches.sh` 版本正则 `"version": "[0-9.]*"` 要求冒号后一个空格；asar 内 `package.json` 是 npm 标准格式（带空格），当前安全；若上游改为压缩 JSON，守卫会**终止**而非误判（M-C 的保守方向正确）。

## R10. 最终判断

- **verdict：pass-with-notes**（0 blocker / 0 major / 2 minor）。
- **可以提交入库作为基线**：部署件 = 原版 + 当前脚本的确定性输出（逐字节复现）；V 23/23 唯一锚定、幂等、冒烟 54/54；R/S/T 对 0.23.62 回归与改造前逐字节一致（上轮已证，本轮未改这三者）；安全边界（登录门禁 / 官方路由 / agent-runtime / 主进程 `sourceDelegationId` / safeFetch fail-closed）均有逐字节证据未动；profile 修复已在真实部署链中生效。
- 入库后建议顺手做的两件小事：① N-1 / N-2 两个文案级修正；② 用户方便时在 pro 上做一次「新建 Bot → 选 OpenCode」（验法已写在 results.md），把 V11 从「代码走查」升级为「实机验证」。

```text
本轮关键值
V on pristine copy: applied=23 → skipped=23 → node --check OK → smoke 54/54（main-only 38/38）
negative: patched main + pristine BotWindow → 46/8 FAIL exit 1；last-round(22) files → 47/7 FAIL exit 1
deployed md5: main 551574184b12 / BotWindow 4c99888cfdc1 / agent-runtime 762dcfc12ba8 / index af96e0954531（dev = release = trial）
replay (sed+R/S+V+T+icon) → 4 files IDENTICAL vs dev & release & trial
safeFetch literal restored: count 1 (pristine 1); V7b residue 0
identifiers: __promaChEntry 1 / __promaCh 1 / __promaOwn 2(scoped) / __pua 1 ; pristine 0
M-C stub: 0.25.6 → continue; no-version / no-file / no-space → exit 1 ; version_ge boundary OK
deploy-trial.log: 保留不覆盖 ×4, 已同步 ×0 ; channels.json md5 pro 6ba3aa5546c5 / dev 871cc598149c / .proma 871cc598149c
temp artifacts: C:/Users/sir_c/AppData/Local/Temp/audit0256-r2/（可删）
```
