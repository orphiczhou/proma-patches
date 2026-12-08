# design.md — Proma-Easy 独立 profile + Stage A/B 实机验收（v0.17.141）

## 一、需求变更（用户定调 2026-12-08 18:4x）

**easy 的 profile 必须独立，不得与 pro 共用。** 撤销此前的 `~/.proma-easy` → `~/.proma-pro` 目录联接方案。

变更理由（已实测确认的两条硬约束）：
1. 共 profile 但 userData 不同时，API Key 的 safeStorage 密文无法解密——AES key 在各 userData 的 `Local State` → `os_crypt.encrypted_key`（DPAPI 加密，绑定 Windows 用户）。此前靠「把 pro 的 encrypted_key 复制给 easy」绕过，属于跨实例共享密钥的 hack。
2. 两实例并发全量覆写 `agent-sessions.json`（单文件 JSON，非增量）会互相覆盖会话数据。

## 二、GitHub 新提交核验（Linux 开发 agent 2026-12-08 推送到 `p1-quick-engineering`）

| commit | 内容 |
|---|---|
| `a97c15e6` v0.17.139 | 跨平台资源复制 `scripts/copy-resources.ts`（`build:resources` 由 bash cp 改为 Bun 脚本）；新增 `.gitattributes`（`* text=auto eol=lf`）；新增 Windows 移植指南 252 行 |
| `c5465503` v0.17.140 | 记录 Windows 移植准备与任务树模块核验 |
| `8fe491e7` v0.17.141 | 新增《Windows 移植建议》266 行（分阶段路线 / 进程树回收 / 任务树 T1–T7 验收用例） |

移植建议核心结论（已对照源码复核，属实）：
- 可行性高：Electron + Bun 跨平台工程，非 macOS 硬移植。
- 已具备：NSIS x64 打包配置、`icon.ico`、`dist:win`、CLI `proma.exe`、macOS 原生步骤自动跳过、`dev-kill` 的 taskkill 分支、`shell-env` 的 Windows PATH、`where node/git/bun` 探测、任务树引擎与面板。
- 仍阻断（P1）：`nanju-engineering-service.ts` 与 `nanju-engineering-process-driver.ts` 在 `win32` 主动 blocked（缺 Job Object 进程树回收）；`OPEN_FOLDER_IN_TERMINAL` 仅 darwin。
- 任务树路径与上游一致；引擎 `apps/electron/src/main/lib/tree-engine.cjs` 3670 行，**无 `session_registry` / `child_done` / `assertMcpEntrySessionId`**（无 V10 会话真实性加固；tree-harness 版为 6022 行）。

## 三、实施动作

1. **撤销 junction**：`~/.proma-easy`、`~/.proma-easytest` 两个目录联接连根移除（`os.rmdir` 只删链接，pro 数据 1019MB 完好）。
2. **easy 独立 profile**：建真实 `~/.proma-easy`；`channels.json` 用 **easy 自己的** userData 密钥重新加密写入（先从 `Local State.bak-pre-key-sync` 恢复 easy 原始密钥，撤销此前从 pro 拷贝的 key）；复制 `user-profile.json` / `settings.json` / `chat-tools.json` / `default-apps.json`；不复制任何会话/工作区数据。
3. **删除** `sync-easy-keys.ps1`（独立 profile 后不再需要跨 userData 同步密钥）。
4. `start-easy.bat` 注释改为 independent profile；`PROMA_INSTANCE=easy` / `PROMA_INSTANCE_NAME=easy` / `PROMA_DEV=1` 不变。

## 四、Stage A 实机验收（源码构建 + NSIS 打包）

源码：`D:/Codes/Proma-Easy-src`（`p1-quick-engineering` @ `8fe491e7`，v0.17.141）。本机 bun 1.3.14 / node 24.20.0 / git 2.56.1。

| 步骤 | 命令 | 结果 |
|---|---|---|
| 依赖 | `bun install --frozen-lockfile` | PASS，1170 包 / 48s，无 EPERM 或 symlink 报错 |
| 类型 | `bun run typecheck` | PASS，6/6 包退出码 0 |
| 构建 | `bun run electron:build` | PASS，62s；renderer 4.79MB+1.61MB；`proma.exe` CLI 94MB；macOS 原生步骤 skip；`copy-resources` 生效 |
| 运行依赖 | `bun run sync:runtime-deps` | PASS，同步 142 个依赖，跳过 43 个 optional |
| 打包 | `bunx electron-builder --win --x64 --publish never` | PASS，产物 `out/Proma Setup 0.17.141.exe`（173MB）；`afterPack` 模板哈希校验通过（12 required）；无签名（预期） |

> 打包耗时 44m42s，其中 40m44s 用于下载 NSIS 3.0.4.1（GitHub 网络重试），构建本身约 4 分钟。

产物校验：
- `FileVersion 0.17.141 / ProductVersion 0.17.141.0`
- `SHA256(Proma Setup 0.17.141.exe) = 2acf043b581eda819c909a6a576f05d7ce861ff63d5553856b3a8c0f27c4e76a`
- `resources/bin/proma.exe`、`default-skills`、`nanju-engineering-templates`、`proma-logos`、`startup-splash` 均在

## 五、Stage B 运行验收（任务树专项）

用仓库源码里的 `tree-engine.cjs` + 显式 `treesRoot` 直调引擎（确定性，不依赖模型推理）：

| 用例 | 结果 |
|---|---|
| T2 `tree_init` easyacc | PASS，生成 `tree-state.json`（schema 1.0，`easyacc-root` active） |
| T2 `leaf add` commander（path A） | PASS |
| T2 `leaf add` worker（path A1） | PASS，worker 自动落 `pending_brief` |
| T3 `milestone add` | PASS，M1 挂到 commander leaf |
| T3 `event append`（type=plan） | PASS；非法 type（progress）被枚举拒绝 |
| T3 `validate` | PASS（init 后 / leaf 后 / event 后三次） |
| T3 `tree dump` | PASS |
| T4 中文+空格路径 init/validate | PASS（`%TEMP%\树 测试 路径\.context\trees`） |
| T6 锁恢复 | 未单独构造（validate 多次通过，未见锁残留） |

## 六、发现的真 bug（建议反馈上游）

**E_NO_TREES_DIR 鸡生蛋**：`tree-mcp-tools.ts` 的 `callTree()` 先 `findTreesDir()`，目录不存在直接返回
`E_NO_TREES_DIR`，错误文案写「Use tree_init to create one」——但 `tree_init` 同样走 `callTree`，因此在**全新 workspace**（`<ws>/workspace-files/.context/trees/` 尚未创建）时 `tree_init` 与 `tree_help` 全部失败，只有 `nanju-coding-tree-bridge.ts` 会 `mkdirSync`。

影响：用户首次使用任务树时被卡死，且提示自相矛盾。
建议：`callTree` 对 `init`/`help` 放行，或 `findTreesDir` 缺失时按 `getAgentWorkspacePath` 推导路径并 `mkdirSync(recursive)`。

本次验收因该 bug 手动 pre-create 了 trees 目录才完成 T2/T3。

## 七、测试计划补充项

- 长连接：两个实例同时运行时的 profile 隔离（已验：easy 1 会话 / pro 863 会话互不可见）。
- 待用户目视：任务树面板（SidePanel「任务树」）应显示本次测试树 `easyacc`。
- 未验：NSIS 安装/卸载流程（未在本机执行安装）、T5 并发写锁、T6 强杀恢复、T7 向导自动建树。
