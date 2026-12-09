# W27 审计报告 — Windows 机器观察器（独立对抗式审计）

- 审计员：独立只读审计子会话（未参与设计与实现）
- 日期：2026-12-10 ｜ 仓库：`D:/Codes/Proma-Easy-src`（分支 p1-quick-engineering，工作区未提交改动）
- 审计对象：`nanju-engineering-windows-observer.ts`（新增 ~860 行）、`nanju-engineering-windows-observer.test.ts`（新增 760 行）、`agent-orchestrator.ts`（+235/-37）
- 依据：audit-brief-w27.md 11 维度 ｜ 设计 design.md ｜ 实现 implementation-notes.md ｜ 侦察 recon-report.md

## Verdict：**pass-with-notes**（无 blocker、无 major、3 minor）

实现忠实于设计（含 2 处已论证的实现性偏差），fail-closed 逐路径完备，协议零改动，测试声称全部独立复核属实。

---

## 逐维度证据

### 1. AC-3 协议零改动 ✓

- `git status --short` 仅 4 项：M `agent-orchestrator.ts`、M `HANDOFF-20261209-easy.md`（范围外既有修改，按委派排除）、?? observer + observer.test（两个新文件）。
- `git diff --stat -- nanju-engineering-real-evidence.ts nanju-engineering-real-gate.ts nanju-engineering-execution.ts nanju-engineering-approval.ts nanju-gwt-runner.ts nanju-engineering-suite.ts nanju-engineering-browser-driver.ts` 输出为空 → 协议层/门禁/approve/驱动装配全部零字节变化。

### 2. kind 冻结枚举 ✓

- `windowsObservationPoints()`（observer L67-78）：六点 kind = process / cursor-input / process / recording / process / process，全部 ∈ 枚举（协议 `EngineeringObservationPoint` L80 冻结六值；本地对账清单 L87）。
- 与设计 §3.1 映射表逐项一致（走钟/持久化/可见性/截图→process，输入→cursor-input，音频→recording）。
- TS 类型层面 `EngineeringObservationPoint[]` 返回类型已由编译器强制 kind 合法；单测「全部观察点 kind 落在协议冻结枚举内」pass。

### 3. observedVia 严格相等 ✓

- 声明常量 `WINDOWS_OBSERVATION_VIA`（L54-61）同时写进声明（L67-78）与全部六处观测构造（L583/615/652/684/710/746 各 observe 函数均引用同一常量）。
- `WindowsObservationRequest`（L394-413）无 observedVia 字段 → 不存在调用方可自定义的入口；页面不可用/加载超时的失败观测同样取 `point.observedVia`（L818/839）。
- 门禁严格相等校验（real-evidence L903-933）有对照测试：「观测 observedVia 与声明不一致 → host-observation-missing」pass（测试 L728）。

### 4. fail-closed 完备性 ✓（逐路径核过）

观察器层：
- 每点 try/catch → `failureObservation`（passed=false，L406-408）；verdict = failures 为空才 attested（L828-829）。
- 页面打不开（L837-841）/ 加载超时（L815-823）→ 全部选中点失败，不假装通过。
- 时钟未推进（finishedAt ≤ startedAt）→ failures 追加 → rejected（L825-827）。
- 参数非法 → TypeError fail-fast（L410-433；测试 L562）。
- 无任何「失败但继续」路径：观察到 rejected 即不含合法登记（gate 层 registry 拒 verdict≠attested，real-evidence L766-767「取消或未通过的观察不登记」）。

gate 层（未改动的既有保障，本轮复核有效）：
- `registerHostObserverEvidence` 现算 evidenceDigest/contractSha256/device 盖章（real-gate L514-521），观察器不能自报版本。
- `checkTimeWindow`（real-evidence L841-847）：时长非正 / 超 5min / 批准不在窗口 / 完成晚于当前墙钟，逐条 fail-closed。
- binding 全等对账 + 会话校验（换会话 → real-evidence-binding-mismatch，测试 L753 pass）。

orchestrator 层（新代码 L805-947）：批准拒绝（L843-846）/ 特征不可读（L864-868）/ 观察 rejected（L883-886）/ 登记被拒（L893-898）/ ack 拒绝（L919-923）/ 收据签发失败（L928-932）/ 任意异常（L935-938）→ 全部 `return false` 落回见证链。观察循环中失败时登记尚未开始（统一在循环后 L889-891）→ 无残留机器记录；登记中途失败落见证链时，协议 `activeByTestId` 按 testId 覆盖（real-evidence L809）+ 交付门按活跃记录集全等校验 ack（checkDeliveryAck L932-959 sameStringSet）→ 结构上不产生机器+见证混合态。**all-or-nothing 回退语义经协议层源码验证成立**。

### 5. 独立性边界 ✓

- 事实通道仅四类：CDP 引擎读回（时钟采样 L268-270、visibilityState L273-275、探针读回 L299-317、localStorage L329-332）、`isCurrentlyAudible`（默认探针 L555-576）、宿主注入时钟（deps.clock）、CDP 截图（L746-766）。
- 刺激通道：CDP 点击/insertText、真实 reload、win.minimize/restore、宿主自注 Web Audio 振荡器（L308-332，非项目钩子）。
- `__pomoTestApi` 仅出现在头注释（L7，声明禁用），代码零引用；`audioAttempted` 全 diff grep 零命中，未进任何观测记录。
- 走钟点只用页面 `performance.now()`（L597-610），采样表达式返回的页面 `Date.now()` 未参与判定。

### 6. approve 机制未动 ✓

- `nanju-engineering-execution.ts` / `nanju-engineering-approval.ts` 无 diff（维度1 空输出）；orchestrator diff 中工程测试逐项批准路径未被触碰（改动仅新增私有方法 + blocked 分支包裹）。

### 7. 红线 ✓

- 全 diff grep `sourceDelegationId`：零命中。
- `requiresReal` 在 diff 中仅出现于注释与 `filter((t) => t.requiresReal)` 读取（L1063），无任何改 false 的路径；`realTests` 仅扩展透传 `scenarioFiles` 字段（见证链忽略）。
- contract 解析（`nanju-engineering-contract.ts`）零改动。

### 8. 接线正确性 ✓（含 2 处已论证偏差）

- 触发时序：orchestrator L1056 `blockedText.includes('真实能力证据')`；suite L88-90 证明该 blocked 只在**全部 driver pass 且 US 全覆盖**之后才会产生（failed 先短路）→「driver 全 pass 后」时序等价成立。
- 位置偏差（设计 §3.3 字面「pass 后」→ 实现 blocked 分支）：实现纪要决策1 论证 gwt-runner 内写死注入 resolveRealEvidence、pass 后补登记会使已签 ack 的 runIds 集失配——与 checkDeliveryAck 全等语义（L955-957）一致，论证成立。
- 「真人见证只传剩余 tests」→ all-or-nothing 替代：机器链完整成功 = 零见证框；任一环节失败 = 全量见证（见证记录覆盖全部活跃记录，ack 全等成立）。结构安全已验证（维度4），比混合子集更保守。
- approvalRequestId：回调捕获（L832）+ falsy 检查（L843-846），拿不到不伪造；对比既有见证链的合成 id fallback 属既有行为，不在本次范围。
- deviceDetail 两侧同源：witnessScope L1068 `peekEngineeringDeviceDetail(projectId)` ≡ gwt-runner 交付门 L2048/L652 同函数同 Map；登记 device 由 gate 现算（real-gate L514-516）。
- ack 调用签名匹配：`issueBoundaryAckAfterRealConfirmation`（real-gate L213）+ `EngineeringBoundaryAckDecision` 形状（real-evidence L218-224）逐字段对上；`resolveCoverageBoundaryCodes` 在登记后调用，合流结果与登记记录 boundary codes 一致（基础两码同源，observer L80-86 ≡ real-gate L455-458）。

### 9. 时间窗纪律 ✓

- 5min 上限存在并生效：`ENGINEERING_REAL_MAX_OBSERVATION_MS`（real-gate L76）→ gate input（L437）→ `checkTimeWindow` 强制（real-evidence L899/L843-844）。
- 窗口从真实批准起算：`approvedAt = engineeringRealClock.epochNow()`（批准后取，orchestrator L842）；`startedAt = request.approvedAt`（observer L782）→ 协议「approvedAt ∈ [startedAt, finishedAt]」恒满足。
- 单时钟同源：orchestrator 注入 `engineeringRealClock` 给观察器 ≡ registry/门禁同一实例 → INV-C1 通过。
- 登记贴近本轮 GWT：registry 与 `observationPointsByTestId` 均进程内 Map（重启失效），登记发生在 blocked 分支（紧随 suite 轮次），无跨进程持久化假设。7 项串行实测耗时量级（dwell 1.2s + audio 4s + visibility ~1.4s + load 轮询/项）≈ <1min，5min 余量充足。

### 10. 测试质量 ✓（声称全部独立复核属实）

- 新模块单测独立重跑：**37 pass / 0 fail / 178 expect**（137ms，全 fake 无网络）。
- `tsc --noEmit` 独立重跑：退出码 0，无输出。
- 全量 `bun test` 独立重跑：**2510 pass / 22 skip / 209 fail / 4 errors / 166 files** —— 与实现纪要声称逐字一致。
- 基线归因独立抽查：`git stash push -- agent-orchestrator.ts` 后重跑点名两文件（gwt-runner + coding-tree-bridge）得 **133 pass / 11 fail，与带改动完全一致**（两轮 57s/58s）→ 失败确属基线既有，非本次引入；stash 已 pop 恢复（工作区状态已核验复原）。
- 覆盖面对账（测试文件 L278-760）：常量对账 2 + 场景特征纯函数 4 + 点集选择 3 + 探针表达式 1 + 全绿路径 3 + fail-closed 12（点失败/时钟停滞/observedVia 篡改/页面失败/参数非法/清理兜底）+ 默认装配 5 + gate 真实接线 6（AC-1/AC-2/AC-3 对照/未登记/换会话 mismatch/replay）= fail-closed 三类必查用例全在。

### 11. 过度设计/范围蔓延 ✓（基本干净）

- diff 严格限于 3 个目标文件 + 范围外既有 HANDOFF 修改（+22 行，委派声明排除，未审）。
- orchestrator diff 仅两块（新私有方法 L805-947 + blocked 分支包裹 L1063-1130），全部 W27 相关，无顺手改动、无新依赖；observer 模块仅 import `node:crypto`（L23），不 import electron。
- 观察：untracked `apps/electron/_telemetry/` 为测试运行遥测产物（非源码、非本设计产物），commit 时不应混入（见部署建议）。

---

## 问题清单

**Blocker（0）**：无。

**Major（0）**：无。

**Minor（3）**：

1. **默认音频探针时钟基准未走注入通道**（observer L555-576）：`waitUntilAudible` 默认实现的等待窗用 `Date.now()`/`setTimeout` 直取而非 `deps.clock`/`deps.sleep`。仅影响默认装配内部的等待计时，不影响注入型测试与 fail-closed 判定；属装配纯度瑕疵。
2. **场景特征为文本池启发式**（observer L176/L225）：场景 steps/feature 文本未含「响铃/声音/提醒」等词时音频点漏选——漏选点不声明不校验（设计 §3.2 既定规则），该维度退化为 GWT 断言 + 交付 boundary ack 真人确认兜底。对番茄钟 US-05（响铃）是关键点，**部署验收必须核对 `[W27机器观察]` 日志中逐项观察点数**，确认音频点被选中。
3. **可见性点最小化宿主主窗口**（observer L710-744）：用户可见窗口闪隐 ~1.4s/项，依赖 Windows occlusion 检测（若宿主禁用则该点 rejected 落见证链）。实现纪要 R-2 已披露、批准文案已告知，属 UX/环境敏感性而非正确性问题。

---

## 给指挥官的部署/收尾建议

1. **可以 commit**。只 `git add` 三个目标文件（observer.ts / observer.test.ts / agent-orchestrator.ts）；**不要 `git add -A`**——会把范围外的 HANDOFF-20261209-easy.md 和测试遥测目录 `apps/electron/_telemetry/` 混入。commit 末尾带 `Made-with: Proma`。
2. 部署按既有流程：`bun run build:main` → `node --check dist/main.cjs` → cp 到 `D:/Proma-easy-pilot/resources/app/dist/` → 带 `PROMA_INSTANCE` 隔离重启 → 验证启动日志 `[配置] 配置目录: ~/.proma-easy` + grep 新代码命中。
3. 端到端验收（用户在场）重点四项：a) `[W27机器观察]` 日志逐项 verdict 与观察点数（核对点集选择表，尤其 acc-us05 是否选中音频点——minor 2）；b) 真人见证框不再出现；c) 机器观察批准框一次 + 覆盖边界确认框一次（协议硬门，消除的是见证降级不是边界确认）；d) 重声明 testing 后 GWT pass、交付门放行。
4. 若音频点因 Electron autoplay 政策 rejected → 整批落真人见证链属**预期 fail-closed**，不是回归（实现纪要 R-1）；同理可见性点在 occlusion 检测被禁的环境会 rejected 落见证链。
