# 设计 — 0.25.62 升级（R/S/T/V/W 锚点适配 + release OpenCode 渠道恢复）

> 日期：2026-12-27 ｜ 用户指令：原版已更新到 0.25.62（2026-12-25 构建，app.asar 打包），
> 把 release 与 pro 两个副本实例跟到新版，确认补丁兼容性，并在 release 上找回被原版 purge 的 OpenCode Go 渠道。

## 1. 根因与现状

- 原版 `D:/Proma` 已被用户升级到 **0.25.62**（package.json version；main.cjs 364904 行，0.25.6 是 348717 行）。
  升级后首次启动（2026-12-27 11:34）把 `~/.proma/channels.json` 里的 opencode-go-openai 渠道再次 purge
  （`isCommercialChannelAllowed` 黑名单是加载时行为，原版无补丁 R）。
- 两个副本实例仍在 0.25.6 基线；proma-patches 工作区在补丁 W2 + 树体系下线之后（HEAD b984245）。
- 0.25.62 相对 0.25.6 是 minify 改名级变化（结构大体保留），失配锚点共 12 处 + T 的 3 处 + 渲染层 6 处。

## 2. 失配清单与适配（全部走「多版本候选」，对 0.25.6/0.23.62 仍幂等）

| 补丁点 | 0.25.6 | 0.25.62 | 改法 |
|---|---|---|---|
| S1 updateChannel 形参 | `id2` | `id3` | candidates +1（`patch-opencode-and-official.cjs`） |
| R10 渲染层默认地址表 | `Aoe` | `Doe` | candidates +1 |
| S2a 渲染层官方渠道常量 | `is` | `rs` | candidates +1 |
| T1 委派子会话判定 | `sne` | `fne` | candidates +1 |
| T2 收集子会话 | `DC` | `BC` | candidates +1 |
| T4 selector（图标判定） | `tQe`/`Bn` | `gQe`/`Vn` | candidates +1（marker 共用） |
| V 锚点表（15 个整段） | identity3 / id2 | identity4 / id3 | `gen-bot-anchors.cjs` 抽取字面量自适应 + 新增 `bot-channel-anchors-02562.json`；`patch-bot-channel-unlock.cjs` 按 main.cjs 特征自动选表，V9d 的 `taskRouteArg`（id2/id3）派生自适应 |
| 渲染层 W1–W6 | `js/pn/vr/So/hn`；渠道变量 `a` | `Ls/qn/zr/pi/Fn`；渠道变量 `o` | patchIdem 改 `patchIdemCands` 多候选（每处两版候选，替换文本变量名随候选） |

- W（bot-session-tools）、P/Q/B/E/I/J/K/L/3 的锚点在 0.25.62 全部原样命中，未改。
- U 保持退役（`resolveDelegationRoute` 原生跨渠道在 0.25.62 仍在）。
- zod 仍缺 → `apply-patches.sh` 的 vendor 注入路径继续生效（assets/vendor/zod 4.4.3）。

## 3. 冒烟适配

- `smoke-bot-channel-unlock.cjs`：渲染层抽取段按 `const Fn="gpt-6.3-astra"` 判版本，
  0.25.62 用 `pi/qn/Ls/zr` 导出别名；W4/W5/W6 与 V9d 落点断言改双版本候选。
- 结果：R/S 19 处 0 失败；V main 16 + 渲染 7 全中；T 4 处全中；W 2 处全中；
  三套行为冒烟 **57/57、31/31、54/54**；main.cjs / agent-runtime.cjs `node --check` 通过。

## 4. release 的 OpenCode Go 恢复（用户指令第 3 项）

- 渠道密钥是各实例 userData 的 safeStorage 密文（20261209 档案确认），pro 的密文在 release 解不开 →
  **apiKey 留空，需用户在 release 渠道设置里粘贴一次**（明文 key 可用，补丁 R11b 对明文同样 trim）。
- 新增 `assets/restore-release-opencode.cjs`：从 pro 的 channels.json 取 opencode-go-openai 模板
  （id/baseUrl/models 原样，37 个模型），apiKey 置空，写回 `~/.proma/channels.json`；幂等 + 写前备份。
- **追加（同日下午）：补丁 R12 自愈。** 首次部署后渠道又被删，追查发现删除记录在原版的
  `electron/logs/main.log`（12:20:19「已删除不再支持的渠道: OpenCode Go」）——release dist 自身已放行，
  但原版与 release 共用 `~/.proma`，原版每读一次配置就把渠道连 apiKey 一起 purge。原版不可改 →
  release 侧自愈：userData 下快照（含加密 key）+ main.cjs 三钩子（readConfig 补回 / writeConfig 留底 /
  deleteChannel 清快照）。设计要点：
  - 快照放 userData 而非 profile：safeStorage 密文绑 userData，放 profile 会被另一 userData 的实例解不开；
  - 用户主动删渠道必须清快照，否则「删了又回来」；同 id 改 provider 同理视为有意；
  - 只在 release 自己读配置时补回、不监听文件变化：原版与 release 同时在跑也不会互相触发改写风暴；
  - heal 成功用 console.warn 落 main.log，下次「渠道又没了」直接看日志就知道是谁删/谁补的。

## 5. 测试与部署计划

1. 试部署链（`PROMA_DEV=<临时目录>`）全绿 + 三套冒烟 → `apply-patches-multi --target=all --rebuild`。
2. pro 直启验证：配置目录 `~/.proma-pro`、`bot session tools injected: 20`、OpenCode 渠道仍在。
3. release 验证：原版占用 `~/.proma` 期间用 `PROMA_INSTANCE_NAME=verify PROMA_INSTANCE_ISOLATED=1
   PROMA_INDEPENDENT_PROFILE=1` 临时 profile 起临时实例验证（验完删除 `~/.proma-verify`）。
4. 部署完成后执行 `restore-release-opencode.cjs`，用户填 key 后在 release 渠道设置「测试」验证。

## 6. 回退

实例目录回 `D:/Proma-{dev,release}-backup-02362-20261215`（0.23.62 老备份）不可用（跨大版本）；
直接重跑本仓 `apply-patches.sh` 旧锚点即可回 0.25.6 形态——但 0.25.6 原版 asar 已被用户覆盖为 0.25.62，
如需回 0.25.6 基线须从 `D:/Proma-dev-backup-02362-20261215` 或既有 dist 反向恢复（本轮 dist 全量重建，
profile 未动，回退成本 = 重新解包旧版 asar，无数据风险）。
