#!/usr/bin/env node
"use strict";
/**
 * 补丁 R：恢复 OpenCode Go（opencode-go-openai）渠道
 * 补丁 S：Proma 官方渠道可关闭（与其它渠道一样）
 *
 * 背景（0.23.62 商业版主动移除）：
 *   1) channel-manager 的 isCommercialChannelAllowed() 把 opencode-go-openai 列入
 *      DISALLOWED_COMMERCIAL_PROVIDERS，且末尾还有 baseUrl === PROVIDER_DEFAULT_URLS[provider]
 *      校验，而该 provider 的默认值是空串 "" → 实际 baseUrl 恒不相等 → 恒 false
 *   2) 加载时 purgeChannels 用该判定过滤，false 的直接 splice 删掉（用户侧表现为"渠道凭空消失"）
 *   3) createChannel / updateChannel 走 assertCommercialChannelAllowed → 保存被拒
 *   4) buildModel() 对该 provider 直接 throw「渠道已停用」
 *   5) normalizePiApi() 无该分支 → fallback 成 anthropic-messages（协议错）
 *   6) candidatePiProviders() 无该分支 → 模型目录查不到
 *   7) fetchModels() 的 switch 无该分支 → 「拉取模型列表」报"不支持的供应商"
 *   8) renderer 的 nfn 供应商列表里没有它 → 添加渠道下拉里选不到
 *   9) updateChannel 把官方渠道 enabled 硬编码为 true → UI 开关点了会被改回
 *
 * 本脚本「精确字符串替换 + 出现次数校验」，且幂等：已打过的补丁按 marker 识别后跳过。
 * 任一处既未打过也未匹配 → 报错退出，不静默放过。
 *
 * 用法：
 *   node patch-opencode-and-official.cjs <main.cjs> [renderer-assets-dir]
 * 环境变量：
 *   PROMA_SKIP_S_OFFICIAL=1  跳过补丁 S（官方渠道保持不可关闭）
 */

const fs = require("fs");
const path = require("path");

const mainPath = process.argv[2];
const rendererDir = process.argv[3];
const skipS = process.env.PROMA_SKIP_S_OFFICIAL === "1";

if (!mainPath) {
  console.error("用法: node patch-opencode-and-official.cjs <main.cjs> [renderer-assets-dir]");
  process.exit(2);
}

let failures = 0;
let applied = 0;
let skipped = 0;

/** 幂等替换：marker 已存在 → 跳过；否则要求 from 唯一出现一次。
 *  absentIsApplied=true 时：marker 不在且 from 也找不到 → 视为已打过（用于「删除型」补丁；
 *  早期版本可能整段删掉未留 marker）。
 */
function patchIdem(label, text, from, to, marker, inFunction, absentIsApplied) {
  if (marker && text.includes(marker)) {
    console.log(`  · ${label}：已打过，跳过`);
    skipped += 1;
    return text;
  }

  let scopeStart = 0;
  let prefix = "";
  if (inFunction) {
    const sigCount = text.split(inFunction).length - 1;
    if (sigCount !== 1) {
      console.log(`  ✗ ${label}：函数签名出现 ${sigCount} 次（期望 1），未修改`);
      failures += 1;
      return text;
    }
    scopeStart = text.indexOf(inFunction);
    prefix = text.slice(0, scopeStart);
  }

  const body = inFunction ? text.slice(scopeStart, scopeStart + 4000) : text;
  const count = body.split(from).length - 1;

  if (count === 0 && absentIsApplied) {
    console.log(`  · ${label}：目标已不存在（早期版本已删除），跳过`);
    skipped += 1;
    return text;
  }
  if (count !== 1) {
    console.log(`  ✗ ${label}：锚点出现 ${count} 次（期望 1），未修改`);
    failures += 1;
    return text;
  }

  console.log(`  ✓ ${label}`);
  applied += 1;
  if (inFunction) {
    return prefix + body.replace(from, to) + text.slice(scopeStart + 4000);
  }
  return text.replace(from, to);
}

/* ------------------------------------------------------------------ */
/* 主进程 main.cjs                                                     */
/* ------------------------------------------------------------------ */
let main = fs.readFileSync(mainPath, "utf-8");

// R1: normalizePiApi —— OpenCode Go 是 OpenAI 协议（缺分支会误判 anthropic-messages）
//   注：同样 case 组合在 inferReasoningTransport 里也有一份，故按函数体定位
main = patchIdem(
  "R1 normalizePiApi: opencode-go-openai → openai-completions",
  main,
  '    case "qwen-token-plan":\n    case "custom":\n      return "openai-completions";',
  '    case "qwen-token-plan":\n    case "opencode-go-openai":\n    case "custom":\n      return "openai-completions";',
  'case "opencode-go-openai":\n    case "custom":',
  "function normalizePiApi(provider, modelId, modelApiProtocol) {"
);

// R2: candidatePiProviders —— 指向 pi-ai 内置的 opencode-go 模型目录
main = patchIdem(
  "R2 candidatePiProviders: opencode-go-openai → ['opencode-go']",
  main,
  '    case "minimax":\n      return ["minimax", "minimax-cn"];',
  '    case "opencode-go-openai":\n      return ["opencode-go"];\n    case "minimax":\n      return ["minimax", "minimax-cn"];',
  'case "opencode-go-openai":\n      return ["opencode-go"];'
);

// R3: buildModel —— 移除「渠道已停用」硬拦截（替换为注释标记，便于幂等识别）
main = patchIdem(
  "R3 buildModel: 移除 opencode-go 停用拦截",
  main,
  '  if (input.provider === "opencode-go-openai") {\n    throw new Error("OpenCode Go \\u6E20\\u9053\\u5DF2\\u505C\\u7528\\uFF0C\\u8BF7\\u9009\\u62E9\\u5176\\u4ED6\\u6E20\\u9053");\n  }\n',
  '  // [补丁 R3] OpenCode Go 停用拦截已移除\n',
  '[补丁 R3]',
  undefined,
  true   // 早期版本整段删除，无 marker → 视为已应用
);

// R4: isCommercialChannelAllowed —— 放行（否则加载时被 purge、保存时被 assert 拒绝）
main = patchIdem(
  "R4 isCommercialChannelAllowed: 放行 opencode-go-openai",
  main,
  'function isCommercialChannelAllowed(channel) {\n  if (channel.id === PROMA_OFFICIAL_CHANNEL_ID) {',
  'function isCommercialChannelAllowed(channel) {\n  if (channel.provider === "opencode-go-openai") return true;\n  if (channel.id === PROMA_OFFICIAL_CHANNEL_ID) {',
  'if (channel.provider === "opencode-go-openai") return true;'
);

// R6: fetchModels —— 否则「拉取模型列表」报"不支持的供应商"
main = patchIdem(
  "R6 fetchModels: opencode-go-openai 走 OpenAI 兼容拉取",
  main,
  '      case "custom":\n        return await fetchOpenAICompatibleModels(input.baseUrl, input.apiKey, provider);',
  '      case "opencode-go-openai":\n      case "custom":\n        return await fetchOpenAICompatibleModels(input.baseUrl, input.apiKey, provider);',
  'case "opencode-go-openai":\n      case "custom":\n        return await fetchOpenAICompatibleModels'
);

// S: 官方渠道 enabled 硬编码 true → 尊重前端传入值
if (skipS) {
  console.log("  - S 跳过（PROMA_SKIP_S_OFFICIAL=1）");
} else {
  main = patchIdem(
    "S 官方渠道可关闭（移除 enabled 硬编码 true）",
    main,
    '    // 官方渠道始终可用：即使旧客户端或异常调用请求关闭，也保持启用。\n    enabled: id === PROMA_OFFICIAL_CHANNEL_ID ? true : input.enabled ?? existing.enabled,',
    '    // [补丁 S] 官方渠道可关闭：与其它渠道一致，尊重前端传入的 enabled。\n    enabled: input.enabled ?? existing.enabled,',
    '[补丁 S] 官方渠道可关闭'
  );
}

if (applied > 0) {
  fs.writeFileSync(mainPath, main, "utf-8");
  console.log(`  主进程已写入（应用 ${applied} 处）: ${mainPath}`);
} else {
  console.log("  主进程无改动");
}

/* ------------------------------------------------------------------ */
/* 渲染层 renderer/assets/index-*.js                                    */
/* ------------------------------------------------------------------ */
const NFN_FROM =
  '["anthropic","openai","openai-responses","openai-codex","github-copilot","xai","deepseek","google","kimi-api","kimi-coding","zhipu","zhipu-coding","zhipu-coding-team","doubao-api","minimax","qwen","qwen-token-plan","xiaomi","xiaomi-token-plan"]';
const NFN_TO =
  '["anthropic","openai","openai-responses","openai-codex","github-copilot","xai","deepseek","google","kimi-api","kimi-coding","opencode-go-openai","zhipu","zhipu-coding","zhipu-coding-team","doubao-api","minimax","qwen","qwen-token-plan","xiaomi","xiaomi-token-plan"]';

if (rendererDir && fs.existsSync(rendererDir)) {
  const files = fs
    .readdirSync(rendererDir)
    .filter((f) => /^index-.*\.js$/.test(f))
    .map((f) => path.join(rendererDir, f));

  let hit = 0;
  for (const file of files) {
    const src = fs.readFileSync(file, "utf-8");
    if (src.includes(NFN_TO)) {
      console.log(`  · R5：已打过，跳过（${path.basename(file)}）`);
      skipped += 1;
      hit += 1;
      continue;
    }
    if (!src.includes(NFN_FROM)) continue;
    const count = src.split(NFN_FROM).length - 1;
    if (count !== 1) {
      console.log(`  ✗ R5 ${path.basename(file)}：供应商列表出现 ${count} 次（期望 1）`);
      failures += 1;
      continue;
    }
    fs.writeFileSync(file, src.replace(NFN_FROM, NFN_TO), "utf-8");
    console.log(`  ✓ R5 供应商下拉加入 OpenCode Go（${path.basename(file)}）`);
    applied += 1;
    hit += 1;
  }
  if (hit === 0) {
    console.log("  ✗ R5 渲染层：未找到含供应商列表的 index-*.js（版本不匹配？）");
    failures += 1;
  }
} else if (rendererDir) {
  console.log(`  - 渲染层目录不存在，跳过: ${rendererDir}`);
}

console.log("");
console.log(`汇总：应用 ${applied} 处，跳过 ${skipped} 处（已打过），失败 ${failures} 处`);
if (failures > 0) {
  console.error("存在未匹配的补丁点，请人工核对上方明细。");
  process.exit(1);
}
console.log("补丁 R/S 就绪。");
