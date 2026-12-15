#!/usr/bin/env node
"use strict";
/**
 * 补丁 W：Bot 会话指挥 —— 让 Proma Bot 能指挥本实例 / 其他 Proma 实例里的 Agent 会话
 *
 * 背景（0.25.6）：Bot 的 pi 会话用精简工具集。openHostedPiSession 里
 *     const customTools = [...deps.customTools ?? [], ...guarded];
 * 补丁 P 注入的 session / remote-session / tree 三组工具走的是普通 Agent 会话的
 * buildPiBuiltinTools 路径，进不了 Bot —— 用户让 Bot「用 remote session 指挥其他会话」时，
 * 它只能照实回答「工具清单里没有」。
 *
 * 本补丁（2 处，仅 main.cjs；工具本体在 proma-dev-patches.cjs 的 __proma_getPiSessionTools__）：
 *   W-a  openHostedPiSession：customTools 追加 Bot 专用的 session / remote-session 工具，并把工具名加进
 *        tools 白名单（pi SDK 的 tools 是白名单匹配器，不进白名单的 customTool 不激活）
 *        （不含 tree；调用方按外部语义，W2 起可归档、不能 fork；建会话/发消息/归档有滚动窗口限额）。
 *        只在 purpose === "main"（用户对话）注入：后台任务 / 例行会话（organizer / supervisor）的
 *        agentId 是任务 ID，既不该握有指挥权，也会让按 Bot 维度的限速每换一个任务就换一把新钥匙。
 *   W-b  systemPromptOverride：系统提示词追加 <proma-session-commanding> 用法与边界说明。
 *
 * 开关：PROMA_BOT_SESSION_TOOLS=0 → 两处都不生效（Bot 回到上游工具集）。
 * 依赖：proma-dev-patches.cjs 须含 __proma_getPiSessionTools__ / __proma_botSessionGuidance__
 *       （缺失时 W-a 安全跳过为 []，W-b 拼空串）。
 *
 * 用法：node patch-bot-session-tools.cjs <main.cjs>
 * 规范：锚点唯一才动手；幂等；改完必 node --check。
 */

const fs = require("fs");

const mainPath = process.argv[2];
if (!mainPath) {
  console.error("用法: node patch-bot-session-tools.cjs <main.cjs>");
  process.exit(2);
}

let failures = 0, applied = 0, skipped = 0;

function patchIdem(label, text, from, to, marker) {
  if (marker && text.includes(marker)) {
    console.log(`  · ${label}：已打过，跳过`);
    skipped += 1;
    return text;
  }
  const count = text.split(from).length - 1;
  if (count !== 1) {
    console.log(`  ✗ ${label}：锚点出现 ${count} 次（期望 1），未修改`);
    failures += 1;
    return text;
  }
  console.log(`  ✓ ${label}`);
  applied += 1;
  return text.replace(from, () => to);
}

/* ---- W-a：Bot 会话 customTools 追加会话指挥工具 ---- */
const W_A_FROM = [
  "  const guarded = deps.guardedTools?.(assertActive2) ?? [];",
  "  const customTools = [...deps.customTools ?? [], ...guarded];",
  "  const allowed2 = [...deps.allowTools ?? [], ...guarded.map((tool) => tool.name)];",
].join("\n");
const W_A_TO = [
  "  const guarded = deps.guardedTools?.(assertActive2) ?? [];",
  "  /* proma-patch:bot-session-tools */",
  "  const __botSessionTools = deps.purpose !== \"main\" || process.env.PROMA_BOT_SESSION_TOOLS === \"0\" || typeof global.__proma_getPiSessionTools__ !== \"function\" ? [] : (() => {",
  "    try {",
  "      return global.__proma_getPiSessionTools__(sdk, { assertActive: assertActive2, budgetKey: \"bot:\" + deps.ownerId + \":\" + deps.agentId });",
  "    } catch (e) {",
  "      console.warn(\"[bot] session tools inject failed:\", e instanceof Error ? e.message : String(e));",
  "      return [];",
  "    }",
  "  })();",
  "  const customTools = [...deps.customTools ?? [], ...guarded, ...__botSessionTools];",
  "  // pi SDK 的 tools 是白名单匹配器（createToolNameMatcher）：不在名单里的工具不激活。",
  "  // 上游给自带的受保护工具也把名字加进了白名单，这里同样处理——只进 customTools 不进白名单时，",
  "  // 工具注入成功但模型看不到（2026-12-15 真机实测：Bot 回答「工具清单里没有会话类工具」）。",
  "  const allowed2 = [...deps.allowTools ?? [], ...guarded.map((tool) => tool.name), ...__botSessionTools.map((tool) => tool.name)];",
].join("\n");

/* ---- W-b：系统提示词追加用法与边界 ---- */
const W_B_FROM = "  systemPromptOverride: () => `${deps.systemPrompt()}";
const W_B_TO = "  systemPromptOverride: () => `${deps.systemPrompt()}${deps.purpose === \"main\" && typeof global.__proma_botSessionGuidance__ === \"function\" ? global.__proma_botSessionGuidance__() : \"\"}";

let main = fs.readFileSync(mainPath, "utf-8");
console.log(`补丁 W（Bot 会话指挥）：${mainPath}`);
main = patchIdem("W-a openHostedPiSession 注入 session / remote-session 工具", main, W_A_FROM, W_A_TO, "/* proma-patch:bot-session-tools */");
main = patchIdem("W-b systemPromptOverride 追加用法指引", main, W_B_FROM, W_B_TO, "global.__proma_botSessionGuidance__()");

if (failures === 0) {
  fs.writeFileSync(mainPath, main, "utf-8");
  console.log(`  main.cjs 已写回（applied=${applied} skipped=${skipped}）`);
} else {
  console.error(`  ✗ main.cjs 有 ${failures} 处失败，未写回（保持原文件）`);
}
console.log(`补丁 W 结束：applied=${applied} skipped=${skipped} failures=${failures}`);
process.exit(failures === 0 ? 0 : 1);
