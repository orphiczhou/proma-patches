# W27 结果 — Windows 机器观察器

> 2026-12-10 01:14 用户裁决：方案 C「一劳永逸」；无人值守完成。指挥官：主会话（架构师/指挥官模式）。

## 一句话

新增 `nanju-engineering-windows-observer.ts`（五段式复刻 linux-observer），通过 `registerHostObserverEvidence` 正规登记宿主机器证据，requiresReal 机器点不再需要真人见证降级；已构建、部署、重启验证通过。

## 流程与角色分工

| 阶段 | 执行者 | 结果 |
|---|---|---|
| 侦察 | explore 子会话（dec76289） | `recon-report.md`：协议闭环/linux 模式/browser-driver CDP 能力/番茄钟 7 项 requiresReal 清单/Windows 原语/接线点 |
| 设计 | 指挥官 | `design.md`：观察点集（windows.* 6 点 + kind 冻结枚举映射表）/点集选择规则/时序/改动面/AC-1~5 |
| 实现 | implement 子会话（ad172702，high thinking） | 新模块 ~680 行 + 37 用例 + orchestrator 接线 +235/-37；typecheck 过；单测 37/37；`implementation-notes.md` |
| 构建部署 | 指挥官 | `bun run build:main` 1.1s → `node --check` 过 → 强停 easy（taskkill //F，优雅关闭无效）→ cp dist/main.cjs → 重启 → `[配置] 配置目录: ~/.proma-easy` ✓、bridge 19877 instance=easy ✓、部署产物 grep 新代码命中 4 处 ✓、dispatcher 会话 373 条消息存活 ✓ |
| 审计 | 独立 review 子会话（0432be49，high thinking，只读） | **verdict: pass-with-notes**（0 blocker / 0 major / 3 minor）；11 维度全过；stash 基线对照证实全量测试 209 fail 全部既有；`audit-report.md` |

## AC 核验

| AC | 结果 |
|---|---|
| AC-1 合法 registration + completeness 不再 requires-real-unattested | ✓ 单测全链路（登记→completeness→交付门 consume） |
| AC-2 点失败整轮 rejected 落真人见证链 | ✓ 三层 fail-closed 逐路径核过 |
| AC-3 协议/gate 零改动 | ✓ diff 为空（7 个协议/gate/驱动文件） |
| AC-4 无回归 | ✓ 2510 pass；209 fail 基线归因证实（stash 对照 133/11 ≡ 基线） |
| AC-5 部署后实例正常 | ✓ profile/bridge/会话均正常 |

## 3 条 minor（不阻塞）

1. 音频探针等待窗 `Date.now()` 直取未走注入 clock（纯度瑕疵）
2. 场景特征文本池启发式可能漏选音频点 → **端到端验收时核对 `[W27机器观察]` 日志逐项观察点数（尤其 acc-us05）**；boundary ack 兜底
3. 可见性点最小化主窗口 ~1.4s/项（批准框已告知）；occlusion 检测被禁环境会 rejected 落见证链（预期 fail-closed）

## 端到端验收（留待用户在场，机制已就位）

用户醒来后跑 suite：7 项逐项批准（approve 机制未动）→ 观察器一次真实 Ask 批准 → 机器证据登记 → 交付询问 + boundary ack 一次（协议硬门，不消除）。**对比改动前**：无需真人见证框、无需因 requiresReal 重跑 suite（省一轮 7 次批准）。

## 边界如实声明

- 不宣传「零真人」：消除的是真人见证降级框；boundary ack 与逐项批准仍按协议保留
- 机器证据 15 分钟新鲜度窗：重跑间隔过长需重新触发观察器
- registry 随宿主进程，重启失效（登记贴近本轮 GWT，符合设计）
- linux 侧不走此观察器（win32 限定）

## 相关文件

- 设计：`design.md` ｜ 实现：`implementation-notes.md` ｜ 审计：`audit-report.md`
- 侦察：`C:/Users/sir_c/.proma/agent-workspaces/proma/eedaba80-aff1-4b2e-8dba-21a97cd8f1d7/recon-report.md`
- 代码：`Proma-Easy-src` p1-quick-engineering（windows-observer + test + agent-orchestrator）
