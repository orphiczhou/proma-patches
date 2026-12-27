# 复盘 — 0.25.62 升级 + OpenCode Go 自愈（PR 经验记录）

> 日期：2026-12-27 ｜ 提交：`2ef1180`（升级 + 锚点适配）、`370a04f`（补丁 R12）、后续（门控 fail-closed）
> 范围：release `D:/Proma-release` + pro `D:/Proma-dev`；proma-easy 按用户指示全程未碰

## 一句话结论

两个实例已跑在 0.25.62 + 全部补丁上；「一打开 release OpenCode Go 就没了」的真凶是**原版**（共用 profile，每读配置即 purge），已用 release 侧自愈（R12）治本，用户重启并填 key 后快照已落、渠道稳定。**三个提交已推到 GitHub**（远端 `release-0.13.16-hardening` = `e0c3cbd`，`ls-remote` 核对）——前三次 push 其实都失败了，见下表最后一行。

## 这次做对的事（值得沿用）

1. **先试部署、再动 live**：`PROMA_DEV=<临时目录> bash apply-patches.sh` 跑一遍，把全部失配锚点一次暴露（R/S 3 处 + V 9 处 + T 3 处），改完再对 live dist 操作。live dist 改前备份到 `D:/_proma-backup-20261227/dist-pre-r12/`。
2. **上游改名一律走「多版本候选」而不是改锚点**：0.23.62 / 0.25.6 / 0.25.62 三代串并列，旧版备份仍可重打。V 的 15 段锚点表也做成按 main.cjs 特征自动选表（`bot-channel-anchors-0256.json` / `-02562.json`），`gen-bot-anchors.cjs` 的抽取字面量（`identity3/4`、`id2/3`）自适应。
3. **冒烟脚本跟着改，而不是跳过**：渲染层抽取段按 `Fn`/`hn` 判版本用别名导出（`pi/qn/Ls/zr` → `So/pn/js/vr`），断言改双候选。对真实 dist 跑：V 54、W 57、W2 31、R12 30，全绿。
4. **「谁删的」用日志定责，不靠猜**：三处日志对照——原版 `electron/logs/main.log` 有「已删除不再支持的渠道: OpenCode Go (567d11c9…)」@12:20:19，release 的 `electron-release/logs/main.log` 没有；再对 `channels.json` 的 mtime。两分钟内锁定不是 release 删的。
5. **自愈的验证必须端到端**：隔离 verify 实例（`PROMA_INSTANCE_NAME=verify` + `ISOLATED` + `INDEPENDENT_PROFILE` → profile `~/.proma-verify`、userData `electron-verify`）起 → 确认快照落盘 → 杀 → 手改 channels.json 删渠道模拟 purge → 再起 → 渠道 + key 自动补回。单测只能证明函数对，证明不了「原版删完之后真能回来」。
6. **敏感数据不拷贝**：渠道 key 是 safeStorage 密文、绑 userData，恢复脚本只补条目、key 留空让用户填；快照也放 userData 而不是 profile 目录。

## 踩的坑（下次直接绕开）

| 坑 | 现象 | 根因 | 处置 |
|---|---|---|---|
| **后台任务不是 Git Bash** | `run_in_background` 的命令报 `&& 不是有效语句`；`sort -V` 失效 | 后台 Shell 走 PowerShell 宿主，PATH 排序不同，`sort` 解析到 `System32\sort.exe` | 部署脚本里**不依赖外部排序工具**，`version_ge` 改纯 bash 逐段比较；需要后台跑长任务时命令写成单条、路径用绝对路径 |
| **版本门控静默跳过** | V/W 被跳过、U 照打报 7 处失败，脚本仍打印「安装完成」 | 门控只看 `version_ge` 的布尔值，误判时与「旧版本」不可区分 | 新增 `require_ge`：目标 ≥0.25 却没进分支 → 终止并提示「比较函数被环境破坏」；自检**不调用被检查的函数本身**（直接拆版本号数字段），旧版/空值/脏值仍合法跳过。已用故障注入矩阵验证（恒 false 的 `version_ge` × 9 种版本串） |
| **测试自检用了被测函数** | 第一版 `require_ge` 在误判分支又调 `version_ge` 判 ≥0.24，同样被骗过去 | 自检与被检同源 | 见上，改为不依赖 `version_ge` 的数字段判定 |
| **后台命令的 cwd / workdir** | `apply-patches-multi.sh: No such file`；`cd x && y` 被 PowerShell 拒 | 同第一条 | 用绝对路径调脚本 |
| **测试命令意外触发真实部署** | 想 `source apply-patches.sh` 取函数，结果整脚本跑了一遍、把 pro 重建了 | 脚本没有 main 守卫，`source` 即执行 | 取函数用 `sed -n '/^fn() {/,/^}/p'` + `eval`，别 `source` 部署脚本；事后核对 pro 全绿（反而成了 pro 的首次部署） |
| **杀验证进程按路径** | 按 `*electron-verify*` 过滤只杀到子进程，主进程还在 | 主进程命令行里没有 userData 名 | 用 `Start-Process -PassThru` 记 PID 精确杀；**绝不能按路径杀 `Proma-blue`**（会连 release 宿主一起杀，当前会话就跑在里面） |
| **管道吞退出码** | `cmd | grep ...; echo $?` 永远是 0 | `$?` 是 grep 的 | 验证退出码用子 shell `( ...; echo $? )`，不要接管道 |
| **`MemoryUpdate add` 插错位置** | R12 条目插进了另一个条目的续行中间 | `add` 默认按主题/位置推断 | 用 `after` 指定锚条目；写后回读检查 |
| **push「成功」是假的** | `git push ... \| tail -3; echo $?` 打印 `exit=0`，但本地一直 `ahead`，远端停在 `b984245`——**连续三次都没推上去** | 两层：① `$?` 是管道末 `tail` 的退出码，不是 git 的；② 真实失败是 GitHub 返回 `401 + www-authenticate`，git 转去调 `git-credential-manager`（`credential.helper=manager`）弹交互式登录窗口，无人值守 shell 里一直挂到超时 | 判断 push 是否成功**只认独立证据**：`git ls-remote --heads origin <branch>` 对比 `git rev-parse HEAD`，或 `git status -sb` 不再 ahead。退出码用 `${PIPESTATUS[0]}`。写入凭据不能靠 GCM 交互：用环境里已有的令牌单次认证 `git -c credential.helper= -c "http.extraHeader=Authorization: Basic $(printf 'x-access-token:%s' "$GH_TOKEN" \| base64 -w0)" push`（令牌只走环境变量，不写盘 / 不进命令行）。注意 GitHub MCP 的 `Bad credentials` 是它自己的配置问题，与环境令牌是否有效无关，别混为一谈 |

## 仍然成立的约束（这次再次踩到的）

- release 与原版**不可同时开**（同 userData 撞锁）；原版在跑时验证 release 只能用隔离 verify profile。
- 当前会话宿主是 release → **不能代用户重启 release**，只能部署好让用户重启。
- 快照绑 userData：填 key 时用哪种方式启动 release（隔离 bat / 非隔离直启），以后保持一致。
- `apply-patches.sh` 的 `--rebuild` 是破坏性操作：先备份 profile（`D:/_proma-backup-20261227/profile-.proma{,-pro}`）。

## 留给下次升级的检查单

1. `npx @electron/asar extract` 解包新版到临时目录，`grep` 旧锚点逐个看命中（别只信脚本汇总）。
2. 新失配锚点：在解包产物里找新形态，加为**新候选**（tag 写版本号），不改旧候选。
3. `gen-bot-anchors.cjs <main.cjs> <标签>` 生成新锚点表，patch 脚本确认能自动选表。
4. 试部署到临时目录 → 0 失败 → 冒烟全绿（含渲染层抽取段）。
5. 备份 profile + live dist → `--rebuild`（**前台跑**，或确认后台宿主不破坏 `sort` 等 coreutils）→ 两处 dist md5 一致 → `node --check`。
6. 真机：bridge `get_instance_info` 看实例名；日志里 grep 补丁标记。
7. 档案：`pr/<date>-<topic>/design.md + results.md + retro.md`、`PATCHES.md`、`CHANGELOG.md`、`pr/INDEX.md`、项目 `AGENTS.md` 基线行、记忆主题文件。
8. **push 完用 `ls-remote` 核对远端 HEAD**，不信任管道后的 `$?`（本 PR 在这一步上连错三次）。
