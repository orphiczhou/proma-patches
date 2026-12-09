#!/usr/bin/env node
"use strict";
/**
 * 补丁 T：修复「子会话在会话列表里完全不显示」
 *
 * 现象：pro / release（0.23.62 商业版）里，委派出来的子会话在侧栏完全看不到。
 *
 * 根因：商业版把「是否是子会话」硬绑在 sourceDelegationId 上：
 *   function Ute(e){return !!e.parentSessionId && !!e.sourceDelegationId}        // 是否委派子会话
 *   function LC(e,t){return e.filter(n => n.parentSessionId===t && !!n.sourceDelegationId)}  // 收集子会话
 *   function KLt(e,t){ ... i.sourceDelegationId && (i.parentSessionId && n.has(...) || ...) ... }  // 子孙集合
 *
 * 但库里大量会话只有 parentSessionId、没有 sourceDelegationId
 * （实测 pro: 662 个带父链的会话里 662 个 sourceDelegationId 都为空），
 * 于是这些会话既不作为 root 显示，也不被认成任何人的子会话 → 彻底消失。
 *
 * 修法：把判定放宽为「有 parentSessionId 即视为子会话」，其余依赖 sourceDelegationId
 * 只读用法的调用点（级联删除、递归祖先）自然跟着生效。
 *
 * ⚠️ 安全边界：只改渲染层。sourceDelegationId 在**主进程**里被
 * nanju-router-gate 用来豁免项目写权限（W19），这里绝不触碰那侧。
 *
 * 用法：
 *   node patch-delegated-child-visibility.cjs <renderer-assets-dir>
 *   （或直接传 index-*.js 文件路径）
 * 环境变量：
 *   PROMA_SKIP_T=1  跳过
 */

const fs = require("fs");
const path = require("path");

const target = process.argv[2];

if (!target) {
  console.error("用法: node patch-delegated-child-visibility.cjs <renderer-assets-dir | index-*.js>");
  process.exit(2);
}
if (process.env.PROMA_SKIP_T === "1") {
  console.log("  - 补丁 T 跳过（PROMA_SKIP_T=1）");
  process.exit(0);
}

let failures = 0;
let applied = 0;
let skipped = 0;

function applyIdem(label, text, from, to, marker) {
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
  return text.replace(from, to);
}

const PATCHES = [
  {
    label: "T1 Ute：有 parentSessionId 即视为子会话",
    from: "function Ute(e){return!!e.parentSessionId&&!!e.sourceDelegationId}",
    to: "function Ute(e){return!!e.parentSessionId}",
    marker: "function Ute(e){return!!e.parentSessionId}",
  },
  {
    label: "T2 LC：收集子会话不再要求 sourceDelegationId",
    from: "function LC(e,t){return e.filter(n=>n.parentSessionId===t&&!!n.sourceDelegationId)}",
    to: "function LC(e,t){return e.filter(n=>n.parentSessionId===t)}",
    marker: "function LC(e,t){return e.filter(n=>n.parentSessionId===t)}",
  },
  {
    label: "T4 SWe：子会话图标判定同样放宽",
    from: "const SWe=De(e=>new Set(e(In).filter(t=>!!t.sourceDelegationId).map(t=>t.id))",
    to: "const SWe=De(e=>new Set(e(In).filter(t=>!!t.parentSessionId).map(t=>t.id))",
    marker: "filter(t=>!!t.parentSessionId).map(t=>t.id)",
  },
  {
    label: "T3 KLt：子孙集合同样放宽（级联删除/祖先递归）",
    from: "i.sourceDelegationId&&(i.parentSessionId&&n.has(i.parentSessionId)||i.rootSessionId===t)",
    to: "(i.parentSessionId&&n.has(i.parentSessionId)||i.rootSessionId===t)",
    marker: "for(const i of e)n.has(i.id)||(i.parentSessionId&&n.has(i.parentSessionId)||i.rootSessionId===t)",
  },
];

/* ---- 解析目标文件 ---- */
let files = [];
if (fs.statSync(target).isDirectory()) {
  files = fs
    .readdirSync(target)
    .filter((f) => /^index-.*\.js$/.test(f))
    .map((f) => path.join(target, f));
} else {
  files = [target];
}

for (const file of files) {
  let src;
  try {
    src = fs.readFileSync(file, "utf-8");
  } catch {
    continue;
  }
  // 只处理含相关符号的文件
  if (!src.includes("function LC(e,t)")) continue;

  let out = src;
  for (const p of PATCHES) {
    out = applyIdem(`${p.label}（${path.basename(file)}）`, out, p.from, p.to, p.marker);
  }
  if (out !== src) {
    fs.writeFileSync(file, out, "utf-8");
    console.log(`  已写入: ${file}`);
  }
}

if (applied === 0 && skipped === 0 && failures === 0) {
  console.log("  ✗ 未找到含会话树收集逻辑的 bundle（版本不匹配？）");
  failures += 1;
}

console.log("");
console.log(`汇总：应用 ${applied} 处，跳过 ${skipped} 处，失败 ${failures} 处`);
if (failures > 0) {
  console.error("存在未匹配的补丁点。");
  process.exit(1);
}
console.log("补丁 T 就绪。");
