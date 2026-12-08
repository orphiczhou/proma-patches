# results.md — W25 实施与验证结果

## 一、结论速览

| 项 | 状态 |
|---|---|
| 树协议 ④ caller 落账 | ✅ 实测 event.caller_session_id = 写入者；代写 done 被 `E_BORROWED_IDENTITY` 拒绝 |
| 树协议 ③ done_without_gate | ✅ worker 拿 status=done 但无 milestone → validate 检出并给出下一步；root 豁免 |
| 树协议 ① 契约拆两段 | ✅ buildSubCommanderPrompt 已生成，root 契约含「第一步转发 C 段」 |
| 会话树 UI 递归 | ✅ **三层实测渲染：left 34 → 55 → 71** |
| 会话树新字段 | ✅ 历史回填 10 条，跳过 6 条已合规的 |
| config-paths 回归 | ✅ 补 PROMA_INSTANCE 后 easy 正确读 .proma-easy（23 会话） |
| 既有测试回归 | ✅ 零新增失败（基线 4 个 Windows 路径隔离问题未变） |

---

## 二、树协议验证（真实 tree-engine 跑）

### ④ caller 落账 + 借身份

```
1) init ok = true
2) leaf add ok = true
3) event append ok = true
4) event.caller_session_id = bbbbbbbb-1111-4222-8333-444444444444   ← worker 自己的 session
5) 落账正确 = true
6) 代写 done 被拒 = true ( E_BORROWED_IDENTITY )                    ← 修复前此检查永不触发
7) validate issues = (none)
```

### ③ done_without_gate

```
1) worker done event ok = true
2) status 已同步 = done                    ← 兼容保留
3) validate issues = alignment_not_recorded, done_without_gate
4) done_without_gate 被检出 = true
5) detail = status="done" but acceptance gate not satisfied (no milestones;
   audit_gate verdict="required"). A done event syncs status without running the hard gates;
   run tree_milestone_set_result (independent auditor) + tree_audit_gate, then
   tree_leaf_set_status done to re-verify.
6) root 豁免（无 issue）= true
```

### ③ 的决策变更（重要）

原方案「删除 done event 的 status 同步」实测导致 **6 个既有测试失败**（含 `R1 审查员全链验收`），说明多数流程隐式依赖该语义。改为「保留同步 + validate 新增检测」，零测试破坏。

---

## 三、会话树三层渲染实测

构造三层测试数据（`树测试-根 → 树测试-子 → 树测试-孙`），用 CDP 读取真实 DOM 几何：

| 会话 | left(px) | depth |
|---|---|---|
| 树测试-根 | 34 | 0 |
| 树测试-子 | 55 | 1 |
| 树测试-孙 | **71** | **2** |

- 侧栏徽标 `树测试-根 0/1` 正确识别 1 个直接子会话
- `distinct lefts = [24, 34, 36, 52, 55, 71]` → 多层缩进生效
- 验证后已归档这 3 个测试会话

**真实数据下的三层树**（逻辑复刻 `buildAgentSessionTrees`）：

```
644c0a23 [d0] 做个番茄钟
  25bd8bf4 [d1] 需求分析师 · 番茄钟 PRD
    e9dc9da5 [d2] AC审计-攻击者（番茄钟PRD）
    9c9f1325 [d2] AC审计-防御者（番茄钟PRD）
16681939 [d0] 番茄钟（fork）
  edf1665b [d1] UX 顾问 · 番茄钟原型
    2cbe4784 [d2] AC攻击者-番茄钟原型R1
    99916b93 [d2] AC防御者-番茄钟原型R1
    2346b268 [d2] AC攻击者复审-番茄钟原型R2
    02f47044 [d2] AC防御者-番茄钟原型R1补
  200860ae [d1] 架构师 · 番茄钟架构设计
    fbf4c2af [d2] 架构文档对抗审查者
  fdbf0695 [d1] [Tree Commander] 做个番茄钟
    7e6fccad [d2] [Tree Worker] 做个番茄钟
  5e7424a6 [d1] 独立审计员 B · 交叉审计
  199824dc [d1] 独立审计员 B · 交叉审计（重派）
  6d298f64 [d1] 测试工程师 · 番茄钟验收场景
    d2197c24 [d2] 攻击者：番茄钟验收场景审查（第1轮）
```

23 个会话 → 7 个 roots，16 个正确入树（含 10 个 d2 孙会话）。

## 四、回填详情

写入 10 条（备份 `agent-sessions.json.bak-w25-backfill-*`）：

| 会话 | 父 |
|---|---|
| fdbf0695 [Tree Commander] | 16681939 |
| 7e6fccad [Tree Worker] | fdbf0695 |
| 02f47044 AC防御者-R1补 | edf1665b |
| 2346b268 AC攻击者复审-R2 | edf1665b |
| 2cbe4784 AC攻击者-R1 | edf1665b |
| 99916b93 AC防御者-R1 | edf1665b |
| 9c9f1325 AC审计-防御者 | 25bd8bf4 |
| e9dc9da5 AC审计-攻击者 | 25bd8bf4 |
| d2197c24 攻击者-验收场景 | 6d298f64 |
| fbf4c2af 架构文档对抗审查者 | 200860ae |

跳过 6 条：均已有正确 `parentSessionId`（`5e7424a6`、`199824dc`、`200860ae`、`25bd8bf4`、`6d298f64`、`edf1665b`）。

**未写 `sourceDelegationId`**（安全约束，见 design §五）。

## 五、部署事故与修复（最重要的一条）

### 现象
重建 dist 替换 asar 后，easy 读到了 `.proma-dev` 的数据（workspace `de35c52e`，只有 1 个会话），而不是 `.proma-easy`（`7d9bef5c`，23 个会话）。

### 根因
`config-paths.ts getConfigDirName()` 缺 `PROMA_INSTANCE` 分支——**源码与 0.17.139 发布包不一致**：
- 发布包 asar：`PROMA_INSTANCE` → `.proma-<inst>` 优先
- 源码：只有 `PROMA_DEV` 与 `isPackaged`

### 影响面
**任何从源码重建 dist 的操作都会丢多实例隔离**。不只 easy，pro（`Proma-green`，靠 `PROMA_INDEPENDENT_PROFILE`）也可能受影响。

### 修复
补回分支（sanitize + 空则跳过），日志 mode 文案对齐（`实例 <name>`）。重建后实测：`workspaces=2  sessions=23`，`7d9bef5c | 南大向导`。

## 六、既有测试状态

| 测试 | 基线（stash 后） | 改动后 |
|---|---|---|
| nanju-coding-tree-bridge.test.ts | 4 fail / 24 pass | 4 fail / 24 pass |
| nanju-router-gate.test.ts | 1 fail（单跑确认） | 1 fail |

4 个失败在**未改动的基线**上同样失败，全是 Windows 路径隔离夹具问题：
```
[test-home-fixture] 项目目录 未落在隔离目录内：C:\Users\...\proma-test-xxx\.proma\...
（隔离根 C:\Users\...\proma-test-xxx）
```
路径明明在隔离根内，`rig.contains()` 判定失败——Windows 路径比较 bug，与本次改动无关。

另 1 个 `Bash 命令提及 delivered 项目 08_APP 尾随路径 → 放行` 也是基线复现（`目标路径在 ，不在豁免范围` = 路径提取为空）。

**结论：零新增测试失败。**

## 七、部署产物

| 项 | 状态 |
|---|---|
| easy 构建产物 | `resources/app/dist/`（新）+ `app.asar.disabled`（旧 204MB 保留作回滚） |
| 旧 dist 备份 | `resources/app/dist.bak-pre-w25` |
| 主进程 | 7-8 进程运行，bridge 19876 `instance=easy` |
| profile | `~/.proma-easy`（23 会话，南大向导 + 默认项目） |
| 树状态 | `nj04f7b` validate **0 issue**（A-worker 已被 C-commander 补审计，3 个 milestone 全 audit_pass=true，gate=pass） |

## 八、遗留与建议

1. **`nj04f7b-C-commander` 仍 active**：契约已改但要用新契约重新派活才会生效（老会话已拿到旧契约）。下次 coding 阶段会自动用新契约。
2. **`tree_doctor` 未移植**（评估后判定不值得，见 design §四）。
3. **`LEAF_WRITE_MATRIX` 未移植**：约 200-250 行 + 需给 5 个 dispatch 穿 caller，而本仓 tree-engine 零单测（dsh 有 262 例），风险不可控。
4. **建议把 config-paths 修复推给上游**（`orphiczhou/Proma-Easy`）——这是源码与发布包的真实漂移。
