# W27 设计 — Windows 机器观察器（消除 requiresReal 真人见证）

> 日期：2026-12-10 ｜ 状态：已裁决 ｜ 仓库：`D:/Codes/Proma-Easy-src`（p1-quick-engineering）
> 侦察报告：`C:/Users/sir_c/.proma/agent-workspaces/proma/eedaba80-aff1-4b2e-8dba-21a97cd8f1d7/recon-report.md`（实现前必读）

## 1. 根因

requiresReal 门禁的宿主观察器只有 Linux 版（`nanju-engineering-linux-observer.ts`）。Windows 上无任何 `registerHostObserverEvidence` 登记 → 机器点一律 `requires-real-unattested` → 兜底走 `EngineeringHumanWitness` 真人见证弹框，且触发「重新声明 testing 重跑 suite」→ 用户要点 14+ 次批准。

## 2. 目标与非目标

**目标**：新增 Windows 观察器，对 browser-file 验收项产出宿主侧机器证据（CDP 读回/Chromium 音频管线/宿主墙钟/截图存证），走 `registerHostObserverEvidence` 正规登记，机器点不再需要 human-witness 降级；suite 不再因 requiresReal 二次重跑。

**非目标（硬边界）**：
- 不改 `nanju-engineering-real-evidence.ts` / `nanju-engineering-real-gate.ts` 协议语义（冻结层）
- 不动工程测试逐项批准（approve）机制
- 不把 requiresReal 改 false、不解析项目自报结论作为事实源
- 不承诺「零真人」：交付门 boundary ack（`coverage-unverified-unacked`）是协议硬门，仍需用户一次确认

## 3. 架构：`apps/electron/src/main/lib/nanju-engineering-windows-observer.ts`

完整复刻 linux-observer 五段式（点常量 → 依赖注入 → 纯函数 → 默认实现 → run 入口），结构不变量照抄：
只读系统事实、不读项目自报、不解析项目 stdout、不写项目文件、观察器不生成见证不做登记（登记在 gate 层）、全部依赖注入、fail-closed、时钟未推进即 rejected。

### 3.1 观察点集（windows.* 命名空间）

| 点 id | kind（冻结枚举内取用） | observedVia | 原语 | 覆盖 |
|---|---|---|---|---|
| `windows.timer.wallclock-progress` | `process` | `host.wallclock-vs-dom-sample` | 宿主墙钟 + CDP 两次采样 DOM 计时文本对照 | US-01/03 |
| `windows.cursor-input.keyboard` | `cursor-input` | `host.cdp-input-dispatch` | CDP Input.dispatchKeyEvent/insertText（isTrusted）+ 焦点/值读回 | US-04 |
| `windows.storage.reload-persist` | `process` | `host.cdp-reload-readback` | CDP Page.reload + localStorage/DOM 读回 | US-02/07 |
| `windows.audio.tab-audible` | `recording` | `host.webcontents-currently-audible` | `webContents.isCurrentlyAudible()` + `currently-audible-changed` 事件窗 | US-03/05 响铃时刻 |
| `windows.visibility.win-minimize` | `process` | `host.electron-minimize-visibilitystate` | `win.minimize()/restore()` 刺激 + CDP 读 `document.visibilityState` | US-07 |
| `windows.screen.capture-png` | `process` | `host.capture-viewport-png` | `captureViewportPng` 截图存证（所有轮次附赠） | 全部 |

**kind 语义映射表（协议冻结枚举裁决留痕）**：枚举只有 `hotkey|recording|asr|cursor-input|process|network` 六值。web 场景的走钟/持久化/可见性取 `process`（宿主进程内引擎事实），输入取 `cursor-input`，音频管线取 `recording`。本版不扩枚举不改协议；语义扩展留待父层协议裁决。

**独立性纪律**：
- 刺激通道：CDP Input、Page.reload、win.minimize/restore；`__pomoTestApi` 仅允许作受控时钟注入刺激（US-03），禁止作事实源
- 事实通道：CDP evaluate 读 DOM/localStorage/visibilityState（引擎事实，页面无法伪造返回值）、`isCurrentlyAudible`（Chromium 音频管线）、宿主单调钟
- `audioAttempted` 等页面自报字段一律不进观测记录

### 3.2 点集选择规则（防 fail-closed 误伤）

观察点按 testId 场景特征选择（读 06_TESTS GWT steps/feature 的**结构特征**——非自报结论）：步骤含 press/fill → 输入点；含 reload → 持久化点；场景断言涉及响铃/提醒 → 音频点（在响铃时刻开监听窗）；全部 → 走钟点 + 截图点。未选中的点不声明、不校验。选择逻辑产出「点集选择表」随 registration 落日志供审计。

### 3.3 执行时序

GWT driver 全 pass → resolveRealEvidence 之前（orchestrator GWT pass 后见证时钟锚定附近，nanju-gwt-runner.ts L2041-2051 services 接线 / orchestrator L1130-1178）：

1. 按 realTests 逐 testId 运行 `runWindowsObservation(deps, request)`（复用 suite 已打开的 BrowserWindow webContents；窗口已关则该轮 rejected，不重启窗口）
2. 任一点失败 → 整轮 rejected（fail-closed），该 testId 落回真人见证链
3. 全过 → 逐 testId 调 `registerHostObserverEvidence`（gate L506）登记；点集写进 `observationPointsByTestId`（L510）
4. 剩余未覆盖 tests（rejected 的）才走 `registerSessionHumanWitnessEvidence` —— **需改造现有调用**：现实现对全部 tests 重复登记（侦察 F.2），改为只传机器点未覆盖的子集

### 3.4 纪律参数（与协议对齐）

观察轮次 ≤5min（`ENGINEERING_REAL_MAX_OBSERVATION_MS`）；登记贴近本轮 GWT（registry 随宿主进程，重启失效，不做长周期预登记）；`approvalRequestId` 用真实 permission requestId（复用 orchestrator L925-941 requestSingleApproval 回调捕获模式——观察器运行本身需用户一次真实批准，与 approve 分层不混用）；deviceDetail 经 `recordEngineeringDeviceDetail`/`peekEngineeringDeviceDetail` 两侧同源，session 恒 `'headless'`（协议枚举限制，登记与门禁同源自洽）。

## 4. 改动面

| 文件 | 动作 |
|---|---|
| `apps/electron/src/main/lib/nanju-engineering-windows-observer.ts` | 新增（~700 行） |
| `apps/electron/src/main/lib/nanju-engineering-windows-observer.test.ts` | 新增（依赖注入 fake：假 webContents/CDP/时钟） |
| `apps/electron/src/main/lib/agent-orchestrator.ts` | 接线：GWT pass 后触发观察+登记；真人见证改为仅剩余 tests |
| 其他 | 无。协议层/gate/suite/approve 一律不动 |

## 5. 测试计划

1. 单测：五段式纯函数全确定性测试；fake webContents（走钟采样、isCurrentlyAudible 事件、visibilityState、CDP evaluate stub）；fail-closed 用例（时钟未推进/点失败/observedVia 不匹配→rejected）；点集选择规则用例
2. `bun run typecheck`（tsc --noEmit）过
3. `bun run build:main` + `node --check dist/main.cjs`
4. 部署 easy 实例，验证 `[配置] 配置目录: ~/.proma-easy` + bridge `instance=easy`
5. 端到端验收留待用户在场：suite 7 项批准后，观察器批准框出现一次 → 观察登记 → 交付询问 + boundary ack 一次；真人见证框不再出现

## 6. 验收标准

- AC-1：番茄钟契约（7 项全 requiresReal browser-file）在单测模拟下，观察器产出合法 registration 且 gate.validateCompleteness 不再报 `requires-real-unattested`
- AC-2：任一观察点失败时整轮 rejected、落真人见证链，无静默通过
- AC-3：协议文件与 gate 零改动（diff 证明）
- AC-4：现有 951 个测试无回归（bun test 全绿）
- AC-5：部署后 easy 实例正常启动、profile 正确
