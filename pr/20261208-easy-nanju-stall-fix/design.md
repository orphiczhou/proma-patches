# design.md — easy 向导卡死根因定位与修复（多子会话并行 + Linux 远端协作）

## 一、事故现象

Windows easy 实例（Proma-Easy 0.17.139，独立 profile `~/.proma-easy`）里，南大向导 quick 模式项目「做个番茄钟」在 `requirements → prototype` 自动确认成功后**彻底停摆**：

- 用户后续消息只入库、不执行（Proma JSONL 有 user 行，Pi JSONL 零变化）
- bridge `send_message` 在 **0.11–0.27 秒**返回 `status=completed`，但 `reply` 是**上一条** assistant 的旧文本
- UI 无任何报错
- 项目 `02_UX_DESIGN/` 一直为空

## 二、根因（决定性证据：stderr 日志）

给 easy 加启动日志重定向后复现，捕获到真实异常：

```
[Agent 服务] runAgentHeadless 未处理异常: Error: 未找到可用的 MiniMax 渠道：
UX 原型阶段需要 MiniMax-M3 作为作者执行。请在「设置 → 渠道」中添加
provider 为 minimax 且包含已启用的 MiniMax-M3 模型的渠道，然后重试。
    at resolvePrototypeAuthor (main.cjs:77384)
    at getNanjuRouterPrompt (main.cjs:77822)      ← 未捕获
    at AgentOrchestrator.sendMessage (main.cjs:259142)
    at async runAgentHeadless (main.cjs:260582)
    at async send_message (main.cjs:224374)
```

**完整因果链**：

1. 项目进入 `prototype` 阶段，`nanju-model-config.json` 把该阶段的 UX 作者硬性指定为 `minimax:MiniMax-M3`
2. easy 的渠道里**没有可用的 MiniMax**（该渠道已不存在/禁用）
3. `resolvePrototypeAuthor()` 解析失败 → **抛 Error**
4. `getNanjuRouterPrompt()` 内部**没有 try/catch** → 异常冒泡到 `sendMessage`
5. `sendMessage` 的 catch 命中 `if (!this.activeSessions.has(sessionId))` → **静默 return**（不 console.error、不持久化 error 消息、不给 UI 任何信号）
6. bridge 侧 `onError: () => {}`（空实现）→ 调用方拿到假的 `completed`
7. `extractLastAssistantText()` 取到上一条 assistant 文本当本次 reply

**判据**：解绑项目 → 2.97s 真跑通；重新绑定 → 0.11s 秒回旧文本。100% 可复现，因果闭环。

## 三、修复动作

### 3.1 替换项目绑定会话（解决既有会话的坏状态）

原会话 `644c0a23` 在多次失败请求后积累了大量无对应 Pi entry 的用户消息，`piEntryBindings` 已无法覆盖最新的注入告警消息（`227c1615` 无 binding，因为它走 `injectNanjuAssistantMessage` 不进 Pi session）。

做法：从「PRD 完成」那条 assistant（`d0e00b95`，有 binding）fork 出新会话 `16681939`，验证 fork 后功能正常（ping→pong 2.97s），再把 `_nanju-projects.json` / `_project-info.json` 的 `sessionId` 指向它。

备份：`_nanju-projects.json.bak-sessionfix-*`、`_project-info.json.bak-sessionfix-*`、`.bak-unbind-*`。

> 注：`nanju-project.ts` 无进程内缓存（每次读盘），热改即时生效。

### 3.2 修正模型配置（根治：让所有阶段只用实际可用的渠道）

`D:/Proma-easy-pilot/resources/nanju-model-config.json`（**外部配置文件，无需改代码**）。

easy 实际可用渠道：`Proma 官方`（deepseek-flash / glm-5.3-flash / claude / gpt / gemini）、`DeepSeek官方`（**deepseek-v4-pro / deepseek-v4-flash**）；`ZLM-CodingPlan` 与 `小米 MiMo` 的 agentModels 为**空**；MiniMax **不存在**。

原配置的不可用引用（共 6 处主作者 + 4 处 AC 角色）：

| 阶段 | 原配置 | 问题 |
|---|---|---|
| prototype | `minimax:MiniMax-M3` | 渠道不存在 → **本次卡死直接原因** |
| architecture | `glm-zhipu:GLM-5.3` + acDefender `minimax:MiniMax-M3` | ZLM 无模型 + minimax 不存在 |
| coding | `glm-zhipu:GLM-5.3` + acDefender `minimax:MiniMax-M3` | 同上 |
| testing | `deepseek:deepseek-flash`（模型名不存在）+ attacker/defender | 模型名错 + minimax |
| planning | `deepseek:deepseek-flash` | 模型名错（该渠道只有 v4-flash） |

修复策略（按用户「尽量用 flash 级别」要求）：全部改为 `deepseek` 家族，作者用 `deepseek-v4-flash`，AC 审计角色用 `deepseek-v4-pro`（需要更强判断）。

共 20 处改动，含 `acPresets` 与 `proxyCandidates`。备份 `nanju-model-config.json.bak-model-unavailable-20261208-214926`。

**注意**：`nanju-model-config.ts:506-520` 有模块级 `_cache`，改配置后**必须重启**才生效。

## 四、修复验证

| 项 | 结果 |
|---|---|
| 日志出现 `[Agent 编排] 开始通过 Adapter 遍历事件流...` | ✅（修复前从未到达此步） |
| 无新增 `未找到可用的 MiniMax 渠道` 异常 | ✅ |
| `02_UX_DESIGN/prototype.html` | ✅ **43791 字节已产出** |
| 内容覆盖 | timer/pause/reset/setInterval/localStorage 齐全，「番茄」出现 21 次，注明依据 PRD v1.1 覆盖 US-01~US-07 |
| 自动委派子会话 | ✅（`edf1665b…`，符合调度员门禁「不能自己写文档」） |
| 遥测 | `model.config-autofix` ×2、`delegate.guard.role-exempt (stage=prototype)` |

## 五、附带发现的四个上游缺陷（建议提交 Proma-Easy）

| # | 缺陷 | 位置 | 影响 |
|---|---|---|---|
| D1 | `resolvePrototypeAuthor` 抛错未被捕获 | `nanju-router-prompt.ts:812 getNanjuRouterPrompt` | 缺一个渠道 = 整个会话静默假死 |
| D2 | `sendMessage` catch 的静默分支 | `agent-orchestrator.ts:3591 if (!this.activeSessions.has(sessionId))` | 不写日志不写错误消息，用户零线索 |
| D3 | 阶段检查点从未成功过 | `nanju-snapshot.ts:98 createSnapshot` 调 `forkAgentSession({sessionId})` **从不传 `upToMessageUuid`** | 自 2026-08 引入以来 100% 失败，回滚点永远缺失 |
| D4 | bridge `onError` 空实现 | `session-tool-handlers.ts:309` | 调用方无法区分「真完成」与「根本没跑」 |

D1+D2 组合是本类故障的通用放大器：**任何 getNanjuRouterPrompt 内的异常都会变成不可见的会话假死**。
