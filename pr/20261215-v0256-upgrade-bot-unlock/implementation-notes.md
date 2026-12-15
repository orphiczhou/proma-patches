# 实现纪要 — apply-patches.sh v0.24：适配 0.25.6 + 接入补丁 V + 补丁 U 退役

> 日期：2026-12-15 ｜ 角色：implement ｜ 任务书：`C:/Users/sir_c/.proma/agent-workspaces/proma/eedaba80-aff1-4b2e-8dba-21a97cd8f1d7/impl-brief-v024.md` ｜ 设计：`design.md §4`
> 仓库：`D:/Codes/proma-patches`（分支 `release-0.13.16-hardening`）｜ 新版只读副本：`/tmp/proma-new/app`（0.25.6）
> 结论：**§4 全部验证通过**。R/S 失败 0（应用 19）、V applied=18 failures=0、T 全命中（4/4）、三个文件 `node --check` 过、冒烟 36/36、幂等全跳过且 sha256 不变、旧版 0.23.62 回归与改造前**逐字节一致**。未 commit / push / 运行 apply-patches.sh 本体 / 启停进程。

## 0. 结果速览

| 验证项 | 期望 | 实际 |
|---|---|---|
| R/S on 0.25.6 | 失败 0 | 应用 19 / 跳过 0 / **失败 0**（S1、R10、S2a 走 0.25.6 锚点） |
| V on 0.25.6 | applied=18 failures=0 | **applied=18 skipped=0 failures=0**（main 15 + BotWindow 3） |
| T on 0.25.6 | 全部命中 | **应用 4 / 失败 0**（T1 sne / T2 DC / T4 tQe 走 0.25.6 锚点，T3 两版同串） |
| node --check 产物 | 过 | main.cjs ✓ agent-runtime.cjs ✓ index-B5yXCvJP.js ✓ BotWindow-4duDNWg_.js ✓ |
| node --check / bash -n 改动脚本 | 过 | patch-opencode ✓ patch-delegated ✓ patch-bot ✓ apply-patches.sh ✓ |
| 冒烟 smoke-bot-channel-unlock | 36/36 | **pass=36 fail=0** |
| 幂等（三脚本再跑） | 全跳过 | R/S 跳过 19 / V 跳过 18 / T 跳过 4，失败 0；四个产物 sha256 前后**完全一致** |
| 旧版回归 A：D:/Proma-dev dist 拷贝（已打全补丁） | 与改造前一致 | 输出与基线逐行一致（全跳过、失败 0），文件 sha256 不变 |
| 旧版回归 B：原版 0.23.62（app.asar.disabled 抽取） | 失败数不增加 | R/S 应用 19 失败 0、T 应用 4；产物与**改造前脚本的输出逐字节相同** |
| 版本门（片段级模拟） | ≥0.25 跳 U 打 V；<0.25 打 U 跳 V | 0.25.6：V 18 + U 跳过；0.23.62：V 跳过 + U 7/7；无 BotWindow：V main 15、渲染层跳过 exit 0 |

## 1. 改动清单（3 个文件，+227 / −43）

### 1.1 `assets/patch-opencode-and-official.cjs`（补丁 R/S）

- 新增 `patchIdemMulti(label, text, candidates, opts)`：候选列表 `[{tag, from, to, marker?}]`，任一 marker 已在 → 已打过跳过；按顺序取「锚点恰好出现 1 次」的候选（0.23.62 在前、0.25.6 在后）替换；全部拿不到唯一 → 失败并打印各候选次数（形如 `锚点出现次数（期望 1）0.23.62 0 / 0.25.6 0`）。原 `patchIdem` 未动（R1–R11/S3 仍走它，含 `inFunction` 分支）。
- **S1**（main.cjs updateChannel）：旧 `enabled: id === PROMA_OFFICIAL_CHANNEL_ID ? …` / 新 `enabled: id2 === …`；两版 `to` 相同（`enabled: input.enabled ?? existing.enabled`，已核对 0.25.6 函数体内 `input`/`existing` 变量名未变），共享 marker `[补丁 S] 官方渠道可关闭`。
- **R10**（renderer）：旧 `??moe.anthropic)` / 新 `??Aoe.anthropic)`；`to` 分别用 `moe[...]`/`Aoe[...]`，marker 也按变量名分开。已核对 0.25.6 `Aoe={proma:"",anthropic:…,"opencode-go-openai":"",…}` 就是 R9 打的那张默认地址表。
- **S2a**（renderer）：旧 `e.id===cs` / 新 `e.id===is`（`const is="proma-official"` 在 0.25.6 主包唯一）；`to`/marker 各用新名。
- 渲染层循环：补丁描述统一成候选列表（R5/R9/S2b 单锚点也走同一路径）；文件筛选改为「含任一候选 marker 或任一版本锚点」，对**每个** index-*.js 都判断、命中即改（0.25.6 共 21 个 index-*.js，实际只命中主包 index-B5yXCvJP.js）。
- 文件头追加 v0.24 说明。

### 1.2 `assets/patch-delegated-child-visibility.cjs`（补丁 T）

- `applyIdem` 替换为 `applyIdemMulti`（语义同上，T 无 absentIsApplied 场景）。
- **T1** `Ute`→`sne`、**T2** `LC`→`DC`、**T4** `SWe=De(e=>new Set(e(In)…`→`tQe=De(e=>new Set(e(Bn)…`：各配 0.23.62 / 0.25.6 两套 from/to/marker；放宽语义不变（去掉 `&&!!X.sourceDelegationId`，T4 改成 `filter(t=>!!t.parentSessionId)`）。**T3 不变**（KLt 体内文本两版相同）。
- **文件定位**：删除 `src.includes("function LC(e,t)")` 守卫（0.25.6 主包里另有 YAML 序列化函数 `function LC(e,t){const n=JSON.stringify(e);…`，会误入后 T2 报 0 次），改为 `isRelevant(src)`：含任一补丁的任一版本锚点或 marker 才处理。无文件命中时仍走原有「未找到含会话树收集逻辑的 bundle」失败分支（exit 1）。
- 文件头追加 v0.24 说明。

### 1.3 `apply-patches.sh` → v0.24

- 文件头按既有风格追加 v0.24 段（6 个改名锚点、U 退役、V 接入）；运行时 banner `(v0.17)`→`(v0.24)`，结尾「安装完成」banner 的补丁清单同步（原文还写着 v0.19 / U 在列）。
- **版本探测**（步骤 2 末尾，asar 已解到 `$TMPDIR/app`）：`APP_VERSION` 从 `$TMPDIR/app/package.json` 取 `"version"`（与脚本原有「对齐版本号」步骤同一 grep 写法，取不到按 `0`）；`version_ge A B` 用 `sort -V` 实现 A ≥ B。
- **补丁 V 接入**（在 R/S 之后、T 之前；main.cjs 参数 `$TMPDIR/main-patched.cjs` 与 R/S 同一份、renderer 参数 `$TMPDIR/app/dist/renderer/assets`，即「先在 $TMPDIR 打补丁再 cp」的阶段，与步骤 4 部署源一致）：
  `node "$SCRIPT_DIR/assets/patch-bot-channel-unlock.cjs" "$TMPDIR/main-patched.cjs" "$TMPDIR/app/dist/renderer/assets"`
  仅 `version_ge "$APP_VERSION" 0.25` 时调用。用 `if node …; then … else …` 承接 exit 1（`set -e` 下安全，不被 `|| echo` 吞掉），失败时打印三行 `!!!` 醒目提示，并把 `PATCH_V_STATUS=失败` 带到「补丁处理完成」行与结尾 banner。
- **补丁 U 退役**：`≥ 0.25` → `echo "  补丁 U: 跳过（v0.24 退役：上游 0.25.6 原生支持 delegate_agent 的 channelId/modelId）"`；`< 0.25` 仍按原样调用。脚本文件 `patch-cross-channel-delegation.cjs` 保留。
- 未改 `assets/patch-bot-channel-unlock.cjs`、`assets/smoke-bot-channel-unlock.cjs`（硬约束 1）。

## 2. 偏离任务书的地方（需主会话知悉）

1. **补丁 V 的门控用「版本 ≥ 0.25」而不是「BotWindow-*.js 存在」**。任务书假设旧版没有 BotWindow；实测 **0.23.62 有 `BotWindow-CdXj9_CK.js`**（`D:/Proma-dev` 与 `app.asar.disabled` 里都有），而补丁 V 的 18 个锚点全是 0.25.6 的 —— 对 0.23.62 跑 V 会 **failures=18、exit 1**（见 §4.0b 基线）。所以按文件存在判断不能保护旧版。现实现：版本 < 0.25 直接跳过并说明；版本 ≥ 0.25 但无 BotWindow 时，补丁 V 自己打印「未找到 BotWindow-*.js，跳过」且 exit 0（片段级模拟 C：applied=15 failures=0），符合任务书「旧版无该文件时脚本自己会打印跳过」的意图。
2. 顺手更新了两处过期的运行时 banner 版本号/补丁清单（`v0.17`/`v0.19`）—— 它们与文件头的 v0.24 说明不一致，且把已退役的 U 列为在役。
3. 补丁 V 失败**不中断部署**（与其它补丁 `|| echo` 的风格一致，按任务书「保持一致的错误呈现风格」），但三行 `!!!` + 「补丁处理完成」行 + 结尾 banner 三处显式报错。若希望失败即终止，可在 `else` 分支加 `exit 1`（一行改动，未做，留给裁决）。

## 3. 验证方法

- 全部在 `$TEMP`（`C:/Users/sir_c/AppData/Local/Temp`）下的临时副本做；`D:/Proma`、`D:/Proma-dev`、`D:/Proma-release` 只读未写；**未运行** apply-patches.sh / apply-patches-multi.sh 本体，版本门逻辑用等价片段脚本 `v024-gate-test.sh` 模拟（从 apply-patches.sh 逐字复制步骤 2 末尾 + 补丁 V/U 块）。
- 改造前基线：把改造前的两个脚本复制到 `$TEMP/v024-orig-scripts/`，先在 0.23.62 上跑一遍并保存输出与产物 sha256，改造后再跑同样的输入做逐字节比较。
- 原版 0.23.62 来源：`D:/Proma-dev/resources/app.asar.disabled`（用 `npx --no-install asar extract-file` 抽 main.cjs / agent-runtime.cjs / index-DkRldrfi.js / BotWindow-CdXj9_CK.js / package.json 到临时目录），比「已打全补丁的 dist 拷贝」更能证明旧锚点仍能应用。

## 4. 验证输出原文

### 4.0 改造前基线（ORIGINAL scripts）—— 原版 0.23.62

```text
### baseline (ORIGINAL scripts, PRISTINE 0.23.62 from app.asar.disabled) — R/S
[main.cjs] 模型构建路径（R1/R2/R3）
  ✓ R1 normalizePiApi: opencode-go-openai → openai-completions
  ✓ R2 candidatePiProviders: opencode-go-openai → ['opencode-go']
  ✓ R3 buildModel: 移除 opencode-go 停用拦截
  ✓ R4 isCommercialChannelAllowed: 放行 opencode-go-openai
  ✓ R6 fetchModels: opencode-go-openai 走 OpenAI 兼容拉取
  ✓ R7 PROVIDER_DEFAULT_URLS: opencode-go-openai → https://opencode.ai/zen/go/v1
  ✓ R8 testChannelDirect: opencode-go-openai 走 OpenAI 兼容测试
  ✓ R11 decryptKey: 去掉 API Key 首尾空白
  ✓ R11b decryptKey: 明文分支同样 trim
  ✓ S1 官方渠道可关闭（移除 enabled 硬编码 true）
  ✓ S3 readConfig: 不再强制启用官方渠道
  主进程已写入: C:/Users/sir_c/AppData/Local/Temp/v024-baseline-pristine/dist/main.cjs

[agent-runtime.cjs] 模型构建路径（R1/R2/R3）
  ✓ R1 normalizePiApi: opencode-go-openai → openai-completions
  ✓ R2 candidatePiProviders: opencode-go-openai → ['opencode-go']
  ✓ R3 buildModel: 移除 opencode-go 停用拦截
  运行时已写入: C:/Users/sir_c/AppData/Local/Temp/v024-baseline-pristine/dist/agent-runtime.cjs
  ✓ R5 供应商下拉加入 OpenCode Go（index-DkRldrfi.js）
  ✓ R9 渲染层默认地址表加入 OpenCode Go URL（index-DkRldrfi.js）
  ✓ R10 baseUrl 初始化：空串回退到 provider 默认地址（index-DkRldrfi.js）
  ✓ S2a 官方渠道卡片不再恒显已启用（index-DkRldrfi.js）
  ✓ S2b 官方渠道显示开关（移除 !i && 条件）（index-DkRldrfi.js）

汇总：应用 19 处，跳过 0 处（已打过/已删除），失败 0 处
补丁 R/S 就绪。
exit=0
### baseline — T
  ✓ T1 Ute：有 parentSessionId 即视为子会话（index-DkRldrfi.js）
  ✓ T2 LC：收集子会话不再要求 sourceDelegationId（index-DkRldrfi.js）
  ✓ T4 SWe：子会话图标判定同样放宽（index-DkRldrfi.js）
  ✓ T3 KLt：子孙集合同样放宽（级联删除/祖先递归）（index-DkRldrfi.js）
  已写入: C:\Users\sir_c\AppData\Local\Temp\v024-baseline-pristine\assets\index-DkRldrfi.js

汇总：应用 4 处，跳过 0 处，失败 0 处
补丁 T 就绪。
exit=0
```

基线产物 sha256（改造后新脚本必须复现）：

```text
2ef12a222c4960735d8383dd35e0e8e788b2cba4dc2c4d7bb61d10418e95f193 */tmp/v024-baseline-pristine/dist/main.cjs
52407cb66351e46d4aa9ffdcc595e1aef0f3492d4501094ee8b23b50589365f3 */tmp/v024-baseline-pristine/dist/agent-runtime.cjs
101e7e87bc256ed6e84d589dc26d157fe087147b3454a0df7077804a72459ec8 */tmp/v024-baseline-pristine/assets/index-DkRldrfi.js
```

### 4.0b 改造前基线（ORIGINAL scripts）—— D:/Proma-dev dist 拷贝（已打全补丁的 0.23.62），含「V 对 0.23.62 必失败」的证据

```text
### baseline (ORIGINAL scripts, 0.23.62 copy of D:/Proma-dev dist) — R/S
[main.cjs] 模型构建路径（R1/R2/R3）
  · R1 normalizePiApi: opencode-go-openai → openai-completions：已打过，跳过
  · R2 candidatePiProviders: opencode-go-openai → ['opencode-go']：已打过，跳过
  · R3 buildModel: 移除 opencode-go 停用拦截：目标已不存在（早期版本已删除），跳过
  · R4 isCommercialChannelAllowed: 放行 opencode-go-openai：已打过，跳过
  · R6 fetchModels: opencode-go-openai 走 OpenAI 兼容拉取：已打过，跳过
  · R7 PROVIDER_DEFAULT_URLS: opencode-go-openai → https://opencode.ai/zen/go/v1：已打过，跳过
  · R8 testChannelDirect: opencode-go-openai 走 OpenAI 兼容测试：已打过，跳过
  · R11 decryptKey: 去掉 API Key 首尾空白：已打过，跳过
  · R11b decryptKey: 明文分支同样 trim：已打过，跳过
  · S1 官方渠道可关闭（移除 enabled 硬编码 true）：已打过，跳过
  · S3 readConfig: 不再强制启用官方渠道：已打过，跳过
  主进程无改动

[agent-runtime.cjs] 模型构建路径（R1/R2/R3）
  · R1 normalizePiApi: opencode-go-openai → openai-completions：已打过，跳过
  · R2 candidatePiProviders: opencode-go-openai → ['opencode-go']：已打过，跳过
  · R3 buildModel: 移除 opencode-go 停用拦截：已打过，跳过
  运行时无改动
  · R5 供应商下拉加入 OpenCode Go（index-DkRldrfi.js）：已打过，跳过
  · R9 渲染层默认地址表加入 OpenCode Go URL（index-DkRldrfi.js）：已打过，跳过
  · R10 baseUrl 初始化：空串回退到 provider 默认地址（index-DkRldrfi.js）：已打过，跳过
  · S2a 官方渠道卡片不再恒显已启用（index-DkRldrfi.js）：已打过，跳过
  · S2b 官方渠道显示开关（移除 !i && 条件）：目标已不存在（早期版本已删除），跳过

汇总：应用 0 处，跳过 19 处（已打过/已删除），失败 0 处
补丁 R/S 就绪。
exit=0
### baseline — T
  · T1 Ute：有 parentSessionId 即视为子会话（index-DkRldrfi.js）：已打过，跳过
  · T2 LC：收集子会话不再要求 sourceDelegationId（index-DkRldrfi.js）：已打过，跳过
  · T4 SWe：子会话图标判定同样放宽（index-DkRldrfi.js）：已打过，跳过
  · T3 KLt：子孙集合同样放宽（级联删除/祖先递归）（index-DkRldrfi.js）：已打过，跳过

汇总：应用 0 处，跳过 4 处，失败 0 处
补丁 T 就绪。
exit=0
### baseline — V (expected to fail: anchors are 0.25.6-specific)
补丁 V（BOT 渠道解绑）：C:/Users/sir_c/AppData/Local/Temp/v024-baseline-old/dist/main.cjs
  ✗ V0 注入 __promaIsBotChannelRoute / __promaBuildBotChannelModel：锚点出现 0 次（期望 1），未修改
  ✗ V1 canConfigureBotModels 放开：锚点出现 0 次（期望 1），未修改
  ✗ V2 botModels host（allowed + channels）：锚点出现 0 次（期望 1），未修改
  ✗ V3 parseBotModelRoute 放行 {provider,channelId,modelId}：锚点出现 0 次（期望 1），未修改
  ✗ V4 botModelChannels 列出用户渠道：锚点出现 0 次（期望 1），未修改
  ✗ V5 validate3 跳过 codex 账号校验：锚点出现 0 次（期望 1），未修改
  ✗ V6 openHostedPiSession 用户渠道分支：锚点出现 0 次（期望 1），未修改
  ✗ V7 safeFetch origin（用户渠道取渠道 baseUrl origin）：锚点出现 0 次（期望 1），未修改
  ✗ V7b safeFetch 校验兼容 void 0 origin：锚点出现 0 次（期望 1），未修改
  ✗ V9a runBotChat 门禁：锚点出现 0 次（期望 1），未修改
  ✗ V9b authorizeReport 门禁：锚点出现 0 次（期望 1），未修改
  ✗ V9c routines.execute 门禁：锚点出现 0 次（期望 1），未修改
  ✗ V9d taskAction 门禁：锚点出现 0 次（期望 1），未修改
  ✗ V9e 汇报 quota 门禁：锚点出现 0 次（期望 1），未修改
  ✗ V10 sameBotModelRoute 支持用户渠道：锚点出现 0 次（期望 1），未修改
  ✗ main.cjs 有 15 处失败，未写回（保持原文件）
  渲染层：BotWindow-CdXj9_CK.js
  ✗ W1 BotWindow js()：speed 可选：锚点出现 0 次（期望 1），未修改
  ✗ W2 BotWindow vr()：无 speed 不显示速度：锚点出现 0 次（期望 1），未修改
  ✗ W3 BotWindow So()：用户渠道不触发自动选型：锚点出现 0 次（期望 1），未修改
补丁 V 结束：applied=0 skipped=0 failures=18
exit=1
```

### 4.1 新版 0.25.6：R/S → V → T → node --check → 冒烟

```text
$ node --check assets/patch-opencode-and-official.cjs assets/patch-delegated-child-visibility.cjs assets/patch-bot-channel-unlock.cjs && bash -n apply-patches.sh
all syntax OK

$ T="$TEMP/v024-trial"; rm -rf "$T"; mkdir -p "$T/dist" "$T/assets"
$ cp /tmp/proma-new/app/dist/main.cjs /tmp/proma-new/app/dist/agent-runtime.cjs "$T/dist/"
$ cp /tmp/proma-new/app/dist/renderer/assets/index-*.js /tmp/proma-new/app/dist/renderer/assets/BotWindow-*.js "$T/assets/"
files: dist=2 assets=22 (index-*: 21, BotWindow: /tmp/v024-trial/assets/BotWindow-4duDNWg_.js)

#### [1] R/S on 0.25.6  (expect: 失败 0)
$ node assets/patch-opencode-and-official.cjs "$T/dist/main.cjs" "$T/assets" "$T/dist/agent-runtime.cjs"
[main.cjs] 模型构建路径（R1/R2/R3）
  ✓ R1 normalizePiApi: opencode-go-openai → openai-completions
  ✓ R2 candidatePiProviders: opencode-go-openai → ['opencode-go']
  ✓ R3 buildModel: 移除 opencode-go 停用拦截
  ✓ R4 isCommercialChannelAllowed: 放行 opencode-go-openai
  ✓ R6 fetchModels: opencode-go-openai 走 OpenAI 兼容拉取
  ✓ R7 PROVIDER_DEFAULT_URLS: opencode-go-openai → https://opencode.ai/zen/go/v1
  ✓ R8 testChannelDirect: opencode-go-openai 走 OpenAI 兼容测试
  ✓ R11 decryptKey: 去掉 API Key 首尾空白
  ✓ R11b decryptKey: 明文分支同样 trim
  ✓ S1 官方渠道可关闭（移除 enabled 硬编码 true）（锚点 0.25.6）
  ✓ S3 readConfig: 不再强制启用官方渠道
  主进程已写入: C:/Users/sir_c/AppData/Local/Temp/v024-trial/dist/main.cjs

[agent-runtime.cjs] 模型构建路径（R1/R2/R3）
  ✓ R1 normalizePiApi: opencode-go-openai → openai-completions
  ✓ R2 candidatePiProviders: opencode-go-openai → ['opencode-go']
  ✓ R3 buildModel: 移除 opencode-go 停用拦截
  运行时已写入: C:/Users/sir_c/AppData/Local/Temp/v024-trial/dist/agent-runtime.cjs
  ✓ R5 供应商下拉加入 OpenCode Go（index-B5yXCvJP.js）
  ✓ R9 渲染层默认地址表加入 OpenCode Go URL（index-B5yXCvJP.js）
  ✓ R10 baseUrl 初始化：空串回退到 provider 默认地址（index-B5yXCvJP.js）（锚点 0.25.6）
  ✓ S2a 官方渠道卡片不再恒显已启用（index-B5yXCvJP.js）（锚点 0.25.6）
  ✓ S2b 官方渠道显示开关（移除 !i && 条件）（index-B5yXCvJP.js）

汇总：应用 19 处，跳过 0 处（已打过/已删除），失败 0 处
补丁 R/S 就绪。
exit=0

#### [2] V on 0.25.6  (expect: applied=18 failures=0)
$ node assets/patch-bot-channel-unlock.cjs "$T/dist/main.cjs" "$T/assets"
补丁 V（BOT 渠道解绑）：C:/Users/sir_c/AppData/Local/Temp/v024-trial/dist/main.cjs
  ✓ V0 注入 __promaIsBotChannelRoute / __promaBuildBotChannelModel
  ✓ V1 canConfigureBotModels 放开
  ✓ V2 botModels host（allowed + channels）
  ✓ V3 parseBotModelRoute 放行 {provider,channelId,modelId}
  ✓ V4 botModelChannels 列出用户渠道
  ✓ V5 validate3 跳过 codex 账号校验
  ✓ V6 openHostedPiSession 用户渠道分支
  ✓ V7 safeFetch origin（用户渠道取渠道 baseUrl origin）
  ✓ V7b safeFetch 校验兼容 void 0 origin
  ✓ V9a runBotChat 门禁
  ✓ V9b authorizeReport 门禁
  ✓ V9c routines.execute 门禁
  ✓ V9d taskAction 门禁
  ✓ V9e 汇报 quota 门禁
  ✓ V10 sameBotModelRoute 支持用户渠道
  main.cjs 已写回（applied=15 skipped=0）
  渲染层：BotWindow-4duDNWg_.js
  ✓ W1 BotWindow js()：speed 可选
  ✓ W2 BotWindow vr()：无 speed 不显示速度
  ✓ W3 BotWindow So()：用户渠道不触发自动选型
  渲染层已写回
补丁 V 结束：applied=18 skipped=0 failures=0
exit=0

#### [3] T on 0.25.6  (expect: 全部命中)
$ node assets/patch-delegated-child-visibility.cjs "$T/assets"
  ✓ T1 Ute：有 parentSessionId 即视为子会话（index-B5yXCvJP.js）（锚点 0.25.6）
  ✓ T2 LC：收集子会话不再要求 sourceDelegationId（index-B5yXCvJP.js）（锚点 0.25.6）
  ✓ T4 SWe：子会话图标判定同样放宽（index-B5yXCvJP.js）（锚点 0.25.6）
  ✓ T3 KLt：子孙集合同样放宽（级联删除/祖先递归）（index-B5yXCvJP.js）
  已写入: C:\Users\sir_c\AppData\Local\Temp\v024-trial\assets\index-B5yXCvJP.js

汇总：应用 4 处，跳过 0 处，失败 0 处
补丁 T 就绪。
exit=0

#### [4] node --check on patched outputs
$ node --check "$T/dist/main.cjs"
OK main.cjs
$ cp "$T/dist/agent-runtime.cjs" "$T/rt.cjs"; node --check "$T/rt.cjs"
OK agent-runtime.cjs
$ for f in "$T"/assets/index-B5yXCvJP.js "$T"/assets/BotWindow-*.js; do cp "$f" "$T/x.mjs"; node --check "$T/x.mjs"; done
OK index-B5yXCvJP.js
OK BotWindow-4duDNWg_.js

#### [5] smoke  (expect 36/36)
$ node assets/smoke-bot-channel-unlock.cjs "$T/dist/main.cjs"
== 路由解析 ==
  ok   用户渠道形态被接受
  ok   官方形态不变
  ok   官方带 modelId 不变
  ok   用户渠道带 speed 被拒
  ok   用户渠道带多余字段被拒
  ok   用户渠道 modelId 带空白被拒
  ok   codex 缺 speed 仍被拒（原校验未破坏）
  ok   codex 正常形态不变
== 渠道列表 ==
  ok   含 OpenCode 渠道
  ok   OpenCode 只列启用且未封锁的模型
  ok   codex 渠道保留
  ok   官方渠道不进列表
  ok   没有 userChannel 标记的普通渠道不重复列出
== sameBotModelRoute ==
  ok   同渠道同模型=true
  ok   不同渠道=false
  ok   不同模型=false
  ok   用户渠道 vs 官方=false
  ok   官方 vs 官方沿用原逻辑
== 文件级落点 ==
  ok   V0 helper 定义在
  ok   V0 buildModel 复用 channel-manager（apiKey 走 decryptApiKey）
  ok   V1 canConfigureBotModels 放开
  ok   V2 allowed 放开
  ok   V2 channels 返回无悬空变量
  ok   V5 validate3 跳过 codex 账号
  ok   V6 openHostedPiSession 三分支
  ok   V7 origin2 改 let
  ok   V7 用户渠道取渠道 origin
  ok   V7b origin void 0 放行
  ok   V9a runBotChat 门禁
  ok   V9b authorizeReport 门禁
  ok   V9c routines.execute 门禁
  ok   V9d taskAction 门禁
  ok   V9e quota 门禁
  ok   V10 sameBotModelRoute 用户渠道分支
  ok   登录门禁未动（Bot 仍要求登录）
  ok   官方 buildOfficialBotModel 未动

冒烟结果：pass=36 fail=0
exit=0
```

### 4.2 新版 0.25.6：幂等（三脚本再跑）+ 产物范围 + marker 计数

```text
#### [6] 幂等：三个脚本各再跑一遍（期望全部「已打过，跳过」）
--- sha256 before second run ---
778395c03fbf898de043c7dfd7940db8ed9959f6b3ae0e33fdafbaf2564104db */tmp/v024-trial/dist/main.cjs
ccaf761c631cad12c57cb259ca329ecdb070839a526385d1b8882717df1e1ae2 */tmp/v024-trial/dist/agent-runtime.cjs
be3f16f4b01a36360dc5bdf3a9e34612b15cfe81bd66a7b3b23ec01b68d5cd89 */tmp/v024-trial/assets/index-B5yXCvJP.js
c6f607c3a3e716083b3e996b1a74bf7280b0621e81e818cd3d5cff446b9034ee */tmp/v024-trial/assets/BotWindow-4duDNWg_.js

#### [6a] R/S again
[main.cjs] 模型构建路径（R1/R2/R3）
  · R1 normalizePiApi: opencode-go-openai → openai-completions：已打过，跳过
  · R2 candidatePiProviders: opencode-go-openai → ['opencode-go']：已打过，跳过
  · R3 buildModel: 移除 opencode-go 停用拦截：已打过，跳过
  · R4 isCommercialChannelAllowed: 放行 opencode-go-openai：已打过，跳过
  · R6 fetchModels: opencode-go-openai 走 OpenAI 兼容拉取：已打过，跳过
  · R7 PROVIDER_DEFAULT_URLS: opencode-go-openai → https://opencode.ai/zen/go/v1：已打过，跳过
  · R8 testChannelDirect: opencode-go-openai 走 OpenAI 兼容测试：已打过，跳过
  · R11 decryptKey: 去掉 API Key 首尾空白：已打过，跳过
  · R11b decryptKey: 明文分支同样 trim：已打过，跳过
  · S1 官方渠道可关闭（移除 enabled 硬编码 true）：已打过，跳过
  · S3 readConfig: 不再强制启用官方渠道：已打过，跳过
  主进程无改动

[agent-runtime.cjs] 模型构建路径（R1/R2/R3）
  · R1 normalizePiApi: opencode-go-openai → openai-completions：已打过，跳过
  · R2 candidatePiProviders: opencode-go-openai → ['opencode-go']：已打过，跳过
  · R3 buildModel: 移除 opencode-go 停用拦截：已打过，跳过
  运行时无改动
  · R5 供应商下拉加入 OpenCode Go（index-B5yXCvJP.js）：已打过，跳过
  · R9 渲染层默认地址表加入 OpenCode Go URL（index-B5yXCvJP.js）：已打过，跳过
  · R10 baseUrl 初始化：空串回退到 provider 默认地址（index-B5yXCvJP.js）：已打过，跳过
  · S2a 官方渠道卡片不再恒显已启用（index-B5yXCvJP.js）：已打过，跳过
  · S2b 官方渠道显示开关（移除 !i && 条件）：目标已不存在（早期版本已删除），跳过

汇总：应用 0 处，跳过 19 处（已打过/已删除），失败 0 处
补丁 R/S 就绪。
exit=0

#### [6b] V again
补丁 V（BOT 渠道解绑）：C:/Users/sir_c/AppData/Local/Temp/v024-trial/dist/main.cjs
  · V0 注入 __promaIsBotChannelRoute / __promaBuildBotChannelModel：已打过，跳过
  · V1 canConfigureBotModels 放开：已打过，跳过
  · V2 botModels host（allowed + channels）：已打过，跳过
  · V3 parseBotModelRoute 放行 {provider,channelId,modelId}：已打过，跳过
  · V4 botModelChannels 列出用户渠道：已打过，跳过
  · V5 validate3 跳过 codex 账号校验：已打过，跳过
  · V6 openHostedPiSession 用户渠道分支：已打过，跳过
  · V7 safeFetch origin（用户渠道取渠道 baseUrl origin）：已打过，跳过
  · V7b safeFetch 校验兼容 void 0 origin：已打过，跳过
  · V9a runBotChat 门禁：已打过，跳过
  · V9b authorizeReport 门禁：已打过，跳过
  · V9c routines.execute 门禁：已打过，跳过
  · V9d taskAction 门禁：已打过，跳过
  · V9e 汇报 quota 门禁：已打过，跳过
  · V10 sameBotModelRoute 支持用户渠道：已打过，跳过
  main.cjs 已写回（applied=0 skipped=15）
  渲染层：BotWindow-4duDNWg_.js
  · W1 BotWindow js()：speed 可选：已打过，跳过
  · W2 BotWindow vr()：无 speed 不显示速度：已打过，跳过
  · W3 BotWindow So()：用户渠道不触发自动选型：已打过，跳过
补丁 V 结束：applied=0 skipped=18 failures=0
exit=0

#### [6c] T again
  · T1 Ute：有 parentSessionId 即视为子会话（index-B5yXCvJP.js）：已打过，跳过
  · T2 LC：收集子会话不再要求 sourceDelegationId（index-B5yXCvJP.js）：已打过，跳过
  · T4 SWe：子会话图标判定同样放宽（index-B5yXCvJP.js）：已打过，跳过
  · T3 KLt：子孙集合同样放宽（级联删除/祖先递归）（index-B5yXCvJP.js）：已打过，跳过

汇总：应用 0 处，跳过 4 处，失败 0 处
补丁 T 就绪。
exit=0

--- sha256 after second run (must be identical) ---
778395c03fbf898de043c7dfd7940db8ed9959f6b3ae0e33fdafbaf2564104db */tmp/v024-trial/dist/main.cjs
ccaf761c631cad12c57cb259ca329ecdb070839a526385d1b8882717df1e1ae2 */tmp/v024-trial/dist/agent-runtime.cjs
be3f16f4b01a36360dc5bdf3a9e34612b15cfe81bd66a7b3b23ec01b68d5cd89 */tmp/v024-trial/assets/index-B5yXCvJP.js
c6f607c3a3e716083b3e996b1a74bf7280b0621e81e818cd3d5cff446b9034ee */tmp/v024-trial/assets/BotWindow-4duDNWg_.js

--- files changed vs pristine 0.25.6 (expect only main.cjs, agent-runtime.cjs, index-B5yXCvJP.js, BotWindow) ---
changed: BotWindow-4duDNWg_.js
changed: index-B5yXCvJP.js
changed: main.cjs
changed: agent-runtime.cjs

--- marker counts in patched main.cjs / renderer ---
main.cjs  [补丁 R3]=1 opencode-go-openai=8 [补丁 S]=2 decryptString(buffer).trim()=1
main.cjs  __promaIsBotChannelRoute=9 __promaBuildBotChannelModel=2 PROMA_BOT_CHANNEL_UNLOCK=1
runtime   opencode-go-openai=2 [补丁 R3]=1
index-B5yXCvJP  opencode-go-openai=6 Aoe[(e==null?void 0:e.provider)=1 s=e.enabled=1 sne(e){return!!e.parentSessionId}=1 DC parentSessionId===t)=1 tQe parentSessionId=1 T3=1 sourceDelegationId remaining=16
BotWindow speed===void 0=1 speed label=1 So=1
```

### 4.3 旧版 0.23.62 回归（NEW scripts）：A = D:/Proma-dev dist 拷贝；B = 原版 0.23.62（含逐字节比较、U 仍可打、幂等、node --check）；7 = 顺序无关性

```text
################ 旧版回归 A：D:/Proma-dev/resources/app/dist 的拷贝（已打全补丁的 0.23.62）—— NEW scripts ################
$ O="$TEMP/v024-regold-dist"; rm -rf "$O"; mkdir -p "$O/dist" "$O/assets"; cp D:/Proma-dev/.../dist/main.cjs agent-runtime.cjs → $O/dist; cp renderer/assets/index-*.js BotWindow-*.js → $O/assets
  "version": "0.23.62",

#### [A1] R/S (new script) — expect: 与改造前基线一致（全部跳过，失败 0）
[main.cjs] 模型构建路径（R1/R2/R3）
  · R1 normalizePiApi: opencode-go-openai → openai-completions：已打过，跳过
  · R2 candidatePiProviders: opencode-go-openai → ['opencode-go']：已打过，跳过
  · R3 buildModel: 移除 opencode-go 停用拦截：目标已不存在（早期版本已删除），跳过
  · R4 isCommercialChannelAllowed: 放行 opencode-go-openai：已打过，跳过
  · R6 fetchModels: opencode-go-openai 走 OpenAI 兼容拉取：已打过，跳过
  · R7 PROVIDER_DEFAULT_URLS: opencode-go-openai → https://opencode.ai/zen/go/v1：已打过，跳过
  · R8 testChannelDirect: opencode-go-openai 走 OpenAI 兼容测试：已打过，跳过
  · R11 decryptKey: 去掉 API Key 首尾空白：已打过，跳过
  · R11b decryptKey: 明文分支同样 trim：已打过，跳过
  · S1 官方渠道可关闭（移除 enabled 硬编码 true）：已打过，跳过
  · S3 readConfig: 不再强制启用官方渠道：已打过，跳过
  主进程无改动

[agent-runtime.cjs] 模型构建路径（R1/R2/R3）
  · R1 normalizePiApi: opencode-go-openai → openai-completions：已打过，跳过
  · R2 candidatePiProviders: opencode-go-openai → ['opencode-go']：已打过，跳过
  · R3 buildModel: 移除 opencode-go 停用拦截：已打过，跳过
  运行时无改动
  · R5 供应商下拉加入 OpenCode Go（index-DkRldrfi.js）：已打过，跳过
  · R9 渲染层默认地址表加入 OpenCode Go URL（index-DkRldrfi.js）：已打过，跳过
  · R10 baseUrl 初始化：空串回退到 provider 默认地址（index-DkRldrfi.js）：已打过，跳过
  · S2a 官方渠道卡片不再恒显已启用（index-DkRldrfi.js）：已打过，跳过
  · S2b 官方渠道显示开关（移除 !i && 条件）：目标已不存在（早期版本已删除），跳过

汇总：应用 0 处，跳过 19 处（已打过/已删除），失败 0 处
补丁 R/S 就绪。
exit=0

#### [A2] T (new script) — expect: 与基线一致（全部跳过，失败 0）
  · T1 Ute：有 parentSessionId 即视为子会话（index-DkRldrfi.js）：已打过，跳过
  · T2 LC：收集子会话不再要求 sourceDelegationId（index-DkRldrfi.js）：已打过，跳过
  · T4 SWe：子会话图标判定同样放宽（index-DkRldrfi.js）：已打过，跳过
  · T3 KLt：子孙集合同样放宽（级联删除/祖先递归）（index-DkRldrfi.js）：已打过，跳过

汇总：应用 0 处，跳过 4 处，失败 0 处
补丁 T 就绪。
exit=0

sha256 before/after IDENTICAL（未改动任何文件）

################ 旧版回归 B：原版 0.23.62（从 app.asar.disabled 抽取的 main.cjs / agent-runtime.cjs / index-DkRldrfi.js / BotWindow-CdXj9_CK.js）—— NEW scripts ################
$ O2="$TEMP/v024-regold-pristine"; cp pristine files → $O2/{dist,assets}

#### [B1] R/S (new script) — expect: 应用 19 失败 0（与改造前基线相同）
[main.cjs] 模型构建路径（R1/R2/R3）
  ✓ R1 normalizePiApi: opencode-go-openai → openai-completions
  ✓ R2 candidatePiProviders: opencode-go-openai → ['opencode-go']
  ✓ R3 buildModel: 移除 opencode-go 停用拦截
  ✓ R4 isCommercialChannelAllowed: 放行 opencode-go-openai
  ✓ R6 fetchModels: opencode-go-openai 走 OpenAI 兼容拉取
  ✓ R7 PROVIDER_DEFAULT_URLS: opencode-go-openai → https://opencode.ai/zen/go/v1
  ✓ R8 testChannelDirect: opencode-go-openai 走 OpenAI 兼容测试
  ✓ R11 decryptKey: 去掉 API Key 首尾空白
  ✓ R11b decryptKey: 明文分支同样 trim
  ✓ S1 官方渠道可关闭（移除 enabled 硬编码 true）（锚点 0.23.62）
  ✓ S3 readConfig: 不再强制启用官方渠道
  主进程已写入: C:/Users/sir_c/AppData/Local/Temp/v024-regold-pristine/dist/main.cjs

[agent-runtime.cjs] 模型构建路径（R1/R2/R3）
  ✓ R1 normalizePiApi: opencode-go-openai → openai-completions
  ✓ R2 candidatePiProviders: opencode-go-openai → ['opencode-go']
  ✓ R3 buildModel: 移除 opencode-go 停用拦截
  运行时已写入: C:/Users/sir_c/AppData/Local/Temp/v024-regold-pristine/dist/agent-runtime.cjs
  ✓ R5 供应商下拉加入 OpenCode Go（index-DkRldrfi.js）
  ✓ R9 渲染层默认地址表加入 OpenCode Go URL（index-DkRldrfi.js）
  ✓ R10 baseUrl 初始化：空串回退到 provider 默认地址（index-DkRldrfi.js）（锚点 0.23.62）
  ✓ S2a 官方渠道卡片不再恒显已启用（index-DkRldrfi.js）（锚点 0.23.62）
  ✓ S2b 官方渠道显示开关（移除 !i && 条件）（index-DkRldrfi.js）

汇总：应用 19 处，跳过 0 处（已打过/已删除），失败 0 处
补丁 R/S 就绪。
exit=0

#### [B2] T (new script) — expect: 应用 4 失败 0（与改造前基线相同）
  ✓ T1 Ute：有 parentSessionId 即视为子会话（index-DkRldrfi.js）（锚点 0.23.62）
  ✓ T2 LC：收集子会话不再要求 sourceDelegationId（index-DkRldrfi.js）（锚点 0.23.62）
  ✓ T4 SWe：子会话图标判定同样放宽（index-DkRldrfi.js）（锚点 0.23.62）
  ✓ T3 KLt：子孙集合同样放宽（级联删除/祖先递归）（index-DkRldrfi.js）
  已写入: C:\Users\sir_c\AppData\Local\Temp\v024-regold-pristine\assets\index-DkRldrfi.js

汇总：应用 4 处，跳过 0 处，失败 0 处
补丁 T 就绪。
exit=0

#### [B3] 与改造前基线（ORIGINAL scripts，输出保存在 $TEMP/v024-baseline-pristine-keep）逐字节比较
2ef12a222c4960735d8383dd35e0e8e788b2cba4dc2c4d7bb61d10418e95f193 */tmp/v024-baseline-pristine/dist/main.cjs
52407cb66351e46d4aa9ffdcc595e1aef0f3492d4501094ee8b23b50589365f3 */tmp/v024-baseline-pristine/dist/agent-runtime.cjs
101e7e87bc256ed6e84d589dc26d157fe087147b3454a0df7077804a72459ec8 */tmp/v024-baseline-pristine/assets/index-DkRldrfi.js
2ef12a222c4960735d8383dd35e0e8e788b2cba4dc2c4d7bb61d10418e95f193 */tmp/v024-regold-pristine/dist/main.cjs
52407cb66351e46d4aa9ffdcc595e1aef0f3492d4501094ee8b23b50589365f3 */tmp/v024-regold-pristine/dist/agent-runtime.cjs
101e7e87bc256ed6e84d589dc26d157fe087147b3454a0df7077804a72459ec8 */tmp/v024-regold-pristine/assets/index-DkRldrfi.js
IDENTICAL main.cjs
IDENTICAL agent-runtime.cjs
IDENTICAL index-DkRldrfi.js
IDENTICAL BotWindow-CdXj9_CK.js (untouched)

#### [B4] 旧版补丁 U 仍可打（apply-patches.sh 在 < 0.25 分支调用它）
汇总：应用 7 处，跳过 0 处，失败 0 处
补丁 U 就绪。
exit=0

#### [B5] 幂等（旧版）：再跑一遍
补丁 R/S 就绪。
补丁 T 就绪。
补丁 U 就绪。

#### [B6] node --check（旧版补丁后产物）
OK main.cjs
OK agent-runtime.cjs
OK index-DkRldrfi.js
#### [B5 full] 幂等（旧版）汇总行
汇总：应用 0 处，跳过 19 处（已打过/已删除），失败 0 处
补丁 R/S 就绪。
exit=0
汇总：应用 0 处，跳过 4 处，失败 0 处
补丁 T 就绪。
exit=0
汇总：应用 0 处，跳过 7 处，失败 0 处
补丁 U 就绪。
exit=0

#### [7] 顺序无关性：V → R/S → T（与 apply-patches.sh 的 R/S → V → T 相反）on fresh 0.25.6 copy
补丁 V 结束：applied=18 skipped=0 failures=0
exit=0
汇总：应用 19 处，跳过 0 处（已打过/已删除），失败 0 处
exit=0
汇总：应用 4 处，跳过 0 处，失败 0 处
exit=0
--- compare to forward-order outputs (/tmp/v024-trial) ---
IDENTICAL main.cjs (forward vs reverse order)
IDENTICAL agent-runtime.cjs
IDENTICAL index-B5yXCvJP.js
IDENTICAL BotWindow-4duDNWg_.js
冒烟结果：pass=36 fail=0
```

### 4.4 版本门片段级模拟（不运行 apply-patches.sh 本体）：A = 0.25.6；B = 0.23.62；C = 0.25.6 无 BotWindow；D = 取不到版本

```text
===== gate test A: 0.25.6 (R/S applied first) =====
  目标版本: 0.25.6
  补丁 V: BOT 渠道解绑（Bot 可用用户自己的渠道，如 OpenCode Go）...
补丁 V（BOT 渠道解绑）：C:/Users/sir_c/AppData/Local/Temp/v024-gate-new/main-patched.cjs
  ✓ V0 注入 __promaIsBotChannelRoute / __promaBuildBotChannelModel
  ✓ V1 canConfigureBotModels 放开
  ✓ V2 botModels host（allowed + channels）
  ✓ V3 parseBotModelRoute 放行 {provider,channelId,modelId}
  ✓ V4 botModelChannels 列出用户渠道
  ✓ V5 validate3 跳过 codex 账号校验
  ✓ V6 openHostedPiSession 用户渠道分支
  ✓ V7 safeFetch origin（用户渠道取渠道 baseUrl origin）
  ✓ V7b safeFetch 校验兼容 void 0 origin
  ✓ V9a runBotChat 门禁
  ✓ V9b authorizeReport 门禁
  ✓ V9c routines.execute 门禁
  ✓ V9d taskAction 门禁
  ✓ V9e 汇报 quota 门禁
  ✓ V10 sameBotModelRoute 支持用户渠道
  main.cjs 已写回（applied=15 skipped=0）
  渲染层：BotWindow-4duDNWg_.js
  ✓ W1 BotWindow js()：speed 可选
  ✓ W2 BotWindow vr()：无 speed 不显示速度
  ✓ W3 BotWindow So()：用户渠道不触发自动选型
  渲染层已写回
补丁 V 结束：applied=18 skipped=0 failures=0
    (补丁 V 已打)
  补丁 U: 跳过（v0.24 退役：上游 0.25.6 原生支持 delegate_agent 的 channelId/modelId）
  补丁处理完成（... 补丁 V 已打; ...）

===== gate test B: 0.23.62 pristine (R/S applied first) =====
  目标版本: 0.23.62
  补丁 V: 跳过（目标版本 0.23.62 < 0.25，补丁 V 锚点针对 0.25.x 的 Bot 窗口）
  补丁 U: 跨渠道委派...
  ✓ U1 delegateItemType 增加 channelId 参数
  ✓ U2 delegate_agent 增加 channelId 参数
  ✓ U3 startDelegation 支持目标渠道覆盖
  ✓ U4 record.channelId 改用目标渠道（决定 API Key 来源）
  ✓ U5 list_available_agent_models 描述放宽为全渠道
  ✓ U7 父渠道不可用时不抛错（仍可列出其他渠道）
  ✓ U6 getAvailableAgentModels 返回全渠道清单
  已写入: C:/Users/sir_c/AppData/Local/Temp/v024-gate-old2/main-patched.cjs

汇总：应用 7 处，跳过 0 处，失败 0 处
补丁 U 就绪。
    (补丁 U 已打)
  补丁处理完成（... 补丁 V 跳过（版本 < 0.25）; ...）

===== gate test C: 0.25.6 without BotWindow-*.js =====
  目标版本: 0.25.6
  补丁 V: BOT 渠道解绑（Bot 可用用户自己的渠道，如 OpenCode Go）...
补丁 V（BOT 渠道解绑）：C:/Users/sir_c/AppData/Local/Temp/v024-gate-new-nobot/main-patched.cjs
  ✓ V0 注入 __promaIsBotChannelRoute / __promaBuildBotChannelModel
  ✓ V1 canConfigureBotModels 放开
  ✓ V2 botModels host（allowed + channels）
  ✓ V3 parseBotModelRoute 放行 {provider,channelId,modelId}
  ✓ V4 botModelChannels 列出用户渠道
  ✓ V5 validate3 跳过 codex 账号校验
  ✓ V6 openHostedPiSession 用户渠道分支
  ✓ V7 safeFetch origin（用户渠道取渠道 baseUrl origin）
  ✓ V7b safeFetch 校验兼容 void 0 origin
  ✓ V9a runBotChat 门禁
  ✓ V9b authorizeReport 门禁
  ✓ V9c routines.execute 门禁
  ✓ V9d taskAction 门禁
  ✓ V9e 汇报 quota 门禁
  ✓ V10 sameBotModelRoute 支持用户渠道
  main.cjs 已写回（applied=15 skipped=0）
  · 渲染层：未找到 BotWindow-*.js（该版本无 Bot 窗口），跳过
补丁 V 结束：applied=15 skipped=0 failures=0
    (补丁 V 已打)
  补丁 U: 跳过（v0.24 退役：上游 0.25.6 原生支持 delegate_agent 的 channelId/modelId）
  补丁处理完成（... 补丁 V 已打; ...）

===== gate test D: version missing (package.json absent → "0") =====
  目标版本: 0
  补丁 V: 跳过（目标版本 0 < 0.25，补丁 V 锚点针对 0.25.x 的 Bot 窗口）
  补丁 U: 跨渠道委派...
  ✗ U1 delegateItemType 增加 channelId 参数：锚点出现 0 次（期望 1），未修改
  ✗ U2 delegate_agent 增加 channelId 参数：锚点出现 0 次（期望 1），未修改
  ✗ U3 startDelegation 支持目标渠道覆盖：锚点出现 0 次（期望 1），未修改
  ✗ U4 record.channelId 改用目标渠道（决定 API Key 来源）：锚点出现 0 次（期望 1），未修改
  ✗ U5 list_available_agent_models 描述放宽为全渠道：锚点出现 0 次（期望 1），未修改
  ✗ U7 父渠道不可用时不抛错（仍可列出其他渠道）：锚点出现 0 次（期望 1），未修改
  ✗ U6 getAvailableAgentModels 返回全渠道清单：锚点出现 0 次（期望 1），未修改
  无改动

存在未匹配的补丁点，请人工核对。
    (补丁 U 未完全匹配，见上方明细!!!)
  补丁处理完成（... 补丁 V 跳过（版本 < 0.25）; ...）
```

### 4.5 附：apply-patches.sh 里未改的 sed 补丁锚点计数（0.23.62 原版 vs 0.25.6，仅核对、未改）

| 锚点 | 0.23.62 | 0.25.6 |
|---|---|---|
| 补丁 P `piBuiltinTools = builtinMcpResult.tools;` | 1 | 1 |
| 补丁 Q `triggeredBy !== "delegation";` | 1 | 1 |
| 补丁 B `^init_index();$` | 1 | 1 |
| 补丁 E `if (!import_electronN.app.isPackaged) {` | 3 | 3（import_electron21/22/68） |
| 补丁 I `function initAutoUpdater(mainWindow2) {` | 1 | 1 |
| 补丁 J `if (!import_electronN.app.requestSingleInstanceLock())` | 1 | 1（import_electron68） |
| 补丁 K `"@proma/electron-dev"` | 1 | 1 |
| 补丁 L `function getConfigDirName() {` | 1 | 1 |
| 补丁 3 `"iconTemplate.png"` | 1 | 1 |
| 补丁 E renderer hydration `if(qe.has(e))return qe;` | 1 | **0**（非致命：`sed … || echo`，设计 §4.3 已知） |

与设计 §4.3「锚点全部存活唯一，无需改」一致。

## 5. 风险与交接

- **R-a 片段级模拟 ≠ 实跑**：版本门/V 接入只做了片段级模拟；`bash apply-patches-multi.sh --target=all --rebuild` 的真实运行（含 zod 补入、unpacked 合并、rcedit、profile 首启迁移）未做，按设计 §5/§6 执行后请核对「重建后必查」清单。
- **R-b 未来版本的 V 锚点**：补丁 V 锚点逐字节取自 0.25.6；下一个商业版一旦 minify 改名，V 会 exit 1（现在会显眼报错，不会静默），到时需要像本轮一样给 V 加双版本候选。`bot-channel-anchors-0256.json` + `gen-bot-anchors.cjs` 可复用。
- **R-c `sort -V` 依赖**：`version_ge` 依赖 GNU coreutils 的 `sort -V`（Git Bash 自带，已验证）；若环境缺它，比较结果为假 → 退化为「U 照打、V 跳过」的保守行为。
- **R-d 文档未同步**：PATCHES.md / CHANGELOG.md / README.md 不在任务书范围，仍把 U 列为在役、未提 V；主会话归档时请一并更新（设计 §4.2 要求 U 移入废弃表）。
- **R-e T 脚本的 `sourceDelegationId` 残留 16 处**：均为只读用法（展示/图标/祖先递归等），与 0.23.62 行为一致；主进程 nanju-router-gate（W19 写权限豁免）未触碰。
- **R-f V 与 R/S 对同一文件无冲突**：R/S → V → T 与 V → R/S → T 两种顺序在 0.25.6 上产物**逐字节相同**（§4.3 第 7 项），apply-patches.sh 实际顺序为 R/S → V → T。

## 6. 临时产物（可删）

`$TEMP/v024-*`（基线、trial、gate 模拟目录与日志）、`$TEMP/v024-pristine-02362`（从 app.asar.disabled 抽出的原版 0.23.62 五个文件）。
