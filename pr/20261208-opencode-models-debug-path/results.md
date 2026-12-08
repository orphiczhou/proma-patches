# results.md — OpenCode Go 配置完成 + 调试通路验证结果

## 一、OpenCode Go 已纳入配置（已验证生效）

配置写入 `D:/Proma-easy-pilot/resources/nanju-model-config.json`，备份 `nanju-model-config.json.bak-pre-opencode-20261208-224923`。

**生效证据**（stderr 读到了新 UUID）：
```
coding fallback[1]=8a330e73-bad3-48f8-8f2b-f633a39d63c0:hy4(...)
testing fallback[1]=8a330e73-bad3-48f8-8f2b-f633a39d63c0:hy4-flash(...)
```

**实际调用证据**（日志出现 OpenCode Go 的模型）：
```
[Agent 编排] 启动 Pi runtime — 模型: deepseek-v4.1-flash
[Agent 编排] SDK 确认模型: deepseek-v4.1-flash
```

六个阶段最终配置见 design.md §三。自检全部通过：所有端点都在运行时 `agent_models` 清单内，且每阶段满足「防御者≠作者」「攻击者≠防御者」。

## 二、调试通路：**畅通，已实测**

### remote-session（MCP 工具）— 可用

| 操作 | 结果 |
|---|---|
| `remote_list_channels(instance="easy")` | ✅ 返回 5 个渠道含 OpenCode Go |
| `remote_list_workspaces` | ✅ 返回南大向导 / 默认项目 |
| `remote_create_session` | ✅ 建出会话 `c2e451e5` |
| `remote_send_message(wait=true)` | ✅ **实际执行了命令**，回复 `hostname → Laptop-Zhou`，`pwd → .../.proma-easy/agent-workspaces/default/workspace-files` |
| `remote_list_sessions` | ✅ 返回 19 个会话含树节点 |
| `remote_get_session_context` | ✅ 返回 token 用量 |
| `remote_list_messages(offset)` | ✅ 可翻页读完整历史 |

对**远程 Linux Proma（192.168.3.21:19876）此前已实测**：建会话、发消息、读消息、list_workspaces 全部通过。

### 限制与兜底

- remote-session **无 abort 接口**。救援挂起/假死会话必须用 HTTP `POST /abort_session`。
- 长消息（>2000 字）走 MCP 工具容易触发宿主超时；**改用 HTTP bridge + 纯 UTF-8 Python 通道更稳**（本轮多次验证）。
- 本地 easy 独有一条更强通路：**同机直接读文件与日志**。给 easy 加 `-RedirectStandardOutput/-RedirectStandardError` 启动后，能拿到被 `catch` 静默吞掉的真实异常堆栈 —— 上一轮 `resolvePrototypeAuthor` 抛错就是这样定位的。

### 编码硬约束（踩过坑）

Windows 上 Python `sys.stdout.encoding=gbk`。**绝不能** `python -c "print(json.dumps(...))" > payload.json` —— 落盘是 GBK 字节，对面的 Node `toString('utf-8')` 会静默生成 U+FFFD 并持久化。
正确做法：`json.dumps(obj, ensure_ascii=False).encode('utf-8')` + `urllib.request`，或写文件用 `io.open(..., encoding='utf-8')` + `curl --data-binary`。

## 三、顺带修复：树审计员渠道选错

**现象**：`[Tree Auditor]` 报 `API Key 解密失败: 渠道「Proma 官方」未配置 API Key`。

**根因**：`selectHeterogeneousModels` 的 `usable` 只判 `channel.enabled && 有启用模型`，**不判 apiKey**。`proma-official` 有 `deepseek-flash` 且与 worker 的 ZLM 异构 → 被优先选为 auditor，但它 apiKey 为空、easy 也无 cloud-auth.json → 必然失败。

**修复**：
1. `channels.json` 里把 `proma-official/models/deepseek-flash` 置 `enabled=false`
2. 已建的 auditor 会话（e2c27ca3）元数据改到 `DeepSeek官方:deepseek-flash`，清掉 sdkSessionId/piEntryBindings

**修复后重算**：worker=ZLM-CodingPlan，auditor=DeepSeek官方:deepseek-flash（有 Key）✅

## 四、coding 阶段产物（附带进展）

| 文件 | 大小 | 时间 |
|---|---|---|
| `08_APP/index.html` | 48410 B | 22:54 |
| `08_APP/README.md` | 5422 B | 22:57 |
| `08_APP/DELIVERY.md` | 8213 B | 22:58 |

`index.html` 检查：`setInterval` 1、`localStorage` 7、`endAt` 21、`pause` 8、`reset` 3、`AudioContext` 5、**外链 0 条**（符合单文件离线要求）。

## 五、未解决 / 待观察

1. **树协议仪式未走完**：`tree-state.json` 里 `events=0`，A/B-worker 仍 `pending_brief`，但文件已在产出。说明 worker 在被驱动写代码，却没做 `brief_echo` + alignment 回填。这会让 `audit_gate pass` 无法成立，coding→testing 仍会被卡。
2. **dispatcher 会话无回复**：主会话 `16681939` 收到我的续接消息（index 200）后 `total` 停在 201，pi jsonl 只在 22:52:21 写过一次。判断是"改写但未产出 assistant 文本"，与上一轮 `code=4294967295` 崩溃后的恢复有关。
3. `06_TESTS/` 仍为空，`currentStage=coding`。
4. `nanju-model-diversity` 的 `author-cross-family-fallback` 观测告警仍在（coding 主选 ZLM 与 testing fallback[0] ZLM 同渠道）。源码标注「应急路径允许破族，仅观测」，不阻断。
