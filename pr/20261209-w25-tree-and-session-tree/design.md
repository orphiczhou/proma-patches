# design.md — W25：树协议加固 + 会话树三层递归 + PROMA_INSTANCE 回归修复

> 用户 2026-12-09 01:45 授权：「按你的建议分域来改，我去睡觉了，把这个东西全部改好」

## 一、改动范围

按上轮诊断的四项（①②③④）+ 会话树三步（UI 递归 / 新字段 / 回填）+ 一个部署中发现的回归。

| # | 改动 | 文件 | 风险 |
|---|---|---|---|
| ④ | event 落账 `caller_session_id`，借身份检查生效 | `tree-engine.cjs` | 极低 |
| ③ | 保留 done→status 同步 + 新增 `done_without_gate` 检测 | `tree-engine.cjs` | 低 |
| ① | 契约拆两段：root 转发 C 段，C 独立派活 | `nanju-coding-tree-bridge.ts` | 极低 |
| ② | 5 件套模板加「done≠验收」说明（含入契约） | 同上 | 极低 |
| Step1 | 侧栏会话树任意层递归 | `LeftSidebar.tsx` | 中 |
| Step2 | 新增 `delegationParentSessionId` 展示字段 + 3 处写入 | `shared/types/agent.ts`、`agent-session-manager.ts`、`agent-collaboration-tools.ts`、树桥 | 低 |
| Step3 | 回填历史会话父链 | 数据（脚本） | 低 |
| **回归** | **补回 `PROMA_INSTANCE` 分支** | `config-paths.ts` | 高（部署必需） |

## 二、树协议：为什么 ③ 改成「保留同步 + 可检测」

原计划删掉 `leaf.status='done'` 的自动同步（对齐 dsh 的「done event 只写 runtime.state」）。实测代价：

- **6 个既有测试失败**，其中 `R1 审查员全链验收`（root done → root 背书 B → B 背书 A）直接依赖「done event ⇒ status=done」
- 存量树（含用户正在跑的 `nj04f7b`）状态会变

说明这是深度耦合的核心语义，不是能顺带改的。改为：

```
done event  →  status 同步为 done（保留，兼容）
validate    →  新增 done_without_gate：status=done 但 milestone 未全 audit_pass / audit_gate≠pass
               → 报 issue 并指明缺什么、该调哪个工具
root        →  豁免（信任锚，无上游 auditor）
```

这样既不破兼容，又让「拿 status 但没过闸」的树在 `tree_validate` 时暴露——之前这是盲区（`nj04f7b` 的 A-worker status=done 而 3 个 milestone audit_pass 全 null，旧 validate 报 0 issue）。

## 三、树协议 ④：caller 落账（这是真漏洞）

失守链：
```js
// cmdEventAppend（修复前）
const ev = { type: opts.type, ts, meta }        // ← 从不写 caller
// cmdAuditGate
const callerOfDone = doneEvent.meta && doneEvent.meta.caller_session_id   // ← 恒 undefined
if (callerOfDone && callerOfDone !== leaf.session_id) { throw E_BORROWED_IDENTITY }
```
`&&` 短路使整条「commander 不能代写 worker done」的检查**永久失效**。

修复：`ev` 加 `caller_session_id: callerSessionId || null`（引擎自动落账，不依赖调用方自报）；audit 侧优先读事件顶层字段，`meta.caller_session_id` 仅作存量兼容。

## 四、树协议 ①：C-commander 是死会话

旧契约把「建里程碑 / 下发 5 件套 / 编排审计」全部命令给 **root**，而 C 会话创建后从未被发消息（`sdkSessionId=None`、`piSessionFile=None`）。三层结构塌成两层。

新设计：
- `buildCommanderPrompt`（给 root）：只做 **① 把 C 段原文转发给 C**（`send_message`）→ ② 自己写 done 拿 trust-anchor → ③ 等 C 收口后核对 `tree_validate`
- 新增 `buildSubCommanderPrompt`（给 C）：建自己的 milestone、给 A/B 建 milestone、下发 5 件套与审计契约、收口

**零新增宿主依赖**——C 段以文本形式嵌在 root 契约里，root 用现成的 `send_message` 转发。

## 五、会话树：三层递归

### 根因回顾

`isDelegatedChildSession` 要求 `parentSessionId && sourceDelegationId`，而 `delegate_agent(inline:true)` 的 inline 分支**只写 delegationSlot，不写父链**（`agent-collaboration-tools.ts:1077-1108`），`nanju-coding-tree-bridge` 的 `createSession` 更是直接调 4 参 `createAgentSession`、全文件 `updateAgentSessionMeta` 零调用。

且侧栏只有 2 层：`buildAgentSessionTrees` 只返回一层 `childSessions`，`DelegatedChildSessionItem` 不接受 children，`delegationDepth` 在 renderer 零引用。

**致命陷阱**（已避开）：只补数据不改 UI → 孙会话既不入 roots 也不入 childSessions → 从侧栏彻底消失。

### 实施

**Step 1（先做 UI）**
- `AgentSessionTreeItem` 加 `children: AgentSessionTreeItem[]` + `truncatedChildCount?: number`
- `buildAgentSessionTrees` 改递归：全量 `childrenByParentId` + 从「无父或父不在列表」的根深搜，带 `visited` 防环（沿 parentOf 上行检测）+ `MAX_SESSION_TREE_DEPTH=8` + `MAX_SESSION_TREE_CHILDREN=300`
- 新增 `flattenChildItems()` 把递归树拍平成「一行一节点 + depth」，供虚拟列表用
- 三处渲染点（archived / active 虚拟行 / 项目内联）全部改为遍历扁平数组 + `marginLeft: base + depth * 16`
- `getSessionTreeStatus` / `treeContainsSessionId` / `collectDelegatedSessionTreeIds` / `getDirectDelegatedChildren` 全部递归化
- `activeChildVisible` 改为递归判定（孙会话被选中时父链自动展开）
- 扇出超限渲染「另有 N 个未显示」注记行（不静默丢弃）

**Step 2（再补字段）**
- `AgentSessionMeta.delegationParentSessionId?: string`（纯展示，注释明确「不参与权限/写面/归档级联」）
- `updateAgentSessionMeta` 的 Pick 白名单加该字段
- 写入点：`delegate_agent` 的 `slot` 分支与普通 inline 分支、树桥的 C/A/B 创建后（新增 `deps.updateSessionMeta`）
- **不写 `sourceDelegationId`**：`nanju-router-gate.ts:517-524` 的 `isDelegationChildSession()` 用它给 L2 子会话豁免 W19 未绑定写保护（可跨阶段写项目目录），给 AC 会话补等于开项目写权限

**Step 3（最后回填）**
- 从每个委派会话 jsonl 首条 user message 提取「你由父 Agent 会话 X 委派创建，委派 ID 为 Y」
- 树节点会话从 `tree-state.json` 的 leaf parent 链推
- 只给缺 `parentSessionId` 的写；跳过 nanjuProxy、跳过父不存在、跳过非法 UUID

## 六、部署中发现的严重回归（必须记录）

用 0.17.141 源码重建 dist 替换 asar 后，easy 静默跑到了 `.proma-dev` profile：
```
[配置] 配置目录: ~/.proma-dev/（开发模式）
```
bridge 返回的 workspace 变成 `de35c52e`（.proma-dev 的），而真实数据在 `7d9bef5c`（.proma-easy）。

**根因**：`apps/electron/src/main/lib/config-paths.ts` 的 `getConfigDirName()` **从来没有 PROMA_INSTANCE 分支**——
```ts
if (process.env.PROMA_DEV === '1') { _configDirName = '.proma-dev' }
else { _configDirName = app.isPackaged ? '.proma' : '.proma-dev' }
```
而 **0.17.139 打包版的 main.cjs 里有**：
```js
const inst = process.env.PROMA_INSTANCE?.replace(...)
if (inst) _configDirName = `.proma-${inst}`
```
即：源码与发布包不一致。任何从源码重建 dist 的操作都会丢掉多实例隔离。

修复：补回分支（sanitize → 空则跳过），并对齐日志的 mode 文案（实例 X）。

## 七、测试计划与结果

见 results.md。
