# design.md — 树协议诊断 + 会话树改造方案（参考 dsh-tree-harness / dsh-session-tree）

## 一、先纠正三个错误前提（本轮子会话实测推翻）

| 我原先的判断 | 实测真相 |
|---|---|
| `tree-state.json` 的 `events` 为空，说明协议没跑 | **文件根本没有顶层 `events` 字段**，事件在 `leaves[*].events`。root=2、A-worker=4、C-commander=0、B-worker=0 |
| worker 没做协议仪式 | **A-worker 全做了**：22:41 `brief_echo`（my_understanding）→ 22:51 `brief_echo`（alignment + auditor_session_id）→ 22:55 `status_check`（percent/self_check）→ 23:04 `done`（outputs/self_check/us_coverage） |
| A/B 都卡 pending_brief | **只有 B 卡**，且 B-worker 会话 jsonl **只有 1 条 user message（23:07 才发出）**；C-commander **连 jsonl 都没有**（创建后从未启动） |

**所以协议本身是好的，A-worker 是合规样本。** 真实卡点是另外三件事。

## 二、树协议的三条真实根因

### R1. 派发通道没有协议注入（最关键）

`dsh-tree-engine`（参考实现）里，引擎把 `settleTextFor(role)` 拼进子会话 prompt（`index.js:66-84, 115-119`）——**角色协议由引擎强制注入**。

Proma-Easy 没有这层：`nanju-coding-tree-bridge.ts:764-790` 只给 root 一份启动契约，之后 root 靠 LLM 自己手写 5 件套。实测 root 给 A-worker 写了 6.4KB 完整契约，给 B-worker **0 处提到 `tree_`**。

→ 同一棵树里，A 合规而 B 完全不知道要走协议。

### R2. C-commander 是死会话

`nanju-coding-tree-bridge.ts:774-776` 的启动契约把「为 Worker 加里程碑、下发 5 件套」直接命令给 **root**，而 C-commander 会话创建后从未被发送任何消息（`sdkSessionId=None`、`piSessionFile=None`、`createdAt==updatedAt`）。

→ root 只能自己兼任 commander，C 层形同虚设。dsh 的分层派发在这里塌成两层。

### R3. 完成闸被另一条写路径短路（严重）

`tree-engine.cjs:1613`：
```js
if (opts.type === 'done' && leaf.status !== 'done') {
  // 风险：worker 通过 done event 直接拿到 status=done 绕过 set-status done 校验。
  // 决策（V10 spec）：... 决策是"不修"
  leaf.status = 'done';
}
```

代码注释**自己承认这个风险**但决策不修。后果：`cmdLeafSetStatus` 的四道硬闸（milestones 非空、milestone audit_pass、expect_outputs 落盘、audit_gate）全部可被 `event_append(type=done)` 绕过。

对照 dsh：`engine.js:464-468` 里 done event 只写 `runtime.state='succeeded'`，**不动 status**。

### R4. 借身份检查恒跳过（配套漏洞）

`cmdAuditGate`（`tree-engine.cjs:2341`）：
```js
const callerOfDone = doneEvent.meta && doneEvent.meta.caller_session_id;
if (callerOfDone && callerOfDone !== leaf.session_id) { throw E_BORROWED_IDENTITY }
```
但 `cmdEventAppend`（同文件 1562）构造事件是：
```js
const ev = { type: opts.type, ts, meta };
```
**从不写 `caller_session_id`** → `callerOfDone` 恒为 `undefined` → 这条防「commander 代写 worker done」的检查**永远不触发**。

## 三、会话树为什么平铺（三个原因叠加）

### 条件链（缺一不可）

`LeftSidebar.tsx:490-492`：
```ts
function isDelegatedChildSession(session) {
  return !!session.parentSessionId && !!session.sourceDelegationId
}
```

`LeftSidebar.tsx:509-531`：
```ts
if (isDelegatedChildSession(s) && s.parentSessionId && sessionIds.has(s.parentSessionId)) {
  childrenByParentId.get(s.parentSessionId).push(s); continue   // 不是 root
}
roots.push(session)
return roots.map(s => ({ session: s, childSessions: childrenByParentId.get(s.id) ?? [] }))
```

### 原因 1：inline 委派不写父链

`agent-collaboration-tools.ts:1077-1108`：
```ts
const inlineMode = args.inline === true
const child = createAgentSession(...)          // 无条件建会话
if (!inlineMode) {
  updateAgentSessionMeta(child.id, { parentSessionId, rootSessionId, sourceDelegationId, ... })  // 只有这里写
} else if (args.nanjuProxy === true) { updateAgentSessionMeta(child.id, { nanjuProxy: true }) }
else if (slot) { updateAgentSessionMeta(child.id, { delegationSlot: slot }) }                    // inline 永不写父链
```

而 `nanju-router-prompt.ts:648/660/674/721` 明确要求：
```
用 delegate_agent(inline:true, channel=<攻击者>, model=…) 创建攻击者
```

**→ 所有 AC 审计会话必然平铺。**

语义错位：工具 schema 说 inline 是「内联子Agent（不在侧边栏创建会话）」，实现却是**无条件 createAgentSession**，只是不写父链 → 子会话全部泄漏成顶层会话。

### 原因 2：树节点会话也没写父链

`nanju-coding-tree-bridge.ts` 的 `createSession` 直接调 `createAgentSession(title, channel, workspace, model)`（4 参，无 meta），全文件 `updateAgentSessionMeta` **零调用**。三层结构只存在于 `tree-state.json`，从未回写会话 meta。

### 原因 3（致命）：侧栏只有 2 层，没有孙会话渲染器

- `buildAgentSessionTrees` 只返回一层 `childSessions`
- `DelegatedChildSessionItem`（:4434-4468）不接受 children
- 四个渲染点全是单层 `for/map`（:2751/:2839/:4907 + :1055）
- `delegationDepth` 在 renderer **零引用**

**⚠️ 关键警告：如果只补数据不改 UI，这 11 个会话会从侧栏彻底消失**——孙会话既不入 roots（有父），也不入 childSessions（父不是 root），会被静默丢弃。

## 四、改造方案

### 4.1 会话树（顺序不可变）

**Step 1 — UI 递归化（必做前置）**
- `buildAgentSessionTrees`：全量 `childrenByParentId` + 从「无父或父不在列表」的根做深搜，带 `visited` 防环 + `MAX_DEPTH` 上限
- `AgentSessionTreeItem` 改为 `{ session, children: AgentSessionTreeItem[] }`
- 新增递归组件 `<DelegationNode depth>` 替代 3 处 `childSessions.map` + pinned 的 `getDirectDelegatedChildren`
- `getSessionTreeStatus` / `treeContainsSessionId` / `countCompletedDelegatedChildren` / 两侧 `collect…TreeIds` 同步递归化
- 缩进 `paddingLeft: 6 + depth * 13`（dsh 做法），替掉现有的 `ml-3/ml-6/ml-7` 魔数
- 子节点数上限 300 + "+N more" 注记（dsh 做法），防大扇出卡死

**Step 2 — 新增纯展示字段 `delegationParentSessionId`**
- `packages/shared/src/types/agent.ts` 加字段
- `updateAgentSessionMeta` 的 Pick 白名单（`agent-session-manager.ts:593`）加该字段
- `delegate_agent` 的 inline 分支写它；`nanju-coding-tree-bridge` 的 createSession 后补写
- 侧栏树构建读 `parentSessionId ?? delegationParentSessionId`

> **为什么不直接补 `sourceDelegationId`**：`nanju-router-gate.ts:517-524` 的 `isDelegationChildSession()` 用它给 L2 委派子会话**豁免 W19 未绑定写保护**（可跨阶段写项目目录）。给 AC 审计会话补这个字段 = 让攻防子会话获得项目写豁免。源码 `:1099-1101` 的注释明确否决过这条路。

**Step 3 — 回填历史数据**
- AC 审计会话可从各自 jsonl 首条 user message 精确恢复：`你由父 Agent 会话 <uuid> 委派创建，委派 ID 为 <uuid>`（`agent-collaboration-utils.ts:115`）
- 实测可 100% 对上：`e9dc9da5 → 25bd8bf4/4f97d0e9`、`9c9f1325 → 25bd8bf4/b25d6df4`、`2cbe4784 → edf1665b/9656d906`、`fbf4c2af → 200860ae/5cbf406c`
- 树会话从 `tree-state.json` 的 parent 链推
- **必须停实例再改**（运行时会全量覆写 `agent-sessions.json`）

### 4.2 树协议改进（按 ROI 排序）

| # | 改动 | 工作量 | 风险 |
|---|---|---|---|
| ① | 启动契约拆两段：root 只做 root 自证 + 把 C 段原文发给 C，由 C 建里程碑/派 A、B | ~40 行（可先纯 prompt 验证） | 极低 |
| ② | 5 件套模板末尾固定一行「完成后必须 `tree_event_append(type=done)`，done≠验收通过」 | 模板 20 行 | 低 |
| ③ | 删 `tree-engine.cjs:1613` 的 status 自动同步 + `validate` 加 `done_without_gate` 检查 | ~25 行 | 高-可控（存量树需 migrate） |
| ④ | `ev.meta.caller_session_id` 落账（`1600` 行附近） | 2 行 | 极低 |
| ⑤ | 移植 `displayStateOf` + 一叶一行紧凑 render（现在 `tree-mcp-tools.ts:38` 全量 pretty-print） | ~80 行 | 低 |

### 4.3 不建议移植的部分

| 项 | 原因 |
|---|---|
| `LEAF_WRITE_MATRIX` | 可移植但约 200-250 行、需给 5 个 dispatch 函数穿 caller（现在只有 event/audit/communication 三分支透传），且 Proma-Easy 的 tree-engine **零单测**（dsh 有 262 例），只能靠真机回归 |
| `tree_doctor` | 7 项里 5 项强绑 DSH（包名、cordis.patch.yml、sweepMode、DSH 版本）。注意：**doctor 查的是「工具装没装上」，不是「协议漏了没有」**——用户的"自检工具能发现漏协议"假设在 dsh 里其实也不成立，dsh 靠的是结构耦合不让漏 + 面板派生态让漏了可见 |
| `ports.dispatch` | 依赖 `services.subagents` + 活 `Agent` 对象 + `maxDepth`，Proma 无此形状 |
| skill provider 挂载 | Proma 已有 `default-skills/tree-*` 3020 行，此项无差距 |

## 五、测试计划

1. UI 递归：造 3 层会话（root → child → grandchild），验证孙会话可见、缩进正确、折叠展开正常
2. 字段写入：新建 AC 审计会话，确认 `delegationParentSessionId` 被写入且**未**写 `sourceDelegationId`
3. 数据回填：回填后 11 个会话全部入树，且当前选中会话不消失
4. done 闸：`event_append(done)` 后 `status` 不应变 done（改动后），`validate` 应报 `done_without_gate`
5. 借身份：commander 代写 worker done，`audit_gate` 应抛 `E_BORROWED_IDENTITY`
6. 分层派发：C-commander 收到自己的契约并能给 A/B 派活
