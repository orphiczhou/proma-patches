# 补丁清单（权威）

> 基线：Proma 商业版 **0.23.62**。最后核验：2026-12-09。
> 执行入口：`apply-patches.sh`（当前 v0.23）。本文档与脚本实际行为逐条对齐。

---

## 一、总览

| 状态 | 数量 | 补丁 |
|---|---|---|
| **生效** | 13 | B / P / Q / E / I / J / K / L / R / S / T / U / 3 |
| **废弃** | 6 | A / C / D / F / G / H |

分三组：

| 组 | 补丁 | 作用 |
|---|---|---|
| 运行内核 | **B** / **P** / **Q** | API 桥接、pi 工具注入、collaboration 注入条件 |
| 实例隔离 | **E** / **I** / **J** / **K** / **L** / **3** | userData、AUMID、profile、托盘图标、更新检查 |
| 渠道与协作 | **R** / **S** / **T** / **U** | OpenCode Go 恢复、官方渠道可关、子会话显示、跨渠道委派 |

---

## 二、运行内核补丁

### 补丁 B — API 桥接 + 插件加载

- **作用**：在 `init_index();` 之后把 12 个主进程 API 挂到 `global.__proma__`，并 `require("./proma-dev-patches.cjs")` 加载插件。
- **锚点**：`^init_index();$`（行首行尾）
- **实现**：`sed` 单行注入
- **校验**：`grep 'global.__proma__='` + `grep 'require("./proma-dev-patches.cjs")'`
- **失败后果**：**P0 地基丢失** —— `mcp__session__*` / `mcp__remote-session__*` 全部不可用。

### 补丁 P — pi 运行时 customTools 注入

- **作用**：pi IIFE 内 `buildPiBuiltinTools` 之后，调 `global.__proma_getPiCustomTools__` 把 tree / session / remote-session 三组工具注入为 customTools。
- **锚点**：`          piBuiltinTools = builtinMcpResult.tools;`（10 空格缩进，0.23.62 唯一）
- **实现**：`sed` 注入，`agentRuntime: void 0`（0.23.62 pi IIFE 已无该变量，简写属性会 ReferenceError）
- **失败后果**：pi 会话失去三组 MCP 工具。

### 补丁 Q — Pi collaboration 注入条件对齐 Claude

- **作用**：给 pi 路径补 `delegationDepth` 检查，避免 depth>0 的子会话看到 collaboration 工具但一调用就 throw。
- **锚点**：`triggeredBy !== "delegation";`（带分号，Pi 独有特征）
- **实现**：`sed` 扩为 `triggeredBy !== "delegation" && (ctx.sessionMeta?.delegationDepth ?? 0) === 0;`

---

## 三、实例隔离补丁

| 补丁 | 作用 | 锚点 / 实现 |
|---|---|---|
| **E** | userData 隔离：`!app.isPackaged` 时也走隔离分支 | `sed` 加 `\|\| process.env.PROMA_INSTANCE_ISOLATED === "1"` |
| **I** | 禁用更新检查 | `function initAutoUpdater(mainWindow2) {` 后注入 `return;` |
| **J** | AppUserModelId 按实例隔离（修 `$$` bug → 单 `$`） | 插入 `app.setAppUserModelId(\`com.proma.${NAME}\`)` |
| **K** | userData 路径动态化（适配 minified 单行） | 单行字符串替换为 `electron-{NAME}` |
| **L** | 独立 profile 通用标识 | `PROMA_INDEPENDENT_PROFILE=1` → `.proma-<INSTANCE_NAME>` |
| **3** | 托盘图标颜色化 | `iconTemplate.png` → `{dev:白, pro:绿, release:蓝}` 映射 |

> **profile 根路径规则**（补丁 L + patches.cjs 共 4 处统一）：隔离实例 → `~/.proma-<INSTANCE>/`；非隔离 → `~/.proma/`。不要写裸 `_treeInst ? .proma-<inst>` 分支。

---

## 四、渠道与协作补丁（2026-12-08/09 新增）

这一组解决三个用户可见问题。全部为**独立脚本**、幂等、锚点唯一才动手。

### 补丁 R — 恢复 OpenCode Go 渠道（19 处中的 16 处）

商业版**主动移除**了 `opencode-go-openai`，共 9 类封禁点：

| 封禁点 | 后果 | 对应补丁 |
|---|---|---|
| `isCommercialChannelAllowed` 黑名单 + `baseUrl === 默认值` 校验 | 加载时 `purgeChannels` **直接删除**存量渠道 | R4 |
| `readConfig` 每次读盘强制把官方渠道 `enabled` 改回 true | 官方渠道关不掉 | S3 |
| `createChannel`/`updateChannel` 的 `assertCommercialChannelAllowed` | 保存被拒 | R4 附带放行 |
| `buildModel` 直接 throw「渠道已停用」 | **会话里**报停用 | R3 |
| `normalizePiApi` 缺分支 | 协议误判成 `anthropic-messages` | R1 |
| `candidatePiProviders` 缺分支 | 模型目录查不到 | R2 |
| `fetchModels` 缺分支 | 拉模型报「不支持的供应商」 | R6 |
| `testChannelDirect` 缺分支 | 测试报「不支持的供应商」 | R8 |
| `PROVIDER_DEFAULT_URLS` 该 provider 是**空串** | UI 地址空白 → 测试/拉模型按钮点了**静默无反应** | R7 |
| renderer 供应商下拉 `nfn` 删了它 | 「添加供应商」选不到 | R5 |
| renderer 默认地址表 `moe` 空串 | 表单地址空白 | R9 |
| renderer 表单 `baseUrl` 初始化不回退 | 已存空地址渠道持续失效 | R10 |
| `decryptKey` 不 trim | **API Key 前导空格** → 会话 401 | R11a/R11b |

**关键认知**：
- `dist/agent-runtime.cjs` 是**独立打包**（utility 进程，会话真正构建模型的地方），与 `main.cjs` 各有一份 `buildModel`。**R1/R2/R3 必须两个文件都打**，否则「配置页测试通、会话报停用」。
- API Key 前导空格：配置页测试走 Node `http`（会 trim 头值），会话走 pi SDK 的 `fetch`（**不 trim**）→ `Bearer  oc_sk_…` 双空格 → 服务端 token 解析为空 → 401。

### 补丁 S — Proma 官方渠道可关闭（3 处）

| 补丁 | 位置 | 内容 |
|---|---|---|
| S1 | `updateChannel` | `enabled: id === OFFICIAL ? true : …` → 尊重传入值 |
| S2a | renderer 卡片 | `s = i \|\| e.enabled` → `s = e.enabled`（官方不再恒显已启用） |
| S2b | renderer 开关 | 去掉渲染条件里的 `!i &&`（官方卡片显示开关） |
| S3 | `readConfig` | 移除每次读盘强制 `enabled = true` 并写盘 |

> **这条最容易漏**：只改 S1 会「关了又变回来」，因为 `readConfig` 每次读盘都改回去。

### 补丁 T — 子会话在侧栏完全不显示（4 处，仅渲染层）

商业版把「是否子会话」硬绑 `sourceDelegationId`：

```js
Ute(e)  = !!e.parentSessionId && !!e.sourceDelegationId
LC(e,t) = filter(parentSessionId===t && !!e.sourceDelegationId)
```

但库里大量会话只有 `parentSessionId`（实测 pro 553/873、release 198/992）→ 既当不了 root 也挂不上父 → **消失**。

| 补丁 | 内容 |
|---|---|
| T1 | `Ute` → 有 `parentSessionId` 即视为子会话 |
| T2 | `LC` → 收集子会话不再要求 `sourceDelegationId` |
| T3 | `KLt` → 子孙集合放宽（级联删除/祖先递归） |
| T4 | `SWe` → 子会话图标判定放宽 |

**为什么安全**：侧栏分组 `Hte` 里有 `r.has(o.parentSessionId)`，父不在同一批可见会话时自动当 root 显示，不会二次消失。改前务必确认孤儿数（父不存在的会话）为 0。

**红线**：只改渲染层。`sourceDelegationId` 在**主进程** `nanju-router-gate.ts` 是 W19 项目写权限豁免依据，绝不能在主进程放宽。

### 补丁 U — 跨渠道委派（7 处，仅 main.cjs）

原实现双重锁父会话渠道：

```js
assertEnabledModelForChannel({ channelId: ctx.channelId, ... })  // 校验
createAgentSession(title, ctx.channelId, ...)                     // 创建
```

| 补丁 | 内容 |
|---|---|
| U1/U2 | `delegateItemType` 与单数 `delegate_agent` schema 加 `channelId` 可选参数 |
| U3 | `startDelegation` 支持渠道覆盖；**跨渠道且未传 modelId 时取该渠道第一个启用模型** |
| U4 | `record.channelId` 用目标渠道 ← 决定 API Key 从哪个渠道解析 |
| U5 | `list_available_agent_models` 描述放宽为「所有已启用渠道」 |
| U6 | 返回 `availableChannels`（全渠道 + 各自启用模型） |
| U7 | 父渠道不可用时不抛错，仍能列出其他渠道 |

**关键链路**（改一处即切渠道）：
```
record.channelId → launchDelegation → runAgentHeadless → orchestrator.sendMessage → decryptApiKey(channelId)
```

**关键设计**：跨渠道且未传 `modelId` 时**绝不**沿用父会话 `modelId` —— 否则拿 A 渠道模型名去 B 渠道请求，必然 401/404。

**用法**：`delegate_agent({ task, channelId, modelId })`；不传 `channelId` 则继承父渠道（原行为不变）。

---

## 五、废弃补丁（勿复活）

| 补丁 | 废弃原因 |
|---|---|
| **A** | 0.23.x 移除 claude 运行时（纯 pi）。锚点落在 pi IIFE 且作用域无 `sdk`，注入会 ReferenceError；功能已由 P 覆盖 |
| **C** | 上游 v0.15.7 渲染层已 `sessionMeta` 优先 + IPC 透传；插件走 `getAgentSessionMeta` 独立链路 |
| **D** | `DEEPSEEK_SUBAGENT_MODEL_ID` 是幽灵常量（全仓 0 命中）；`main.cjs` 里的 `deepseek-v4-flash` 是频道模型注册表，`sed` 会改坏渠道配置 |
| **F** | 上游 v0.15.7 已原生实现 `sdkSessionId` 跨内核/频道清理 |
| **G** | 上游 v0.15.7 已无条件覆盖 `CLAUDE_CONFIG_DIR`（fork 0/3 → 3/3） |
| **H** | 上游 v0.15.7 已原生实现（同 F） |

---

## 六、独立补丁脚本

```bash
# 补丁 R/S（19 处：main 11 + agent-runtime 3 + renderer 5）
node assets/patch-opencode-and-official.cjs <main.cjs> [renderer-assets-dir] [agent-runtime.cjs]
#   agent-runtime.cjs 省略时自动探测 main.cjs 同目录
#   PROMA_SKIP_S_OFFICIAL=1  跳过补丁 S

# 补丁 T（4 处，仅渲染层）
node assets/patch-delegated-child-visibility.cjs <renderer-assets-dir>
#   PROMA_SKIP_T=1  跳过

# 补丁 U（7 处，仅 main.cjs）
node assets/patch-cross-channel-delegation.cjs <main.cjs>
#   PROMA_SKIP_U=1  跳过
```

**部署注意**：`main.cjs` 与 `agent-runtime.cjs` 在 `D:/Proma-dev/resources/app/dist/` 与 `D:/Proma-release/resources/app/dist/` **两处独立**，都要 cp。renderer 同理。

---

## 七、补丁开发规范

1. **锚点必须唯一**：脚本统计 `split(from).length - 1 === 1`，否则报错退出并打印明细，**绝不静默放过**。
2. **幂等**：每处带 marker，已打过则跳过；「删除型」补丁额外支持 `absentIsApplied`（锚点已消失视为已应用）。
3. **多行替换不用 `sed`**：用 Node 精确字符串替换。`main.cjs` 是 minified 单行，`sed` 的 `\n` / `&&` / `\\&` 极易出错（补丁 F 就因此破坏过语法）。
4. **改完必须 `node --check`**；渲染层 bundle 可拷成 `.mjs` 后 `node --check`。
5. **同函数内定位**：锚点短且可能在别处重名时（如 `case "qwen-token-plan": case "custom":`），先唯一定位函数签名再在函数体内替换。
6. **升级上游后必须重跑**：锚点对不上会明确报「出现 0 次」，不会静默失效。
