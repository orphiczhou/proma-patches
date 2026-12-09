# 补丁 U — delegate_agent 支持跨渠道委派

日期：2026-12-09 19:35
实例：pro（19877）+ release（19876）
基线：Proma 商业版 0.23.62 补丁版

---

## 一、需求

> 我需要 pro 和 release 的会话都能派跨渠道模型的子会话。

（补丁 T 修完子会话显示后，用户提出的下一层需求：不只显示，还要能跨渠道选模型。）

---

## 二、根因：委派被双重锁在父会话渠道

```js
// startDelegation
const effectiveModelId = args.modelId !== void 0 ? assertEnabledModelForChannel({
  channelId: ctx.channelId,        // ← ① 校验锁父渠道
  modelId: args.modelId,
  purpose: "创建协作子会话"
}) : ctx.modelId?.trim() || void 0;
const child = createAgentSession(title, ctx.channelId, ctx.workspaceId, effectiveModelId);  // ← ② 创建也锁父渠道
```

配套：
- `getAvailableAgentModels(ctx)` 只列 `ctx.channelId` 的模型 → Agent 根本看不到其他渠道
- `list_available_agent_models` 的描述写死「当前父会话渠道下」，进一步强化了「不能跨」的认知

### 链路确认（决定改哪一处就够）

```
record.channelId → launchDelegation → runRegisteredHeadlessAgent({channelId: record.channelId})
  → runAgentHeadless → orchestrator.sendMessage(runInput) → apiKey = decryptApiKey(channelId)
```

**结论**：只要 `record.channelId` 指向目标渠道，API Key 就会自动按该渠道解析。
所以核心改动是让 `startDelegation` 的目标渠道可覆盖，并把 `record.channelId` 写成目标渠道。

---

## 三、改动（补丁 U，7 处）

脚本：`assets/patch-cross-channel-delegation.cjs`（幂等）

| 补丁 | 位置 | 内容 |
|---|---|---|
| **U1** | `delegateItemType`（批量委派共享 schema） | 加 `channelId` 可选参数 |
| **U2** | 单数 `delegate_agent` schema | 加 `channelId` 可选参数 |
| **U3** | `startDelegation` | 目标渠道 = `args.channelId ?? ctx.channelId`；三路决策见下 |
| **U4** | `record.channelId` | `ctx.channelId` → `targetChannelId`（决定 API Key 来源） |
| **U5** | `list_available_agent_models` 描述 | 「当前父会话渠道下」→「所有已启用渠道」 |
| **U6** | `getAvailableAgentModels` 返回值 | 新增 `availableChannels`（全渠道 + 各自启用模型） |
| **U7** | `getAvailableAgentModels` | 父渠道不可用时不 throw（降级为空列表，仍能列出其他渠道） |

### U3 的三路决策

```js
let effectiveModelId;
if (args.modelId !== void 0) {
  // 显式指定模型：按目标渠道校验归属
  effectiveModelId = assertEnabledModelForChannel({ channelId: targetChannelId, modelId, ... });
} else if (crossChannel) {
  // 跨渠道但未指定模型：取该渠道第一个启用模型（避免误用父渠道的 modelId）
  const first = getEnabledAgentModelSource(targetChannel).find(m => m.enabled);
  if (!first) throw new Error("渠道 X 没有启用的 Agent 模型…");
  effectiveModelId = first.id;
} else {
  // 同渠道：沿用父会话模型（原行为）
  effectiveModelId = ctx.modelId?.trim() || void 0;
}
```

> **关键设计**：跨渠道时**绝不**沿用父会话的 `modelId` —— 否则会拿 A 渠道的模型名去 B 渠道请求，必然 404/401。

---

## 四、真机验证（pro，端到端）

### 4.1 `availableChannels` 返回全渠道（U5/U6/U7）

```json
[{"channelName":"ZLM-CodingPlan","models":[glm-5.3, glm-5.3-flash, glm-5.4]},
 {"channelName":"DeepSeek官方","models":[deepseek-flash, deepseek-v4-pro]},
 {"channelName":"小米 MiMo (API)","models":[mimo-v2.6-pro, mimo-v2.6-flash]},
 {"channelName":"OpenCode Go","models":[8 个]}]
```

### 4.2 跨渠道委派创建成功（U1/U2/U3/U4）

父会话渠道 = **OpenCode Go**（`567d11c9`），委派参数 `channelId=56ecefd2`（DeepSeek）+ `modelId=deepseek-flash`：

```json
{"delegation":{"delegationId":"ddd058ed-…","childSessionId":"f0306175-…",
  "channelId":"56ecefd2-…  ← 目标渠道，不是父渠道",
  "modelId":"deepseek-flash","status":"running"},
 "effectiveModelId":"deepseek-flash"}
```

### 4.3 子会话真实执行（最关键）

子会话 `f0306175` 的消息记录：

```
user      → 你是 Proma 协作子 Agent… 子任务：只回复两个字：收到
assistant → 收到
result    → subtype: success, input 42523 tok, output 24 tok
```

**跨渠道子会话真的跑起来并返回了结果。**

---

## 五、使用方式

Agent 侧流程：
1. `mcp__collaboration__list_available_agent_models` → 看 `availableChannels`，挑 `channelId` + 模型 id
2. `mcp__collaboration__delegate_agent({ task, channelId, modelId })` → 跨渠道委派
3. 不传 `channelId` → 继承父会话渠道（原行为不变）

失败编码：
- 渠道不存在/未启用 → `创建协作子会话引用的渠道不存在或未启用: <id>`
- 渠道没有启用模型且未传 modelId → `渠道 X 没有启用的 Agent 模型，请显式传 modelId…`
- 模型不属于目标渠道 → `模型不属于当前渠道或未启用: <model>`

---

## 六、纳入重建流程

`apply-patches.sh` v0.23 增加补丁 U 段（`PROMA_SKIP_U=1` 可跳过）。

---

## 七、注意

- **release 需重启才生效**（当前进程启动于 19:06，补丁写入 19:31+；本会话宿主是 release，不能自行重启）。
- 跨渠道子会话的**费用计在目标渠道**，不是父会话渠道。
- 跨渠道不改变子会话的 workspace、system prompt、工具集，只换模型与 Key 来源。
