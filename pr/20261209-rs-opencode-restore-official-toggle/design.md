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

---

## 八、第二轮（2026-12-09 16:xx）：用户实测暴露的 4 处遗漏

用户反馈：看到 OpenCode Go 选项，但**填入 key 后无法测试、无法获取模型、API 地址不可编辑**；且**看不到官方渠道开关**。

### 8.1 根因：`PROVIDER_DEFAULT_URLS["opencode-go-openai"] = ""`（空串）

- 商业版 UI 把 baseUrl 锁成该 provider 的默认值且不可编辑（`!Ut && 显示只读 span`）。
- 默认值是空串 → 表单里地址空白。
- 「测试连接」`ir()` 与「拉取模型」`br()` 都有前置守卫 `if (!rt || (!Ut && !f.trim())) return;`
  → **baseUrl 为空时按钮点了静默无反应**，这正是"没法测试、没法获得模型"。
- 顺带 `buildModel` 里 `if (!baseUrl) throw 渠道缺少 Base URL`，即使保存成功也用不了。

补丁：
| 补丁 | 位置 | 内容 |
|---|---|---|
| **R7** | 主进程 `PROVIDER_DEFAULT_URLS` | 空串 → `https://opencode.ai/zen/go/v1` |
| **R9** | 渲染层 `moe` 默认地址表 | 同上 |
| **R10** | 渲染层表单初始化 | `useState(e?.baseUrl ?? moe.anthropic)` → 空串也回退到 provider 默认值（修已存渠道） |

### 8.2 补 R8：`testChannelDirect` 缺分支

第一轮只补了 `fetchModels`（R6），漏了 `testChannelDirect` → 「测试」会报"不支持的供应商"。
补 `case "opencode-go-openai":` → `testOpenAICompatible`。

### 8.3 官方渠道开关：UI 与主进程各有一道

1. **渲染层根本没渲染开关**：`ufn` 里 `const i=e.id===cs, s=i||e.enabled`（官方恒视为启用）+ 开关那行写成 `!i && l.jsx(...)` → 官方卡片既无开关也永远显示"已启用"。
   - **S2a**：`s=i||e.enabled` → `s=e.enabled`
   - **S2b**：去掉 `!i &&` 前缀
2. **主进程每次读盘都强行改回启用**（这是第一轮 S1 之后"关了又变回来"的真正原因）：
   `readConfig()` 里
   ```js
   const officialEnabledFixed = Boolean(officialChannel && !officialChannel.enabled);
   if (officialChannel && !officialChannel.enabled) { officialChannel.enabled = true; }
   ```
   → **S3**：替换为 `const officialEnabledFixed = false;`，不再强制启用。

### 8.4 端到端实测（pro 实例，CDP 驱动真实主进程 IPC）

| 项 | 方法 | 结果 |
|---|---|---|
| 渠道可创建且不被 purge | `createChannel` → `listChannels` | ✅ SURVIVED，baseUrl 正确 |
| 拉取模型走到真实网络 | `fetchModels`（dummy key） | ✅ 返回 OpenCode 服务端真实 **401 Invalid credential**（不再是"不支持的供应商"） |
| 测试连接同上 | `testChannelDirect` | ✅ 同样 401 |
| 地址预填 | 打开「添加供应商」选 OpenCode Go | ✅ 显示 `https://opencode.ai/zen/go/v1`，模型目录 37 个 |
| 官方渠道开关存在 | 渠道列表 | ✅ 6 个供应商 = 6 个 switch；Proma Cloud 显示"已关闭"徽章 |
| 官方渠道可关闭且**重启后保持** | `updateChannel(false)` → 重启 pro → 读回 | ✅ 重启后仍 false（旧版会被强制改回 true） |
| 误放行检查 | DeepSeek 指向中转站 | ✅ 仍被拒绝 |

> 注：`apiKey` 绑各实例 userData（DPAPI），测试用 dummy key 必然 401；真实 key 需用户在 UI 里填。

### 8.5 已知边界

- API 地址仍**不可编辑**（商业版设计：所有非 OAuth 供应商都只读）。因为默认值已修正，不影响使用；若日后要换兼容端点，需再补一段"把只读 span 换成 input"的渲染层改动。
- 官方渠道关闭后，Proma Cloud 的额度/模型不再出现在选择器；这是预期行为。

---

## 九、第三轮（2026-12-09 17:xx）：会话仍报"渠道已停用" → 找到 2 个更深的关卡

用户反馈：配置里测试通过，但**会话里**仍显示「OpenCode Go 渠道已停用，请选择其他渠道」。

### 9.1 关卡 14：`agent-runtime.cjs` 是独立打包，会话真正跑在这里

`dist/agent-runtime.cjs`（utility 进程，607KB）是独立 esbuild 产物，**与 main.cjs 各有一份 `buildModel`**：

- `main.cjs`：只管渠道管理、key 解密、测试（`testChannelDirect`/`fetchModels`）
- `agent-runtime.cjs`：**Agent 会话真正在这里构建模型** → 停用 throw 在这里

第一轮只改了 main.cjs → "测试通、会话不通"。
**补丁 R1/R2/R3 必须同时打到 agent-runtime.cjs。**

验证：`grep 'OpenCode Go 渠道已停用' dist/*.cjs` → 只有 agent-runtime.cjs 命中（main.cjs 打完后 0 处）。

### 9.2 关卡 15：API Key 前导空格 → 401「requires an API key」

诊断法（可复用）：
1. 在 `agent-runtime.cjs` 的 `buildModel` 开头插一行 appendFileSync，把 `input.apiKey.length / slice(0,6)` 写文件
2. 跑一次会话 → 读到 `keyLen=52, keyHead=" oc_sk"` → **前导空格**
3. 在 `runtime` 里插桩或直接 `decryptApiKey()` 对比：`trim()` 后 51 位

为什么"测试通过、会话 401"：
| 路径 | HTTP 客户端 | 行为 |
|---|---|---|
| 配置页「测试连接」 | Node `http` | 会自行 trim 头值 → `Bearer oc_sk_...` 正常 |
| Agent 会话（pi SDK） | `fetch`/undici | **不 trim** → `Bearer  oc_sk_...`（双空格）→ 服务端把 token 解析为空 → 401 |

**补丁 R11**：`decryptKey` 两处返回都 `.trim()`（密文分支 + 明文分支），从源头去掉首尾空白。

### 9.3 途中踩的坑（别重复）

- 用本地代理抓 App 真实请求时，代理用 Node https 转发会自动 trim 头值 → 401 变成 400 `MissingSessionID`，误导判断。**抓包结果要看原始头**。
- pi-ai 的 `getOpenCodeSessionHeaders` 只在 `isOpenCode(target)`（provider 为 opencode/opencode-go 或 baseUrl host === opencode.ai）且传了 `sessionId` 时才加 `x-opencode-session`。改成本地代理地址会**丢掉这个头**，所以别用改 baseUrl 的方式抓包。
- 前导空格用 `Bearer  key` 时，Node 与 undici 行为不同 —— 同一 key 两个通道结果相反，是本轮最大的认知陷阱。

### 9.4 端到端验证（pro，真实 OpenCode Go）

| 项 | 结果 |
|---|---|
| `decryptApiKey` 长度 | 52 → **51**（trim 生效） |
| 建会话 + 发消息（`muse-ember-1.1-free`） | ✅ 返回真实回复「ok」 |
| 渠道配置 | baseUrl `https://opencode.ai/zen/go/v1`、key 112 字符密文、enabled |

**至此 OpenCode Go 在 pro 上完全可用。**

### 9.5 补丁总数

R1/R2/R3（main + runtime 各 3 处）+ R4/R6/R7/R8（main）+ R11a/R11b（main）+ R5/R9/R10（renderer）+ S1/S3（main）+ S2a/S2b（renderer）= **19 处**
