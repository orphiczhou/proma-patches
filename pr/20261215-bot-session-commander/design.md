# 设计 — 补丁 W：Bot 会话指挥

> 日期：2026-12-15 ｜ 用户原话：需要 Bot 能指挥同一个 pro 实例、或其他 Proma 实例下的会话（「原来不有那个 remote session 嘛」），要简单改动实现。
> 代码：`proma-dev-patches.cjs`（钩子）+ `assets/patch-bot-session-tools.cjs`（main.cjs 2 处）｜ 冒烟：`assets/smoke-bot-session-tools.cjs`（42 项）
> 本文 §3 已按独立审计后的修订更新（修订点见 §4、`results.md`）。

## 1. 根因

Proma Bot 的 pi 会话用的是精简工具集。`openHostedPiSession`（main.cjs）里：

```js
const guarded = deps.guardedTools?.(assertActive2) ?? [];
const customTools = [...deps.customTools ?? [], ...guarded];
const allowed2 = [...deps.allowTools ?? [], ...guarded.map((tool) => tool.name)];
await sdk.createAgentSession({ …, noTools: deps.noTools ?? "all", tools: allowed2, customTools });
```

补丁 P 把 session / remote-session / tree 三组工具注入的是**普通 Agent 会话**的 `buildPiBuiltinTools` 路径，与 Bot 会话无关。所以用户让 Bot「用 remote session 指挥其他会话」时，它照实回答「工具清单里没有」。

## 2. 方案（最小改动）

| # | 位置 | 改动 |
|---|---|---|
| 钩子 | `proma-dev-patches.cjs` | `global.__proma_getPiSessionTools__(piSdk, ctx)`：复用既有 `renderPi(buildSessionTable / buildRemoteSessionTable)`，只渲染 session + remote-session 两组；`ctx = { assertActive, budgetKey }`。另加 `global.__proma_botSessionGuidance__()` 返回提示词补充段 |
| W-a | `openHostedPiSession` | **仅 `purpose === "main"`**：`customTools` 追加钩子结果；**工具名同时加进 `tools` 白名单** |
| W-b | `systemPromptOverride` | 主对话的提示词拼接 `<proma-session-commanding>` 用法与边界 |

工具本体、归属校验、审计、外部 bridge 协议全部复用既有实现，零改动。

## 3. 关键取舍

### 3.1 调用方身份：按「外部 / 远程」语义

钩子**不传 `sessionId`** → `assertOwnership(sourceSid=undefined, …)` 走 R6：`send` 放行并审计，`fork` / `archive` 拒绝。这是外部 stdio MCP 客户端与本机 remote 调用既有的降级规则。

- 选它而不是「合成一个 Bot 身份」：合成身份会让 `getAgentSessionMeta` 查不到 → 命中 `ALLOW_AUDIT-src-missing` → **fork / archive 也全部放行**。Bot 能联网、读网页，提示注入面远大于本地会话，不该拿到归档任意会话的权力。
- 因此对 Bot 恒无用 / 恒被拒的 6 个工具不给 Bot：`fork_session`、`archive_session`、`get_my_session_id`、`remote_fork_session`、`remote_archive_session`、`remote_get_my_session_id`。最终 18 个工具，用**白名单**列死（上游新增工具不会自动进 Bot）。
- **如实声明的风险**：`send_message` 对本实例**任意会话**放行，是用户要的能力本身（「指挥这些会话」）。而且 0.25.6 的会话权限检查对工具调用无条件放行——**任何会话收到 Bot 的消息都会直接执行**，不存在高 / 低权限会话之分。补丁没有扩大单条消息的权限，但新增了一条信任边界：吃网页内容的 LLM → 本机任意会话。指引里要求 Bot「只给用户点名的会话发消息」。开关 `PROMA_BOT_SESSION_TOOLS=0`。

### 3.2 不含 tree 组

Bot 不在任务树里，`ctx.workspaceSlug` 为空；tree 工具只会在 Bot 工作目录里乱建树。

### 3.3 两套滚动窗口限额（必须补）

上游 `checkCreateSessionBudget(sourceSid)` 首行 `if (!sourceSid) return null`——对无身份调用方**不限**。而 Bot 走的正是无身份语义，等于完全 unlimited，正是 macp2「4 分钟 207 个会话」的那类口子。所以按 Bot 维度（`bot:<ownerId>:<agentId>`）补两套互相独立的滚动窗口限额：

| 动作 | 60 秒 | 10 分钟 | 24 小时 | 覆盖工具 |
|---|---|---|---|---|
| 建会话 | 8 | 20 | 50 | `create_session`、`remote_create_session` |
| 发消息 | 20 | 60 | 200 | `send_message`、`remote_send_message` |

- 发消息单独限额是审计补的：真正的成本在发消息（每条触发对方会话完整跑一轮），只限建会话管不住。
- 本实例与跨实例共用同一预算（否则 Bot 可以「远程指向本机自己」绕过）；被拒的调用不记账；限额是进程内存，重启归零。

### 3.4 注入范围：只有主对话

只有 `purpose === "main"`（用户与 Bot 的对话）注入工具和指引。后台任务 / 例行会话（`organizer` / `supervisor`）的 `agentId` 是**任务 ID**：既不该握有指挥权，也会让按 Bot 维度的限额每换一个任务就换一把新钥匙（审计 M1）。`subagent` 同理。代价：Bot 在后台任务里不能指挥会话，需要在主对话里下指令。

「主对话」指 `purpose === "main"`，**其中包括**飞书 / 钉钉等 IM 桥接进来的消息、定时提醒、任务报告回合（审计 d1 指出）。这些入口没有用户当场盯着，所以指引里明确要求：这类回合不要主动使用会话指挥工具，除非用户在那条消息里明确要求。

### 3.4b 落盘审计

每次建会话 / 发消息（含跨实例）执行后追加一行到 `<profile>/bot-session-tools.jsonl`：`ts / bot / tool / session_id / instance / title / message_chars / ok / error`。只记元数据、不记正文（正文在 Bot 自己的会话记录里）；失败有两种上游形态（`{ok:false,error:{}}` 与 `{error:'字符串'}`）都记 `ok:false`；错误文本去掉 URL、截到 200 字符；best-effort，写失败不阻断。原因：上游 `logOwnership` 只打标准输出、不落盘，而 Bot 发出的消息在对方会话里显示为普通用户消息——没有这份记录就无从追溯「是谁让这个会话干这件事的」。

### 3.5 提示词补充

工具描述是英文且面向普通 Agent，Bot 需要知道：先查再派、id 从返回里取不要编造、`send_message` 默认等对方跑完、**只给用户点名的会话发消息**、**对方会话收到消息就会直接执行**、建会话与发消息都有限额、不能 fork/归档、`ok:false` 如实转述不要换参数重试。

## 4. 实施中踩到的坑（设计时没想到）

1. **只进 `customTools` 不够**：pi SDK 的 `tools` 是白名单匹配器（`createToolNameMatcher(allowedToolNames)`），不在名单里的 customTool 不激活。第一版日志显示「注入 18 个」、钩子冒烟全绿，但 Bot 回答「工具清单里没有会话类工具」。上游给自带的受保护工具也是把名字加进了白名单（`...guarded.map(tool => tool.name)`）。→ W-a 同时改 `allowed2`。
2. **旧对话会带偏模型**：修复前已跟某个 Bot 聊过「没有这个工具」，修复后它连续两轮坚称「仍未挂载」且一次都不调用；同进程里**全新** Bot 一次跑通。验证时要用新对话。

## 5. 验证

- 冒烟（桩渲染器实际执行钩子）：白名单 18 个 / 上游新增工具不进 Bot / 不含 tree / `assertActive` 先于每次调用且抛错即中止 / 只读工具透传且不写审计 / 建会话与发消息两套限额及额度恢复 / 本实例与跨实例共用预算 / 按 Bot 隔离 / 审计落盘（成功与异常） / 开关 / 失败形态与错误脱敏 / main.cjs 六处落点。42/42。
- 真机（pro / 0.25.6，新建 Bot「会话指挥」）：见 `results.md`。
