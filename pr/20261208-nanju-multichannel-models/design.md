# design.md — 按 easy 现有渠道重配六阶段模型（四渠道族系多样化）

## 一、背景与目标

上一轮为解除向导卡死，紧急把六阶段全部改成 `deepseek` 单渠道（还把模型名写成了运行时不存在的 `deepseek-v4-flash`）。后果：

- 无族系多样性（作者/攻击者/防御者同族，AC 审计失去独立价值）
- `deepseek-v4-flash` 不在运行时 `agent_models` 里（该渠道实际是 `deepseek-flash` / `deepseek-v4-pro`）
- `channel` 写成家族标记 `deepseek` 而非真实 UUID，导致 `applyConfigAutofix` 的渠道快照匹配不到

本轮目标：**按 easy 实际的四个渠道重新分配，让 MiMo 承担原 MiniMax 的角色**。

## 二、运行时确认的可用端点

用 `POST /list_channels` 取运行时 `agent_models`（注意：这不是 `channels.json` 里的 `agentModels` 字段，而是 `session-tool-handlers.ts:118` 由 `models` 过滤 `enabled!==false` 计算出来的）：

| 渠道 | UUID | provider | family | 运行时可用模型 |
|---|---|---|---|---|
| Proma 官方 | `proma-official` | proma | family-proma | gpt-6.1-terra-1, deepseek-flash, gpt-6-astra-1, claude-fable-5-1 |
| ZLM-CodingPlan | `cbb12a0b-3d21-476d-9812-d37bb5642cda` | zhipu-coding | family-zhipu-coding | **glm-5.3, glm-5.3-flash, glm-5.4** |
| DeepSeek官方 | `56ecefd2-8e22-4c62-add5-16e8992c987d` | deepseek | family-deepseek | **deepseek-flash, deepseek-v4-pro** |
| 小米 MiMo | `9991fa28-0cfe-4ae0-b52f-a72e7b73c419` | xiaomi | family-xiaomi | **mimo-v2.6-pro, mimo-v2.6-flash** |

## 三、关键代码事实（决定配置怎么写）

1. **`resolvePrototypeAuthor` 只在精确组合 `minimax:MiniMax-M3` 时触发**（`nanju-router-prompt.ts:877-881`）：
   ```ts
   const isPrototypeFamilyMarker = phase.id === 'prototype'
     && phase.channel === 'minimax' && phase.model === 'MiniMax-M3'
   const authorOverride = isPrototypeFamilyMarker ? resolvePrototypeAuthor() : null
   ```
   而 `resolvePrototypeAuthor` 硬编码只认 `provider === 'minimax'` → **MiMo 无法"接管"这个解析器，但把配置改成非该组合即可完全绕开它**。这就是 MiMo 替代 MiniMax 的可行路径。

2. **配置里写真实 UUID 最稳**：`applyConfigAutofix` 用 `channelId` 在 `listChannels()` 快照里查找端点健康度，写家族标记（`deepseek`）匹配不到。

3. **字段名**：`visualReviewer` 是 prototype 专属视觉裁决槽位（`nanju-model-config.ts:PhaseModelEntry`），与 author 同端点会被判 blocked。

## 四、新配置矩阵

| 阶段 | 作者 | AC 攻击者 | AC 防御者 | 视觉裁决 | 降级链 |
|---|---|---|---|---|---|
| requirements | DS:deepseek-v4-pro | ZLM:glm-5.3-flash | MiMo:mimo-v2.6-flash | - | ZLM:glm-5.4 → MiMo:mimo-v2.6-pro |
| **prototype** | **MiMo:mimo-v2.6-pro** | DS:deepseek-flash | ZLM:glm-5.3-flash | **ZLM:glm-5.4** | ZLM:glm-5.4 → DS:deepseek-v4-pro |
| architecture | **MiMo:mimo-v2.6-pro** | DS:deepseek-v4-pro | ZLM:glm-5.3-flash | - | ZLM:glm-5.4 → DS:deepseek-v4-pro |
| planning | DS:deepseek-flash | (acPresets) | (acPresets) | - | ZLM:glm-5.3-flash → MiMo:mimo-v2.6-flash |
| coding | ZLM:glm-5.4 | DS:deepseek-v4-pro | MiMo:mimo-v2.6-flash | - | DS:deepseek-v4-pro → MiMo:mimo-v2.6-pro |
| testing | DS:deepseek-flash | ZLM:glm-5.3-flash | MiMo:mimo-v2.6-flash | - | ZLM:glm-5.3-flash → MiMo:mimo-v2.6-flash |

`acPresets`：light(攻 ZLM:glm-5.3-flash / 防 MiMo:mimo-v2.6-flash)、medium(攻 DS:deepseek-v4-pro / 防 MiMo:mimo-v2.6-pro)
`proxyCandidates`：DS:deepseek-flash → ZLM:glm-5.3-flash → MiMo:mimo-v2.6-flash → DS:deepseek-v4-pro → ZLM:glm-5.4 → MiMo:mimo-v2.6-pro

设计取向：
- **MiMo 接管原型与架构作者**（原 MiniMax 的视觉/前端定位），小米渠道不浪费
- **ZLM 拿 coding 作者**（glm-5.4 代码能力）+ AC 攻击者（glm-5.3-flash 便宜）
- **DeepSeek 拿需求理解与 testing 执行**（flash 级省成本）
- AC 三角色在每个阶段尽量三族互异

## 五、顺带修复：architecture → coding 的推进阻断

推进被拒 4 次（loop-limit），根因不在模型，而在**证据节格式**：

```
证据记录凭证缺失：... 其余决策（...）均有 `02_UX_DESIGN/prototype.html` 的[实证]支撑...
```

校验器 `validateEvidenceRecordSection`（`nanju-router-gate.ts:1227`）扫描节内所有 `[实证]/[文证]` 行，每条都要过 `diagnoseEvidenceReference`。原句只有相对路径且无日期 → `no-reference`。

修正过程中踩到第二个坑：改成反引号写法 `` `file:///...` `` 后报 `file-not-found`，原因是正则 `[^\s<>\])}，。；、！？」』]+` **不排除反引号**，把结尾的反引号和后续中文一并吞进 URL。最终改用 RFC 标准尖括号 `<file:///...>`（正则首选分支 `<((?:https?|file):\/\/[^<>\r\n]+)>`）才通过。

## 六、测试计划

1. 重启后 stderr 是否出现 `coding 主选=<ZLM_UUID>:glm-5.4`（证明配置被读取）
2. 六阶段端点是否全部通过健康检查（无 `model.config-autofix` 替换）
3. 向导能否从 architecture 推进到 coding，并自动建树
4. 树节点的 worker/auditor 是否实际用到非 DeepSeek 渠道
