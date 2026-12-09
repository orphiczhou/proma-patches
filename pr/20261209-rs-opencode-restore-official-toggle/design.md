# 补丁 R/S — 恢复 OpenCode Go 渠道 + Proma 官方渠道可关闭

日期：2026-12-09 14:30
实例：release（Proma-blue.exe，19877）+ pro（Proma-green.exe，19878）
基线：Proma 商业版 0.23.62（补丁版 dist）

---

## 一、用户诉求

1. release / pro 两个实例里没有 OpenCode Go 这个模型来源（"之前的版本是有的"），要加回来，做成**单独的 patch 功能**。
2. Proma 官方渠道**无法关闭**，要能像其他渠道一样关掉。

---

## 二、根因（0.23.62 商业版主动移除，共 6 处）

| # | 位置 | 行为 |
|---|---|---|
| 1 | `isCommercialChannelAllowed()` | `opencode-go-openai` 在 `DISALLOWED_COMMERCIAL_PROVIDERS` 黑名单；且它走末尾分支 `baseUrl === PROVIDER_DEFAULT_URLS[provider]`，而该 provider 的默认值是空串 `""`，实际 baseUrl 是 `https://opencode.ai/zen/go/v1` → 恒 false |
| 2 | `purgeChannels`（加载时） | `isCommercialChannelAllowed` 为 false 的渠道被 `splice` **直接从 channels.json 删除** → 用户侧表现"渠道凭空消失" |
| 3 | `createChannel` / `updateChannel` | `assertCommercialChannelAllowed` 抛「Proma 商业版已禁用第三方中转站」 |
| 4 | `buildModel()` | `if (input.provider === "opencode-go-openai") throw new Error("OpenCode Go 渠道已停用…")` |
| 5 | `normalizePiApi()` | 无 `opencode-go-openai` 分支 → 落到 `default: return "anthropic-messages"`（协议错，OpenCode Go 是 OpenAI 协议） |
| 6 | `candidatePiProviders()` | 无该分支 → 模型目录查不到 |
| 7 | `fetchModels()` | switch 里无该分支 → 「拉取模型列表」返回"不支持的供应商" |
| 8 | renderer `nfn` 数组 | 添加渠道的供应商下拉列表里没有它 → UI 选不到 |
| 9 | `updateChannel` 官方渠道 | `enabled: id === PROMA_OFFICIAL_CHANNEL_ID ? true : …` → 硬编码，UI 开关点了会被改回 true |

> pi-ai 依赖包本身**仍带** `opencode-go` 的模型目录（`models.generated.js` / `env-api-keys.js` 均有），所以不需要补模型清单。

---

## 三、改动（6 处，脚本化精确替换）

新脚本：`assets/patch-opencode-and-official.cjs`（`node <script> <main.cjs> [renderer-assets-dir]`）

| 补丁 | 目标 | 改动 |
|---|---|---|
| **R1** | `normalizePiApi` | `case "opencode-go-openai":` 加入 `openai-completions` 组 |
| **R2** | `candidatePiProviders` | `case "opencode-go-openai": return ["opencode-go"];` |
| **R3** | `buildModel` | 删除「渠道已停用」硬抛 |
| **R4** | `isCommercialChannelAllowed` | 首行插入 `if (channel.provider === "opencode-go-openai") return true;` |
| **R6** | `fetchModels` | switch 加 `case "opencode-go-openai":` → 走 `fetchOpenAICompatibleModels` |
| **R5** | renderer `nfn` | 供应商下拉加入 `"opencode-go-openai"` |
| **S** | `updateChannel` | `enabled: id === PROMA_OFFICIAL_CHANNEL_ID ? true : …` → `enabled: input.enabled ?? existing.enabled,`（附带注释同步） |

### 设计要点

- **不删黑名单成员**：只加早返回。因为即使从 `DISALLOWED_COMMERCIAL_PROVIDERS` 移除，仍会落到 `baseUrl === 默认值(空串)` 分支而失败。早返回是最小且充分的改法。
- **不改 `inferReasoningTransport`**：OpenCode Go 目录里混有 anthropic/openai/responses 三种 api，单一硬编码答案天然不完美；0.23.62 缺 easy 那套逐模型 `resolvePiVisionRelayRoute`，保持默认影响面最小。
- **R1 用「函数体内定位」**：同样的 `case "qwen-token-plan": case "custom":` 组合在 `inferReasoningTransport` 里也有一份，纯全局替换会误改。脚本先唯一定位 `function normalizePiApi(provider, modelId, modelApiProtocol) {` 再在函数体内替换。
- **锚点出现次数必须为 1**，否则脚本报错退出并打印明细，不静默放过。
- **幂等**：每个补丁带 marker，已打过则跳过；R3 是"删除型"补丁，早期版本整段删除未留 marker，故额外支持"锚点已不存在即视为已应用"。
- **R6 是实战补出来的**：只补 R1~R5 时渠道能建但"拉取模型列表"报"不支持的供应商"，所以必须同步 `fetchModels`。
- `inferProviderFromBaseUrl` 无需改（非匹配主机名时原样返回 provider）。

---

## 四、部署

```bash
node D:/Codes/proma-patches/assets/patch-opencode-and-official.cjs \
  D:/Proma-release/resources/app/dist/main.cjs \
  D:/Proma-release/resources/app/dist/renderer/assets
# pro 同理，路径换 D:/Proma-dev
node --check <main.cjs>     # 两处均通过
```

- 备份：`main.cjs.bak-rs-opencode-20261209-142628`、`renderer/index-DkRldrfi.js.bak-rs-opencode-20261209-142628`（两个实例各有）
- 已接入 `apply-patches.sh`（v0.21，补丁 R/S 段），重建副本时自动重打；`PROMA_SKIP_S_OFFICIAL=1` 可跳过补丁 S。
- 语义跳过条件：脚本只在渲染层目录存在时打 R5，故在 `$TMPDIR`（asar 解包）阶段执行、先于 renderer 拷贝到 dist。

---

## 五、API Key 无法跨实例迁移（必须重填）

- easy 的 `channels.json` 里 OpenCode Go 的 `apiKey` 是 `enc:v1:<base64>`，正文来自 `safeStorage.encryptString`。
- 0.23.62 是裸 `<base64>`（无 `enc:v1:` 前缀），但两者底层都是 Electron safeStorage → **密钥绑 userData**（Chromium OSCrypt，Windows 走 DPAPI + Local State）。
- easy / release / pro 的 userData 各不相同 → 密文跨实例**解不开**。
- 结论：patch 只负责"让渠道可用"，**API Key 需在各自实例的 UI 里重新填一次**（与 AGENTS.md 记录的"easy 换 userData 需重填 Key"同源）。

---

## 六、验证

| 项 | 结果 |
|---|---|
| 副本试跑（release main.cjs 拷贝） | 全部 ✓ |
| `node --check` 副本 | ✅ |
| 部署到 `D:/Proma-release` + `D:/Proma-dev` | 7 项全部 ✓ |
| `node --check` 两处部署版 | ✅ |
| 幂等复跑 | ✅ 全部识别为"已打过"并跳过，0 失败 |
| 7 处标记齐备（两实例逐个 grep） | R1/R2/R6 case 分支 3 个、R2 目录 1 个、R3 throw 0 个、R4 早返回 1 个、S 注释 1 个、renderer 6 处 |
| **真实逻辑 A/B 测试** | 从补丁前后 main.cjs 各抽出 `isCommercialChannelAllowed` + 依赖常量，Node 里 eval 实跑：<br>补丁前 `opencode-go` → **拒绝**；补丁后 → **允许**（对照成立） |
| 误放行检查 | DeepSeek 改到中转站地址 → 仍**拒绝**（原策略未被破坏） |
| 生效条件 | **需重启实例**（main.cjs 是启动时加载） |

### 未覆盖

- 未做运行时端到端（需重启实例）。release 重启会终结当前会话（本会话宿主就是 release），故未自测；pro 可随时重启验证。
- 官方渠道"关闭后是否影响模型列表排序"未实测（渲染层 `yKt` 只是把官方渠道排前，`enabled=false` 会被跳过，逻辑上安全）。
