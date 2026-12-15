# 审计报告 — 补丁 W：Bot 会话指挥工具注入

- 审计员：独立对抗式审计（只读，未参与实现）；父会话 `eedaba80`，委派 `bdc55427`
- 日期：2026-12-15 22:50–23:10 ｜ 目标：Proma 商业版 0.25.6，pro = `D:/Proma-dev`，release = `D:/Proma-release`
- 约束遵守：未启动/kill/重启任何 Proma 进程；未连调试端口；未跑 apply-patches.sh（门控用抽取片段 + 桩测）；仓库零写入（本报告除外）；所有试跑在 `%TEMP%/proma-audit-W/`；未输出任何密钥。

## Verdict：**pass-with-notes**（可提交入库；建议 M1/M2 随本次提交一并修，M3/M4 作跟进项）

实现与设计（design.md / PATCHES.md §四之三）一致，脚本幂等、落点唯一、安全降级、门控正确、两实例字节一致、真机证据齐全。没有发现实现引入的越界能力（18 个工具之外无泄漏、tree 未注入、6 个禁用工具确未渲染）。主要问题在**设计层的护栏缺口**：审计不落盘、organizer/supervisor 也拿到指挥权且各自独立预算、send 无预算、以及 0.25.6 下「所有会话都是全权限」这一事实比设计表述的更宽。

---

## 1. 补丁脚本与部署一致性 —— 通过

| 项 | 结果 | 证据 |
|---|---|---|
| 原版来源 | `D:/Proma/resources/app.asar` → `dist/main.cjs`，md5 `c550a840…`，16,380,143 B，package.json 0.25.6 | 用 npx 缓存里的 `asar@3.2.0` `extract-file`（离线、只读） |
| 两锚点在原版各恰好 1 次 | ✅ | `grep -cF`：guarded 行 1、customTools 行 1、allowed2 行 1、`systemPromptOverride: () => \`${deps.systemPrompt()}` 前缀 1 |
| 对原版拷贝跑 W | `applied=2 skipped=0 failures=0`，exit 0 | `%TEMP%/proma-audit-W/work/main-w-only.cjs` |
| 幂等 | 二次运行 `applied=0 skipped=2`，文件 md5 不变（`adb3be35…`） | 同上 |
| `node --check` | 通过 | 同上 |
| W-a 区段（14 行）与已部署 | 我打的原版拷贝 / dev / release **三者逐字节相同** | `diff` 三组均 IDENTICAL |
| W-b 行 | dev L42795 = 补丁产物 L42748（原版 L42748 → 新增 47 行偏移） | 见下 |
| 两实例 main.cjs / patches.cjs | md5 完全一致：`3e6b21d61b4b…` / `dcd9ba0f4405…`；仓库 `proma-dev-patches.cjs` = 部署版 | `md5sum` |
| 原版 → 部署全量 diff | 43 个 hunk，+103/−36；W 相关只有 4 个 hunk（orig L42696/42711 = 补丁 V，L42748 = W-b，L42754 = W-a +14 行），无 W 之外的意外改动 | `%TEMP%/proma-audit-W/work/full.diff` |

未做「原版 + 全部补丁重放」（成本高）；以上「W 区段逐字节一致 + 全量 diff 无意外 hunk」替代，满足任务给定的最低口径。

**W-a 的 allowed2 行**（部署版）：
```js
const allowed2 = [...deps.allowTools ?? [], ...guarded.map((tool) => tool.name), ...__botSessionTools.map((tool) => tool.name)];
```
已核实 pi SDK：`sdk.js` L153 `allowedToolNames = options.tools`，`agent-session.js` L236 `_allowedTools = createToolNameMatcher(allowedToolNames)` → 不进白名单的 customTool 确实不激活，设计说法成立。

**W-b**：`${deps.systemPrompt()}${deps.purpose !== "subagent" && typeof global.__proma_botSessionGuidance__ === "function" ? global.__proma_botSessionGuidance__() : ""}` → subagent 时拼空串 ✅；guidance 以 `\n<proma-session-commanding>` 开头，与上游后面的 `\n\n${runtimeContextBlock}` 衔接正常。

## 2. 钩子行为 —— 通过（冒烟 31/31 + 对抗探针 15/15）

- `smoke-bot-session-tools.cjs`：不带 main 25/25，带部署版 main 31/31。
- 自写探针 `%TEMP%/proma-audit-W/probe-w.cjs`（同一抽取方式，桩渲染器真实执行钩子）验证并全部符合预期：
  - `assertActive` 抛错 → `execute` 拒绝、原 `tool.execute` 未触达（本次调用中止，错误以 toolResult 形式回到模型，不崩会话，与 Bot 自带 guardedTools 同语义）✅
  - 被拒的 create 不记账（map 长度不变）✅；`remote_create_session(instance:"pro")`（指向本机自己）同样被 Bot 侧预算拦下且不触达原 handler ✅
  - `PROMA_BOT_SESSION_TOOLS=0`：W-a 在 main.cjs 侧与钩子侧**双重**判定 → `[]`；W-b 靠钩子返回 `''` ✅
  - zod 缺失 → `[]` 不抛 ✅；单组渲染抛错 → 另一组仍注入（session 组 12−3=9）✅；>1000 key 时过期 key 被清 ✅
  - `defineTool` 在 SDK 里是 identity（`extensions/types.js` L17），`...tool` 展开保留 name/description/parameters ✅
- 反例/边界（见 §3 分类）：handler 失败的 create **也记账**（8 次错 channel_id → 第 9 次 E_BOT_SESSION_BUDGET）；budgetKey 缺省为 `'bot'` 共享；开关对已返回的工具需重开会话才失效（指引立即失效）。

## 3. 安全 / 成本面

### 3a. Bot 能否越出「列/读/建/发」—— 不能
- 渲染结果 = session 12 + remote 12 − 跳过 6 = **18**；`BOT_SESSION_TOOL_SKIP`（patches L2117）在钩子循环里 `continue`，`fork_session / archive_session / get_my_session_id / remote_fork_session / remote_archive_session / remote_get_my_session_id` 确不在返回数组（冒烟 + 探针均断言）。
- tree 组：钩子只调 `buildRemoteSessionTable` / `buildSessionTable`，不调 `buildTreeTable` ✅。
- 即便 6 个工具漏进，`assertOwnership(undefined, …, 'fork'|'archive')` 也会 R6-external-deny（L740）——双重保险。

### 3b. send 放行的审计与提权通道
**审计是否真的落了日志：形式上落了，实际上没有持久化。**
- `send_message`（L1492）→ `assertOwnership` 返回 `{allow:true, rule:'R6-external-send', audit:true}`（L737）→ `if (_sendOwn.audit) logOwnership(...)`（L815）→ `log()` = **`console.log`**（L175）。
- 上游 `installConsoleTee`（main.cjs L8851）只把 **`warn`/`error`** 写进 `main.log`；`console.log` 不在其中。实例由 `launch-pro.ps1` 的 `Start-Process` 启动，stdout 无重定向 → 这条「审计」只存在于被丢弃的 stdout。实机核对：`%APPDATA%/Proma-dev/` 下**不存在** `logs/` 目录。
- 且该日志行 `source=(external)`，**不带 Bot 身份、不带目标会话、不带消息内容**。
- Bot 建的会话：`create_session` 无 caller 分支写 `triggeredBy:'user'`、depth 0、无 `parentSessionId`（L1208）。真机 `c6406b5a…`「Bot指挥测试」在 `agent-sessions.json.bak` 里正是 `triggeredBy:"user"`——与用户手建无法区分（该会话随后已被用户删除）。
- 目标会话侧：Bot 的消息以普通 user 消息落盘（无任何「来自 Bot」标记）。
- 唯一持久痕迹 = Bot 自己的 session jsonl 里的 toolCall 记录（真机可见）。

**提权通道：Bot → send_message → 目标会话 → 任意工具，且不需要目标是「高权限会话」。**
- `send_message` 传 `permissionModeOverride:"bypassPermissions"`（L1570）——但 0.25.6 的 main.cjs **零引用**该字段，是死参数。
- 真实情况更宽：0.25.6 唯一的 `canUseTool`（main.cjs L239697–239722）在校验入参后**无条件** `return { behavior:"allow" }`，整个实例没有任何逐工具审批。所以**每个** Agent 会话对 Bot 的指令都是全权限执行（bash / write / …）。
- 归属判断：**消息注入本身 = 用户要的能力**（design §3.1 / PATCHES.md 已如实声明）；**全权限执行不是 W 引入的**，是上游基线 + send_message 既有行为（LAN 远程实例、外部 MCP、Bot 自己的任务子会话早已处于同等暴露面——真机 subagent jsonl 里 40 次 `bash` 可证）。
- **W 额外引入的**是信任边界扩张：一个吃网页内容的 LLM（WebFetch/WebSearch）首次获得直达用户任意工作区任意会话的通道，而设计承诺的「审计」不落盘、不归因。design 里「给一个高权限会话发指令」的表述应改为「给任一会话」。

### 3c. 限速是否够防 macp2
- **直接 create：够。** macp2 节奏 ~50/60s → 8/分钟、20/10 分钟封顶；新建会话在被发消息前零 token 成本。被拒不记账、remote 共用预算、按 `bot:<ownerId>:<agentId>` 隔离均成立。
- **重启归零**：`_botSessionCreateMap` 进程内存（L2092），重启即新一份 50/天；重启由用户掌控，可接受。
- **绕过 / 盲区**：
  1. **organizer / supervisor 各自独立预算**：它们的 `agentId = taskId`（main.cjs L57090 / L57693）→ 每个任务一把新钥匙，「按 Bot 维度」实际变成「按 Bot×任务」。见 M1。
  2. **send_message 无任何 Bot 侧预算**：真正花钱的是 send（每次触发目标会话完整 agent run），而 create 只是建空壳。Bot 一轮可对 `list_sessions` 返回的全部会话 `wait:false` 扇出（上游仅 `isAgentSessionActive` 保证同一会话串行），还可通过 `channel_id/model_id` 覆盖把成本推到最贵渠道。单轮量级 ≈ 工具调用次数 × 一次 agent run 的 token 成本；跨轮无上限。见 M3。
  3. **间接建会话**：Bot 让某个 Agent 去建会话 → 走该 Agent 自己的 20/60s + depth≤10，不受 Bot 预算约束。属上游既有性质，W 只多了一个入口，记为已知限制。
  4. `discover_instances(hosts:[…])` 可让实例对任意 LAN IP 探测 19876–19895 端口（既有工具，现对 Bot 开放）。记为已知限制。

### 3d. 上游预算首行
`proma-dev-patches.cjs` L624：`if (!sourceSid) return null;` ✅ 注释属实（「已有 lineage 限制」对 create 不成立——无 caller 的 create 根本不做 lineage 校验，只是不限）。

## 4. 回归面 —— 通过

- `git diff --numstat proma-dev-patches.cjs` = `105 0`：纯插入 W 段（L2070–2174），`__proma_getPiCustomTools__`（L2041，补丁 P）一字未动，仍渲染三组。
- 普通 Agent 路径：main.cjs L239667 `__proma_getPiCustomTools__(piSdk,{sessionId,…})` 带 sessionId（内部语义）；W 只在 `openHostedPiSession` 内（标记全文 1 次），`__botSessionTools` 为函数局部变量，互不影响。
- apply-patches.sh 门控（抽取 `PATCH_W_STATUS=…fi` 片段 + 桩 `patch-bot-session-tools.cjs`，子 shell 隔离）：
  - 0.25.6 桩成功 → `已打` rc=0；0.25.6 桩失败 → 打印「终止部署」并 exit 1；0.23.62 / 0.24.99 → 跳过；0.25.0 → 已打；APP_VERSION=0 在更早的 L131–135 已终止（W 块不会以未知版本运行）。
- W 块位于补丁 V 之后、T/U 之前；V 与 W 的锚点虽同在 Bot 会话代码区（V：L42696/L42711，W：L42748/L42754）但不重叠，部署版已证两者共存。

## 5. 实机证据（只读磁盘）—— 齐全

| 文件 | 工具调用 | 结果 |
|---|---|---|
| `bot_44cc00de/…14-46-56….jsonl`（21 行） | `list_channels` → `list_workspaces` → `create_session(ws eb5e3f9c…, ch 567d11c9…, deepseek-v4.1-flash)` → `send_message(c6406b5a…, wait:true)` ×2 → `remote_list_sessions(instance:"pro")` | create 返回「Bot指挥测试」；两次 send 均 `status:completed`，reply `测试OK` / `第二轮回OK`；remote 返回 count 6 |
| `bot_022ce729/…11-46-54….jsonl`（26 行） | `list_workspaces` → `list_sessions(limit:200)` → `discover_instances(refresh:true)` | instances `["pro"]` |
| `agent/bot_44cc00de/model/selection.json` | `provider: opencode-go-openai` | V11 实机佐证 ✅ |
| `agent/bot_022ce729/model/selection.json` | `provider: opencode-go-openai`（previous: proma） | 同上 ✅ |
| `tasks/bot_022ce729/…/sub_dcef8b7c/…jsonl` | toolCalls 仅 `read_main_context/bash/post_board`，**无** `mcp__session__*` | subagent 排除成立（该会话早于 W 部署，仅作旁证） |

## 6. 问题清单

### Blocker
无。

### Major
| # | 问题 | 建议 |
|---|---|---|
| **M1** | **organizer / supervisor 也被注入**（design §3.4 明文选择，但与其自身理由「窄用途子会话不该握有指挥权」相悖：supervisor 是看住卡住子 agent 的 pacer，organizer 由任务事件与子 agent 产出唤醒——输入比用户直发更不可信）。附带后果：两者 `agentId=taskId` → 每个任务一把新预算钥匙，「按 Bot 限额」失真；W-b 也把 `<proma-session-commanding>` 塞进它们的提示词。 | `patch-bot-session-tools.cjs` 两处改为白名单：`deps.purpose === "main"` 才注入 / 才拼指引（W-a：`deps.purpose !== "main" ‖ env ‖ typeof…` → `[]`；W-b：`deps.purpose === "main" && …`）。一行改动，同步更新 design §3.4 与冒烟断言。 |
| **M2** | **R6-external-send 的「审计」不落盘、不归因**：`log()` 走 `console.log`，上游只 tee `warn/error`；`source=(external)` 无 Bot 身份；Bot 建的会话 `triggeredBy:'user'`。对「能力扩大类」改动，这是安全叙事的核心缺口（远程实例/外部 MCP 路径同样受益于修复）。 | 在 W 包装器里对 send / create 至少 `console.warn` 一条结构化行（即可进 main.log）：`[bot-session-audit] bot=<budgetKey> tool=<name> target=<session_id/instance> msgLen=N`；create 时若 `meta.id` 返回再 warn 一行。更稳的做法：按 budgetKey 追加写 `~/.proma-<inst>/bot-session-audit.jsonl`。可选：给 Bot 建的会话写 `triggeredBy:'bot'`（需改 `create_session` 无 caller 分支，注意不要写 `sourceDelegationId`）。 |
| **M3** | **send_message / remote_send_message 无 Bot 侧预算**：成本真正在 send（触发完整 agent run），且可用 `channel_id/model_id` 覆盖推到贵渠道；create 预算只管空壳。 | 复用 `checkBotSessionCreateBudget` 模式另开一张 map（如 30/分钟、200/24h，key 同 `bot:<owner>:<agent>`），在包装器里对 `send_message`/`remote_send_message` 记账；被拒不记账；文案引导复用 `wait:true` 串行。 |
| **M4** | **设计表述偏窄**：design/PATCHES 写「给一个高权限会话发指令 = 间接执行」，而 0.25.6 实际是**所有**会话全权限（`canUseTool` 无条件 allow；`permissionModeOverride` 是死参数）。用户据此做接受决定时会被误导。 | 文档改写为事实（任一会话 = 全权限自动执行，含 bash），并在 `<proma-session-commanding>` 加一句「send_message 等同于你代用户向该会话下达指令并自动执行；只发给用户点名的会话，不要主动扩大范围」。若要硬护栏：可加 `PROMA_BOT_SESSION_TOOLS=confirm` 让 Bot 首次向某会话发送前走 `ask_user`（后续按 budget 跟进，不强求本次）。 |

### Minor
| # | 问题 | 建议 |
|---|---|---|
| m1 | `BOT_SESSION_TOOL_SKIP` 是**黑名单**：上游日后往 session 表加 `delete_session`/`stop_session` 之类会自动进 Bot（探针已验证）。 | 改成 18 个名字的 allowlist。 |
| m2 | 预算按「尝试」记账：handler 失败（错 channel_id、workspace 校验失败）也消耗额度，8 次手误即自锁 1 分钟。 | 包装器里检查结果 `details.error` 时回滚（pop 最后一个时间戳），或把记账挪到成功后。 |
| m3 | `budgetKey` 缺省 `'bot'`；ownerId/agentId 为 undefined 时退化为 `bot:undefined:undefined` 跨 Bot 共享。main.cjs 路径总是传值，影响低。 | 缺省改为不注入（返回 `[]`）或用随机 key 隔离。 |
| m4 | 开关不对称：已注入的工具在本会话生命周期内不受 `PROMA_BOT_SESSION_TOOLS=0` 影响（指引则每轮重读）。 | 文档注明「改开关需重开 Bot 会话」；或在包装器里每次 execute 也读一次开关。 |
| m5 | 版本标注不一致：apply-patches.sh 头部 v0.25 但 L44 banner 仍 `(v0.24)`，补丁 W 块注释与 patches.cjs 注释写 `v0.24`；`checkCreateSessionBudget` L624 注释「已有 lineage 限制」对 create 不成立。 | 统一 v0.25；改注释。 |
| m6 | 钩子每次 `openHostedPiSession` 都 `log('[Patch v0.24] bot session tools injected…')`（Bot 每轮一行 stdout）。 | 降为只在数量变化时打印，或改 `console.debug`。 |

### 已知限制（非缺陷，记录即可）
- 间接建会话（Bot → Agent → create）只受上游 20/60s×depth≤10 约束。
- `discover_instances(hosts)` 让 Bot 可令实例探测任意 LAN IP 的 19876–19895 端口。
- 跨实例 `remote_send_message` 在对端按 R6 外部放行，对端无 Bot 预算（本侧 M3 修后可覆盖）。

## 7. 是否可提交入库
**可以。** 建议顺序：先合入 M1（一行）+ M2（warn 级审计行）再提交，使提交信息里的「审计」名副其实、注入范围与设计理由自洽；M3/M4 开跟进项。提交后 `results.md` 请补记本报告的结论与修前/修后冒烟数。

## 附：本次审计产生的临时文件（均在 `%TEMP%/proma-audit-W/`，可删）
`orig/main.cjs`、`orig/package.json`、`work/main-w-only.cjs`、`work/full.diff`、`work/wa-*.txt`、`probe-w.cjs`、`gate-test.sh`、`stub0/ stub1/ tmp/`、`jsonl-tools.cjs`、`jsonl-results.cjs`

---

# 增量复核（修订后）

- 复核时间：2026-12-15 23:19–23:40 ｜ 对象：仓库未提交改动 + 两实例部署件（main `d93e131e8505…` / patches `938614f08f11…`，两实例一致，与仓库 `proma-dev-patches.cjs` 一致）
- 约束遵守：未启动/kill/重启进程、未连调试端口、未跑 apply-patches.sh；仓库零写入（本节追加除外）；试跑在 `%TEMP%/proma-audit-W/`（新增 `probe-w2.cjs`、`work/main-w-v2.cjs`、`work/full-v2.diff`）。

## 最终 verdict：**pass-with-notes → 可提交入库**（0 blocker / 0 major / 2 minor-new + 4 minor-carry）

上一轮 4 个 major 全部闭环（M1–M4 逐项见下），实现、部署件、文档三者一致。新发现均为 minor：审计 `ok` 字段对上游 `{error:"string"}` 形态误报 true；`error` 字段原样落盘可能带上游异常里的敏感串。上一轮未处理的 4 个 minor（按尝试记账 / budgetKey 缺省共享 / 开关需重开会话 / 每轮一行 stdout）仍成立，定级维持 minor，其中「开关需重开会话」已写入 PATCHES.md。

## A. M1 闭环（仅 purpose=main）—— ✅ 闭环，但「main」覆盖面比「用户对话」宽（记为说明，非缺陷）

- W-a `deps.purpose !== "main" || env==="0" || typeof…!== "function" ? [] : …`；W-b `deps.purpose === "main" && typeof…` ——两处条件互补，main.cjs 落点各 1 次（冒烟 39/39 + 我方重放比对）。
- 上游 purpose 全集只有 4 个（main.cjs L47628/57090/57338/57693）：`main`（`agentId: deps.botId`）/ `organizer`（`agentId: taskId`）/ `supervisor`（`agentId: taskId`）/ `subagent`（`agentId` = 子 agent id）。organizer / supervisor / subagent 现在全部不注入 ✅，`agentId=taskId` 导致的「每任务一把新钥匙」问题随之消失 ✅。
- **需要知道的**：`purpose==="main"` 是 `runTurn` 的唯一出口，而 `runTurn` 的来源有 4 种——`"user"`（桌面 Bot 窗口与 **Feishu/钉钉/微信等 IM 桥接的 `sendRemote`**）、`"intro"`、`"reminder"`（定时提醒）、`object`（任务报告投递）。也就是说 **IM 桥接进来的消息、定时提醒触发的回合，同样带这 18 个工具和指引**。Feishu 侧有 `dmMode`（默认 `open`）/ `groupAllowlist` / `requireMention` 门控，属于上游既有暴露面；W 把「IM 里 @Bot 的一句话」也变成了可以指挥会话的入口。这不是实现错误（design 写的就是「用户与 Bot 的对话」），但 PATCHES.md §四之三「仅主对话注入」应补一句：「IM 桥接 / 定时提醒触发的回合也属于主对话」。建议在 `<proma-session-commanding>` 再加一句「定时提醒或任务报告触发的回合里，不要主动使用这些工具；只有用户当面要求时才用」（纯提示词，低成本）。

## B. M2 审计落盘 —— ✅ 符合声明；2 个 minor

- **不泄露正文**：只记 `ts / bot / tool / session_id / instance / title / message_chars / ok / error`；`channel_id / model_id / wait / notify` 不记；探针用 `SECRET-BODY-TEXT` 验证正文未落盘 ✅；真机文件 `~/.proma-pro/bot-session-tools.jsonl` 2 行核对一致（`create_session` 记 title；`send_message` 记 session_id + message_chars）✅。
- **路径规则**：与文件内既有 5 处（L653/L1958/L2254/L2761/L2762）同一判定式（`ISOLATED || INDEPENDENT_PROFILE || NAME==="dev"` → `~/.proma-<NAME>/`，否则 `~/.proma/`），探针验证 隔离 `probe` / 非隔离 `release` / `NAME=dev` 三种路径均正确 ✅。
- **健壮性**：`appendFileSync` 同步 + O_APPEND，20 路并发追加行数完整、每行可解析 ✅；目录不存在 → ENOENT 被吞、不建目录、不阻断 ✅；写失败被吞 ✅（Windows 下 AV/索引器短暂占用导致的 EBUSY/EPERM 也走这条路径）。
- **异常路径**：原工具抛错 → 审计 `ok:false` + `error` 后 `throw e` 冒泡 ✅（冒烟 + 探针）。预算被拒在审计之前 `return` → 不落盘 ✅。只读工具不落盘 ✅。
- **minor-new-1（审计 `ok` 语义不准）**：上游 `create_session` 的多数失败形态是 `{ error: "Channel not found…" }`（无 `details.ok`），`send_message` 的 `Target session not found` / `No channel available` / `notify not supported` / `busy` 同样是裸 `error` 字串。钩子判定 `ok: raw.ok !== false`（L2196）→ 这些**失败会被记成 `ok:true`**（`error` 字串倒是记上了，探针：`{"tool":"create_session","ok":true,"error":"Channel not found: \"nope\""}`）。建议改为 `ok: raw.ok === true || !(raw.ok === false || raw.error !== undefined)`，或直接 `ok: !raw.error && raw.ok !== false`。一行改动 + 冒烟加一条。
- **minor-new-2（`error` 原样落盘）**：`String(raw.error.msg || raw.error).slice(0,200)` / 异常 `e.message` 前 200 字。上游 `remoteHttpPost` 对 500 响应回 `{ error: e.message }`，对端 handler 抛的错可能含 URL/路径；本实例 `create_session` 的 `Failed to create session: ${err.message}` 同理。目前未见密钥进入该字段（渠道 key 不在 error 文本里），但这是「原样透传」而非「白名单字段」。建议对 `error` 做一次 `redactSensitiveLogText` 同款脱敏（上游 `app-log-file.ts` 已有该函数，可参考），或至少去掉 `http(s)://` 片段。

## C. M3 发消息限额 —— ✅ 独立、不可绕过（在 Bot 侧）；清理逻辑正确

- `BOT_SESSION_SEND_WINDOWS` 20/60/200 与 `BOT_SESSION_CREATE_WINDOWS` 8/20/50 分别挂在不同 `mapKey`（`send|<key>` / `create|<key>`）；探针：create 耗尽后 send 仍放行 20 条，send 耗尽后 create 仍按自身 8/分钟被拒 ✅。
- 绕过尝试全部失败：`wait:false`、`notify:true`、`channel_id+model_id` 覆盖、`remote_send_message(instance:"pro")`（指向本机自己）——预算判定在参数之前，一律计入 ✅。
- 清理逻辑：`k.startsWith('send|')` 选对应窗口的 `longest`；探针 1001 个 25h 前的 `send|` 过期 key 被清、新鲜 `create|` 保留、23h 前的 `send|` 记录不被误删 ✅。
- 仍是「进程内存、重启归零」；跨实例时对端按 R6 外部放行、对端无预算（本侧预算已覆盖发起方，可接受）。

## D. 白名单 —— ✅ 恰好 18 个，与两张表逐名匹配

`BOT_SESSION_TOOLS_ALLOW`（L2104–2112）= session 9（`list_channels / list_workspaces / list_sessions / get_session_info / get_session_context / list_messages / create_session / send_message / discover_instances`）+ remote 9（对应 `remote_*`），与 `buildSessionTable` / `buildRemoteSessionTable` 的实际工具名逐个比对一致，无 fork/archive/get_my_session_id/tree ✅。上游改名或删工具时该项静默消失（探针：17 个），日志 `injected: N` 可发现——可接受。

## E. 冒烟与探针

- `smoke-bot-session-tools.cjs`：仓库文件 33/33；带 dev main.cjs **39/39**；带 release main.cjs **39/39**；临时 HOME 已清理。
- 自写 `probe-w2.cjs` **30/30**（含上文全部反例；其中 4 条初判 FAIL 均为我方期望值写错——`message_chars` 算术、键集合字串、非隔离用例未建目录——修正后通过，不是实现问题）。

## F. 部署件一致性 —— ✅

- 从 `%TEMP%/…/orig/main.cjs`（上一轮自 app.asar 抽取，md5 `c550a840…`）重放修订版 `patch-bot-session-tools.cjs`：`applied=2` → 幂等 `skipped=2` → `node --check` 通过；W-a 14 行区段与 dev / release **逐字节相同**，W-b 行三者 md5 `d13eaa54f887` 一致。
- 原版 → dev 全量 diff：43 hunk、+103/−36，hunk 原始行号集合与上一轮完全相同；剔除 W 相关行后与上一轮 v1 diff **逐行一致** → 其余 42 个 hunk（B/E/I/J/K/L/P/Q/R/S/T/V/3）未被本次改动触碰。
- 两实例 main / patches md5 一致；patches 与仓库一致。

## G. 文档核对 —— ✅ 与实现一致；2 处措辞需修

- PATCHES.md §四之三：限额表（8/20/50、20/60/200）、审计字段、「仅主对话」、「⚠️ 任何会话收到 Bot 的消息都会直接执行…新增信任边界」、开关「对已打开的会话需重开」——均与代码相符，无过度宣称。
- design.md §3.1/§3.4/§3.4b/§3.5 与代码一致；§3.4 「用户与 Bot 的对话」应按上文 A 补 IM/提醒回合。
- CHANGELOG：「独立审计 pass-with-notes（0 blocker），4 个 major 已全部处理」—— **属实**；未提 minor，建议加一句「minor 见审计报告」。
- **措辞需修 1**：`apply-patches.sh` L44 banner 仍为 `(v0.24)`（头部已是 v0.25）——上轮 m5 只修了一半。
- **措辞需修 2**：`proma-dev-patches.cjs` L624 注释「走 R6 降级，已有 lineage 限制」——对 create 不成立（无 caller 的 create 不做任何 lineage 校验，只是不限）。
- **`results.md` 尚不存在**，design.md 两处引用它（「见 results.md」）。提交前需补：真机记录 + 冒烟 33/39 + 本报告结论。

## H. 上一轮 minor 复核（定级维持）

| # | 状态 | 说明 |
|---|---|---|
| m1 黑名单 | ✅ 已修（白名单） | — |
| m2 预算按尝试记账 | 仍成立（minor） | 探针：8 次错 channel_id 后第 9 次被限速。手误自锁 1 分钟，可接受；修法仍是「失败回滚」 |
| m3 budgetKey 缺省 `'bot'` | 仍成立（minor） | main.cjs 路径总传值，仅影响直接调用钩子的场景 |
| m4 开关需重开会话 | 仍成立（minor，已入文档） | PATCHES.md 已注明「对已打开的会话需重开」 |
| m5 版本标注 | 部分 | patches.cjs 已统一 v0.25；apply-patches.sh banner 仍 v0.24；L624 注释未改 |
| m6 每轮一行 stdout | 仍成立（minor） | 不落盘，无成本 |

## I. 问题清单（修订后）

**Blocker：无 ｜ Major：无**

| 级别 | # | 问题 | 建议 |
|---|---|---|---|
| minor-new | n1 | 审计 `ok` 对上游 `{error:"string"}` 失败形态记成 `true`（L2196） | `ok: raw.ok === true || (raw.ok !== false && raw.error === undefined)`；冒烟补一条 |
| minor-new | n2 | `error` 字段原样落盘（上游异常文本可能带 URL/路径） | 脱敏或截断掉 `http(s)://`；参考上游 `redactSensitiveLogText` |
| minor-doc | d1 | 「仅主对话」未说明 IM 桥接 / 定时提醒 / 任务报告回合也属 main | PATCHES.md §四之三 + design §3.4 各补一句；指引可加「提醒/报告回合不主动用」 |
| minor-doc | d2 | `apply-patches.sh` L44 banner v0.24；patches.cjs L624 注释失实 | 改字串 |
| minor-doc | d3 | `results.md` 缺失但被 design.md 引用 | 提交前补齐 |
| minor-carry | m2/m3/m4/m6 | 见 H 表 | 跟进或明确接受 |

## J. 是否可提交入库
**可以。** n1/n2 各一行改动，建议随手修；d1–d3 是文档，提交前补齐即可。修与不修都不影响入库判定。

## 附：增量复核临时文件（`%TEMP%/proma-audit-W/`，可删）
`probe-w2.cjs`、`work/main-w-v2.cjs`、`work/wa2-*.txt`、`work/full-v2.diff`
