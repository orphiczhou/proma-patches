# 结果 — 0.25.62 升级（R/S/T/V/W 锚点适配 + release OpenCode 渠道恢复）

> 日期：2026-12-27 ｜ 部署：pro `D:/Proma-dev` 与 release `D:/Proma-release` 均已重建为 0.25.62 + 全部补丁 ｜ 顺带：`apply-patches.sh` v0.26

## 实施记录

### 1. 失配锚点与适配（全部多版本候选，旧版仍幂等）

| 补丁点 | 0.25.6 | 0.25.62 | 落点 |
|---|---|---|---|
| S1 updateChannel 形参 | `id2` | `id3` | `patch-opencode-and-official.cjs` |
| R10 渲染层默认地址表 | `Aoe` | `Doe` | 同上 |
| S2a 官方渠道常量 | `is` | `rs` | 同上 |
| T1 委派子会话判定 | `sne` | `fne` | `patch-delegated-child-visibility.cjs` |
| T2 收集子会话 | `DC` | `BC` | 同上 |
| T4 selector 图标判定 | `tQe`/`Bn` | `gQe`/`Vn` | 同上 |
| V 锚点表 15 段 | `identity3`/`id2` | `identity4`/`id3` | 新增 `bot-channel-anchors-02562.json`；`gen-bot-anchors.cjs` 字面量探测自适应；`patch-bot-channel-unlock.cjs` 按 main.cjs 特征自动选表 |
| 渲染层 W1–W6 | `So/pn/js/vr`、`hn`、变量 `a` | `pi/qn/Ls/zr`、`Fn`、变量 `o` | patchIdem → patchIdemCands 多候选 |

P/Q/B/E/I/J/K/L/3/W 锚点在 0.25.62 原样命中，零改动。

### 2. 部署过程踩坑

- **version_ge 陷阱**：后台（PowerShell 宿主）跑 `apply-patches-multi.sh` 时，`sort -V` 解析到
  `C:\Windows\System32\sort.exe`（无 `-V`、输出不同），`version_ge 0.25.62 0.25` 误判 false →
  补丁 V/W 被静默跳过、U 照打 7 处失败。已改为纯 bash 逐段比较，并在 PowerShell 宿主下回归验证
  （0.25.62≥0.25=TRUE / 0.23.62≥0.25=FALSE）。教训：**部署脚本的版本门控不能依赖外部排序工具**。

### 3. 验证证据

- 补丁命中：R/S **19/19**、V main **16/16** + 渲染层 **7/7**（applied=23）、T **4/4**、W **2/2**，全程 0 失败。
- 行为冒烟（对真实 dist）：
  - `smoke-bot-session-tools.cjs` → **57/57**
  - `smoke-bot-archive-ownership.cjs` → **31/31**
  - `smoke-bot-channel-unlock.cjs` → **54/54**（含 0.25.62 渲染层 `pi/qn/Ls/zr` 抽取段实跑：用户渠道自动选型 / 无 speed 可用 / 不显速度后缀 / codex 不退化）
- `node --check` main.cjs + agent-runtime.cjs（两实例）通过。
- 两实例 dist 一致性：`main.cjs` / `agent-runtime.cjs` / `proma-dev-patches.cjs` / `proma-mcp-server.cjs` md5 两处**完全一致**；
  `node_modules/zod@4.4.3` 已补入；`dist/resources/icon-{dev,pro,release}.ico` 就位；三色 exe + bat 重建。
- 真机：pro（Proma-green）启动后 bridge `GET /get_instance_info` → `{"instance":"pro","proma_dev":false,"port":19876}`；
  release 用临时 verify profile（`PROMA_INSTANCE_NAME=verify` + ISOLATED + INDEPENDENT_PROFILE）启动 → `:19877 {"instance":"verify",…}`。
  验证完 kill，`~/.proma-verify` 已删。

### 4. release 的 OpenCode Go 恢复（用户指令第 3 项）

- 现状：原版 0.25.62 于 2026-12-27 11:34 启动时把 `~/.proma/channels.json` 的 opencode-go-openai purge（上游行为）。
- 已执行 `node assets/restore-release-opencode.cjs`：从 pro profile 取模板（id `567d11c9…`、37 个模型、baseUrl `https://opencode.ai/zen/go/v1`），apiKey 留空写回。
- **根因修正（同日下午追查）**：12:19:57 恢复后 12:20:19 又被删——删除记录在**原版**的 `electron/logs/main.log`（「已删除不再支持的渠道: OpenCode Go (567d11c9…)」），不是 release。release dist 的 `isCommercialChannelAllowed` 对 `opencode-go-openai` 已 `return true`；但 release 与原版共用 `~/.proma`，原版只要读一次配置就把渠道连 apiKey 一起删掉。之前「被删后重跑脚本」只是止血，治不了本。
- **治本：补丁 R12 自愈**（v0.26）：release 侧在本实例 userData 下维护快照（含加密 apiKey；放 profile 目录会被另一 userData 的实例解不开），main.cjs 三处钩子——`readConfig` 渠道缺失且有快照 → 补回并落盘；`writeConfig` 渠道在场 → 更新快照（用户填完 key 立即留底）；`deleteChannel` 用户主动删 → 删快照不再复活；同 id 渠道被改成别的 provider → 删快照不复活。钩子本体 `proma-dev-patches.cjs` `__promaOpenCodeSelfHeal__`，开关 `PROMA_OPENCODE_SELFHEAL=0`。
- 部署：两处 live dist 直接打 R12a/b/c（各 3 处，其余 14 处幂等跳过，0 失败）+ 整文件 cp `proma-dev-patches.cjs`；两 dist md5 一致、`node --check` 通过；旧 dist 备份在 `D:/_proma-backup-20261227/dist-pre-r12/`。
- 验证：冒烟 `smoke-opencode-selfheal.cjs` **30/30**（含 main.cjs 落点）；W/W2 回归 57/57、31/31。**端到端**（隔离 verify 实例，临时 profile）：启动捕获 → 快照落在 `electron-verify/`，key 为标记值 → 模拟原版 purge 删掉渠道 → 重启后 `channels.json` 自动补回，key 与 37 个模型完整。验完已清理（`~/.proma-verify`、测试快照）。
- **待用户操作**：① 重启 release（R12 随新 dist 加载；本会话宿主是 release，不能代重启）；② 在 release 渠道设置给 OpenCode Go 粘一次 API Key（已恢复的条目 key 为空；填完即被快照留底，之后原版再删也会自动补回）。
  - ✅ **已完成（2026-12-27 15:53 用户操作后回读确认）**：release 重启，bridge `instance=release`；`~/.proma/channels.json` 里 OpenCode Go 在场且 key 已填（密文 112 字符）；快照 `proma-opencode-go-channel.snapshot.json` 落在 `AppData/Roaming/@proma/electron/`（非隔离启动 → userData 为 `electron`），内容与渠道一致。原版日志里最后一次 purge 仍是 12:20:19 那条，之后没有新删除。R12 闭环成立。
- 已知取舍：快照绑 userData——填 key 时用哪种方式启动 release（隔离 `start-release.bat` / 非隔离直启），以后保持一致，否则密文解不开（与「easy 不得与 pro 共用 profile」同源约束）。

### 5. 审计与遗留

- 本轮为同会话自检（锚点全量重 derive + 冒烟 + 真机 bridge 验证），未派独立只读审计子会话；V/W2 的历史审计结论不受影响（逻辑未改，只换锚点字面量）。
- 遗留：V12「同渠道切模型后切回上一模型」的真机点选验证仍待用户日常使用确认（0.25.6 时代遗留项）；release 的 OpenCode key 待用户填。
- `pr/20261210-w30-engineering-test-window/` 为无关未跟踪档案，未纳入本次提交。
