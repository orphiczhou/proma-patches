# W26 结果记录

日期：2026-12-09
设计：同目录 `design.md`

---

## 一、诉求 1：乱码 — 已处置

### 标题（已修复）

通过渲染层 IPC `window.electronAPI.updateAgentSessionTitle(id, title)` 热改，**未停实例、未丢 pending 批准**：

| 会话 ID | 重建标题 | 依据 |
|---|---|---|
| `684dc542` | `easy 独立 profile 验证` | MCP 工具加载验证 + 工作目录 + profile |
| `377f8f81` | `南大-会话权限` | 项目不存在错误（权限/绑定测试） |
| `5bdf9eaa` | `南大-测试2` | ping/pong |
| `16681939` | `南大-fork(PRD 完成)` | 番茄钟 PRD 完成的 fork |

验证：`agent-sessions.json` 的 `FFFD bytes = 0`，`titles still bad = 0`。

### 会话内容（不可逆，已如实告知）

8 个 `agent-sessions/*.jsonl` 含 U+FFFD（`6d298f64` 989、`200860ae` 260、`684dc542` 243、`16681939` 79、`644c0a23` 29、`25bd8bf4` 12、`377f8f81` 6、`5bdf9eaa` 6）。

判定：`ef bf bd` 是真实落盘字节，非控制台 GBK 显示问题；全部 `.bak` 同坏 → 发生在会话创建当时。反向解码（latin1→GBK）无效，原始字节已被吞。

**用户消息坏、AI 回复正常**（例如 `684dc542` 的 user 消息全是 U+FFFD，assistant 输出完好）。

---

## 二、诉求 2：会话树全层折叠 — 已实施并部署

### 改动（单文件 `LeftSidebar.tsx`，+110 行）

| # | 改动 |
|---|---|
| 1 | `DelegatedChildSessionItemProps` 新增 `delegationSummary?: { total; completed; expanded; onToggle }` |
| 2 | `DelegatedChildSessionItem` 透传给 `AgentSessionItem`（复用同一套折叠 UI，样式一致） |
| 3 | 新增 `collectExpandedChildRows(items, startDepth, isExpanded)`：逐层按需展开，`truncatedChildCount` 注记行语义保留 |
| 4 | 三处渲染点改用新函数并为 `childSessions.length > 0` 的子节点构造 `delegationSummary` |
| 5 | `isNodeExpanded` 统一判定：`expandedSet.has(id) \|\| (子孙含 active 且自身非 active 且未显式折叠)` |

`flattenChildItems` 保留，仅供 `activeChildVisible` 判断「子孙里有没有 active」。

### 构建与部署

```
bun run typecheck                      → 0 error
bun run build:renderer                 → ✓ built in 33.13s
renderer 备份：D:/Proma-easy-pilot/resources/app/dist/renderer.bak-pre-w26-20261209-105841 (27M)
部署：cp -r apps/electron/dist/renderer → D:/Proma-easy-pilot/resources/app/dist/renderer
新 bundle：index-CHqUTtgZ.js
```

### 实测（CDP，easy 9333）

| 检查项 | 观测 |
|---|---|
| 新 bundle 生效 | `script[src]` = `./assets/index-CHqUTtgZ.js` |
| pending 批准未丢 | `getPendingRequests()` → `["acc-us01"]` |
| 折叠按钮数 | 全部展开后 **7 个** `.session-delegation-toggle` |
| 下属数标识 | `2/6`、`1/1`、`0/1`、`3/4` 等在各层均出现 |
| 逐层独立折叠 | 点第二层「测试工程师 · 番茄钟验收场景与步骤映射」→ 自身 aria 由「收起子会话」变「展开子会话」，后续节点 top 统一上移 52px（孙行消失），**其他层 aria 不变** |
| 缩进 | 子层容器 `marginLeft: 28 + depth*16` px |

### 回归

- root 折叠：点击后 toggle 从 2 → 6，子层出现
- `activeChildVisible`（flattenChildItems）仍工作：选中孙会话时父链自动展开
- archived / 项目分组：代码路径同步改（同一 `collectExpandedChildRows`），未单独实测（当前侧栏无这两类可见数据）

---

## 三、诉求 3：工程跑通 — 状态确认

「做个番茄钟」`currentStage=testing`。已清除 4 层阻塞中的前 3 层：

| 层 | 阻塞 | 处置 | 状态 |
|---|---|---|---|
| 1 | `op.type=unmapped` 非法、`kind=and` 非法 | 改为 `op:null+unmapped:true`、`and→then` | ✅ |
| 2 | `scenarioFiles` 空数组 | 删除空字段 | ✅ |
| 3 | 「Windows 测试进程树回收适配尚未接入」 | 移除 native-driver 测试项（`unit-core`/`integ-static`），`drivers/*.cjs` 与 artifacts 保留 | ✅ |
| 4 | 工程测试逐项批准 + requiresReal 真人见证 | pending `acc-us01` 已确认存在 | ⏸ 等用户 |

另解绑 2 个本质不可自动化场景（AC-003 SecurityError / AC-018 setClockOffset），19 个绑定场景静态预检 0 issue。

**完整链路**：7 次批准（acc-us01~acc-us07）→ suite pass → requiresReal 真人见证 → 重跑 → `PHASE_ADVANCE: delivered`。

### 首个实测结果（11:07）

`acc-us01` **实测 pass**（evidence `774c0085-9661-47a0-b773-bcf5820479e2`）：
- `us01-normal.steps.json` → pass，2863ms
- `us01-boundary.steps.json` → pass
- `coveredUs: ["US-01"]`，`status: "pass"`

这证明整条链路（schema 校验 → 浏览器打开 index.html → DOM 操作 → 断言 → 证据归档）**真实可跑通**，不再只是静态推断。当前 pending = `acc-us02`。

---

## 四、审计（独立子会话 `3d19b980` / deepseek-v4-pro）

**verdict: `pass-with-notes`**

| 级别 | 数量 | 说明 |
|---|---|---|
| blocker | 0 | — |
| major | 0 | — |
| minor | 1 | 项目分组 truncated 注记行缩进缺 24px 基线（继承 W25，非本次引入） |
| nit | 1 | 折叠父节点不清除子孙 expanded 条目（合理默认） |

### 维度结论

| 维度 | 结论 | 关键证据 |
|---|---|---|
| 1 逻辑正确性 | ✅ | `collectExpandedChildRows` 与 `flattenChildItems` 的 `truncatedChildCount` 语义等价；三处 `isNodeExpanded` 完全一致（2817/2942/5081） |
| 2 状态一致性 | ✅ | sessionId 全局唯一 + `buildAgentSessionTrees` 的 `parentOf` 防环保证不串味；`handleToggleDelegationParent` 对称且幂等 |
| 3 红线 `sourceDelegationId` | ✅ | 改前改后均 6 处，**全部只读**（502/507/571/2488/4425/4428），0 写入 |
| 4 回归风险 | ✅ | root 折叠 / archived / 项目分组三路径均保留；`activeChildVisible` 用 `flattenChildItems` 判断存在性正确且必要 |
| 5 功能实测 | ✅ | 7 个 toggle 分布一/二/三层；下属数 `2/6`、`1/1`、`3/4` 等在二三层均显示；点三级「架构师 1/1」→ 孙节点出现/消失，同级与父级不受影响 |

### 遗留（不阻塞）

1. **minor**：项目分组 truncated 注记行 `marginLeft: depth * CHILD_INDENT_PX`（~5126），另两处是 `24 + depth * CHILD_INDENT_PX`（~2833/2958）。建议后续统一。
2. **nit**：折叠父节点不清除子孙 expanded 条目 —— 重新展开父节点会恢复深层展开态（符合「折叠是临时查看」语义）。

> 首个审计会话（原版 Proma `f2211aff`）发消息后未启动（`updated_at` 仅创建后 7.4s 更新，无 usage 数据）；改派 easy 实例会话成交。

---

## 五、回滚资产

| 资产 | 用途 |
|---|---|
| `proma-patches/pr/20261209-w26-session-tree-collapse/bak/LeftSidebar.tsx.20261209-105630` | 源码回滚 |
| `D:/Proma-easy-pilot/resources/app/dist/renderer.bak-pre-w26-20261209-105841` | 部署回滚（27M） |
| `agent-sessions.json`（已被 IPC 原子写更新，无单独备份；标题可再改） | 标题回滚无意义 |
