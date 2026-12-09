#!/usr/bin/env node
"use strict";
/**
 * 补丁 R：恢复 OpenCode Go（opencode-go-openai）渠道
 * 补丁 S：Proma 官方渠道可关闭（与其它渠道一样）
 *
 * 背景（0.23.62 商业版主动移除）：
 *   1) channel-manager 的 isCommercialChannelAllowed() 把 opencode-go-openai 列入
 *      DISALLOWED_COMMERCIAL_PROVIDERS，且 baseUrl 不等于 PROVIDER_DEFAULT_URLS 里的空串
 *      → 加载时 purgeChannels 直接删除存量渠道（用户侧表现为"渠道凭空消失"）
 *   2) pi-model-registry 的 buildModel() 对该 provider 直接 throw「渠道已停用」
 *   3) normalizePiApi() 没有 opencode-go 分支 → 会 fallback 成 anthropic-messages（协议错）
 *   4) candidatePiProviders() 没有 opencode-go 分支 → 模型目录查不到
 *   5) renderer 的 nfn 供应商列表里没有它 → 添加渠道下拉里选不到
 *   6) 官方渠道 updateChannel 硬编码 enabled: true，UI 开关点了会被强行改回
 *
 * 本脚本用「精确字符串替换 + 出现次数校验」改写，任一处不匹配即报错退出，不静默放过。
 *
 * 用法：
 *   node patch-opencode-and-official.cjs <main.cjs> [renderer-assets-dir]
 */

const fs = require("fs");
const path = require("path");

const mainPath = process.argv[2];
const rendererDir = process.argv[3];

if (!mainPath) {
  console.error("用法: node patch-opencode-and-official.cjs <main.cjs> [renderer-assets-dir]");
  process.exit(2);
}

const SKIP = process.env.PROMA_SKIP_S_OFFICIAL === "1";
let failures = 0;

function patchOnce(label, text, from, to) {
  const count = text.split(from).length - 1;
  if (count !== 1) {
    console.log(`  ✗ ${label}：锚点出现 ${count} 次（期望 1），未修改`);
    failures += 1;
    return text;
  }
  console.log(`  ✓ ${label}`);
  return text.replace(from, to);
}

/**
 * 在指定函数体内做一次替换（锚点短、可能在别处重名时用）。
 * 先唯一定位函数签名，再在其后 limit 字符内替换首个匹配。
 */
function patchInFunction(label, text, fnSignature, from, to, limit = 4000) {
  const sigCount = text.split(fnSignature).length - 1;
  if (sigCount !== 1) {
    console.log(`  ✗ ${label}：函数签名出现 ${sigCount} 次（期望 1），未修改`);
    failures += 1;
    return text;
  }
  const start = text.indexOf(fnSignature);
  const head = text.slice(0, start);
  const tail = text.slice(start, start + limit);
  const inner = tail.split(from).length - 1;
  if (inner !== 1) {
    console.log(`  ✗ ${label}：函数体内锚点出现 ${inner} 次（期望 1），未修改`);
    failures += 1;
    return text;
  }
  console.log(`  ✓ ${label}`);
  return head + tail.replace(from, to) + text.slice(start + limit);
}

/* ------------------------------------------------------------------ */
/* 主进程 main.cjs                                                     */
/* ------------------------------------------------------------------ */
let main = fs.readFileSync(mainPath, "utf-8");
const mainOrig = main;

// R1: normalizePiApi —— OpenCode Go 是 OpenAI 协议（0.23.62 缺该分支 → 误判 anthropic-messages）
//   注：同样的 case 组合在 inferReasoningTransport 里也有一份，所以按函数体定位
main = patchInFunction(
  "R1 normalizePiApi: opencode-go-openai → openai-completions",
  main,
  "function normalizePiApi(provider, modelId, modelApiProtocol) {",
  '    case "qwen-token-plan":\n    case "custom":\n      return "openai-completions";',
  '    case "qwen-token-plan":\n    case "opencode-go-openai":\n    case "custom":\n      return "openai-completions";'
);

// R2: candidatePiProviders —— 指向 pi-ai 内置的 opencode-go 模型目录
main = patchOnce(
  "R2 candidatePiProviders: opencode-go-openai → ['opencode-go']",
  main,
  '    case "minimax":\n      return ["minimax", "minimax-cn"];',
  '    case "opencode-go-openai":\n      return ["opencode-go"];\n    case "minimax":\n      return ["minimax", "minimax-cn"];'
);

// R3: buildModel —— 移除「渠道已停用」硬拦截
main = patchOnce(
  "R3 buildModel: 移除 opencode-go 停用拦截",
  main,
  '  if (input.provider === "opencode-go-openai") {\n    throw new Error("OpenCode Go \\u6E20\\u9053\\u5DF2\\u505C\\u7528\\uFF0C\\u8BF7\\u9009\\u62E9\\u5176\\u4ED6\\u6E20\\u9053");\n  }\n',
  ''
);

// R4: isCommercialChannelAllowed —— 放行 OpenCode Go（否则加载时被 purge，保存时被 assert 拒绝）
main = patchOnce(
  "R4 isCommercialChannelAllowed: 放行 opencode-go-openai",
  main,
  'function isCommercialChannelAllowed(channel) {\n  if (channel.id === PROMA_OFFICIAL_CHANNEL_ID) {',
  'function isCommercialChannelAllowed(channel) {\n  if (channel.provider === "opencode-go-openai") return true;\n  if (channel.id === PROMA_OFFICIAL_CHANNEL_ID) {'
);

// S1: 官方渠道 enabled 硬编码 true → 尊重前端传入值
if (SKIP) {
  console.log("  - S1 跳过（PROMA_SKIP_S_OFFICIAL=1）");
} else {
  main = patchOnce(
    "S1 官方渠道可关闭（移除 enabled 硬编码 true）",
    main,
    '    // 官方渠道始终可用：即使旧客户端或异常调用请求关闭，也保持启用。\n    enabled: id === PROMA_OFFICIAL_CHANNEL_ID ? true : input.enabled ?? existing.enabled,',
    '    // [补丁 S] 官方渠道可关闭：与其它渠道一致，尊重前端传入的 enabled。\n    enabled: input.enabled ?? existing.enabled,'
  );
}

if (main !== mainOrig) {
  fs.writeFileSync(mainPath, main, "utf-8");
  console.log(`  主进程已写入: ${mainPath}`);
} else {
  console.log("  主进程无改动");
}

/* ------------------------------------------------------------------ */
/* 渲染层 renderer/assets/index-*.js                                    */
/* ------------------------------------------------------------------ */
if (rendererDir && fs.existsSync(rendererDir)) {
  const NFN_FROM =
    '["anthropic","openai","openai-responses","openai-codex","github-copilot","xai","deepseek","google","kimi-api","kimi-coding","zhipu","zhipu-coding","zhipu-coding-team","doubao-api","minimax","qwen","qwen-token-plan","xiaomi","xiaomi-token-plan"]';
  const NFN_TO =
    '["anthropic","openai","openai-responses","openai-codex","github-copilot","xai","deepseek","google","kimi-api","kimi-coding","opencode-go-openai","zhipu","zhipu-coding","zhipu-coding-team","doubao-api","minimax","qwen","qwen-token-plan","xiaomi","xiaomi-token-plan"]';

  const candidates = fs
    .readdirSync(rendererDir)
    .filter((f) => /^index-.*\.js$/.test(f))
    .map((f) => path.join(rendererDir, f));

  let patchedRenderer = 0;
  for (const file of candidates) {
    const src = fs.readFileSync(file, "utf-8");
    if (!src.includes(NFN_FROM)) continue;
    const count = src.split(NFN_FROM).length - 1;
    if (count !== 1) {
      console.log(`  ✗ R5 ${path.basename(file)}：供应商列表出现 ${count} 次（期望 1）`);
      failures += 1;
      continue;
    }
    fs.writeFileSync(file, src.replace(NFN_FROM, NFN_TO), "utf-8");
    console.log(`  ✓ R5 供应商下拉加入 OpenCode Go（${path.basename(file)}）`);
    patchedRenderer += 1;
  }
  if (patchedRenderer === 0) {
    console.log("  ✗ R5 渲染层：未找到含供应商列表的 index-*.js（可能已打过或版本不匹配）");
    failures += 1;
  }
} else if (rendererDir) {
  console.log(`  - 渲染层目录不存在，跳过: ${rendererDir}`);
}

console.log("");
if (failures > 0) {
  console.error(`补丁失败：${failures} 处未匹配。已修改的部分保留，请人工核对。`);
  process.exit(1);
}
console.log("补丁 R/S 全部应用成功。");
