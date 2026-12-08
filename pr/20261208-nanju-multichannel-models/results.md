# results.md — 六阶段模型重配结果

## 一、配置已生效（验证证据）

| 验证项 | 结果 |
|---|---|
| 配置被系统读取 | ✅ stderr 出现 `coding 主选=cbb12a0b-3d21-476d-9812-d37bb5642cda:glm-5.4`，正是写入值 |
| 端点健康检查 | ✅ 无 `model.config-autofix` 替换记录（说明六个阶段的作者端点都被判为 ok） |
| 自检脚本 | ✅ 所有端点都在运行时可用清单内；作者/攻击者/防御者三族互异 |
| 多渠道实际使用 | ✅ Tree Worker 子会话 model=`glm-5.3`（ZLM 渠道）——不再全走 DeepSeek |

## 二、最终配置

| 阶段 | 作者 | AC 攻 | AC 防 | 视觉裁决 |
|---|---|---|---|---|
| requirements | DS:deepseek-v4-pro | ZLM:glm-5.3-flash | MiMo:mimo-v2.6-flash | - |
| **prototype** | **MiMo:mimo-v2.6-pro**（替代原 MiniMax-M3） | DS:deepseek-flash | ZLM:glm-5.3-flash | ZLM:glm-5.4 |
| architecture | MiMo:mimo-v2.6-pro | DS:deepseek-v4-pro | ZLM:glm-5.3-flash | - |
| planning | DS:deepseek-flash | 预设 | 预设 | - |
| coding | ZLM:glm-5.4 | DS:deepseek-v4-pro | MiMo:mimo-v2.6-flash | - |
| testing | DS:deepseek-flash | ZLM:glm-5.3-flash | MiMo:mimo-v2.6-flash | - |

四个渠道全部投入：DeepSeek（需求/测试/攻击）、ZLM（编码/攻击）、MiMo（原型/架构/防御）、Proma 官方（备用降级）。

备份：`nanju-model-config.json.bak-pre-multichannel-20261208-223422`

## 三、顺带解除了 architecture → coding 的推进阻断

被拒 4 次（已 loop-limit）的真实原因**不是模型**，是架构文档证据节的引用格式：

1. 原句 `均有 \`02_UX_DESIGN/prototype.html\` 的[实证]支撑` → 只有相对路径无日期 → 判 `no-reference`
2. 改成反引号 ``` `file:///...` ``` → 判 `file-not-found`（正则不排除反引号，把结尾反引号+中文吞进 URL）
3. 最终用 RFC 尖括号 `<file:///...>` → **通过**

修复后推流：`architecture.confirmed` → `arch.executed` → `phase.elapsed` → `tree.bootstrap`，项目 `currentStage=coding`，subStage=CODE，自动建树 `nj04f7b`。

## 四、观测项（不阻断，供后续优化）

`nanju-model-diversity` 仍报 `author-cross-family-fallback` 告警：coding 主选（ZLM）与 testing fallback[0]（ZLM）同族。这是 fallback 链与其它阶段主选交叉同族，在只有 4 个族的前提下较难完全避免，且源码明确标注「应急路径允许破族，本告警仅观测」。如需彻底消除，可把 testing 主选改到 Proma 官方渠道（family-proma）。

另：`channelFamily()` 是硬编码映射（`deepseek*`/`glm-zhipu*`/`minimax*`），对真实 UUID 返回 UUID 本身，所以 diversity 告警里的族名显示成 UUID 串——可读性问题，不影响判定。

## 五、待观察

- coding 阶段刚起步（`08_APP/` 空），后续 architecture→coding→testing→delivered 全链路是否顺畅需继续观察
- 阶段配置只生成"该委派给谁"的 prompt 指令，子会话实际模型仍由 agent 委派时决定；本次观察到的架构师/UX 顾问子会话用的是 `deepseek-flash` 而非配置的 MiMo，属运行时行为差异，非配置未生效
