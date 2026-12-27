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
 * v0.24 (2026-12-15)：适配 0.25.6 —— 商业版重建后 minify 函数名变化，T1/T2/T4 改成「双版本候选」：
 *   T1  Ute → sne      T2  LC → DC       T4  SWe → tQe（selector 入参 In → Bn）
 *   T3（KLt 函数体内）两版文本相同，不变。
 *   规则：先试 0.23.62 旧串，0 次再试 0.25.6 新串；任一候选唯一命中即用该候选的替换文本（放宽语义相同）；
 *   所有候选都拿不到唯一才判失败。幂等 marker 也按候选各自匹配。
 *   文件定位：不再用 `function LC(e,t)` 挑文件（0.25.6 主包里另有同签名的 YAML 序列化函数 LC，会误入后报 0 次），
 *   改为「含任一补丁的任一版本锚点或 marker」才处理。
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

/**
 * 双版本锚点的幂等替换（v0.24）：candidates = [{ tag, from, to, marker? }]
 *   - 任一候选的 marker 已存在 → 视为已打过，跳过
 *   - 按顺序找「锚点恰好出现 1 次」的候选（旧版在前、新版在后），用它的 to 替换
 *   - 所有候选都拿不到唯一 → 失败（打印各候选的出现次数），不静默放过
 */
function applyIdemMulti(label, text, candidates) {
  const markers = [...new Set(candidates.map((c) => c.marker).filter(Boolean))];
  if (markers.some((mk) => text.includes(mk))) {
    console.log(`  · ${label}：已打过，跳过`);
    skipped += 1;
    return text;
  }
  const counts = candidates.map((c) => text.split(c.from).length - 1);
  const hit = counts.findIndex((n) => n === 1);
  if (hit >= 0) {
    const c = candidates[hit];
    console.log(`  ✓ ${label}${c.tag ? `（锚点 ${c.tag}）` : ""}`);
    applied += 1;
    return text.replace(c.from, () => c.to);
  }
  const detail = candidates.map((c, i) => `${c.tag || "锚点"} ${counts[i]}`).join(" / ");
  console.log(`  ✗ ${label}：锚点出现次数（期望 1）${detail}，未修改`);
  failures += 1;
  return text;
}

const PATCHES = [
  {
    label: "T1 Ute：有 parentSessionId 即视为子会话",
    candidates: [
      {
        tag: "0.23.62",
        from: "function Ute(e){return!!e.parentSessionId&&!!e.sourceDelegationId}",
        to: "function Ute(e){return!!e.parentSessionId}",
        marker: "function Ute(e){return!!e.parentSessionId}",
      },
      {
        tag: "0.25.6",
        from: "function sne(e){return!!e.parentSessionId&&!!e.sourceDelegationId}",
        to: "function sne(e){return!!e.parentSessionId}",
        marker: "function sne(e){return!!e.parentSessionId}",
      },
      {
        tag: "0.25.62",
        from: "function fne(e){return!!e.parentSessionId&&!!e.sourceDelegationId}",
        to: "function fne(e){return!!e.parentSessionId}",
        marker: "function fne(e){return!!e.parentSessionId}",
      },
    ],
  },
  {
    label: "T2 LC：收集子会话不再要求 sourceDelegationId",
    candidates: [
      {
        tag: "0.23.62",
        from: "function LC(e,t){return e.filter(n=>n.parentSessionId===t&&!!n.sourceDelegationId)}",
        to: "function LC(e,t){return e.filter(n=>n.parentSessionId===t)}",
        marker: "function LC(e,t){return e.filter(n=>n.parentSessionId===t)}",
      },
      {
        tag: "0.25.6",
        from: "function DC(e,t){return e.filter(n=>n.parentSessionId===t&&!!n.sourceDelegationId)}",
        to: "function DC(e,t){return e.filter(n=>n.parentSessionId===t)}",
        marker: "function DC(e,t){return e.filter(n=>n.parentSessionId===t)}",
      },
      {
        tag: "0.25.62",
        from: "function BC(e,t){return e.filter(n=>n.parentSessionId===t&&!!n.sourceDelegationId)}",
        to: "function BC(e,t){return e.filter(n=>n.parentSessionId===t)}",
        marker: "function BC(e,t){return e.filter(n=>n.parentSessionId===t)}",
      },
    ],
  },
  {
    label: "T4 SWe：子会话图标判定同样放宽",
    candidates: [
      {
        tag: "0.23.62",
        from: "const SWe=De(e=>new Set(e(In).filter(t=>!!t.sourceDelegationId).map(t=>t.id))",
        to: "const SWe=De(e=>new Set(e(In).filter(t=>!!t.parentSessionId).map(t=>t.id))",
        marker: "filter(t=>!!t.parentSessionId).map(t=>t.id)",
      },
      {
        tag: "0.25.6",
        from: "const tQe=De(e=>new Set(e(Bn).filter(t=>!!t.sourceDelegationId).map(t=>t.id))",
        to: "const tQe=De(e=>new Set(e(Bn).filter(t=>!!t.parentSessionId).map(t=>t.id))",
        marker: "filter(t=>!!t.parentSessionId).map(t=>t.id)",
      },
      {
        tag: "0.25.62",
        from: "const gQe=De(e=>new Set(e(Vn).filter(t=>!!t.sourceDelegationId).map(t=>t.id))",
        to: "const gQe=De(e=>new Set(e(Vn).filter(t=>!!t.parentSessionId).map(t=>t.id))",
        marker: "filter(t=>!!t.parentSessionId).map(t=>t.id)",
      },
    ],
  },
  {
    label: "T3 KLt：子孙集合同样放宽（级联删除/祖先递归）",
    from: "i.sourceDelegationId&&(i.parentSessionId&&n.has(i.parentSessionId)||i.rootSessionId===t)",
    to: "(i.parentSessionId&&n.has(i.parentSessionId)||i.rootSessionId===t)",
    marker: "for(const i of e)n.has(i.id)||(i.parentSessionId&&n.has(i.parentSessionId)||i.rootSessionId===t)",
  },
];

/** 把补丁描述统一成候选列表：单锚点（T3）与双版本（T1/T2/T4）走同一条路径 */
function candidatesOf(p) {
  return p.candidates ?? [{ tag: "", from: p.from, to: p.to, marker: p.marker }];
}

/** 文件是否含会话树收集逻辑：任一补丁的任一版本锚点或 marker 出现即算 */
function isRelevant(src) {
  return PATCHES.some((p) =>
    candidatesOf(p).some((c) => (c.marker && src.includes(c.marker)) || (src.split(c.from).length - 1) > 0)
  );
}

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
  // 只处理含会话树收集逻辑的文件（v0.24：不再用 function LC(e,t) 挑文件，见文件头说明）
  if (!isRelevant(src)) continue;

  let out = src;
  for (const p of PATCHES) {
    out = applyIdemMulti(`${p.label}（${path.basename(file)}）`, out, candidatesOf(p));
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
