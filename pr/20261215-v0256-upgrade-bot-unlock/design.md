# 设计 — 0.25.6 升级 + 补丁 V（BOT 渠道解绑）+ 补丁 U 退役

> 日期：2026-12-15 ｜ 状态：已裁决（用户指令：升级 release/pro 到最新 + 解除 BOT 只能用官方渠道的限制，重点 OpenCode）
> 侦察报告：`C:/Users/sir_c/.proma/agent-workspaces/proma/eedaba80-aff1-4b2e-8dba-21a97cd8f1d7/recon-0256.md`
> 注：侦察报告的行号有 ±18 偏移，本文行号/锚点均已由主会话在 `/tmp/proma-new/app/dist` 上**逐条复核**（`node` 精确计数 = 1）。

## 1. 背景与根因

原版 `D:/Proma` 今日更新到 **0.25.6**；release（`D:/Proma-release`）与 pro（`D:/Proma-dev`）仍是 0.23.62 + 13 个补丁。

BOT 不走普通 Agent 的模型链路（`channels.json → createAgentSession → buildModel`），而是用一套**独立模型路由** `BotModelRoute`：

```
BotWindow → promaBots.* IPC → botModels.route(owner, dir)
  → runBotChat({ route })            （套餐/积分门禁）
  → openHostedPiSession(deps, host)  （真正建 pi 会话）
       route.provider === "openai-codex" ? buildBotCodexModel(...) : buildOfficialBotModel(...)
       safeFetch 按 origin 白名单兜底
```

`parseBotModelRoute` 只认两种形态：`{provider:"proma"}`（官方）和 `{provider:"openai-codex", channelId, modelId, speed}`（ChatGPT 订阅，且仅登录用户 SHA-256 指纹等于硬编码值时可用）。普通用户 `canConfigureBotModels()` 恒 false → 路由被改写成官方 → 用登录 systemKey 请求硬编码的 `api.proma.cool`。

**结论：现有补丁 R（渠道层）对 BOT 完全无效**——R 让 OpenCode 渠道能存在于 channels.json，但 BOT 从不读它。两层都要打。

## 2. 目标 / 非目标

**目标**
1. release、pro 重建到 0.25.6，既有 12 个补丁全部重新生效。
2. BOT 的模型下拉列出用户自己的渠道（OpenCode Go 等），选中后 BOT 会话真实走该渠道。

**非目标（不动）**
- 不动 `BOT_IPC.openWindow` 的登录门禁：Bot 身份、会话目录 `~/.proma/bots/<owner>/…`、`assertActive2` 的账号复核全绑登录账号，去掉会连锁失效。
- 不改官方路由（`provider:"proma"`）任何行为。
- 不动 `agent-runtime.cjs`（BOT 代码全在 main.cjs，runtime 零门禁）。
- 不碰原版 `D:/Proma`。

## 3. 方案：新增第三种路由形态「用户渠道」

引入 `{ provider: <渠道 provider>, channelId, modelId }`（无 `speed` / `accountKey`），判定函数 `__promaIsBotChannelRoute(route) = route && route.provider !== "proma" && route.provider !== "openai-codex"`。

### 3.1 main.cjs 改动（补丁 V，脚本 `assets/patch-bot-channel-unlock.cjs`）

| # | 锚点（已验证唯一） | 改法 |
|---|---|---|
| V1 | `function canConfigureBotModels() {` 函数体 | 首行插 `if (process.env.PROMA_BOT_CHANNEL_UNLOCK !== "0") return true;` —— 一处放开 6 处引用（3 路由入口 + 菜单 + host） |
| V2 | `allowed: (ownerId) => canConfigureBotModels() && getAuthState().user?.id === ownerId && getSettings().botCustomModelEnabled === true,\n      channels: listCodexChannels,` | `allowed: () => true`；`channels: () => [...listCodexChannels(), ...listChannels().filter(用户渠道)]` |
| V3 | `parseBotModelRoute` 的 `if (provider !== "openai-codex" \|\| !isId(channelId) …` 行之前 | 插入通用形态放行：`if (provider !== "proma" && provider !== "openai-codex" && isId(provider) && isId(channelId) && isId(modelId) && speed === void 0 && accountKey === void 0) return { provider, channelId, modelId };` |
| V4 | `botModelChannels` 的 `return channels.filter((c2) => c2.provider === "openai-codex" && c2.enabled && !c2.baseUrl?.trim()).flatMap(…` | 整个函数体替换：codex 渠道保留原过滤；其它 `enabled && !official` 渠道列出 `models.filter(m => m.enabled)`，条目带 `userChannel: true` |
| V5 | `validate3`：`const model = botModelChannels(host4.channels()).find(…)?.models.find((m) => m.id === route.modelId);\n    if (!model \|\| route.speed === "fast" && !model.fast) throw new Error(unavailable2);\n    const accountId = host4.accountId(route.channelId);` | 在 `const accountId` 前插入 `if (__promaIsBotChannelRoute(route)) return route;`（跳过 codex 账号校验） |
| V6 | `const selected = route?.provider === "openai-codex" ? await buildBotCodexModel(...) : await buildOfficialBotModel(...);` | 改三分支，新增 `await __promaBuildBotChannelModel(sdk, route)` |
| V7 | `const origin2 = route?.provider === "openai-codex" ? "https://chatgpt.com" : new URL(host4.baseUrl).origin;` | 末尾追加：`const __promaBotChannelOrigin = __promaIsBotChannelRoute(route) ? new URL(getChannelById(route.channelId).baseUrl).origin : void 0; if (__promaBotChannelOrigin) origin2 = __promaBotChannelOrigin;`（origin2 需从 const 改 let：把锚点里的 `const origin2` 一并替换为 `let origin2`） |
| V8 | `if (target.origin !== origin2 || target.username || target.password)` | `if (target.origin !== origin2 && !(await __promaBotFetchOriginOk(target)) || …)` —— 简化为：safeFetch 内对用户渠道路由放行 **该渠道 baseUrl 的 origin**。实现上 V7 已把 origin2 设成渠道 origin，一般无需改 V8；保留 V8 仅作防御（origin2 为 void 0 时直接放行 http(s)）。**决定：V8 不打**，减少面。 |
| V9 | 积分门禁 ×5：`if (route?.provider === "openai-codex") {\n    assertCurrent();\n    return run2(route);`（runBotChat）等 | 每处把 `=== "openai-codex"` 的判定扩成「codex 或用户渠道」。统一做法：把这 5 处的 `route?.provider === "openai-codex"` / `!== "openai-codex"` 改写为先算 `const __isUser = __promaIsBotChannelRoute(route)`，再 `(__isUser || route?.provider === "openai-codex")`。逐处锚点见实现脚本。 |
| V10 | 注入两个 helper（放在 `// src/main/lib/bot/bot-model-route.ts` 之前） | `__promaIsBotChannelRoute`、`__promaBuildBotChannelModel`（见 3.3） |

### 3.2 为什么 V9 的 5 处都要改

`runBotChat`、例行汇报（2 处）、任务动作、quota 判定都用 `provider !== "openai-codex"` 当作「这是官方路由，要走套餐/积分」。用户渠道路由若不加入，会在首次发消息时被「请检查官方套餐和可用积分」拦下，或被 `pinOfficialBotModel()` 改写回官方。

### 3.3 `__promaBuildBotChannelModel` —— 与普通 Agent 同源

```js
async function __promaBuildBotChannelModel(sdk, route) {
  const channel = getChannelById(route.channelId);
  if (!channel || channel.enabled === false) throw new Error("Bot 渠道不可用，请在 Proma 渠道设置中重新启用。");
  const built = await buildModel(sdk, {
    provider: channel.provider, channelId: channel.id, channelName: channel.name,
    baseUrl: channel.baseUrl, apiKey: decryptApiKey(channel.id),
    model: route.modelId, sessionId: `bot-${channel.id}`,
  });
  return { modelRuntime: built.modelRuntime, model: built.model };
}
```

- 复用 channel-manager 的 `buildModel`（M:17726）与 `decryptApiKey`（M:18543，已含补丁 R11 的 trim）→ OpenCode 协议头、`x-opencode-session` 等与普通会话完全一致。
- `buildModel` 入参字段以其实际读取为准：`provider / apiKey / model / baseUrl / sessionId / channelName`（已核对函数体）。
- `assertActive2()` 仍在 `safeFetch` 每次请求前执行（账号切换即中止），安全语义不变。

### 3.4 渲染层（`BotWindow-*.js`）

| 锚点 | 改法 |
|---|---|
| `function js(t,s){if(s.provider==="proma")return!0;const r=pn(t,s);return!!r&&(s.speed==="standard"\|\|r.fast)}` | `…return!!r&&(s.speed===void 0\|\|s.speed==="standard"\|\|r.fast)` |
| `function vr(t,s){var r;return s.provider==="proma"?"Proma 官方":\`${((r=pn(t,s))==null?void 0:r.name)\|\|s.modelId} · ${s.speed==="fast"?"快速":"标准"}`}` | speed 为 undefined 时不显示「· 标准」：模板串改为 `${s.speed?" · "+(s.speed==="fast"?"快速":"标准"):""}` |
| `So()` 自动选 `gpt-6.3-astra`：`return{provider:"openai-codex",channelId:s.id,modelId:r.id,speed:…}` | 仅当唯一渠道是 codex 时才生效；V4 给用户渠道条目加了 `userChannel` 字段，把 `So` 的 `const s=t.length===1?t[0]:void 0` 改为 `const s=t.length===1&&!t[0].userChannel?t[0]:void 0`，防止「只有一个 OpenCode 渠道」时被误判 |

文件名带 hash（`BotWindow-4duDNWg_.js`），脚本按 `BotWindow-*.js` glob 定位。

## 4. 升级适配（apply-patches.sh v0.24）

### 4.1 改名锚点（3 个脚本）

| 脚本 | 旧锚点 | 新锚点（0.25.6） |
|---|---|---|
| patch-opencode S1 | `enabled: id === PROMA_OFFICIAL_CHANNEL_ID ? true : input.enabled ?? existing.enabled,` | `enabled: id2 === PROMA_OFFICIAL_CHANNEL_ID ? true : input.enabled ?? existing.enabled,` |
| patch-opencode R10 | `…??moe.anthropic)` | `…??Aoe.anthropic)` |
| patch-opencode S2a | `const i=e.id===cs,s=i||e.enabled,o=i?e.agentModels??e.models:e.models` | `const i=e.id===is,s=i||e.enabled,o=…` |
| patch-delegated T1 | `function Ute(e){return!!e.parentSessionId&&!!e.sourceDelegationId}` | `function sne(e){…}` |
| patch-delegated T2 | `function LC(e,t){return e.filter(n=>n.parentSessionId===t&&!!n.sourceDelegationId)}` | `function DC(e,t){…}` |
| patch-delegated T4 | `const SWe=De(e=>new Set(e(In).filter(t=>!!t.sourceDelegationId).map(t=>t.id))` | `const tQe=De(e=>new Set(e(Bn).filter(t=>!!t.sourceDelegationId).map(t=>t.id))` |

**兼容策略**：每个锚点用「候选列表」——先试 0.23.62 原锚点，0 次再试 0.25.6 锚点；两者都非唯一才失败。这样脚本对两个版本都幂等，回滚到 0.23.62 备份时仍可用。

### 4.2 补丁 U 退役

0.25.6 上游**原生实现**了跨渠道委派（`delegate_agent` 已带 `channelId / channelName / modelId`，`resolveDelegationRoute` M:213631）。补丁 U 的 7 个锚点全部消失。
→ `apply-patches.sh` 停止调用 `patch-cross-channel-delegation.cjs`，PATCHES.md 把 U 移入废弃表（原因：上游已实现）。差异：原生跨渠道**必须传 `modelId`**。

### 4.3 其它

- 补丁 P/Q/B/I/E/J/K/L/3：锚点全部存活唯一，无需改。
- zod：0.25.6 仍无 `node_modules/zod`，继续从 `assets/vendor/zod` 补。
- 渲染层 hydration 守卫（`qe.has`）锚点消失 → 本来就是 `|| echo 跳过`，非致命，保持。
- `app.asar.unpacked` 新增 `@img/sharp-win32-x64`，脚本已有「合并 unpacked/node_modules」步骤，自动覆盖。
- 补丁 U 退役后 `patch-cross-channel-delegation.cjs` 文件保留（历史追溯），只是不再调用。

## 5. 部署与回滚

1. **备份**：`D:/Proma-dev` → `D:/Proma-dev-backup-02362-20261215`，`D:/Proma-release` → `D:/Proma-release-backup-02362-20261215`（各约 1.2GB，D 盘余 71GB）。旧 0.15.7 备份已在，不动。
2. **重建**：`bash apply-patches-multi.sh --target=all --rebuild`（先确认 release/pro 进程未运行——实测当前均未运行）。
3. **重建后必查**（写进脚本输出）：
   - `resources/app/node_modules/zod` 存在
   - `node --check` main.cjs / agent-runtime.cjs
   - `dist/renderer/assets/proma-tree-view.js` 在位、index.html 已注入 link/script
   - `dist/resources/icon.ico`（任务栏图标，重建会丢，需补）
   - 各补丁 marker 计数
4. **启动**：用既有 `launch-pro.ps1` / `launch-release.ps1`（带 `PROMA_INSTANCE_ISOLATED=1`）。release 与原版共用 `~/.proma`，不可与原版同时运行——**release 只验证 bridge 身份，由用户决定何时使用**。
5. **回滚**：`rm -rf D:/Proma-dev && mv D:/Proma-dev-backup-02362-20261215 D:/Proma-dev`。

## 6. 验证计划

| # | 验证 | 方法 |
|---|---|---|
| T1 | 两个实例启动、profile 正确 | 日志 `[配置] 配置目录`，bridge `get_instance_info` 返回 `instance=pro` / `release` |
| T2 | 补丁 P 生效（pi 工具） | pro 会话里工具列表含 `mcp__tree__*` / `mcp__session__*` / `mcp__remote-session__*` |
| T3 | 补丁 R/S 生效 | `window.electronAPI.listChannels()` 含 OpenCode Go；`updateChannel('proma-official',{enabled:false})` 重启后仍 false |
| T4 | 补丁 T 生效 | 侧栏子会话可见（数据判据见 memory） |
| T5 | **BOT 下拉列出 OpenCode 渠道** | CDP：`window.electronAPI.promaBots.getModelState(...)` 返回的 `channels` 含 OpenCode |
| T6 | **BOT 走 OpenCode** | 选 OpenCode 模型后发一条消息，观察 `~/.proma-pro/bots/**/model/selection.json` 与网络请求（或渠道侧响应）；不再出现「请检查官方套餐和可用积分」 |
| T7 | 官方路由不受影响 | 切回「Proma 官方」仍可对话 |

## 7. 风险

- **R-a**：`buildModel` 的 `input` 可能还读取未列出的字段（如 `agentTurnId`、`purpose`）。缓解：构造时传 `channelId`，缺失字段为 undefined 与普通会话「未配置」等价；T6 实测兜底。
- **R-b**：BOT 的 pi 会话用 `noSkills/noExtensions`、独立 `agentDir`，与普通会话的 system prompt 不同——属上游设计，不在本次范围。
- **R-c**：`botCustomModelEnabled` 菜单项在渲染层设置里被 `rendererSettings()` 剥离，V2 改 `allowed: () => true` 后不再依赖它，菜单开关变成无效果项（无害）。
- **R-d**：0.25.6 的 `REMOVED_VOLCENGINE_PLAN_PROVIDERS` 会删除 doubao / ark-coding-plan 存量渠道（上游行为，与本次无关，但升级后这两类渠道会消失，提前告知）。
- **R-e**：跨小版本升级（0.23→0.25）profile 数据格式可能迁移，且不可逆。profile（`~/.proma-pro`）在首次启动 0.25.6 前做一次快照备份。

## 8. 实施后修订（2026-12-15，以实施与独立审计为准）

本文 §3–§4 是动工前的设计；下列条目在实施/审计中被修正，**以本节为准**。

| 设计原文 | 实际落地 | 原因 |
|---|---|---|
| V1 `return true` | `if (PROMA_BOT_CHANNEL_UNLOCK !== "0") return getAuthState().isAuthenticated`（保留未登录的原逻辑作回退） | 不绕过登录态 |
| V2 `allowed: () => true` | `allowed: () => canConfigureBotModels()` | 同上，经 V1 放开 |
| 「V8 不打」 | 确实不打（不存在该处）；实际另加 V10（`sameBotModelRoute`） | 实施时发现 `select` 的 previous 记录依赖它 |
| 「18 处」 | **23 处**：main 16（V0–V7 / V9×5 / V10–V12）+ 渲染层 7（W1–W7） | 真机与审计各补一轮（见下） |
| §3.4 只列了主进程 | 渲染层必须同改（W1–W7） | 上游 `BotWindow` 把选项写死成 codex 路由；不改则点 OpenCode 模型报「订阅登录已失效」 |
| V7b「origin2 为 void 0 时放行」 | **已移除**；无 baseUrl 时保持 origin2 原值 | 审计 M-B：去掉了 fail-closed。事实上 `safeFetch` 只被 codex/official builder 消费 |
| 补丁 U「重移植」 | **退役**（≥0.25 不调用） | 上游已原生实现跨渠道委派 |

**审计后的补漏**（verdict `pass-with-notes` → 已全部处理）：

- **M-A（major）** `BOT_IPC.create` 只给 codex 路由传 `initialize`，新建 Bot 时选的用户渠道被静默丢弃 → 新增 **V11**。
- M-G 路由 `provider` 未与渠道交叉校验 → **V5** 加校验。
- 同批发现 `select` 的「同模型」判定对用户渠道只比 provider → 新增 **V12**。
- M-F 创建框在「唯一渠道是用户渠道」时必须手选 → **W3** 改为自动选该渠道第一个模型。
- M-C `APP_VERSION` 取不到时 V 被「跳过」→ 改为**终止**。
- M-D V 失败文案不实 → 改为如实描述「可能只改了一半」。
- M-E 本节即是修订。

**部署方式的修订**：第二次部署没有用 `--rebuild`（用户正在运行 pro，重建会按路径强杀），改为 `PROMA_DEV=<临时目录> bash apply-patches.sh` 跑完整部署链，再把差异文件（`main.cjs`、`BotWindow-*.js`）热替换到两个实例的 dist；其余 dist 文件与现役逐字节相同。
