# results.md — easy 向导卡死：修复结果 + 四路并行侦察汇总

## 一、最终结果：向导已恢复，原型已产出

| 项 | 修复前 | 修复后 |
|---|---|---|
| bridge 响应 | 0.11–0.27s 假完成，reply 是旧文本 | 真跑（>180s，需委派子会话） |
| 日志 | 停在「权限模式」，无事件流 | 出现「开始通过 Adapter 遍历事件流…」 |
| 异常 | `未找到可用的 MiniMax 渠道` | 无 |
| 02_UX_DESIGN | 空 | **prototype.html 43791 字节** |
| 子会话委派 | 无 | 自动委派 UX 顾问子会话 |

## 二、根因一句话

`getNanjuRouterPrompt` 在 prototype 阶段硬性解析 UX 作者为 `minimax:MiniMax-M3`，easy 无该渠道 → `resolvePrototypeAuthor` 抛错 → 该函数无 try/catch → `sendMessage` catch 静默 return → 会话假死、UI 零反馈。

## 三、四路并行侦察结论汇总

### T1（代码级根因）— 修正了我的错误假设

- **阶段检查点失败是良性告警且"从未成功过"**：`nanju-snapshot.ts:98 createSnapshot` 调 `forkAgentSession({ sessionId })` **从不传 `upToMessageUuid`**，而必填校验自 2026-07-20 就在（`agent-session-manager.ts:847`），`nanju-snapshot.ts` 2026-08-11 才新建 → 从诞生起 100% 失败。与停摆无关。
- 该告警消息是 `injectNanjuAssistantMessage` 注入的，**不进 Pi session**，因此无 `piEntryBindings` → 成了「最后一条 assistant 文本」→ 被 `extractLastAssistantText` 当作 bridge reply。这是「秒回旧文本」的字面来源。
- `nanju-project.ts` **无内存缓存**，热改 JSON 立即生效（但 6 个模块级 Map 是内存态，重启才清）。
- 排除了 `hasActiveRun` 分支：若命中该分支 JSONL 不会新增 user 行，实测新增了 4 条。

### T2（编码污染）— 定位为我方发送端

- 本机 Python `sys.stdout.encoding=gbk`、`getpreferredencoding=cp936`、`utf8_mode=0`。
- `print(json.dumps(...)) > file` → 落盘 GBK 字节 → Node `toString('utf-8')` → U+FFFD。
- Windows Python 的 **stdin 用 `gbk + surrogateescape`**，这是 `\udcaa` 类孤立代理项的源头。
- 收包侧 `req.on('data')+Buffer.concat+toString` **本身是安全的**（只有 per-chunk decode 才会坏）。
- 三条硬规则：① 所有文本层显式 UTF-8；② 载荷先 `encode('utf-8')` 再出门，绝不塞 shell 命令行；③ 不确定就 `ensure_ascii=True`，用 hex/字节对账。

### T3（Linux 落盘侦察）— 确认服务端无责

- GBK 字节指纹精确吻合：`「我在」`→`ced2d4da`→UTF-8 解释为 4×U+FFFD。
- Linux 侧 `bridge` 返回的中文始终是正确 UTF-8（`智谱` = `e699bae8b0b1…`）。
- 495 个会话无一标题含 U+FFFD，**只有 1 个会话的 2 条 user 消息体被污染**（`b654ac3b` idx 0/14）。
- 接口层完全忽略 Content-Type/charset，非法字节静默变 U+FFFD，BOM 会 500。
- 附带发现：Linux 那台的 bridge **没有鉴权**（带 Origin 跨源仍 200），其 bundle 早于 v0.17.133 的鉴权收口。

### T4（Linux 侧自修）— 确认标题干净、消息体已不可逆

- `~/.proma/agent-sessions.json` 495 条：U+FFFD 0 条、`??` 0 条、UTF-8 往返失败 0 条。
- 3 个目标标题十六进制验证全部正确。
- bridge 无改标题接口（只有 list/get/create/fork/send/archive/abort）。
- 确认 `agent-mcp-bridge.ts:307` 只有 `Buffer.concat(chunks).toString('utf-8')`，**静默产生 U+FFFD 而不报错**；`JSON.parse` 对含 U+FFFD 的字符串正常成功；只有 `TextDecoder(..., {fatal:true})` 才会抛。
- 建议上游修法：强制 `charset=utf-8` 契约 + `TextDecoder(fatal:true)`，非法字节直接 400。

## 四、我自己的编码缺陷（已根治）

我此前用 `python -c "print(...)" > payload.json` 生成请求体，在本机 GBK 环境下污染了所有中文消息（包括发往 Linux 的和发往 easy 的）。

**修复**：改用纯 UTF-8 通道 —— `json.dumps(...).encode('utf-8')` + `urllib.request`（不经终端文本层）。验证：消息 `[46]` U+FFFD=0。

## 五、改动清单（全部可回滚）

| 文件 | 备份 | 说明 |
|---|---|---|
| `_nanju-projects.json` | `.bak-sessionfix-*`、`.bak-unbind-*` | sessionId → fork 会话 |
| `project-做个番茄钟/_project-info.json` | 同上 | 同步 sessionId |
| `D:/Proma-easy-pilot/resources/nanju-model-config.json` | `.bak-model-unavailable-20261208-214926` | 20 处渠道/模型修正 |
| `agent-sessions.json` | `.bak-diag-*` | 曾短暂清 sdkSessionId 做实验，已还原 |

## 六、待办

1. `08_APP/` 仍为空 —— 向导在 prototype 阶段，后续 architecture→coding→testing→delivered 尚未跑完，可让它在 UI 里继续。
2. 四个上游缺陷（D1–D4）建议推给 Proma-Easy；D1+D2 组合是「任何阶段配置异常 → 会话不可见假死」的通用放大器。
3. `nanju-model-config.json` 修正后，若以后补回 MiniMax/GLM 渠道，可按需恢复更强的作者模型。
