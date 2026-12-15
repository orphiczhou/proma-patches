# 结果 — 补丁 W2：Bot 可归档会话（fork 仍拒）

> 2026-12-16 凌晨 ｜ 用户原话：「不能分叉或归档会话」——要求 Bot 能**自主建立和归档会话**。
> 指挥官：主会话。设计：`design.md` ｜ 审计：`audit-report.md`（独立 review 子会话，pass-with-notes）

## 一句话

Bot 主对话现在拿到 20 个工具（W 的 18 个 + `archive_session` / `remote_archive_session`）：可以**归档 / 取消归档**（可逆元数据标记，`archived:false` 即恢复，不删会话不删内容），**fork 仍拒**；归档有独立限额（10/分钟、30/10 分钟、100/24 小时）并入落盘审计（带 `archived` 字段）。普通 Agent 与外部 MCP 客户端的归档限制**不变**。真机三步（建会话 → 归档 → remote 取消归档）全部跑通。

## 流程

| 阶段 | 执行 | 结果 |
|---|---|---|
| 定位 | 主会话 | 补丁 W 按外部语义把 archive 与 fork 一并拒（`R6-external-deny`），白名单 18 个不含 archive；跨实例 `remote_archive_session` 落到目标 bridge 的 `createToolHandlers(null)` 同样被拒。`create_session` 本就在白名单（「不能建立」属旧对话带偏或 W 之前） |
| 设计 | 主会话 | `assertOwnership(…, callerKind)` 只在 `!sourceSid` 分支对 `callerKind==='bot'` 放行 archive（`W2-bot-archive`）；Bot 表构建时写死 `callerKind:'bot'`；跨实例随 bridge 请求体带 `_callerKind`，目标侧只在无源会话采信；fork 不动 |
| 实现 | 主会话 | 仅 `proma-dev-patches.cjs` 一个文件（6 个点，见 design.md §2）；`apply-patches.sh` / `patch-bot-session-tools.cjs` 只同步注释，**main.cjs 锚点零改动** |
| 冒烟 | 主会话 | `smoke-bot-session-tools.cjs` 57 项（含归档三档假时钟窗口）+ `assets/smoke-bot-archive-ownership.cjs`（新）31 项（抽真 `assertOwnership` + 真 `archive_session` handler + 真 `createRemoteToolHandlers` 实跑） |
| 独立审计 | review 子会话（只读） | **pass-with-notes**（0 blocker / 0 major）。minor 全处理：文档同步、注释残留、记忆同步、纵深防御（`remote_archive_session` 改显式白名单载荷）、补测试（10 分钟 / 24 小时档、运行期转发断言） |
| 部署 | 主会话 | 终版 `proma-dev-patches.cjs` md5 `e7f83cda290c…` 同步到 `D:/Proma-dev` 与 `D:/Proma-release` 两处 `dist/`；pro 加载终版后真机复验；随后干净重启（无调试端口） |
| 归档 | 主会话 | 本文 + `audit-report.md`；`PATCHES.md` 四之四、`CHANGELOG.md`、`pr/INDEX.md`、项目记忆同步 |

## 改动点（`proma-dev-patches.cjs`）

| # | 位置 | 改动 |
|---|---|---|
| W2-a | `assertOwnership(sourceSid, targetSid, action, callerKind)` | `!sourceSid` 分支：`action==='archive' && callerKind==='bot'` → `allow, rule:'W2-bot-archive', audit:true` |
| W2-b | `createToolHandlers(sourceSessionId, callerKind)` → archive handler | `_archKind = callerKind \|\| (!sourceSessionId && args._callerKind === 'bot' ? 'bot' : undefined)` |
| W2-c | `buildSessionTable(ctx)` | `createToolHandlers(ctx.sessionId, ctx.callerKind)` |
| W2-d | `buildRemoteSessionTable(callerKind)` → `createRemoteToolHandlers(callerKind)` | `remote_archive_session` 显式白名单载荷 `{session_id, archived}`；`callerKind==='bot'` 才加 `_callerKind:'bot'` |
| W2-e | Bot 钩子 | `buildSessionTable({callerKind:'bot'})`、`buildRemoteSessionTable('bot')`；白名单 18→20；`BOT_SESSION_BUDGET_KIND` 加 `archive_session` / `remote_archive_session` → `'archive'` |
| W2-f | 限额 / 审计 / 指引 | `BOT_SESSION_ARCHIVE_WINDOWS` 10/30/100（与另两套独立）；审计行加 `archived`；指引改为可 archive、不能 fork |

## 真机验证（pro / 0.25.6，最终版）

新 Bot「归档测试」（OpenCode Go / deepseek-v4.1-flash，`bot_e48cb402`），让 Bot 依次执行三步（2026-12-16 01:01）：

| 步 | 工具 | 结果（`~/.proma-pro/bot-session-tools.jsonl`） |
|---|---|---|
| 1 | `create_session`（标题「W2归档验证」） | `ok:true`，id `348af62e-…` |
| 2 | `archive_session` | `archived:true, ok:true` |
| 3 | `remote_archive_session(instance=pro, archived:false)` | `archived:false, ok:true`（跨 bridge 自转发，`_callerKind` 生效） |

- `agent-sessions.json`：会话 `348af62e…` 最终 `archived:false`（remote 取消归档确实生效）。
- 负向（bridge 直连 `POST /archive_session`）：无 `_callerKind` → `R6-external-deny`；`_callerKind:'someone'` → `R6-external-deny`（外部口行为不变）。
- 复验是**改完白名单载荷后**重跑的（第一次真机在改载荷之前也跑通一次）；两次都通过。
- 清理：测试会话与测试 Bot 已删；`bot-session-tools.jsonl` 保留测试审计行（证据）。pro 最终干净重启（不带调试端口，`proma_dev:true`，bridge 19876）。

## 审计提出并已处理的问题

| 项 | 问题 | 处置 |
|---|---|---|
| minor（docs） | PATCHES/CHANGELOG/INDEX/记忆 仍是 W 旧结论 | 已全部同步（含 `apply-patches.sh`、`patch-bot-session-tools.cjs`、`proma-dev-patches.cjs` 头部注释） |
| minor（纵深防御） | 非 Bot 的 `remote_archive_session` 原样转发 `args`，夹带 `_callerKind` 会被目标采信（当前不可利用，zod 会剥离） | 改显式白名单载荷：只带 `session_id` / `archived`；仅 Bot 上下文加 `_callerKind`；冒烟加运行期断言 |
| minor（测试） | 归档只有 1 分钟档被验证；远端转发只有静态断言 | 加 10 分钟 / 24 小时假时钟档（57 项）；加 `createRemoteToolHandlers('bot')` 运行期转发测试（31 项） |

## 需要用户知道的事

- **Bot 能归档了，也能取消归档**：`archived:false` 即恢复。归档只置标记——不删会话、不删消息记录；侧栏里归档会话会被折叠/隐藏（上游行为）。
- **fork 仍然不行**：`fork_session` / `remote_fork_session` 不在 Bot 工具里；带 Bot 身份走直接调用也是 `R6-external-deny`。这是有意的——fork 是复制他人全部上下文；要放开说一声。
- **限额**：归档 10 次/分钟、30 次/10 分钟、100 次/24 小时（按 Bot，重启归零）；与建会话 / 发消息各自独立。
- **跨实例归档要求对方实例也装了 W2**（当前两个 dist 都已同步终版；对方进程要重启才加载新代码——pro 已重启，release 进程是旧代码在内存，下次重启 release 生效）。跨实例 remote 调用在旧实例上会得到 `R6-external-deny`。
- `_callerKind:'bot'` 是断言不是凭据（bridge 本机回环无鉴权，已开放 send_message）；普通 Agent 的 `archive_session` 限制未变（仍按 R1–R7），外部 stdio MCP 客户端的 archive 仍被拒。
- 测试遗留：`~/.proma-pro/bot-session-tools.jsonl` 多了 6 行测试审计记录（两次真机 × 3 步）。

## 回退

`git checkout` 回上一版 `proma-dev-patches.cjs`，两处 `dist/` 覆盖回旧文件，重启实例即可（main.cjs 未改）。或 `PROMA_BOT_SESSION_TOOLS=0` 关掉整个 Bot 工具补丁。
