# 结果 — 补丁 W：Bot 会话指挥

> 2026-12-15 深夜 ｜ 用户需求：Bot 能指挥同一个 pro 实例或其他 Proma 实例下的会话（「原来不有那个 remote session 嘛」），要简单改动实现。
> 指挥官：主会话。设计：`design.md` ｜ 审计：`audit-report.md`（首轮 + 增量复核）

## 一句话

Bot 的主对话现在拿到 session / remote-session 两组共 18 个工具，可以列出、新建本实例与其他 Proma 实例的会话，读取消息、发消息派任务；实机「建会话 → 发指令 → 等回复」30 秒跑通。代价是新增了一条信任边界（见下）。

## 流程

| 阶段 | 执行 | 结果 |
|---|---|---|
| 定位 | 主会话 | Bot 的 pi 会话用精简工具集（`openHostedPiSession`），补丁 P 的三组工具进不了它；归属规则对「无身份调用方」是 send 放行 / fork·archive 拒绝；上游建会话预算对无身份调用方不生效 |
| 实现 | 主会话 | `proma-dev-patches.cjs` 新钩子（白名单渲染 + 两套限额 + 落盘审计 + 提示词指引）；`assets/patch-bot-session-tools.cjs`（main.cjs 2 处）；接入 `apply-patches.sh` v0.25（≥0.25 调用、失败即终止） |
| 冒烟 | 主会话 | `assets/smoke-bot-session-tools.cjs` 42 项（桩渲染器实际执行钩子） |
| 真机 | 主会话 | 见下表。中途抓到两个只有真机能暴露的问题 |
| 独立审计 | review 子会话（glm-5.4，只读） | 首轮 **pass-with-notes**（0 blocker / 4 major / 若干 minor）→ 全部处理 → 增量复核 **pass-with-notes（0 blocker / 0 major）**，剩余 minor 已随手修 |
| 部署 | 主会话 | 完整部署链生成 → 两实例替换 `main.cjs` + `proma-dev-patches.cjs`（其余 dist 文件未变）→ pro 正常重启（无调试端口） |

## 真机抓到的问题（静态检查与冒烟都测不出）

| # | 现象 | 根因 | 处置 |
|---|---|---|---|
| 1 | 日志显示「注入 18 个工具」，Bot 却回答「工具清单里没有会话类工具」 | pi SDK 的 `tools` 是白名单匹配器（`createToolNameMatcher`），工具只进了 `customTools`、没进白名单 → 不激活 | W-a 同时把工具名加进 `allowed2` |
| 2 | 修复后某个 Bot 连续两轮坚称「工具仍未挂载」，一次都不调用 | 它的旧对话里有「没有这个工具」的结论，模型沿用旧答案；同进程全新 Bot 一次跑通 | 不是缺陷。写进文档：遇到 Bot 说没有工具，先开新对话 |

## 审计提出并已处理的问题

| 项 | 问题 | 处置 |
|---|---|---|
| M1 | 后台任务 / 例行会话（organizer / supervisor）也被注入，而它们的 `agentId` 是任务 ID → 按 Bot 的限额每换一个任务就换一把钥匙 | 改为仅 `purpose === "main"` 注入 |
| M2 | 归属审计只打标准输出、不落盘；Bot 发出的消息在对方会话里显示为普通用户消息，无从追溯 | 每次建会话 / 发消息追加一行到 `<profile>/bot-session-tools.jsonl`（只记元数据） |
| M3 | 只限了建会话，`send_message` 无限额——而每条消息都会触发对方会话完整跑一轮 | 新增发消息限额 20 / 分钟、60 / 10 分钟、200 / 24 小时，与建会话限额互相独立，本实例与跨实例共用 |
| M4 | 设计里写「给高权限会话发指令有风险」——实际上 0.25.6 的会话权限检查无条件放行，**任何会话**收到消息都会直接执行 | 改正文档与指引表述；指引加「只给用户点名的会话发消息」「对方会话收到消息就会直接执行」 |
| minor | 黑名单式跳过 → 上游新增工具会自动进 Bot | 改为白名单 18 个 |
| minor | 审计把上游 `{error:'字符串'}` 形态记成成功；错误原文可能带 URL | 失败判定覆盖两种形态；错误文本去 URL、截 200 字符（修这一条时冒烟抓出我自己引入的 `[object Object]` 回归，已修） |
| minor | 「仅主对话」实际也覆盖 IM 桥接、定时提醒、任务报告回合 | 文档写明；指引加「这类回合不要主动使用这些工具」 |

## 真机验证证据（pro / 0.25.6）

| 项 | 结果 |
|---|---|
| 启动 | 零 Error；`[Patch v0.25] bot session tools injected: 18 … key=bot:<owner>:<bot>`（仅主对话） |
| 只读 | `mcp__session__list_workspaces` → 1 个工作区；`list_sessions` → 5 个会话；`discover_instances` → 仅本机 pro |
| 写入 | `list_channels` → `list_workspaces` → `create_session`（OpenCode / 标题 / 默认工作区）→ `send_message(wait=true)` → 30 秒拿到「测试OK」；续发「第二轮回 OK」正常 |
| 跨实例通道 | `mcp__remote-session__remote_list_sessions(instance=pro)` → 6 个会话（本机没有第二个实例在线，故对自身走远程链路验证） |
| 实例侧核对 | 被指挥的会话 = OpenCode Go / deepseek-v4.1-flash，两轮消息与 Bot 指令一致 |
| 落盘审计 | `~/.proma-pro/bot-session-tools.jsonl`：`create_session`（记 title）、`send_message`（记 session_id + message_chars）各一行，无正文 |
| 顺带 | **V11（新建 Bot 时选 OpenCode）实机通过**：三个新建 Bot 的模型路由均为 `opencode-go-openai` |

最后一次修订（失败形态判定、错误脱敏、指引一句）只过了冒烟 42/42，未再做真机对话——改动不涉及工具注入与限额逻辑。

## 需要用户知道的事

- **任何会话收到 Bot 的消息都会直接执行**（0.25.6 的会话权限检查无条件放行）。这是「指挥会话」本身的能力；补丁 W 新增的信任边界是：一个会读网页的 LLM → 本机任意会话。系统提示里要求 Bot 只给用户点名的会话发消息。要收回：设 `PROMA_BOT_SESSION_TOOLS=0` 后重启实例。
- **Bot 不能 fork 或归档会话**（沿用外部调用方的降级规则）；后台任务 / 例行会话里不带这些工具。
- **限额**（按 Bot，重启归零）：建会话 8 / 分钟、20 / 10 分钟、50 / 24 小时；发消息 20 / 60 / 200。正常使用够用；Bot 说「已达限额」时就是撞上了。
- 测试期间留下了：一个名为「会话指挥」的 Bot（OpenCode 路由，可直接用或删除）；用户原有「Proma Bot」的对话里多了 4 条测试消息（只读查询 ×2、建测试会话 ×2，测试会话已删）。
- 跨实例指挥（`remote_*`）只对 pro 自身验证了链路；没有第二个实例在线，未做「pro 指挥 release / easy」的实机验证。

## 仍待验证 / 可继续做

- pro → 其他实例的真实跨实例指挥（需要一个与 pro 不同 profile 的实例在线）。
- V12（同渠道切模型后「切回上一模型」）仍未实机验证。
