# 设计 — 补丁 W2：Bot 可归档会话（放开 archive，fork 仍拒）

> 日期：2026-12-16 ｜ 用户原话：「不能分叉或归档会话」——要求 Bot 能**自主建立和归档会话**。
> 代码：`proma-dev-patches.cjs`（仅此一个文件）｜ 冒烟：`assets/smoke-bot-session-tools.cjs`（57 项）+ `assets/smoke-bot-archive-ownership.cjs`（31 项，新）

## 1. 根因

补丁 W 把 Bot 按「外部 / 远程」语义接进工具层（不传 `sourceSessionId` → `assertOwnership` 走 R6 分支），并且白名单只给了 18 个工具：

- `create_session` 在 W 里就给了（Bot 本来就能**建立**会话）——「不能建立」是旧对话带偏或 W 之前的现象。
- `archive_session` **不在白名单**；即使调了，`assertOwnership(null, …, 'archive')` 也在 R6 分支被 `R6-external-deny` 拒。
- 跨实例的 `remote_archive_session` 走 HTTP bridge，目标实例的 handler 是 `createToolHandlers(null)` → 同样 `R6-external-deny`（对任何调用方都如此，归档在 bridge 上从不放行）。

所以「不能归档」是补丁 W 有意为之（`fork/archive 拒绝`）；用户现在裁决：归档要放开。

## 2. 改动（1 个文件，6 个点）

| # | 位置 | 改法 |
|---|---|---|
| W2-a | `assertOwnership(sourceSid, targetSid, action, callerKind)` | 新增可选第 4 参 `callerKind`。**只在 `!sourceSid`（外部）分支**加一条：`action === 'archive' && callerKind === 'bot'` → `{ allow: true, rule: 'W2-bot-archive', audit: true }`。fork / send / R1–R7 全部不动 |
| W2-b | `createToolHandlers(sourceSessionId, callerKind)` | archive handler 的 `assertOwnership` 调用改传 `_archKind = callerKind \|\| (!sourceSessionId && args._callerKind === 'bot' ? 'bot' : undefined)`——即 **`_callerKind` 只在无源会话（bridge）时采信** |
| W2-c | `buildSessionTable(ctx)` | `createToolHandlers(ctx.sessionId, ctx.callerKind)`（原调用方 `ctx.callerKind` 缺省 → 行为不变） |
| W2-d | `buildRemoteSessionTable(callerKind)` → `createRemoteToolHandlers(callerKind)` | `remote_archive_session` 在 `callerKind === 'bot'` 时转发 `{...args, _callerKind: 'bot'}` 给目标实例 bridge |
| W2-e | Bot 钩子 `__proma_getPiSessionTools__` | `buildSessionTable({ callerKind: 'bot' })`、`buildRemoteSessionTable('bot')`；白名单加入 `archive_session`、`remote_archive_session`（18 → 20）；`BOT_SESSION_BUDGET_KIND` 加 archive 映射 |
| W2-f | 限额 / 审计 / 指引 | 新增 `BOT_SESSION_ARCHIVE_WINDOWS`：10 次/分钟、30 次/10 分钟、100 次/24 小时；审计行加 `archived`（默认 true / 传 false 记 false）；指引改为「你可以用 archive_session 归档会话（archived:false 可恢复，归档不删除内容和消息记录；自己建的会话用完可以自行归档，归档用户已有的会话前先说明要归档哪些），不能 fork 会话」 |

## 3. 关键取舍

### 3.1 为什么放开 archive、仍拒 fork

- **archive 是元数据标记**：handler 里只做 `updateAgentSessionMeta(session_id, { archived })`，**不删会话、不删内容、不删消息记录**；`archived:false` 即恢复（`archived` 默认 `true` 是既有语义，未改）。
- **fork 是复制他人全部上下文**（把别人的会话历史整份搬出来），exfiltration 风险；用户这次要的是「建立和归档」，未提 fork。W 的 18 工具 → 20，fork 两个仍不在白名单、`assertOwnership` 里仍是 R6 拒绝。

### 3.2 为什么放宽点在 R6 分支 + callerKind，而不是松 `assertOwnership` 本身

- 普通 Agent（有 `sourceSessionId`）走 R1–R7，**完全不受 `callerKind` 影响**：`callerKind` 只在 `!sourceSid` 分支被读取。
- 外部 stdio MCP 客户端 / 其他非 Bot 外部调用方：`callerKind` 缺省 → 仍 `R6-external-deny`（行为不变）。
- 传递途径：本实例 Bot 表构建时写死 `callerKind: 'bot'`（闭包身份，模型改不了）；跨实例仅在 bridge 请求体带 `_callerKind`。

### 3.3 `_callerKind` 是断言、不是凭据（如实声明的边界）

HTTP bridge 本来就是**仅绑定 127.0.0.1、无鉴权**（任何本机进程可直接 POST），现行信任模型是「本机可信」：它已经对本机开放 `send_message`（能让任意会话执行）——**危害高于**归档。`_callerKind:'bot'` 只是在本机这条已经敞开的口子上给 archive 加的一条放行声明。真正把「读网页的 LLM → 本机任意会话」这条新信任边界管住的，仍是 W 的限额 + 审计（+ 本次 archive 的独立限额和审计 `archived` 字段），不是凭据。

只采信「无源会话」的 `_callerKind`：有 `sourceSessionId` 的调用方传 `_callerKind` 无效（`!sourceSessionId && …` 门控），不构成普通 Agent 的绕过。

### 3.4 限额（archive 单独一档）

归档可逆，但**批量误归档会把用户的侧栏一下子清空**（所有会话变成 archived）。单独一档：

| 动作 | 1 分钟 | 10 分钟 | 24 小时 | 覆盖工具 |
|---|---|---|---|---|
| 归档 | 10 | 30 | 100 | `archive_session` / `remote_archive_session`（共用） |

与建会话 / 发消息预算**互相独立**（`BOT_SESSION_BUDGET_KIND` 三个 kind）；`被拒不记账`；按 Bot key 隔离；进程内存，重启归零。

### 3.5 不做「运行中会话」保护

`archive_session` 上游实现就是置标记，不查运行态；本补丁也不加。归档一个正在跑的会话只是侧栏归档，运行不受影响。不扩行为面。

## 4. 改动前的安全复核（自查）

- `assertOwnership` 在 `!sourceSid` 分支之前的代码不受影响；`send` 分支未动；`fork` 分支未动。
- R1–R7（有 `sourceSid`）逐条未改；`callerKind` 不参与。
- 白名单只有 `archive_session`、`remote_archive_session` 两处新增；`fork_session` / `remote_fork_session` / `get_my_session_id` / `remote_get_my_session_id` 仍不在白名单。
- 既有调用方（普通 Agent 的 `buildSessionTable(ctx)`、`buildRemoteSessionTable()`、bridge 的 `createToolHandlers(null)`）新增参数全部缺省 → 行为不变。
- `node --check proma-dev-patches.cjs` 通过。

## 5. 测试计划

| 层 | 内容 |
|---|---|
| 静态 | `node --check`；`git diff` 复核 |
| 冒烟 W | `assets/smoke-bot-session-tools.cjs`：白名单 20、含 archive、不含 fork、归档限额 10/分钟 + 共用预算 + 被拒不记 + `archived` 审计字段（默认 true / false） |
| 冒烟 W2 | `assets/smoke-bot-archive-ownership.cjs`（新）：抽真 `assertOwnership` + 真 `archive_session` handler，用桩 `api()` 实跑 28 项（Bot 放行 W2-bot-archive、外部仍拒 R6-external-deny、Bot fork 仍拒、有源会话不受 callerKind 影响、R1/R2/both-legacy 无回归、bridge `_callerKind` 放行与无字段被拒、`archived:false` 写 false、只调 `updateAgentSessionMeta` 不删） |
| 部署 | `cp` 到 `D:/Proma-dev` 与 `D:/Proma-release` 两处 `dist/`，md5 与仓库一致 |
| 真机（pro） | 重启 pro → Bot 对话让 Bot 归档一个自己新建的测试会话 → `agent-sessions.json` 的 `archived` 标记 + `bot-session-tools.jsonl` 审计行；再用 bridge 无 `_callerKind` 调 `archive_session` 应被拒（外部不变） |

## 6. 回退

`git checkout` 回上一版 `proma-dev-patches.cjs` + 两个 dist 覆盖回去。或把 `PROMA_BOT_SESSION_TOOLS=0` 关掉整个 Bot 工具补丁（回到 W 的工具集但仍保留 W 之前的无工具状态）。
