# 结果 — 补丁 W2：Bot 可归档会话

> 日期：2026-12-16 ｜ 实现：`proma-dev-patches.cjs`（W2-a~f 六处）+ 两个冒烟脚本 ｜ commit `3f41d24`

## 实施

按 `design.md` 的 W2-a~f 全部落地；部署到 `D:/Proma-dev` 与 `D:/Proma-release` 两处 dist（md5 一致）。

## 审计（独立只读子会话，对抗式）

**VERDICT: pass-with-notes（0 blocker、0 major）**。审计员实跑冒烟 + 自写内存脚本复验，要点：

- 绕过面：`_callerKind` 只在无源会话（bridge）采信；有 `sourceSessionId` 的普通 Agent 传 `_callerKind` 无效（E_NO_OWNERSHIP 仍拒）；`callerKind` 不参与 R1–R7；`buildSessionTable` 全部调用方核对无泄漏。
- 回归：R1–R7、both-legacy（`ALLOW_AUDIT-legacy` / `DENY-legacy-no-lineage`）、R7 兄弟 send、send/fork 分支 diff 逐行确认未动。
- 跨实例：`remote_archive_session`（bot）→ 目标 bridge `_archKind='bot'` → `W2-bot-archive` 放行，返回不含 `_callerKind`；Bot 指向本机自己不绕过预算（kind 共用计数）。审计指出非 Bot 路径 `fwd=args` 原样转发属纵深防御缺口（当时 pi 运行时 zod `additionalProperties:false` 会剥未知键，实际不可利用）——**已在后续实现中改为显式白名单载荷 `{session_id, archived}`**（当前代码）。
- 限额/审计/文案逐项核验通过；审计版冒烟计数 49+28，随后审计建议补齐测试点（10/24 小时档、remote 转发运行期断言等）后为 **57/57 + 31/31**。

## 实测（pro / 0.25.6，2026-12-16 00:49）

`create_session`（OpenCode Go，标题「W2归档验证」）→ `archive_session`（archived:true）→ `remote_archive_session(instance=pro, archived:false)` 全链 ok；`~/.proma-pro/bot-session-tools.jsonl` 三行落盘（含 archived 方向）；bridge 无 `_callerKind` / 伪造 `someone` 均 `R6-external-deny`。

## 遗留

- PATCHES.md / CHANGELOG / pr/INDEX 的 W2 条目已并入；0.25.62 升级轮（2026-12-27）对真实 dist 重跑冒烟 57/57 + 31/31 仍全绿（锚点无关，逻辑未改）。
