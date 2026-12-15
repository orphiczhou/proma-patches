# 独立审计 — 补丁 W2（Bot 可归档会话）

> 审计子会话（review，只读）｜ delegationId `16cce0a4-7bf8-47c1-87ac-d0c213cba5b1`
> 审计对象：`proma-dev-patches.cjs` 的工作区 diff + `assets/smoke-bot-session-tools.cjs` + 新 `assets/smoke-bot-archive-ownership.cjs` + `pr/20261216-bot-archive-sessions/design.md`
> 任务书：`C:\Users\sir_c\.proma\agent-workspaces\proma\eedaba80-aff1-4b2e-8dba-21a97cd8f1d7\audit-brief-w2.md`

## 结论

**VERDICT: pass-with-notes**（0 blocker / 0 major；均为文档同步、注释、纵深防御与测试覆盖层面的 minor/note）

## 审计员提出的 minor / note

| # | 项 | 处置（主会话） |
|---|---|---|
| 1 | 文档未随 W2 更新：`PATCHES.md`（42 项/18 工具/两套限额）、`CHANGELOG.md`、`pr/INDEX.md`、无 `results.md` | 审计后已补：`PATCHES.md` 新增「四之四、补丁 W2」并改 W 段旧句；`CHANGELOG.md` 加 `[补丁 W2]` 条目；`pr/INDEX.md` 加行 + 计数 41→42；本目录 `results.md` 补齐 |
| 1b | 注释残留：`apply-patches.sh`（不能 fork/归档…）、`assets/patch-bot-session-tools.cjs`（同句）、`proma-dev-patches.cjs` 头部「落盘审计」未提归档 | 已改（纯注释，不动锚点） |
| 1c | 项目记忆仍是旧结论 `memory/proma-0256-bot-unlock.md:62`、`memory/MEMORY.md:27` | 已用 MemoryUpdate 同步（白名单 20 / 三套限额 / W2 可归档不可 fork） |
| 2 | 纵深防御：`remote_archive_session` 非 Bot 路径原样转发 `args`（若夹带 `_callerKind:'bot'` 会被目标侧采信；当前不可利用——pi/Claude 侧 zod 校验剥离未知键；外部 stdio 客户端可自带但属已声明的 bridge 信任模型） | **已采纳**：`remote_archive_session` 改显式白名单载荷 `{session_id, archived}`，仅 `callerKind==='bot'` 时加 `_callerKind:'bot'`；冒烟补运行期断言（Bot 转发精确 3 字段、非 Bot 剥掉 `_callerKind`） |
| 3 | 测试缺口：归档只测 1 分钟档；`createRemoteToolHandlers('bot')` 注水只静态断言；未测 create→archive 串联 | 已补：`smoke-bot-session-tools.cjs` 加归档 10 分钟/24 小时档假时钟测试（49→57 项）；`smoke-bot-archive-ownership.cjs` 加运行期转发测试（28→31 项）；「Bot 建后归档自己新建的会话」已真机验证（见 results.md） |
| 4 | 提交卫生：别把无关未跟踪目录 `pr/20261210-w30-engineering-test-window/` 一并 stage | 已遵守（只 stage W2 相关文件） |

## 审计员核实无问题的点（摘要）

- **绕过**：本地 `archive_session` 只在 `!sourceSessionId && args._callerKind==='bot'` 或闭包 `callerKind==='bot'` 时生效；有 `sourceSessionId` 的普通 Agent 传 `_callerKind` 无效；`assertOwnership` 带 sourceSid 时不读 callerKind；R1–R7 完全未改。所有 `buildSessionTable` 调用方：`createSessionMcpServer` / `__proma_getPiCustomTools__`（safeCtx 无 callerKind）/ Bot 钩子（`{callerKind:'bot'}` 且无 sessionId）；`buildRemoteSessionTable()` 无参调用行为等同旧版。
- **回归**：R1–R7、both-legacy（`ALLOW_AUDIT-legacy` / `DENY-legacy-no-lineage`）、R7 兄弟 send、`send`/`fork` 分支全部未动；Bot fork 仍 `R6-external-deny`。
- **跨实例**：Bot → bridge → 目标 `createToolHandlers(null)` → `_archKind='bot'` → `W2-bot-archive` 放行；返回 `{session_id,title,archived}`，不回声 `_callerKind`、不崩；Bot 指向本机自身时同 `budgetKey` 下 `archive|…` 共享计数，不绕过限额。
- **限额**：两个 archive 工具映射 `'archive'`；三档窗口 / 「归档操作」「次」/ hint 正确；`mapKey = kind + '|' + key` 三类独立；清理分支 `k.startsWith('archive|')`；被拒早退不记账不审计。
- **审计**：`archived` 字段对两工具一致；独立实跑 Bot 钩子确认 `archived:false` 行与 `archived:true` 行均正确落盘、不含正文。
- **文案**：旧句「不能 fork 或归档」无残留；白名单 20 个与两表可用名逐一对上（session 10 + remote 10，排除 4 个：fork×2、get_my_session_id×2）。

## 审计员已运行命令（快照：修正前）

- `node smoke-bot-session-tools.cjs ../proma-dev-patches.cjs "D:/Proma-dev/resources/app/dist/main.cjs"` → pass=49 fail=0
- `node smoke-bot-archive-ownership.cjs ../proma-dev-patches.cjs` → pass=28 fail=0
- `node --check ../proma-dev-patches.cjs` → OK
- `zod.toJSONSchema(…)` → `additionalProperties:false`；`safeParse` 剥离未知键
- md5：仓库 / `D:/Proma-dev` / `D:/Proma-release` 一致

## 审计后的增量修改（主会话）

审计后按 #2、#3 的建议改了 `remote_archive_session` 载荷与两个冒烟脚本，并改了注释/文档。改完后重跑：
- `smoke-bot-session-tools.cjs` → **57/57**
- `smoke-bot-archive-ownership.cjs` → **31/31**
- 最终版真机复验（pro，新 Bot「归档测试」）：create_session → archive_session(archived:true) → remote_archive_session(instance=pro, archived:false) 三步 ok
（增量修改没有突破审计已核实的归属判定；修改点均被运行期冒烟覆盖。）
