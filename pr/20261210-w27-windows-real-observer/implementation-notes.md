# W27 实现纪要 — Windows 机器观察器

- 日期：2026-12-10 ｜ 实现者：implement 子会话（委派 ad172702）｜ 分支：`p1-quick-engineering`（`D:/Codes/Proma-Easy-src`）
- 设计：`design.md`（已裁决）｜ 侦察：父会话 `recon-report.md`
- 状态：**实现完成，未 commit / 未 build / 未部署**（部署由指挥官统一执行）

## 1. 改动面（与设计 §4 完全一致）

| 文件 | 动作 | 规模 |
|---|---|---|
| `apps/electron/src/main/lib/nanju-engineering-windows-observer.ts` | 新增 | ~680 行，五段式复刻 linux-observer |
| `apps/electron/src/main/lib/nanju-engineering-windows-observer.test.ts` | 新增 | 37 用例 |
| `apps/electron/src/main/lib/agent-orchestrator.ts` | 修改 | +235/-37 行（新增私有方法 `runWindowsMachineObservation` + blocked 分支改造） |

`git diff --stat` 另含 `HANDOFF-20261209-easy.md`（+22 行）——**任务开始前已存在的未提交修改，本次未触碰**。

AC-3 证明：`git diff --stat -- nanju-engineering-real-evidence.ts nanju-engineering-real-gate.ts` 输出为空（协议层与宿主接线层零改动）。

## 2. 实现要点

观察器（六点，全部 kind 落在协议冻结枚举内）：

| 点 id | kind | observedVia | 原语（刺激 → 事实） |
|---|---|---|---|
| `windows.timer.wallclock-progress` | process | `host.wallclock-vs-dom-sample` | 宿主墙钟 dwell ≥1.2s → CDP 两次采样页面引擎钟 performance.now 对照（偏差 ≤ max(300ms, 25%)） |
| `windows.cursor-input.keyboard` | cursor-input | `host.cdp-input-dispatch` | 临时靶输入控件（fixed+顶层+opacity 0.01）→ CDP 真实点击（isTrusted）→ Input.insertText 探针文本 → 读回 value/焦点一致 → 移除探针 |
| `windows.storage.reload-persist` | process | `host.cdp-reload-readback` | localStorage 写探针键 → `webContents.reload()`（真实重载，保留 Web 存储）→ 读回一致 → removeItem 清理 |
| `windows.audio.tab-audible` | recording | `host.webcontents-currently-audible` | 注入标准 Web Audio 振荡器（非项目钩子）→ `webContents.isCurrentlyAudible` + `currently-audible-changed` 事件窗 → 停止/清理 |
| `windows.visibility.win-minimize` | process | `host.electron-minimize-visibilitystate` | 宿主主窗口 minimize → CDP 读 `visibilityState=hidden` → restore（finally 兜底二次还原）→ 读回 visible |
| `windows.screen.capture-png` | process | `host.capture-viewport-png` | `Page.captureScreenshot` → 字节数 + sha256 进登记材料（reportDigest 绑定，**不落盘**、不写项目文件） |

## 3. 关键决策（3-5 条）

1. **接线位置 = orchestrator blocked 分支（侦察报告 §6 方案一）**，而非设计 §3.3 字面的"pass 后"：suite 的 `resolveRealEvidence` 在 gwt-runner 内写死注入（orchestrator services 注入会被覆盖，且本次禁改 gwt-runner）；orchestrator 可介入的只有 outcome 后的 blocked/pass 分支。pass 分支不存在可改造的 `registerSessionHumanWitnessEvidence` 调用（委派改造点），且 pass 后补登记会使真人见证链已签 ack 的 runIds 集合失配 → 交付门 `real-evidence-binding-mismatch`。blocked 分支与委派"真人见证改为只传机器点未覆盖的剩余 tests"完全吻合。
2. **all-or-nothing 登记**：任一 testId 观察失败/登记被拒/边界未确认 → 一个机器点都不留，整批落回既有真人见证链（见证记录覆盖全部 testId 活跃记录）。原因：协议 `checkDeliveryAck` 要求 ack 的 `displayedObservationRunIds` 与交付记录集**全等**，机器+见证混合集在既有 gate API 下无法构造合法 ack（`registerSessionHumanWitnessEvidence` 返回值不含 runIds，registry 无列举出口）。代价：部分成功时机器证据全弃（下一轮重新观察），换取结构性无混合态。登记中途失败（极罕见，如容量满）时落回见证链，见证记录覆盖已登记 testId，回到纯见证态，语义自洽。
3. **boundary ack 补签**：机器点全部登记后，orchestrator 发一次 `EngineeringBoundaryAck` 真实 Ask（展示 `resolveCoverageBoundaryCodes` 全部 codes + 全部 runIds）→ `issueBoundaryAckAfterRealConfirmation` 签发交付层 ack。这是协议硬门（`coverage-unverified-unacked`）的必要环节——机器观察消除的是真人见证降级，不消除真人边界确认（与设计 §2 非目标一致）。
4. **"DOM 计时文本对照"落地为"页面引擎时钟采样对照"**：通用观察器无法假设业务计时文本存在（选择器不可知）；`performance.now()` 两次 CDP 采样与宿主墙钟对照已是 DOM 环境内的引擎时间事实（页面无法伪造宿主读回的引擎钟推进速率）。对设计的这一可实现性偏差已在观察点 expected 文本中如实披露。
5. **观察窗口从批准时刻起算**（`startedAt = request.approvedAt`，与 linux-observer 同口径）：协议 `checkTimeWindow` 要求 `approvedAt ∈ [startedAt, finishedAt]`，批准后取当前墙钟作 startedAt 会被"批准时间不在观察窗口内"拒绝。观察器自开自关受管浏览器标签（suite 标签在 suite 结束时已全部关闭，"复用 suite webContents"物理不可达；不创建新 BrowserWindow，符合"不重启窗口"纪律）。

## 4. 单测清单（37 用例，全 fake：不打网络、不启窗口、不触真实设备）

- **常量对账（2）**：六点 kind 全落协议冻结枚举；id 全覆盖 + observedVia 常量一一对应 + 边界码与协议结构码同源。
- **场景特征（4）**：steps.json 摘要解析；fill/press/reload/响铃/可见性特征置位；最简场景全 false；解析失败抛错（不猜特征）。
- **点集选择（3）**：空特征 → 走钟+截图；全特征 → 全 6 点且顺序稳定（截图收尾）；单特征逐项置位。
- **探针表达式（1）**：关键片段存在（readyState/performance.now/visibilityState/createElement/localStorage/AudioContext/osc.stop）。
- **观察流程（16）**：全绿 attested（registration 字段齐、observedVia 与声明严格相等、covers 拷贝、刺激通道确实走到）；空特征只跑 2 点；走钟同步推进通过；音频超时整轮 rejected 但其余点仍产出且清理执行；页面打不开全点失败；加载超时全点失败；时钟未推进 rejected；页面钟偏差超容忍失败；点击/输入失败且探针清理仍执行；reload 后存储丢失失败且 removeItem 清理；振荡器注入失败；宿主窗口不可用；restore 抛错兜底；最小化期未变 hidden；截图空；请求参数 TypeError fail-fast。
- **默认装配（6）**：页面通道窄接口全走；页面返回 ok:false / 抛异常收敛通道失败；audio 探针即时 audible / 找不到 webContents；window 提供者透传与缺省 null。
- **gate 接线（6，真实协议+真实 registry+fixture 工程目录）**：AC-1 登记 → `resolveSuiteRealEvidence` 无拒绝 → 交付门等 ack；登记+ack → `commitDeliveryRealEvidence` 成功 → 二次交付 `real-evidence-replayed`；AC-2 失败观察登记被 registry 拒 → 门禁保持 `requires-real-unattested`；AC-3 对照 observedVia 篡改 → `host-observation-missing`；未登记 → 逐项 unattested + 声明表空；换会话 → `real-evidence-binding-mismatch`。

## 5. 验证结果原文

**typecheck（AC 全）**：

```text
$ tsc --noEmit
（无输出，退出码 0）
```

**新模块单测**：

```text
cd apps/electron && bun test src/main/lib/nanju-engineering-windows-observer.test.ts
 37 pass
 0 fail
 178 expect() calls
Ran 37 tests across 1 file. [153.00ms]
```

**全量 bun test（AC-4）**：

```text
 2510 pass
 22 skip
 209 fail
 4 errors
Ran 2741 tests across 166 files. [117.20s]
```

**既有失败归因（基线对照，非本次引入）**：stash 掉 orchestrator 改动后，失败完全复现——
`nanju-gwt-runner.test.ts`：基线 7 fail / 1 error ≡ 带改动 7 fail / 1 error；
`nanju-coding-tree-bridge.test.ts`：基线 23 pass / 5 fail ≡ 带改动 23 pass / 5 fail。
全量失败块横跨 bootstrapCodingTree、渠道认证、Agent 会话引用搜索、W18 交付链等，均不在本次改动面（gwt-runner / real-gate / real-evidence 零改动）。全量运行中本模块测试（W27 describe）无失败（同进程 mock 污染未波及）。

**AC-3**：协议层 `nanju-engineering-real-evidence.ts` 与接线层 `nanju-engineering-real-gate.ts` 的 `git diff` 为空（已验证）。

**未执行（按委派边界）**：`bun run build:main`、部署 easy 实例、端到端验收（设计 §5 第 3-5 条留待指挥官部署 + 用户在场）。

## 6. 遗留风险

1. **R-音频（中）**：`AudioContext` 注入依赖 Electron autoplay 政策（默认 `no-user-gesture-required`）；若宿主实例显式收紧政策，振荡器将 suspended → 音频点 fail-closed rejected → 全部落真人见证链（不假装通过，但功能降级）。端到端验收时留意 `[W27机器观察]` 日志。
2. **R-最小化（中）**：可见性点最小化的是宿主主窗口（受管标签附着其中），用户会看到窗口闪隐 ~1.4s；`visibilityState` 依赖 Windows 窗口遮挡检测，若宿主环境禁用 occlusion 检测，该点 rejected 落见证链。批准框文本已告知"窗口最小化-还原"。
3. **R-音频探针定位（低）**：`findAudibleWebContents` 按 file:// URL 前缀匹配 `getAllWebContents()`；同 URL 多开标签时取首个。当前时序下 suite 标签已关、观察器独占一个标签，实际无歧义。
4. **R-跨轮新鲜度（低）**：机器点登记后需用户重声明 testing 重跑一轮（report.json 需 suite verdict=pass 的结构性要求）；若重跑间隔 >15 分钟（`ENGINEERING_REAL_MAX_EVIDENCE_AGE_MS`）证据过期，需重声明触发 blocked → 再走观察器。每轮观察 ~数秒/项，7 项契约单轮观察 <1 分钟，5 分钟窗口余量充足。
5. **R-linux 漂移（信息）**：接线显式限定 `process.platform === 'win32'`；linux 侧维持真人见证链路（G3 实机观察器接线属侦察 R9 留给父层裁决的另案）。
