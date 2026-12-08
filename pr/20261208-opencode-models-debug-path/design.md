# design.md — OpenCode Go 渠道纳入模型配置 + 调试通路确认

## 一、新渠道

用户新增 **OpenCode Go (OpenAI 协议)**：

| 项 | 值 |
|---|---|
| id | `8a330e73-bad3-48f8-8f2b-f633a39d63c0` |
| provider | `opencode-go-openai` |
| 运行时 agent_models（7） | `deepseek-v4.1-flash`, `glm-5.3-flash`, `hy4`, `hy4-flash`, `mimo-v2.6-flash`, `mimo-v2.6-pro`, `qwen3.8-flash` |

关键价值：**`hy4` / `hy4-flash` / `qwen3.8-flash` 是其它渠道没有的模型家族**（混元 / 通义），让 AC 审计的族系多样性有了第 5 个真实来源。

## 二、族系判定规则（读源码确认，决定配置可行性）

`channelFamily()`（`nanju-router.ts:104`）是硬编码前缀映射：

```ts
if (channelId.startsWith('deepseek')) return 'family-deepseek'
if (channelId.startsWith('glm-zhipu'))  return 'family-glm'
if (channelId.startsWith('minimax'))    return 'family-minimax'
return channelId          // ← 真实 UUID 走这条，每个 UUID 自成一族
```

`assertACFamilyDiversity` 只有两条硬约束：
1. 防御者家族 ≠ 作者家族
2. 攻击者家族 ≠ 防御者家族

**攻击者与作者同族不报错**（只有观测性告警 `attacker-author-family`）。这给了配置更大自由度。

因 easy 的四个渠道都用真实 UUID，各成一族，所以"三族互异"等价于"三个不同渠道"。

## 三、新配置矩阵

| 阶段 | 作者 | AC 攻击 | AC 防御 | 视觉裁决 |
|---|---|---|---|---|
| requirements | DS:deepseek-v4-pro | **OC:qwen3.8-flash** | ZLM:glm-5.3-flash | - |
| prototype | MiMo:mimo-v2.6-pro | DS:deepseek-flash | **OC:qwen3.8-flash** | ZLM:glm-5.4 |
| architecture | MiMo:mimo-v2.6-pro | **OC:hy4** | DS:deepseek-v4-pro | - |
| planning | DS:deepseek-flash | (预设) | (预设) | - |
| coding | ZLM:glm-5.4 | **OC:hy4** | DS:deepseek-v4-pro | - |
| testing | DS:deepseek-flash | ZLM:glm-5.3-flash | **OC:hy4-flash** | - |

`acPresets`：light(攻 OC:qwen3.8-flash / 防 MiMo:mimo-v2.6-flash)、medium(攻 OC:hy4 / 防 DS:deepseek-v4-pro)
`proxyCandidates`：DS:deepseek-flash → ZLM:glm-5.3-flash → OC:qwen3.8-flash → MiMo:mimo-v2.6-flash → DS:deepseek-v4-pro → ZLM:glm-5.4

设计原则：OpenCode Go 主要承担 **AC 审计角色**（攻/防），因为它模型多、可覆盖多个族，同时避免和作者抢主力；`hy4` 用在判断量大的 architecture/coding 攻击者，`qwen3.8-flash`/`hy4-flash` 用在轻量环节。

## 四、顺带修掉一个树审计员渠道 bug

观测到 `[Tree Auditor]` 会话报 `API Key 解密失败: 渠道「Proma 官方」未配置 API Key`。

根因（`nanju-coding-tree-bridge.ts:225`）：

```ts
const usable = channels.filter((c) => c.enabled && enabledModelsOf(c).length > 0)
```

**只检查渠道 enabled + 有启用模型，完全不检查 apiKey 是否存在**。而 auditor 的选择策略是「异构渠道优先 deepseek flash」，`proma-official` 恰好有 `deepseek-flash` 且与 worker 的 ZLM 异构 → 被优先选中，但它的 `apiKey` 长度为 0，且 easy 没有 `cloud-auth.json`（从未登录 Proma 官方）→ 必然失败。

修复：
1. 把 `proma-official` 的 `models` 里 `deepseek-flash` 置 `enabled=false`（该渠道在本机本就不可用，最小改动）→ 重算选择结果变成 `DeepSeek官方:deepseek-flash`（有 Key）
2. 已建好的 `[Tree Auditor]` 会话（channelId=proma-official）直接改元数据到 DS 渠道，并清除 sdkSessionId/piEntryBindings 避免旧渠道 resume 残留

备份：`channels.json.bak-auditor-fix-*`、`agent-sessions.json.bak-auditor-session-*`

> 更彻底的上游修法：`usable` 过滤应加 `apiKey 非空（或 cloud-auth 有效）`；或 auditor 选择时排除解密失败的渠道。

## 五、调试通路矩阵（本轮实测确认）

| 通路 | 本地 easy | 远程 Linux Proma | 能力 |
|---|---|---|---|
| **MCP remote-session 工具** | ✅ 实测通过 | ✅ 实测通过（192.168.3.21:19876） | list_channels/workspaces/sessions/messages、create_session、fork、send_message(wait)、archive、get_session_context |
| **HTTP bridge 直连** | ✅ 127.0.0.1:19876 | ✅ 192.168.3.21:19876 | 比 MCP 多出 `/abort_session`（救援挂起会话）、`get_instance_info` |
| **直接读写文件** | ✅ 同机可直接读 profile/dist/日志 | ❌ 不适用 | 读 agent-sessions.json、channels.json、tree-state.json、pi jsonl |
| **主进程日志** | ✅ 启动时 `-RedirectStandardOutput/-RedirectStandardError` | ❌（需登机器） | **能抓到被静默吞掉的异常堆栈**，本轮靠它定位到 resolvePrototypeAuthor 抛错 |
| **UI 侧边栏** | ✅ | ✅（浏览器） | 人工确认 |

限制：MCP remote-session **没有 abort 接口**；救援卡住会话必须走 HTTP `/abort_session`。
