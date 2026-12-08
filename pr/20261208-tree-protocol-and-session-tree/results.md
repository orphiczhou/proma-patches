# results.md — 树协议与会话树诊断结果

## 一、最重要的结论：协议本身没坏，A-worker 是合规样本

`tree-state.json` 里 A-worker 的完整事件链（本轮实测）：

| 时间 | 事件 | meta 关键字段 |
|---|---|---|
| 22:41:33 | `brief_echo` | `my_understanding`, `milestones_preview` |
| 22:51:57 | `brief_echo` | **`alignment`**, `auditor_session_id` |
| 22:55:03 | `status_check` | `percent`, `self_check`, `step`, `milestone` |
| 23:04:00 | `done` | `outputs`, `self_check`, `us_coverage` |

root 也有 `plan` + `done`。**协议仪式是完整执行的。**

我之前说"events=0、协议没跑"是查错了字段——`tree-state.json` **没有顶层 `events`**，事件在 `leaves[*].events` 里。

## 二、三条真实根因（与协议无关）

| # | 根因 | 代码位置 | 后果 |
|---|---|---|---|
| R1 | 派发通道不注入协议 | `nanju-coding-tree-bridge.ts:764-790` 只给 root 一份契约 | 同一棵树上，root 给 A 写了 6.4KB 完整 5 件套，给 B **0 处提到 `tree_`** |
| R2 | C-commander 是死会话 | `:774-776` 把 C 的职责直接命令给 root | C 创建后从未被发送消息（`sdkSessionId=None`） |
| R3 | done event 无条件短路 status | `tree-engine.cjs:1613` `leaf.status='done'` | 绕过 `cmdLeafSetStatus` 的四道硬闸。代码注释自己承认风险但决策"不修" |
| R4 | 借身份检查恒跳过 | `tree-engine.cjs:1562` `const ev={type,ts,meta}` 从不写 caller | `cmdAuditGate:2341` 的 `callerOfDone` 恒 undefined，检查永不触发 |

对照 dsh-tree-engine：done event 只写 `runtime.state='succeeded'`，**不动 status**（`engine.js:464-468`）；协议通过 `settleTextFor(role)` 由引擎强制注入子会话 prompt（`index.js:66-84`）。

## 三、会话树：三个原因叠加，且**改法有严格顺序**

### 为什么平铺

1. **`delegate_agent(inline:true)` 不写父链**：`agent-collaboration-tools.ts:1077-1108` 只在 `!inlineMode` 分支写 `parentSessionId`/`rootSessionId`/`sourceDelegationId`。而 `nanju-router-prompt.ts:648/660/674/721` 明确要求 AC 审计用 `inline:true` → **必然平铺**
2. **树桥也不写**：`nanju-coding-tree-bridge.ts` 的 `createSession` 调 4 参 `createAgentSession`，全文件 `updateAgentSessionMeta` 零调用
3. **侧栏只有 2 层**：`buildAgentSessionTrees` 只返回一层 `childSessions`；`DelegatedChildSessionItem` 不接受 children；四个渲染点全是单层；`delegationDepth` 在 renderer 零引用

### ⚠️ 致命陷阱（必须写进任何实施方案）

**如果只补数据不改 UI，这 11 个会话会从侧栏彻底消失**——孙会话既不入 roots（有父），也不入 childSessions（父不是 root），被静默丢弃。连"当前选中会话"都会消失（`getVisibleAgentProjectSessions` 的 `treeContainsSessionId` 找不到它）。

### 修复顺序（不可变）

1. **先 UI 递归化**（`buildAgentSessionTrees` + 递归组件 + 状态聚合函数全部递归化 + `visited` 防环 + `MAX_DEPTH`）
2. **再新增纯展示字段 `delegationParentSessionId`**（inline 分支与树桥各写一次）
3. **最后回填历史数据**（可从每个会话 jsonl 首条 user message 精确恢复父 ID，实测 4 个全部对上）

**绝不能补 `sourceDelegationId`**：`nanju-router-gate.ts:517-524` 的 `isDelegationChildSession()` 用它给 L2 委派子会话**豁免 W19 未绑定写保护**（可跨阶段写项目目录）。给 AC 会话补这个字段 = 让攻防子会话获得项目写权限。源码注释明确否决过。

## 四、本轮附带验证

给从未启动的 C-commander（`fdbf0695`）派活，验证 R2：

| 项 | 派活前 | 派活后 |
|---|---|---|
| `sdkSessionId` | `None` | **`01a2563a-e506-…`** |
| `piSessionFile` | `None` | **有（73492 字节）** |
| 消息数 | 0 | 1（已收到指令，正在运行） |

→ **C 完全可用，只是从来没人给它派活**。这证实 R2 是"派发缺失"，不是"会话坏了"。

另观察到 B-worker 状态从 `pending_brief` 变为 `pruned`（非本轮操作所致，可能是之前的清理）。

## 五、dsh 参考实现里值得抄与不值得抄的

**值得抄**：
- 引擎注入角色协议（`settleTextFor`）→ 对应 R1
- 递归树 + `visited` 防环 + `MAX_DEPTH=8` + `paddingLeft: 6+depth*13` + `MAX_CHILDREN=300` + "+n more"
- 环孤儿补根（先按全图可达性找不可达节点补成 root）
- done event 不改 status 的设计（对应 R3）

**不值得抄**：
- `tree_doctor`：7 项里 5 项强绑 DSH。而且**它查的是"工具装没装上"，不是"协议漏了没有"**——"自检工具能发现漏协议"这个假设在 dsh 里也不成立
- `LEAF_WRITE_MATRIX`：可移植但 200-250 行，且 Proma-Easy 的 tree-engine **零单测**（dsh 有 262 例），只能真机回归
- `ports.dispatch` / `tokenMeter`：强依赖 DSH 宿主形状
- skill provider：Proma 已有 `default-skills/tree-*` 3020 行，无差距

## 六、工作量与风险

| 改造 | 工作量 | 风险 |
|---|---|---|
| UI 递归化（Step 1） | 中（LeftSidebar.tsx 多处 + 4 个聚合函数） | **中**：渲染层大改，需回归折叠/选中/归档/pinned |
| 新增 `delegationParentSessionId`（Step 2） | 小（1 字段 + 3 处写入 + 1 处读取） | 低（纯展示，不动安全语义） |
| 回填历史数据（Step 3） | 小（脚本 + 停实例） | 低（有精确恢复源） |
| 树协议 ①（契约拆两段） | ~40 行 | 极低 |
| 树协议 ②（模板加 done 说明） | 20 行模板 | 低 |
| 树协议 ③（删 done 短路） | ~25 行 + migrate | **高**（存量树受影响） |
| 树协议 ④（caller 落账） | 2 行 | 极低 |

**部署约束**：改源码后需 `bun run electron:build` + 打包替换 `D:/Proma-easy-pilot/resources/app.asar`（当前运行的是 0.17.139 asar，源码是 0.17.141）。
