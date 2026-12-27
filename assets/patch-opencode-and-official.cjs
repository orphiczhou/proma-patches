#!/usr/bin/env node
"use strict";
/**
 * 补丁 R：恢复 OpenCode Go（opencode-go-openai）渠道
 * 补丁 S：Proma 官方渠道可关闭
 *
 * 0.23.62 商业版对 OpenCode Go 做了 9 处封禁 + 1 处官方渠道硬编码：
 *   主进程
 *     R1 normalizePiApi        缺分支 → 误判 anthropic-messages（协议错）
 *     R2 candidatePiProviders  缺分支 → 模型目录查不到
 *     R3 buildModel            直接 throw「渠道已停用」
 *     R4 isCommercialChannelAllowed  黑名单 + baseUrl 必须等于默认值 → 加载时 purge 删渠道、保存被拒
 *     R6 fetchModels           switch 缺分支 → 「拉取模型列表」报不支持的供应商
 *     R7 PROVIDER_DEFAULT_URLS 该 provider 的默认值是空串 → UI 地址空白、且「测试/拉取模型」
 *                              都要求 baseUrl 非空（`!Ut && !f.trim()` 直接 return，点了没反应）
 *     R8 testChannelDirect     switch 缺分支 → 「测试」报不支持的供应商
 *   agent-runtime.cjs（会话运行时的独立打包，模型构建在这里，不在 main.cjs！）
 *     R1 normalizePiApi / R2 candidatePiProviders / R3 buildModel —— 同样要打
 *     这是「渠道配置里测试通过、但会话里仍报『渠道已停用』」的真正原因：
 *     main.cjs 只管渠道管理与测试，Agent 会话跑在 utility 进程的 agent-runtime.cjs
 *   渲染层
 *     R5 供应商下拉 nfn        列表里删掉了该 provider → 选不到
 *     R9 moe 默认地址表        同样是空串 → 表单里地址空白
 *     R10 baseUrl 初始化       已有渠道 baseUrl="" 时不会回退到默认值 → 测试/拉取模型持续无效
 *     S1 主进程 enabled 硬编码 官方渠道强制 enabled:true → UI 开关点了被改回
 *     S2 渲染层条件            `const i=e.id===cs,s=i||e.enabled` 恒真 + 开关渲染带 `!i &&`
 *                             → 官方渠道卡片永远显示"已启用"且根本没有开关
 *
 * 设计：
 *   - 精确字符串替换，锚点必须唯一；不唯一则报错退出，不静默放过
 *   - 幂等：每处带 marker，已打过则跳过；「删除型」补丁支持"锚点已消失即视为已应用"
 *   - 不删 DISALLOWED_COMMERCIAL_PROVIDERS 成员：删了仍会撞 baseUrl===默认值(空串) 那条判断
 *
 * v0.24 (2026-12-15)：适配 0.25.6 —— 商业版重建后 minify 变量名变化，3 个锚点改成「双版本候选」：
 *   S1  updateChannel 的渠道 id 形参：id → id2（input/existing/official 常量均未变，替换文本相同）
 *   R10 渲染层默认地址表变量：moe → Aoe（同一张表，R9 仍打它；函数 ihn 的 useState 初值）
 *   S2a 渲染层官方渠道常量：cs → is（const is="proma-official"）
 *   规则：先试 0.23.62 旧串，0 次再试 0.25.6 新串；任一候选唯一命中即用该候选的替换文本；
 *   所有候选都拿不到唯一（0 次或多次）才判失败。幂等 marker 也按候选各自匹配。
 *   0.25.6 的 renderer/assets 下有 20+ 个 index-*.js 分包，脚本对每个 index-*.js 都尝试、命中即改
 *   （渠道设置代码在主包 index-B5yXCvJP.js，但不按文件名硬编码）。
 *
 * 用法：
 *   node patch-opencode-and-official.cjs <main.cjs> [renderer-assets-dir] [agent-runtime.cjs]
 *   省略第 4 参时自动探测 main.cjs 同目录下的 agent-runtime.cjs
 * 环境变量：
 *   PROMA_SKIP_S_OFFICIAL=1  跳过补丁 S（官方渠道保持不可关闭）
 */

const fs = require("fs");
const path = require("path");

const OPENCODE_BASE_URL = "https://opencode.ai/zen/go/v1";

const mainPath = process.argv[2];
const rendererDir = process.argv[3];
let runtimePath = process.argv[4];
if (!runtimePath) {
  const guess = path.join(path.dirname(mainPath || "."), "agent-runtime.cjs");
  if (fs.existsSync(guess)) runtimePath = guess;
}
const skipS = process.env.PROMA_SKIP_S_OFFICIAL === "1";

if (!mainPath) {
  console.error("用法: node patch-opencode-and-official.cjs <main.cjs> [renderer-assets-dir]");
  process.exit(2);
}

let failures = 0;
let applied = 0;
let skipped = 0;

/**
 * 幂等替换。
 *  marker            已存在 → 视为已打过，跳过
 *  absentIsApplied   from 找不到时，视为「早期版本已删除」，跳过而非报错
 */
function patchIdem(label, text, from, to, opts = {}) {
  const { marker, inFunction, absentIsApplied } = opts;

  if (marker && text.includes(marker)) {
    console.log(`  · ${label}：已打过，跳过`);
    skipped += 1;
    return text;
  }

  if (inFunction) {
    const sigCount = text.split(inFunction).length - 1;
    if (sigCount !== 1) {
      console.log(`  ✗ ${label}：函数签名出现 ${sigCount} 次（期望 1），未修改`);
      failures += 1;
      return text;
    }
    const start = text.indexOf(inFunction);
    const head = text.slice(0, start);
    const tail = text.slice(start, start + 4000);
    const count = tail.split(from).length - 1;
    if (count === 0 && absentIsApplied) {
      console.log(`  · ${label}：目标已不存在（早期版本已删除），跳过`);
      skipped += 1;
      return text;
    }
    if (count !== 1) {
      console.log(`  ✗ ${label}：函数体内锚点出现 ${count} 次（期望 1），未修改`);
      failures += 1;
      return text;
    }
    console.log(`  ✓ ${label}`);
    applied += 1;
    return head + tail.replace(from, to) + text.slice(start + 4000);
  }

  const count = text.split(from).length - 1;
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
  return text.replace(from, to);
}

/**
 * 双版本锚点的幂等替换（v0.24）：candidates = [{ tag, from, to, marker? }]
 *   - 任一候选的 marker 已存在 → 视为已打过，跳过
 *   - 按顺序找「锚点恰好出现 1 次」的候选（旧版在前、新版在后），用它的 to 替换
 *   - 所有候选都拿不到唯一 → 失败（打印各候选的出现次数），不静默放过
 *   - absentIsApplied：所有候选都是 0 次 → 视为「早期版本已删除」，跳过
 */
function patchIdemMulti(label, text, candidates, opts = {}) {
  const markers = [...new Set(candidates.map((c) => c.marker ?? opts.marker).filter(Boolean))];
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
  if (opts.absentIsApplied && counts.every((n) => n === 0)) {
    console.log(`  · ${label}：目标已不存在（早期版本已删除），跳过`);
    skipped += 1;
    return text;
  }
  const detail = candidates.map((c, i) => `${c.tag || "锚点"} ${counts[i]}`).join(" / ");
  console.log(`  ✗ ${label}：锚点出现次数（期望 1）${detail}，未修改`);
  failures += 1;
  return text;
}

/* ================================================================== */
/* 主进程 main.cjs                                                     */
/* ================================================================== */
let main = fs.readFileSync(mainPath, "utf-8");
const mainBefore = main;

/**
 * 模型构建路径的补丁（R1/R2/R3）。
 * 必须同时打到 main.cjs 与 agent-runtime.cjs：
 * 前者是主进程（渠道管理/测试），后者是 utility 进程（真正跑 Agent 会话）。
 * 只打 main 会出现「配置里测试通过，会话里仍报渠道已停用」。
 */
function applyModelPatches(labelPrefix, text) {
// R1: normalizePiApi —— OpenCode Go 是 OpenAI 协议
//   注：同样 case 组合在 inferReasoningTransport 里也有一份，故按函数体定位
text = patchIdem(
  "R1 normalizePiApi: opencode-go-openai → openai-completions",
  text,
  '    case "qwen-token-plan":\n    case "custom":\n      return "openai-completions";',
  '    case "qwen-token-plan":\n    case "opencode-go-openai":\n    case "custom":\n      return "openai-completions";',
  { marker: 'case "opencode-go-openai":\n    case "custom":', inFunction: "function normalizePiApi(provider, modelId, modelApiProtocol) {" }
);

// R2: candidatePiProviders —— 指向 pi-ai 内置的 opencode-go 模型目录
text = patchIdem(
  "R2 candidatePiProviders: opencode-go-openai → ['opencode-go']",
  text,
  '    case "minimax":\n      return ["minimax", "minimax-cn"];',
  '    case "opencode-go-openai":\n      return ["opencode-go"];\n    case "minimax":\n      return ["minimax", "minimax-cn"];',
  { marker: 'case "opencode-go-openai":\n      return ["opencode-go"];' }
);

// R3: buildModel —— 移除「渠道已停用」硬拦截
text = patchIdem(
  "R3 buildModel: 移除 opencode-go 停用拦截",
  text,
  '  if (input.provider === "opencode-go-openai") {\n    throw new Error("OpenCode Go \\u6E20\\u9053\\u5DF2\\u505C\\u7528\\uFF0C\\u8BF7\\u9009\\u62E9\\u5176\\u4ED6\\u6E20\\u9053");\n  }\n',
  '  // [补丁 R3] OpenCode Go 停用拦截已移除\n',
  { marker: "[补丁 R3]", absentIsApplied: true }
);

  return text;
}

console.log("[main.cjs] 模型构建路径（R1/R2/R3）");
main = applyModelPatches("[main]", main);

// R4: isCommercialChannelAllowed —— 放行（否则加载时被 purge、保存时被 assert 拒绝）
main = patchIdem(
  "R4 isCommercialChannelAllowed: 放行 opencode-go-openai",
  main,
  'function isCommercialChannelAllowed(channel) {\n  if (channel.id === PROMA_OFFICIAL_CHANNEL_ID) {',
  'function isCommercialChannelAllowed(channel) {\n  if (channel.provider === "opencode-go-openai") return true;\n  if (channel.id === PROMA_OFFICIAL_CHANNEL_ID) {',
  { marker: 'if (channel.provider === "opencode-go-openai") return true;' }
);

// R6: fetchModels —— 否则「拉取模型列表」报"不支持的供应商"
main = patchIdem(
  "R6 fetchModels: opencode-go-openai 走 OpenAI 兼容拉取",
  main,
  '      case "custom":\n        return await fetchOpenAICompatibleModels(input.baseUrl, input.apiKey, provider);',
  '      case "opencode-go-openai":\n      case "custom":\n        return await fetchOpenAICompatibleModels(input.baseUrl, input.apiKey, provider);',
  { marker: 'case "opencode-go-openai":\n      case "custom":\n        return await fetchOpenAICompatibleModels' }
);

// R7: PROVIDER_DEFAULT_URLS —— 该 provider 默认值是空串，导致 UI 地址空白 + 测试/拉取被前置条件短路
main = patchIdem(
  `R7 PROVIDER_DEFAULT_URLS: opencode-go-openai → ${OPENCODE_BASE_URL}`,
  main,
  '      "opencode-go-openai": "",',
  `      "opencode-go-openai": "${OPENCODE_BASE_URL}",`,
  { marker: `"opencode-go-openai": "${OPENCODE_BASE_URL}",` }
);

// R8: testChannelDirect —— 否则「测试」报"不支持的供应商"
main = patchIdem(
  "R8 testChannelDirect: opencode-go-openai 走 OpenAI 兼容测试",
  main,
  '      case "custom":\n        return await testOpenAICompatible(input.baseUrl, input.apiKey, provider);',
  '      case "opencode-go-openai":\n      case "custom":\n        return await testOpenAICompatible(input.baseUrl, input.apiKey, provider);',
  { marker: 'case "opencode-go-openai":\n      case "custom":\n        return await testOpenAICompatible' }
);

// R11: decryptKey —— 去掉 API Key 首尾空白
//   粘贴时极易带上前导/尾随空格。pi SDK 用 fetch/undici 发请求，不会 trim，
//   于是 `Authorization: Bearer  oc_sk_xxx` 变成双空格，服务端把 token 解析成空串
//   → 401「requires an API key」。这是「配置里测试通过、会话里 401」的真正原因
//   （测试走 Node http，会自行 trim）。
main = patchIdem(
  "R11 decryptKey: 去掉 API Key 首尾空白",
  main,
  '    return import_electron12.safeStorage.decryptString(buffer);',
  '    return import_electron12.safeStorage.decryptString(buffer).trim();',
  { marker: 'decryptString(buffer).trim()' }
);

main = patchIdem(
  "R11b decryptKey: 明文分支同样 trim",
  main,
  'function decryptKey(encryptedKey) {\n  if (!import_electron12.safeStorage.isEncryptionAvailable()) {\n    return encryptedKey;\n  }',
  'function decryptKey(encryptedKey) {\n  if (!import_electron12.safeStorage.isEncryptionAvailable()) {\n    return typeof encryptedKey === "string" ? encryptedKey.trim() : encryptedKey;\n  }',
  { marker: 'typeof encryptedKey === "string" ? encryptedKey.trim()' }
);

// R12 (v0.26, 2026-12-27): OpenCode Go 渠道自愈——release 与原版共用 ~/.proma，原版每次 readConfig 都会把
//   opencode-go-openai purge 掉（连 apiKey）。钩子本体在 proma-dev-patches.cjs 的 __promaOpenCodeSelfHeal__，
//   这里只在 main.cjs 接三处：readConfig（heal）/ writeConfig（capture）/ deleteChannel（forget）。
//   开关 PROMA_OPENCODE_SELFHEAL=0。冒烟 assets/smoke-opencode-selfheal.cjs。
main = patchIdem(
  "R12a readConfig: OpenCode Go 缺失时从快照补回",
  main,
  '    if (removed.length > 0) {\n      recordChannelRemovalNotice(removed);\n    }\n    return migratedConfig;',
  [
    '    /* proma-patch:opencode-selfheal-read */',
    '    try {',
    '      const __heal = global.__promaOpenCodeSelfHeal__ ? global.__promaOpenCodeSelfHeal__.heal(migratedConfig.channels) : null;',
    '      if (__heal && __heal.healed) {',
    '        migratedConfig.channels = __heal.channels;',
    '        writeConfig(migratedConfig);',
    '        console.warn("[proma-patch] OpenCode Go \\u6E20\\u9053\\u5DF2\\u4ECE\\u5FEB\\u7167\\u6062\\u590D");',
    '      }',
    '    } catch (e) {',
    '      console.warn("[proma-patch] opencode self-heal failed:", e && e.message);',
    '    }',
    '    if (removed.length > 0) {',
    '      recordChannelRemovalNotice(removed);',
    '    }',
    '    return migratedConfig;',
  ].join('\n'),
  { marker: '/* proma-patch:opencode-selfheal-read */' }
);

main = patchIdem(
  "R12b writeConfig: OpenCode Go 在场时更新快照",
  main,
  'function writeConfig(config2) {\n  const configPath = getChannelsPath();',
  [
    'function writeConfig(config2) {',
    '  /* proma-patch:opencode-selfheal-write */',
    '  try { if (global.__promaOpenCodeSelfHeal__) global.__promaOpenCodeSelfHeal__.capture(config2.channels); } catch (e) { console.warn("[proma-patch] opencode self-heal capture failed:", e && e.message); }',
    '  const configPath = getChannelsPath();',
  ].join('\n'),
  { marker: '/* proma-patch:opencode-selfheal-write */' }
);

main = patchIdem(
  "R12c deleteChannel: 用户主动删除时清掉快照",
  main,
  '  const removed = config2.channels.splice(index2, 1)[0];\n  writeConfig(config2);',
  [
    '  const removed = config2.channels.splice(index2, 1)[0];',
    '  /* proma-patch:opencode-selfheal-delete */',
    '  try { if (global.__promaOpenCodeSelfHeal__) global.__promaOpenCodeSelfHeal__.forget(removed); } catch (e) { console.warn("[proma-patch] opencode self-heal forget failed:", e && e.message); }',
    '  writeConfig(config2);',
  ].join('\n'),
  { marker: '/* proma-patch:opencode-selfheal-delete */' }
);

// S1: 官方渠道 enabled 硬编码 true → 尊重前端传入值
if (skipS) {
  console.log("  - S1 跳过（PROMA_SKIP_S_OFFICIAL=1）");
} else {
  // v0.24：0.23.62 的 updateChannel 用 id，0.25.6 改名为 id2；替换文本两版相同
  main = patchIdemMulti(
    "S1 官方渠道可关闭（移除 enabled 硬编码 true）",
    main,
    [
      {
        tag: "0.23.62",
        from: '    // 官方渠道始终可用：即使旧客户端或异常调用请求关闭，也保持启用。\n    enabled: id === PROMA_OFFICIAL_CHANNEL_ID ? true : input.enabled ?? existing.enabled,',
        to: '    // [补丁 S] 官方渠道可关闭：与其它渠道一致，尊重前端传入的 enabled。\n    enabled: input.enabled ?? existing.enabled,',
      },
      {
        tag: "0.25.6",
        from: '    // 官方渠道始终可用：即使旧客户端或异常调用请求关闭，也保持启用。\n    enabled: id2 === PROMA_OFFICIAL_CHANNEL_ID ? true : input.enabled ?? existing.enabled,',
        to: '    // [补丁 S] 官方渠道可关闭：与其它渠道一致，尊重前端传入的 enabled。\n    enabled: input.enabled ?? existing.enabled,',
      },
      {
        tag: "0.25.62",
        from: '    // 官方渠道始终可用：即使旧客户端或异常调用请求关闭，也保持启用。\n    enabled: id3 === PROMA_OFFICIAL_CHANNEL_ID ? true : input.enabled ?? existing.enabled,',
        to: '    // [补丁 S] 官方渠道可关闭：与其它渠道一致，尊重前端传入的 enabled。\n    enabled: input.enabled ?? existing.enabled,',
      },
    ],
    { marker: "[补丁 S] 官方渠道可关闭" }
  );
}

// S3: readConfig —— 每次读盘都强制把官方渠道 enabled 改回 true（并写回磁盘）
//   这是「关了又被恢复」的真正原因：updateChannel 写入 false 后，下一次 listChannels 读盘就被这里改回 true。
if (skipS) {
  console.log("  - S3 跳过（PROMA_SKIP_S_OFFICIAL=1）");
} else {
  main = patchIdem(
    "S3 readConfig: 不再强制启用官方渠道",
    main,
    "    const officialChannel = migratedConfig.channels.find((channel) => channel.id === PROMA_OFFICIAL_CHANNEL_ID);\n    const officialEnabledFixed = Boolean(officialChannel && !officialChannel.enabled);\n    if (officialChannel && !officialChannel.enabled) {\n      officialChannel.enabled = true;\n    }",
    "    // [补丁 S] 不再强制启用官方渠道（尊重用户关闭）\n    const officialChannel = migratedConfig.channels.find((channel) => channel.id === PROMA_OFFICIAL_CHANNEL_ID);\n    const officialEnabledFixed = false;",
    { marker: "[补丁 S] 不再强制启用官方渠道" }
  );
}

if (main !== mainBefore) {
  fs.writeFileSync(mainPath, main, "utf-8");
  console.log(`  主进程已写入: ${mainPath}`);
} else {
  console.log("  主进程无改动");
}

/* ================================================================== */
/* Agent 运行时 agent-runtime.cjs（utility 进程，真正跑会话）           */
/* ================================================================== */
if (!runtimePath || !fs.existsSync(runtimePath)) {
  console.log(`  - agent-runtime.cjs 未找到，跳过（会话仍会报「渠道已停用」）: ${runtimePath ?? "(未指定)"}`);
} else {
  console.log("");
  console.log("[agent-runtime.cjs] 模型构建路径（R1/R2/R3）");
  const runtimeBefore = fs.readFileSync(runtimePath, "utf-8");
  const runtimeAfter = applyModelPatches("[runtime]", runtimeBefore);
  if (runtimeAfter !== runtimeBefore) {
    fs.writeFileSync(runtimePath, runtimeAfter, "utf-8");
    console.log(`  运行时已写入: ${runtimePath}`);
  } else {
    console.log("  运行时无改动");
  }
}

/* ================================================================== */
/* 渲染层 renderer/assets/index-*.js                                    */
/* ================================================================== */
if (!rendererDir || !fs.existsSync(rendererDir)) {
  if (rendererDir) console.log(`  - 渲染层目录不存在，跳过: ${rendererDir}`);
} else {
  const files = fs
    .readdirSync(rendererDir)
    .filter((f) => /^index-.*\.js$/.test(f))
    .map((f) => path.join(rendererDir, f));

  const rendererPatches = [
    {
      label: "R5 供应商下拉加入 OpenCode Go",
      from: '["anthropic","openai","openai-responses","openai-codex","github-copilot","xai","deepseek","google","kimi-api","kimi-coding","zhipu","zhipu-coding","zhipu-coding-team","doubao-api","minimax","qwen","qwen-token-plan","xiaomi","xiaomi-token-plan"]',
      to: '["anthropic","openai","openai-responses","openai-codex","github-copilot","xai","deepseek","google","kimi-api","kimi-coding","opencode-go-openai","zhipu","zhipu-coding","zhipu-coding-team","doubao-api","minimax","qwen","qwen-token-plan","xiaomi","xiaomi-token-plan"]',
      marker: '"kimi-coding","opencode-go-openai"',
    },
    {
      label: "R9 渲染层默认地址表加入 OpenCode Go URL",
      from: '"opencode-go-openai":""',
      to: `"opencode-go-openai":"${OPENCODE_BASE_URL}"`,
      marker: `"opencode-go-openai":"${OPENCODE_BASE_URL}"`,
    },
    {
      label: "R10 baseUrl 初始化：空串回退到 provider 默认地址",
      // v0.24：默认地址表变量 0.23.62 叫 moe，0.25.6 改名为 Aoe（同一张表，R9 仍打它）
      candidates: [
        {
          tag: "0.23.62",
          from: '[f,h]=m.useState((e==null?void 0:e.baseUrl)??moe.anthropic)',
          to: '[f,h]=m.useState((e==null?void 0:e.baseUrl)||moe[(e==null?void 0:e.provider)??"anthropic"]||moe.anthropic)',
          marker: 'moe[(e==null?void 0:e.provider)??"anthropic"]',
        },
        {
          tag: "0.25.6",
          from: '[f,h]=m.useState((e==null?void 0:e.baseUrl)??Aoe.anthropic)',
          to: '[f,h]=m.useState((e==null?void 0:e.baseUrl)||Aoe[(e==null?void 0:e.provider)??"anthropic"]||Aoe.anthropic)',
          marker: 'Aoe[(e==null?void 0:e.provider)??"anthropic"]',
        },
        {
          tag: "0.25.62",
          from: '[f,h]=m.useState((e==null?void 0:e.baseUrl)??Doe.anthropic)',
          to: '[f,h]=m.useState((e==null?void 0:e.baseUrl)||Doe[(e==null?void 0:e.provider)??"anthropic"]||Doe.anthropic)',
          marker: 'Doe[(e==null?void 0:e.provider)??"anthropic"]',
        },
      ],
    },
  ];

  if (!skipS) {
    rendererPatches.push(
      {
        label: "S2a 官方渠道卡片不再恒显已启用",
        // v0.24：官方渠道常量 0.23.62 叫 cs，0.25.6 改名为 is（const is="proma-official"）
        candidates: [
          {
            tag: "0.23.62",
            from: "const i=e.id===cs,s=i||e.enabled,o=i?e.agentModels??e.models:e.models",
            to: "const i=e.id===cs,s=e.enabled,o=i?e.agentModels??e.models:e.models",
            marker: "const i=e.id===cs,s=e.enabled,",
          },
          {
            tag: "0.25.6",
            from: "const i=e.id===is,s=i||e.enabled,o=i?e.agentModels??e.models:e.models",
            to: "const i=e.id===is,s=e.enabled,o=i?e.agentModels??e.models:e.models",
            marker: "const i=e.id===is,s=e.enabled,",
          },
          {
            tag: "0.25.62",
            from: "const i=e.id===rs,s=i||e.enabled,o=i?e.agentModels??e.models:e.models",
            to: "const i=e.id===rs,s=e.enabled,o=i?e.agentModels??e.models:e.models",
            marker: "const i=e.id===rs,s=e.enabled,",
          },
        ],
      },
      {
        label: "S2b 官方渠道显示开关（移除 !i && 条件）",
        from: '!i&&l.jsx("div",{className:"absolute right-3 top-3.5"',
        to: 'l.jsx("div",{className:"absolute right-3 top-3.5"',
        marker: null,
        absentIsApplied: true,
      }
    );
  } else {
    console.log("  - S2a/S2b 跳过（PROMA_SKIP_S_OFFICIAL=1）");
  }

  for (const p of rendererPatches) {
    // 统一成候选列表：单锚点补丁（R5/R9/S2b）与双版本补丁（R10/S2a）走同一条路径
    const cands = p.candidates ?? [{ tag: "", from: p.from, to: p.to, marker: p.marker }];
    // 先挑出与该补丁相关的文件：含任一候选的已应用 marker 或含任一版本的待替换锚点
    //   （0.25.6 有 20+ 个 index-*.js 分包，这里对每个文件都判断，命中即改，不挑第一个）
    const candidates = files.filter((file) => {
      const src = fs.readFileSync(file, "utf-8");
      if (cands.some((c) => c.marker && src.includes(c.marker))) return true;
      return cands.some((c) => (src.split(c.from).length - 1) > 0);
    });

    if (candidates.length === 0) {
      if (p.absentIsApplied) {
        console.log(`  · ${p.label}：目标已不存在（早期版本已删除），跳过`);
        skipped += 1;
      } else {
        console.log(`  ✗ ${p.label}：没有 index-*.js 命中（可能版本不匹配）`);
        failures += 1;
      }
      continue;
    }

    for (const file of candidates) {
      const src = fs.readFileSync(file, "utf-8");
      const result = patchIdemMulti(`${p.label}（${path.basename(file)}）`, src, cands, {
        absentIsApplied: p.absentIsApplied,
      });
      if (result !== src) fs.writeFileSync(file, result, "utf-8");
    }
  }
}

console.log("");
console.log(`汇总：应用 ${applied} 处，跳过 ${skipped} 处（已打过/已删除），失败 ${failures} 处`);
if (failures > 0) {
  console.error("存在未匹配的补丁点，请人工核对上方明细。");
  process.exit(1);
}
console.log("补丁 R/S 就绪。");
