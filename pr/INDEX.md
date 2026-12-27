# PR 档案索引

> 每轮改动一个目录：`<YYYYMMDD>-<topic>/`，内含 `design.md`（根因+改动点+测试计划）与 `results.md`（实施+审计结果）。
> 最后更新：2026-12-27。共 **44** 个档案。

---

## 〇、2026-12-16 / 12-27（W2 归档 + 商业版 0.25.62 升级）

| 目录 | 主题 | 关键结论 |
|---|---|---|
| [`20261227-v02562-upgrade`](./20261227-v02562-upgrade) | **升级 0.25.62** — R/S/T/V/W 锚点适配 + release OpenCode 恢复 | 又一批压缩变量改名全部改多版本候选；V 锚点表双版本自动选；`version_ge` 改纯 bash（System32 sort.exe 陷阱 → V/W 曾被静默跳过），追加 `require_ge` 让版本门控 fail-closed；两实例 dist md5 一致、真机 bridge 验证；新增 `restore-release-opencode.cjs` 恢复被原版 purge 的渠道条目（key 需手填）；**追加补丁 R12 自愈**：原版共用 `~/.proma` 每读配置就删 OpenCode Go（日志实锤），release 侧 userData 快照 + readConfig/writeConfig/deleteChannel 三钩子自动补回，verify 实例端到端通过；**`retro.md` 复盘**：6 件做对的事、9 个坑、下次升级检查单 |

| 目录 | 主题 | 关键结论 |
|---|---|---|
| [`20261216-bot-archive-sessions`](./20261216-bot-archive-sessions) | **补丁 W2** — Bot 可归档会话 | 用户裁决「Bot 要能自主建立和归档会话」：`assertOwnership` 的 R6 分支对 `callerKind='bot'` 放行 archive（`W2-bot-archive`，可逆元数据）；fork 仍拒；白名单 18→20；归档独立限额 10/30/100；`_callerKind` 随 bridge 请求体跨实例转发；实机三步（建→归档→remote 取消归档）跑通 |
| [`20261215-bot-session-commander`](./20261215-bot-session-commander) | **补丁 W** — Bot 会话指挥 | Bot 的 pi 会话注入 session / remote-session 两组 18 个工具（须同时进 tools 白名单）；外部语义：不能 fork/归档；建会话限速 8/分钟、20/10 分钟、50/24 小时；实机建会话 + 发消息跑通 |
| [`20261215-v0256-upgrade-bot-unlock`](./20261215-v0256-upgrade-bot-unlock) | **升级 0.25.6 + 补丁 V** — BOT 渠道解绑 | Bot 走独立模型路由（补丁 R 无效）；新增「用户渠道」路由 23 处，实测经 OpenCode 对话成功；补丁 U 退役（上游原生实现）；`apply-patches.sh` 不再覆盖独立 profile 的 channels.json；审计 pass-with-notes |
| [`20261210-w27-windows-real-observer`](./20261210-w27-windows-real-observer) | **W27** — Windows 机器观察器（Proma-Easy） | requiresReal 的宿主观察器只有 Linux 版；新增 windows-observer 六观察点 + orchestrator 接线，协议层零改动；审计 pass-with-notes |

## 一、2026-12-09（补丁 R/S/T/U + 会话树）

| 目录 | 主题 | 关键结论 |
|---|---|---|
| [`20261209-rs-opencode-restore-official-toggle`](./20261209-rs-opencode-restore-official-toggle) | **补丁 R/S** — 恢复 OpenCode Go + 官方渠道可关闭 | 商业版 9 类封禁点；`PROVIDER_DEFAULT_URLS` 空串导致按钮静默无反应；`agent-runtime.cjs` 独立打包（会话真正跑这里）；API Key 前导空格 → 「测试通会话 401」。19 处补丁 |
| [`20261209-t-delegated-child-visibility`](./20261209-t-delegated-child-visibility) | **补丁 T** — 子会话在侧栏完全不显示 | 商业版把「是否子会话」硬绑 `sourceDelegationId`；pro 553/873、release 198/992 只有 `parentSessionId` → 被过滤。放宽为「有 parentSessionId 即子会话」，`Hte` 自带父缺失降级兜底 |
| [`20261209-u-cross-channel-delegation`](./20261209-u-cross-channel-delegation) | **补丁 U** — delegate_agent 跨渠道委派 | 原实现双重锁父渠道；改 `record.channelId` 即切整条 API Key 链路；跨渠道且未传 modelId 时取该渠道首个启用模型。实测父 OpenCode Go → 子 DeepSeek 返回真实结果 |
| [`20261209-w26-session-tree-collapse`](./20261209-w26-session-tree-collapse) | W26 — 会话树全层折叠 + 4 个乱码标题重建 | `DelegatedChildSessionItem` 透传 `delegationSummary`；`collectExpandedChildRows` 逐层按需展开；三处渲染点同改。审计 pass-with-notes（0 blocker） |
| [`20261209-w25-tree-and-session-tree`](./20261209-w25-tree-and-session-tree) | W25 — 树协议加固 + 会话树三层递归 + PROMA_INSTANCE 回归 | 树协议四项（caller 落账 / done_without_gate / 两段契约）；会话树任意层递归；`config-paths.ts` 源码缺 `PROMA_INSTANCE` 分支（源码重建会静默丢多实例隔离） |

---

## 二、2026-12-08（0.23.62 重建 + Proma-Easy 移植）

| 目录 | 主题 |
|---|---|
| [`20261208-proma-023-sync`](./20261208-proma-023-sync) | 副本同步重建至 0.23.62（apply-patches.sh 适配） |
| [`20261208-02362-zod-profile-fix`](./20261208-02362-zod-profile-fix) | zod 缺失 + profile 路径统一 |
| [`20261208-proma-easy-port`](./20261208-proma-easy-port) | Proma-Easy 独立 profile + Stage A/B 实机验收 |
| [`20261208-tree-protocol-and-session-tree`](./20261208-tree-protocol-and-session-tree) | 树协议诊断 + 会话树改造方案（参考 dsh） |
| [`20261208-easy-nanju-stall-fix`](./20261208-easy-nanju-stall-fix) | easy 向导卡死根因（`resolvePrototypeAuthor` 抛错 + 双静默吞错） |
| [`20261208-nanju-multichannel-models`](./20261208-nanju-multichannel-models) | 六阶段模型按四渠道重配 |
| [`20261208-opencode-models-debug-path`](./20261208-opencode-models-debug-path) | OpenCode Go 渠道纳入模型配置 + 调试通路矩阵 |
| [`20261208-icon-fix-release-easy`](./20261208-icon-fix-release-easy) | release 内建图标改蓝 + easy 快捷方式 |
| [`20261208-icon-white-lan-discovery`](./20261208-icon-white-lan-discovery) | 图标全白修复 + 局域网 Linux 主机探测 |

---

## 三、2026-11 / 2026-07（树体系迭代）

| 目录 | 主题 |
|---|---|
| [`20261107-model-context`](./20261107-model-context) | 模型上下文参数更新（1M 规则） |
| [`20260729-macpaf-closeout-gap`](./20260729-macpaf-closeout-gap) | tree_init session_id UUID 校验对齐 + closeout 缺口 |
| [`20260728-harness-final`](./20260728-harness-final) | 树形任务系统 Harness 阶段性改进报告 |
| [`20260728-audit-fix`](./20260728-audit-fix) | 对抗性审计后修复 |
| [`20260727-macp11`](./20260727-macp11) | macp11 commander 闭环 |
| [`20260727-macp10`](./20260727-macp10) | 缺陷4：evaluateCode 假通过 |
| [`20260727-macp9`](./20260727-macp9) | segment_add 评估 |
| [`20260727-macp7`](./20260727-macp7) | P0 接力协议 + idle 多维核查 |
| [`20260727-macp6`](./20260727-macp6) | macp6 实战检验 |
| [`20260726-macp5-v10-multi-layer`](./20260726-macp5-v10-multi-layer) | V10 多层级张力（方案 A） |
| [`20260725-skill-cleanroom`](./20260725-skill-cleanroom) | tree-iterative-development SKILL 工程正确性审计 |
| [`20260725-pro-3layer-tree-prep`](./20260725-pro-3layer-tree-prep) | Pro 实例部署 + Skill 软约束检查 |
| [`20260725-macp4-harness-planning`](./20260725-macp4-harness-planning) | macp4 引擎层改进论证 |
| [`20260725-macp2-improvement-planning`](./20260725-macp2-improvement-planning) | 引擎层改进可行性论证 |
| [`20260725-listmsg-fulltext`](./20260725-listmsg-fulltext) | list_messages full_text 字段修复 |
| [`20260724-subsession-mechanism-investigation`](./20260724-subsession-mechanism-investigation) | 子会话创建机制调研与改进方案 |
| [`20260724-sendmsg-observability`](./20260724-sendmsg-observability) | send_message 可观测性（tree_log_communication） |
| [`20260724-worker-progress`](./20260724-worker-progress) | Worker progress 实时反映（brief_echo 转 active） |
| [`20260724-init-naming-examples`](./20260724-init-naming-examples) | tree_init 返回 naming 代码示例 |
| [`20260724-drift-display`](./20260724-drift-display) | Drift UI 显示故障审计 |
| [`20260724-drift-auto-log`](./20260724-drift-auto-log) | Drift 自动记录（捕获可恢复错误） |
| [`20260724-commander-delegation-protocol`](./20260724-commander-delegation-protocol) | Commander 委派协议（解决星形退化） |
| [`20260723-tree-engine-hardening`](./20260723-tree-engine-hardening) | 树引擎加固（改进方案 + 决策记录） |
| [`20260723-p3-canusetool-bypass-finding`](./20260723-p3-canusetool-bypass-finding) | P3 via canUseTool 失败 + PreToolUse 转向调研 |

---

## 四、档案规范

```
pr/<YYYYMMDD>-<topic>/
  design.md    根因 + 改动点 + 测试计划（实施前写）
  results.md   实施 + 审计结果 + 回滚资产（收尾写）
  bak/         可选：改前源码快照
```

- 档案**跟代码同仓**，不放工作区。
- 提交信息末尾带 `Made-with: Proma`。
- 审计结论必须写进 `results.md`（verdict + 问题分级 + 实测观测）。

## 五、测试记录

跨实例/多场景测试报告放 `tests/<NNN>-<topic>/`，不混进 `pr/`。
