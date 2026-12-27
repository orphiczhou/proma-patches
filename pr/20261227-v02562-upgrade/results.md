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

### 4. release 的 OpenCode Go 恢复

- 现状：原版 0.25.62 于 2026-12-27 11:34 启动时把 `~/.proma/channels.json` 的 opencode-go-openai 再次 purge（上游行为）。
- 已执行 `node assets/restore-release-opencode.cjs`：从 pro profile 取模板（id `567d11c9…`、37 个模型、baseUrl `https://opencode.ai/zen/go/v1`），apiKey 留空写回；备份 `channels.json.bak-pre-opencode-restore-20261227T041957`。
- **待用户操作**：在 release 的渠道设置里给 OpenCode Go 粘贴一次 API Key（safeStorage 密文绑实例 userData，不能跨 profile 拷贝；明文 key 可直接填，补丁 R11b 会 trim）。
- 已知取舍：原版每次启动仍会 purge 该条目（原版红线不可改）；被删后重跑本脚本即可；release 自身装了补丁 R，不会再 purge。

### 5. 审计与遗留

- 本轮为同会话自检（锚点全量重 derive + 冒烟 + 真机 bridge 验证），未派独立只读审计子会话；V/W2 的历史审计结论不受影响（逻辑未改，只换锚点字面量）。
- 遗留：V12「同渠道切模型后切回上一模型」的真机点选验证仍待用户日常使用确认（0.25.6 时代遗留项）；release 的 OpenCode key 待用户填。
- `pr/20261210-w30-engineering-test-window/` 为无关未跟踪档案，未纳入本次提交。
