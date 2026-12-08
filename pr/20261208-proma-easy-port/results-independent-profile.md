# results.md — easy 独立 profile + Stage A/B 验收结果

> 本文取代 `results.md` 中「白色实例（共用 pro profile）」一节（该方案已被用户否决）。design 见 `design-independent-profile.md`。

## 一、easy profile 已改为完全独立

| 项 | 结论 |
|---|---|
| `~/.proma-easy` | **真实目录**（junction 已撤销；pro 1019MB 数据未受影响） |
| userData | `%APPDATA%\Proma-easy`（自己的单实例锁、自己的 AES key） |
| 加密密钥 | 恢复 easy **自身原始** key（撤销此前从 pro 拷贝的 `encrypted_key`） |
| channels.json | 用 easy 自身 key 重新加密写入；3 个启用渠道（DeepSeek / ZLM / MiMo）自解验证 PASS；仅已禁用的 MiniMax 旧密文解不开（enabled=false，无影响） |
| 其他配置 | `user-profile.json` / `settings.json` / `chat-tools.json` / `default-apps.json` 已复制；**未复制任何会话/工作区数据** |
| 删除 | `sync-easy-keys.ps1`（独立后不再需要） |
| 隔离实测 | easy 1 个会话 / pro 863 个会话，互不可见 |
| 并存实测 | blue(release) + green(pro) + white(easy) + 原版可同时运行，bridge 身份 19876/19877/19878 各自正确 |

**结论：跨 userData 的 API Key 解密失败问题随 profile 独立而消失**，无需再同步 `Local State` 密钥。

## 二、Stage A（构建 + 打包）全通过

`bun install`（1170 包 48s）→ `typecheck`（6/6）→ `electron:build`（62s）→ `sync:runtime-deps`（142 依赖）→ `electron-builder --win --x64 --publish never`。

产物：`D:/Codes/Proma-Easy-src/apps/electron/out/Proma Setup 0.17.141.exe`，173MB，`FileVersion 0.17.141`，模板哈希校验通过，未签名。
SHA256：`2acf043b581eda819c909a6a576f05d7ce861ff63d5553856b3a8c0f27c4e76a`

Linux 侧本轮修的跨平台构建链（`copy-resources.ts` + `.gitattributes`）**在 Windows 实机有效**。

## 三、Stage B（任务树）通过 + 发现一个真 bug

实测 T2/T3/T4：`tree_init` → `leaf add`(root/commander A/worker A1) → `milestone add` → `event append`(plan) → `validate`×3 → `tree dump` → 中文+空格路径 init/validate，**全部 PASS**。

**真 bug（建议反馈上游）**：`tree_init` 与 `tree_help` 都走 `callTree()` → `findTreesDir()`，目录不存在即 `E_NO_TREES_DIR`，而错误文案写着「Use tree_init to create one」——自相矛盾。全新 workspace 下任务树被卡死，只有 `nanju-coding-tree-bridge` 会 `mkdirSync`。本次验收需手动 pre-create `.context/trees` 才能建树。

## 四、遗留（未验）

- NSIS 安装/卸载流程（本机只跑 win-unpacked 启动验证，未执行安装）
- T5 并发写锁、T6 强杀后锁恢复、T7 向导 coding 阶段自动建树
- 南大向导 browser-url 工程服务（win32 被设计性 blocked，需要 Job Object 改造，属上游 P2）

## 五、命令备查

```bash
# 重建 Windows 安装包（源码目录）
cd D:/Codes/Proma-Easy-src
bun install --frozen-lockfile && bun run typecheck && bun run electron:build
cd apps/electron && bun run sync:runtime-deps && bunx electron-builder --win --x64 --publish never
```

启动 easy：`D:\Proma-easy-pilot\start-easy.bat`（PROMA_INSTANCE=easy / PROMA_INSTANCE_NAME=easy / PROMA_DEV=1）。
