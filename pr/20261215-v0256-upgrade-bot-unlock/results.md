# 结果 — 0.25.6 升级 + 补丁 V（BOT 渠道解绑）

> 2026-12-15 ｜ 用户指令：升级 release/pro 到最新商业版（带 BOT），并解除 BOT 只能用官方渠道的限制（重点 OpenCode）。
> 指挥官：主会话。设计：`design.md` ｜ 实现纪要：`implementation-notes.md` ｜ 侦察：会话工作台 `recon-0256.md`

## 一句话

release 与 pro 已重建到 **0.25.6**，13 个补丁全部生效；**Proma Bot 可选用 OpenCode Go 等自有渠道并真实对话**（实测 5 秒内回复），不再受「需要 Standard 套餐」拦截。

## 流程

| 阶段 | 执行 | 结果 |
|---|---|---|
| 勘察 | 主会话 | 原版 = 0.25.6（跨两小版本），release/pro = 0.23.62；新版解包到临时目录 |
| 侦察 | explore 子会话（glm-5.4） | BOT 走独立模型路由 `BotModelRoute`，22 个封禁点；旧锚点 40 个：26 ✅ / 6 ⚠ 改名 / 8 ❌（U×7 上游已实现） |
| 设计 | 主会话 | 新增「用户渠道」路由形态，复用 channel-manager `buildModel`；U 退役；R/S/T 双版本锚点。**所有锚点由主会话在原版上逐条复核**（侦察报告行号有 ±18 偏移，1 处锚点实为 `\u` 转义形式） |
| 补丁 V | 主会话 | `patch-bot-channel-unlock.cjs`：main 16 + 渲染层 7 = **23 处**；锚点由 `gen-bot-anchors.cjs` 逐字节抽取；冒烟 `smoke-bot-channel-unlock.cjs` **54/54**（main 38 + 渲染层 16）；幂等 |
| 脚本适配 | implement 子会话（glm-5.4） | R/S/T 改双版本锚点；`apply-patches.sh` v0.24（接入 V、U 按版本退役）；新旧版本回归均通过 |
| 指挥官裁决 | 主会话 | ① V 门控用「版本 ≥ 0.25」而非「BotWindow 文件存在」（0.23.62 也有该文件）；② **V 失败即终止部署** |
| 备份 | 主会话 | 实例 2×1.7G + profile 关键数据 2.0G（md5 校验） |
| 重建 | 主会话 | `--rebuild` dev → release；静态校验 **2×36/36** |
| 真机验证 | 主会话 | pro：Bot 选 OpenCode → 对话成功；release：隔离临时 profile 启动 + 补丁全在位 |
| 独立审计 | review 子会话（glm-5.4，只读；首位审计员被 429 限流中断后重派） | **pass-with-notes**：0 blocker / 1 major / 6 minor；独立复核全部磁盘证据与部署可复现性 |
| 审计后修复 | 主会话 | major + 相关 minor 全部处理（V11 / V5 / V12 / W3 / 脚本 M-C、M-D），冒烟扩到 54 项；用完整部署链生成产物并热替换两实例 |

## 冒烟测试抓出的真 bug（语法检查测不出）

| # | 现象 | 根因 | 处置 |
|---|---|---|---|
| 1 | `node --check` 报 `Identifier 'own' has already been declared` | 注入的 `const own` 与 esbuild 顶层 `function own` 撞名 | 改名 `__promaOwn` |
| 2 | 函数提前闭合、用户渠道逻辑变成函数外悬空语句（**语法合法**） | 用 `lastIndexOf("\n}")` 找函数尾，实际截到 `flatMap` 回调的闭合 | 改为整函数替换（锚点 = 完整函数） |
| 3 | 改名后同行的 `...own.map(` 没跟着改 → 运行时 ReferenceError | 批量改名只改了声明 | 逐处核对产物 |
| 4 | 点 OpenCode 模型报「ChatGPT 订阅登录已失效」（**真机才暴露**） | 渲染层把选项写死成 `{provider:"openai-codex",…}`，主进程收到后走 codex 校验 | 新增 W4–W7（onClick / 选中态 / 分组标题 / 底部说明按渠道 `provider` 分流） |

## 真机验证证据（pro，0.25.6）

| 项 | 结果 |
|---|---|
| 启动 | `[配置]` 指向 `~/.proma-pro`；bridge `instance=pro`；零 Error 行 |
| 补丁加载 | Tree MCP 30 工具 / session 工具 12 个 / Patch L·M / `pi custom tools load failed` 0 次 |
| 渠道 | 6 个，**OpenCode Go enabled=true（37 模型）**；Proma 官方 `enabled=false`（补丁 S） |
| **BOT 下拉** | 列出 OpenCode Go（8 模型）+ ZLM / DeepSeek / MiMo；「ChatGPT (Codex) ·」前缀已不再错标 |
| **BOT 选中** | `selection.json` = `{"current":{"provider":"opencode-go-openai","channelId":"567d11c9-…","modelId":"deepseek-v4.1-flash"},"previous":{"provider":"proma"}}` |
| **BOT 对话** | 发「只回复两个字：收到」→ **回复「收到」**（T+5s），无套餐/积分/订阅拦截 |
| **走的是 OpenCode** | 会话 jsonl：`provider: proma-opencode-go-openai-bot-567d11c9-…`、`api: openai-completions`、`model: deepseek-v4.1-flash` |
| 回归 | 切回「Proma 官方」正常；OpenCode ↔ 官方来回切换正常 |
| 窗口图标 | `app/dist/resources/icon-{dev,pro,release}.ico` + `icon.ico` 就位，`getIconPath2` 按实例选色 |

## 独立审计与审计后修复

审计 verdict **pass-with-notes**（0 blocker / 1 major / 6 minor），报告：`audit-report.md`。审计员独立复核并确认：15 个锚点在原版各恰好 1 次；V 对干净副本 applied → 幂等 → `node --check` → 冒烟全过；R/S 19/0 与 T 4/0 在 0.25.6 和 0.23.62 均通过且幂等（新版脚本在 0.23.62 上的产物与改造前**逐字节相同**）；两实例 md5 一致；**从原版重放全部补丁得到的四个文件与部署件逐字节相同**；profile 修复在临时 HOME 四场景下成立；磁盘证据（selection.json、会话 jsonl 的 provider/api/真实 usage、渠道 6/6 一致、共享 profile 未触碰）全部属实。

安全面的结论：登录门禁原版=部署件各 1 处；`buildOfficialBotModel` / `buildBotCodexModel` / `botPiRetry` 函数体与原版相同；V 不碰 `agent-runtime.cjs`；主进程 `sourceDelegationId` 零改动。

| 审计项 | 处置 | 验证 |
|---|---|---|
| **M-A（major）** `BOT_IPC.create` 只给 codex 路由传 `initialize` → 新建 Bot 时选用户渠道被静默丢弃 | 新增 **V11**：`__promaIsBotBypassRoute(route) ? (dir) => botModels.initialize(dir, route) : void 0` | 部署件该行已核对；`store.create` 收到 `initialize` 才调 `botModels.initialize` 写 selection.json（代码走查）。**新建 Bot 的实机操作未做**——验证时用户正在使用该 pro 实例的 Bot，不碰其界面 |
| M-B V7b 把 safeFetch 校验改成「origin 为空时放行」 | **移除 V7b**；V7 无 baseUrl 时保持原值 | 冒烟断言「校验保持 fail-closed」；审计已证实该分支是死代码（用户渠道不传 safeFetch） |
| M-C `APP_VERSION` 取不到时 V 被「跳过」 | 改为**终止部署** | 片段级三路径测试：新版失败 exit 1 / 新版成功 exit 0 / 旧版跳过 exit 0；版本未知 exit 1 |
| M-D V 失败文案不实 | 改为如实描述 | 同上 |
| M-E 设计文档与实现不一致 | `design.md` §8「实施后修订」 | — |
| M-F 唯一渠道是用户渠道时创建框必须手选 | **W3** 改为自动选该渠道第一个模型 | 冒烟行为测试：单用户渠道 → 自动选 m1；单 codex 渠道 → 仍选 astra；多渠道 → 不自动选 |
| M-G 路由 `provider` 未与渠道交叉校验 | **V5** 加「路由 provider == 渠道 provider」 | 冒烟落点断言 |
| （审计外自查）`select` 的「同模型」对用户渠道只比 provider | 新增 **V12** | 冒烟落点断言；行为逻辑与 V10 同源 |

## 第二次部署（不打扰运行中的实例）

审计后需要更新部署件时，用户正在运行 pro（21:52 自行启动，窗口即 Proma Bot）。`--rebuild` 会按路径强杀进程，因此改用：`PROMA_DEV=<临时目录> bash apply-patches.sh` 跑完整部署链 → 静态校验 22/22、冒烟 54/54 → 与现役部署 `diff -rq` **只差 `main.cjs` 与 `BotWindow-*.js`**（其余逐字节相同）→ 备份现役两文件后热替换到两个实例。这次真实运行同时验证了 profile 修复：四个文件全部「已存在，保留不覆盖」，三个 channels.json 的 md5 与运行前一致。

> 事实澄清：pro 在 **21:58:52** 正常退出（系统事件日志无崩溃记录，退出时写入窗口状态），早于 22:00:22 的文件替换——不是替换导致的，是用户自行关闭。之后主会话为验证重新启动了 pro（带本地调试端口 9334），用户随即在该实例里继续使用 Bot；主会话发现后立即停止界面自动化，未发送任何消息、未关闭实例。

## 实机验证的当前状态（如实）

| 项 | 状态 |
|---|---|
| Bot 选 OpenCode 并对话（已有 Bot） | ✅ 实测（主会话 19:46；**用户本人 21:52–21:56 的三条消息也走 `proma-opencode-go-openai-bot-…`**） |
| 最终版 pro 启动 | ✅ 22:02 实测：零 Error、补丁全加载、6 渠道（OpenCode enabled）、Bot 窗口保留历史与模型选择 |
| **新建 Bot 时选 OpenCode（V11/M-A）** | ⚠️ **仅代码走查 + 落点断言，未做实机操作**（用户正在用 Bot，不碰其界面）。验法：Bot → 对话列表 → 新建 Bot → 选 OpenCode 模型 → 查 `~/.proma-pro/users/<hash>/bots/agent/<新bot>/model/selection.json` 的 `current.provider` 应为 `opencode-go-openai` |
| 同渠道内切换模型后「切回上一模型」（V12） | ⚠️ 仅落点断言 + 单元逻辑（会改动用户正在用的 Bot 的模型选择，未实测） |


- release 与原版共用 `~/.proma`，原版是本会话宿主不能关 → **release 未在共享 profile 下启动**。
- 改用隔离环境启动（`PROMA_INSTANCE_NAME=verify` + 独立临时 profile）：0.25.6 + 补丁正常启动、bridge `instance=verify`、补丁 V 全在位（**当时是 22 处版本，19:5x**）、零 Error；验证后清理临时 profile，**共享 profile 未被触碰**。第二次部署（23 处版本）后未再启动 release，依据是两实例的 `main.cjs` / `BotWindow-*.js` 与同一份临时产物 md5 一致（审计增量复核已核对）。
- release 上未做 Bot 对话验证（临时 profile 无 Cloud 登录态；Bot 登录门禁是有意保留的）。
- 第二次部署后未再启动 release：两实例的 `main.cjs` / `BotWindow-*.js` 与同一份临时产物 md5 一致，差异仅这两个文件。

> 注：主会话启动的 pro 实例带本地调试端口 9334（仅本机可达）。方便时双击 `start-pro.bat` 重启一次即可去掉。

## 数据事故（本次操作造成，已恢复 + 根因修复）

**现象**：pro 首次启动后 OpenCode Go 渠道从 channels.json 消失（6→5），官方渠道被改回 enabled=true。

**根因**：`apply-patches.sh` L93（自 0.15 时代）每次重建无条件 `cp ~/.proma/channels.json ~/.proma-{dev,pro}/`。原版 profile 没有 OpenCode 渠道（商业版删了），且 apiKey 是各实例 userData 的 safeStorage 密文，跨实例覆盖 = 渠道被抹 + 密文解不开。铁证：`~/.proma-dev/channels.json` 的 mtime `19:28:55.06` 与 pro 渠道被改写同一秒，内容即原版那 5 个渠道。

**处置**：① 从启动前备份恢复 pro 的 channels.json，逐项核对 6/6 渠道的 key/enabled/baseUrl 一致；② 脚本改为「仅目标 profile 无该文件时才初始化」，并用临时 HOME 验证三种场景（已有→保留 / 缺失→初始化 / 幂等）。`~/.proma-dev` 一直与原版同配置（其 `.bak` 可证），无实质损失。

## 遗留与建议

- `~/.proma-pro/channels.json` 已是 schema v14（0.25.6 迁移，不可逆）；v13 原件在 `D:/_proma-backup-20261215/profile-.proma-pro/`。
- 渠道 key 绑定 userData：若某实例渠道报「解密失败」，在该实例重填 key 即可。
- 上游 0.25.6 会删除 doubao / ark-coding-plan 存量渠道（`REMOVED_VOLCENGINE_PLAN_PROVIDERS`），与补丁无关。
- Bot 的例行任务/汇报走用户渠道时同样跳过套餐门禁（设计取舍：路由就是用户自己的 key）。
- 下次升级：先跑 `gen-bot-anchors.cjs <新版 main.cjs>` 看锚点是否仍唯一；渲染层压缩变量必改名，R/S/T/V 的双版本候选需追加新版串。
