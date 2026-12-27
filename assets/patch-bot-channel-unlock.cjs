#!/usr/bin/env node
"use strict";
/**
 * 补丁 V：BOT 渠道解绑 —— 让 Proma Bot 能使用用户自己的渠道（OpenCode Go / custom 等）
 *
 * 0.25.6 商业版的 Bot 不走普通 Agent 的模型链路（channels.json → createAgentSession → buildModel），
 * 而是用独立的「模型路由」BotModelRoute：
 *     {provider:"proma"}                                     官方（登录 systemKey → api.proma.cool）
 *     {provider:"openai-codex",channelId,modelId,speed}      ChatGPT 订阅（且仅特定登录账号可用）
 * canConfigureBotModels() 对普通用户恒 false → 路由被改写成官方 → 套餐/积分门禁 → 官方接口。
 * 所以补丁 R（渠道层，让 OpenCode 渠道存在）对 Bot 完全无效，必须单独打本补丁。
 *
 * 本补丁新增第三种路由形态「用户渠道」：{provider:<渠道provider>, channelId, modelId}
 * 判定：__promaIsBotChannelRoute(route) = route && provider !== "proma" && provider !== "openai-codex"
 * 会话构建复用 channel-manager 的 buildModel + decryptApiKey（与普通 Agent 会话同源，天然支持
 * OpenCode 协议头 / x-opencode-session）。
 *
 * 不动的东西：
 *   - Bot 窗口的登录门禁（Bot 身份 / 会话目录 / 账号复核全绑登录账号，去掉会连锁失效）
 *   - 官方路由（provider:"proma"）的任何行为
 *   - agent-runtime.cjs（Bot 代码全在 main.cjs）
 *
 * 环境开关：PROMA_BOT_CHANNEL_UNLOCK=0 → 运行时回到上游行为
 *
 * 用法：node patch-bot-channel-unlock.cjs <main.cjs> [renderer-assets-dir]
 * 规范：锚点唯一才动手（不唯一报错退出、不静默）；幂等（marker 已在即跳过）；改完必 node --check。
 * 锚点来源：bot-channel-anchors-0256.json（0.25.6）/ bot-channel-anchors-02562.json（0.25.62，
 *   均由 gen-bot-anchors.cjs 从原版 main.cjs 逐字节抽取）；脚本按 main.cjs 特征自动选表，
 *   V9d 的 taskRouteArg（id2/id3）随表派生。
 */

const fs = require("fs");
const path = require("path");

const mainPath = process.argv[2];
const rendererDir = process.argv[3];
if (!mainPath) {
  console.error("用法: node patch-bot-channel-unlock.cjs <main.cjs> [renderer-assets-dir]");
  process.exit(2);
}

const _mainRaw = fs.readFileSync(mainPath, "utf-8");
// v0.26 (2026-12-27)：适配 0.25.62 —— V6 的 identity3→identity4、V9d 的 id2→id3。
//   锚点 JSON 双版本：先按 main.cjs 特征选 02562 / 0256，选不出（都不是 1 次命中）再报错。
function loadAnchors() {
  const cands = [
    { ver: "02562", probe: "identity4.revision, assertActive2, safeFetch);" },
    { ver: "0256", probe: "identity3.revision, assertActive2, safeFetch);" },
  ];
  for (const c of cands) {
    const p = path.join(__dirname, `bot-channel-anchors-${c.ver}.json`);
    if (!fs.existsSync(p) || !_mainRaw.includes(c.probe)) continue;
    const A = JSON.parse(fs.readFileSync(p, "utf-8"));
    if (_mainRaw.split(A.V6).length - 1 === 1) {
      console.log(`  锚点表: bot-channel-anchors-${c.ver}.json`);
      return { A, taskRouteArg: c.ver === "02562" ? "id3" : "id2" };
    }
  }
  throw new Error("无匹配的锚点表（main.cjs 既不像 0.25.6 也不像 0.25.62？先跑 gen-bot-anchors.cjs 生成对应版本锚点）");
}
const { A, taskRouteArg } = loadAnchors();

let failures = 0;
let applied = 0;
let skipped = 0;

/** 幂等替换：marker 已存在 → 跳过；锚点必须唯一。 */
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

/** 多候选幂等替换（v0.26）：任意候选 marker 已在 → 跳过；否则逐个试 from，唯一命中才动手。 */
function patchIdemCands(label, text, cands, marker) {
  if (marker && cands.some((c) => c.marker && text.includes(c.marker))) {
    console.log(`  · ${label}：已打过，跳过`);
    skipped += 1;
    return text;
  }
  for (const c of cands) {
    const count = text.split(c.from).length - 1;
    if (count === 1) {
      console.log(`  ✓ ${label} [${c.tag}]`);
      applied += 1;
      return text.replace(c.from, () => c.to);
    }
  }
  console.log(`  ✗ ${label}：所有版本候选锚点均未唯一命中，未修改`);
  failures += 1;
  return text;
}

/* ------------------------------------------------------------------ */
/* 替换文本：全部由「真实锚点 + 字符串变换」生成，避免手写缩进/转义误差      */
/* ------------------------------------------------------------------ */
const V0_ANCHOR = "// src/main/lib/bot/bot-model-route.ts";
const V0_HELPERS = `/* proma-patch:bot-channel-unlock */
function __promaIsBotChannelRoute(route) {
  return !!route && typeof route === "object" && route.provider !== "proma" && route.provider !== "openai-codex"
    && typeof route.channelId === "string" && typeof route.modelId === "string";
}
function __promaIsBotBypassRoute(route) {
  return route?.provider === "openai-codex" || __promaIsBotChannelRoute(route);
}
async function __promaBuildBotChannelModel(sdk, route) {
  const channel = typeof getChannelById === "function" ? getChannelById(route.channelId) : void 0;
  if (!channel) throw new Error("Bot \\u6E20\\u9053\\u4E0D\\u5B58\\u5728\\uFF0C\\u8BF7\\u5728 Proma \\u6E20\\u9053\\u8BBE\\u7F6E\\u4E2D\\u91CD\\u65B0\\u9009\\u62E9\\u3002");
  if (channel.enabled === false) throw new Error("Bot \\u6E20\\u9053\\u5DF2\\u88AB\\u7981\\u7528\\uFF0C\\u8BF7\\u5728 Proma \\u6E20\\u9053\\u8BBE\\u7F6E\\u4E2D\\u542F\\u7528\\u3002");
  const built = await buildModel(sdk, {
    provider: channel.provider,
    channelId: channel.id,
    channelName: channel.name,
    baseUrl: channel.baseUrl,
    apiKey: decryptApiKey(channel.id),
    model: route.modelId,
    sessionId: "bot-" + channel.id
  });
  return { modelRuntime: built.modelRuntime, model: built.model };
}
`;

// V1：函数体首行插入放开（保留原逻辑作为 PROMA_BOT_CHANNEL_UNLOCK=0 的回退）
const V1_TO = A.V1.replace(
  "function canConfigureBotModels() {\n",
  'function canConfigureBotModels() {\n  if (process.env.PROMA_BOT_CHANNEL_UNLOCK !== "0") return getAuthState().isAuthenticated;\n',
);

// V2：allowed 放开 + channels 追加用户渠道
const V2_TO = A.V2.replace(
  "allowed: (ownerId) => canConfigureBotModels() && getAuthState().user?.id === ownerId && getSettings().botCustomModelEnabled === true,",
  "allowed: () => canConfigureBotModels(),",
).replace(
  "channels: listCodexChannels,",
  `channels: () => {
        const codex = listCodexChannels();
        const seen = new Set(codex.map((c2) => c2.id));
        const __promaOwn = listChannels().filter((c2) => c2.enabled && c2.id !== PROMA_OFFICIAL_CHANNEL_ID && c2.provider !== "proma" && c2.provider !== "openai-codex" && !seen.has(c2.id) && (c2.agentModels ?? c2.models ?? []).some((m) => m.enabled));
        return [...codex, ...__promaOwn.map((c2) => ({ ...c2, __promaUserChannel: true }))];
      },`,
);

// V3：在 codex 校验行之前插入用户渠道形态放行（保持该行原有的行首位置）
const V3_TO = 'if (provider !== "proma" && provider !== "openai-codex" && isId(provider) && isId(channelId) && isId(modelId) && speed === void 0 && accountKey === void 0 && Object.keys(value).every((k) => k === "provider" || k === "channelId" || k === "modelId")) return { provider, channelId, modelId };\n    ' + A.V3;

// V4：botModelChannels —— 整函数替换（codex 原逻辑原样保留在前半，追加用户渠道分组）
// 注意：不能用 lastIndexOf("\n}") 找函数尾——flatMap 回调的闭合也是 "\n}"（冒烟测试抓出过）。
//       这里用「锚点 = 完整函数（到下一个顶层声明前）」整体替换。
const V4_TO = `function botModelChannels(channels) {
  const codex = channels.filter((c2) => c2.provider === "openai-codex" && c2.enabled && !c2.baseUrl?.trim()).flatMap((c2) => {
    const models = c2.models.filter((m) => m.enabled && !m.accessBlockedReason && isCodexModelAllowed(m.id)).map(({ id: id2, name }) => ({ id: id2, name, fast: getCodexSpeeds(id2).includes("fast") }));
    return models.length ? [{ id: c2.id, name: c2.name, models }] : [];
  });
  const __promaOwn = channels.filter((c2) => c2.__promaUserChannel).flatMap((c2) => {
    const models = (c2.agentModels ?? c2.models ?? []).filter((m) => m.enabled && !m.accessBlockedReason && typeof m.id === "string" && m.id.length > 0).map(({ id: id2, name }) => ({ id: id2, name: name || id2 }));
    return models.length ? [{ id: c2.id, name: c2.name, provider: c2.provider, models }] : [];
  });
  return [...codex, ...__promaOwn];
}`;
// V5：用户渠道路由 → 交叉校验「路由 provider == 渠道 provider」后返回（跳过 codex 账号校验）
//     审计 M-G：路由里的 provider 原先不与渠道交叉校验；此处补上（模型不存在由上一行 !model 兜住）。
const V5_TO = A.V5.replace(
  "const accountId = host4.accountId(route.channelId);",
  "if (__promaIsBotChannelRoute(route)) {\n      const __promaChEntry = botModelChannels(host4.channels()).find((c2) => c2.id === route.channelId);\n      if (!__promaChEntry || __promaChEntry.provider !== route.provider) throw new Error(unavailable2);\n      return route;\n    }\n    const accountId = host4.accountId(route.channelId);",
);

// V6：三分支
const V6_TO = A.V6.replace(
  " : await buildOfficialBotModel(",
  " : __promaIsBotChannelRoute(route) ? await __promaBuildBotChannelModel(sdk, route) : await buildOfficialBotModel(",
);

// V7：origin2 改 let，用户渠道取渠道 baseUrl origin
const V7_TO = A.V7.replace("const origin2 =", "let origin2 =") + `
    if (__promaIsBotChannelRoute(route)) {
      const __promaCh = getChannelById(route.channelId);
      if (__promaCh?.baseUrl) origin2 = new URL(__promaCh.baseUrl).origin;
    }`;

// （V7b 已移除）审计 M-B：早期版本把 safeFetch 的 origin 校验改成「origin2 为 void 0 时放行任意地址」，
//   去掉了 fail-closed。现在用户渠道未配 baseUrl 时保持 origin2 原值（跨 origin 请求照旧被拒）。
//   事实上 safeFetch 只被 codex/official 两个 builder 消费，用户渠道走 __promaBuildBotChannelModel（不传 safeFetch）。

// V9 ×5：openai-codex 判定扩为「codex 或用户渠道」
const V9a_TO = A.V9a.replace('if (route?.provider === "openai-codex") {', "if (__promaIsBotBypassRoute(route)) {");
const V9b_TO = A.V9b.replace('route?.provider !== "openai-codex"', "!__promaIsBotBypassRoute(route)");
const V9c_TO = A.V9c.replace('if (route?.provider !== "openai-codex") {', "if (!__promaIsBotBypassRoute(route)) {");
const V9d_TO = A.V9d.replace(`tasks.modelRoute(owner, bot, ${taskRouteArg})?.provider !== "openai-codex"`, `!__promaIsBotBypassRoute(tasks.modelRoute(owner, bot, ${taskRouteArg}))`);
const V9e_TO = A.V9e.replace('route?.provider !== "openai-codex"', "!__promaIsBotBypassRoute(route)");

// V11（审计 M-A）：BOT_IPC.create —— 上游只给 codex 路由传 initialize；用户渠道在「新建 Bot」时
//     被静默丢弃（store.create 无 initialize 就不写 selection.json → 新 Bot 回落官方路由）。
const V11_TO = A.V11.replace('route?.provider === "openai-codex" ?', "__promaIsBotBypassRoute(route) ?");

// V12：select 的「同模型」判定 —— 上游对非 codex 只比 provider；用户渠道按 channelId+modelId 比
//     （否则同一渠道里切换模型不会更新「上一模型」）。codex / 官方分支保持原文。
const V12_TO = A.V12.replace(
  "const sameModel = ",
  "const sameModel = __promaIsBotChannelRoute(old?.current) || __promaIsBotChannelRoute(current2) ? sameBotModelRoute(old?.current, current2) : ",
);

// V10：sameBotModelRoute 支持用户渠道
const V10_TO = A.V10.replace(
  "function sameBotModelRoute(a = official, b = official) {\n",
  'function sameBotModelRoute(a = official, b = official) {\n    if (__promaIsBotChannelRoute(a) || __promaIsBotChannelRoute(b)) return __promaIsBotChannelRoute(a) && __promaIsBotChannelRoute(b) && a.channelId === b.channelId && a.modelId === b.modelId;\n',
);

/* ------------------------------------------------------------------ */
/* main.cjs                                                            */
/* ------------------------------------------------------------------ */
let main = fs.readFileSync(mainPath, "utf-8");
console.log(`补丁 V（BOT 渠道解绑）：${mainPath}`);

// 自检：每个 TO 必须真的不同于锚点（生成逻辑出错时立即暴露）
for (const [k, to] of Object.entries({ V1_TO, V2_TO, V3_TO, V4_TO, V5_TO, V6_TO, V7_TO, V9a_TO, V9b_TO, V9c_TO, V9d_TO, V9e_TO, V10_TO, V11_TO, V12_TO })) {
  const anchorKey = k.replace("_TO", "");
  if (to === A[anchorKey]) { console.error(`  ✗ 生成自检失败：${k} 与锚点相同（替换逻辑没生效）`); process.exit(3); }
}

main = patchIdem("V0 注入 __promaIsBotChannelRoute / __promaBuildBotChannelModel", main, V0_ANCHOR, V0_HELPERS + V0_ANCHOR, "function __promaIsBotChannelRoute(");
main = patchIdem("V1 canConfigureBotModels 放开", main, A.V1, V1_TO, 'PROMA_BOT_CHANNEL_UNLOCK !== "0") return getAuthState().isAuthenticated');
main = patchIdem("V2 botModels host（allowed + channels）", main, A.V2, V2_TO, "const __promaOwn = listChannels().filter((c2) => c2.enabled && c2.id !== PROMA_OFFICIAL_CHANNEL_ID");
main = patchIdem("V3 parseBotModelRoute 放行 {provider,channelId,modelId}", main, A.V3, V3_TO, "isId(provider) && isId(channelId) && isId(modelId) && speed === void 0 && accountKey === void 0");
main = patchIdem("V4 botModelChannels 列出用户渠道", main, A.V4, V4_TO, "const __promaOwn = channels.filter((c2) => c2.__promaUserChannel).flatMap((c2) => {");
main = patchIdem("V5 validate3 用户渠道：交叉校验 provider 并跳过 codex 账号校验", main, A.V5, V5_TO, "if (!__promaChEntry || __promaChEntry.provider !== route.provider) throw new Error(unavailable2);");
main = patchIdem("V6 openHostedPiSession 用户渠道分支", main, A.V6, V6_TO, "__promaIsBotChannelRoute(route) ? await __promaBuildBotChannelModel(sdk, route)");
main = patchIdem("V7 safeFetch origin（用户渠道取渠道 baseUrl origin；无 baseUrl 保持原值=fail-closed）", main, A.V7, V7_TO, "if (__promaCh?.baseUrl) origin2 = new URL(__promaCh.baseUrl).origin;");
main = patchIdem("V9a runBotChat 门禁", main, A.V9a, V9a_TO, "if (__promaIsBotBypassRoute(route)) {\n    assertCurrent();");
main = patchIdem("V9b authorizeReport 门禁", main, A.V9b, V9b_TO, "!__promaIsBotBypassRoute(route) && \"blocked\" in await mainBotService.chatAccess(owner, bot)) throw new Error(");
main = patchIdem("V9c routines.execute 门禁", main, A.V9c, V9c_TO, "try {\n        if (!__promaIsBotBypassRoute(route)) {");
main = patchIdem("V9d taskAction 门禁", main, A.V9d, V9d_TO, `!__promaIsBotBypassRoute(tasks.modelRoute(owner, bot, ${taskRouteArg}))`);
main = patchIdem("V9e 汇报 quota 门禁", main, A.V9e, V9e_TO, "!__promaIsBotBypassRoute(route) && await quota.blocked(ownerId, botId)");
main = patchIdem("V10 sameBotModelRoute 支持用户渠道", main, A.V10, V10_TO, "if (__promaIsBotChannelRoute(a) || __promaIsBotChannelRoute(b))");
main = patchIdem("V11 BOT_IPC.create：用户渠道路由也写 initialize（新建 Bot 不再回落官方）", main, A.V11, V11_TO, "__promaIsBotBypassRoute(route) ? (dir) => botModels.initialize(dir, route)");
main = patchIdem("V12 select 同模型判定：用户渠道按 channelId+modelId", main, A.V12, V12_TO, "const sameModel = __promaIsBotChannelRoute(old?.current) || __promaIsBotChannelRoute(current2) ? sameBotModelRoute(");

if (failures === 0) {
  fs.writeFileSync(mainPath, main, "utf-8");
  console.log(`  main.cjs 已写回（applied=${applied} skipped=${skipped}）`);
} else {
  console.error(`  ✗ main.cjs 有 ${failures} 处失败，未写回（保持原文件）`);
}

/* ------------------------------------------------------------------ */
/* 渲染层 BotWindow-*.js                                               */
/* ------------------------------------------------------------------ */
let rendererFailed = false;
if (rendererDir && fs.existsSync(rendererDir)) {
  const bw = fs.readdirSync(rendererDir).find((f) => /^BotWindow-.*\.js$/.test(f));
  if (!bw) {
    console.log("  · 渲染层：未找到 BotWindow-*.js（该版本无 Bot 窗口），跳过");
  } else {
    const bwPath = path.join(rendererDir, bw);
    let r = fs.readFileSync(bwPath, "utf-8");
    console.log(`  渲染层：${bw}`);
    const before = r;
    r = patchIdemCands(
      "W1 BotWindow js()：speed 可选", r,
      [
        { tag: "0.25.6", from: 'function js(t,s){if(s.provider==="proma")return!0;const r=pn(t,s);return!!r&&(s.speed==="standard"||r.fast)}',
          to: 'function js(t,s){if(s.provider==="proma")return!0;const r=pn(t,s);return!!r&&(s.speed===void 0||s.speed==="standard"||r.fast)}' },
        { tag: "0.25.62", from: 'function Ls(t,s){if(s.provider==="proma")return!0;const r=qn(t,s);return!!r&&(s.speed==="standard"||r.fast)}',
          to: 'function Ls(t,s){if(s.provider==="proma")return!0;const r=qn(t,s);return!!r&&(s.speed===void 0||s.speed==="standard"||r.fast)}' },
      ],
      's.speed===void 0||s.speed==="standard"||r.fast',
    );
    r = patchIdemCands(
      "W2 BotWindow vr()：无 speed 不显示速度", r,
      [
        { tag: "0.25.6", from: 'function vr(t,s){var r;return s.provider==="proma"?"Proma 官方":`${((r=pn(t,s))==null?void 0:r.name)||s.modelId} · ${s.speed==="fast"?"快速":"标准"}`}',
          to: 'function vr(t,s){var r;return s.provider==="proma"?"Proma 官方":`${((r=pn(t,s))==null?void 0:r.name)||s.modelId}${s.speed?" · "+(s.speed==="fast"?"快速":"标准"):""}`}' },
        { tag: "0.25.62", from: 'function zr(t,s){var r;return s.provider==="proma"?"Proma 官方":`${((r=qn(t,s))==null?void 0:r.name)||s.modelId} · ${s.speed==="fast"?"快速":"标准"}`}',
          to: 'function zr(t,s){var r;return s.provider==="proma"?"Proma 官方":`${((r=qn(t,s))==null?void 0:r.name)||s.modelId}${s.speed?" · "+(s.speed==="fast"?"快速":"标准"):""}`}' },
      ],
      's.speed?" · "+(s.speed==="fast"?"快速":"标准"):""',
    );
    r = patchIdemCands(
      "W3 BotWindow So()：唯一渠道是用户渠道时自动选其第一个模型（不再误判为 codex）", r,
      [
        { tag: "0.25.6", from: 'function So({channels:t}){const s=t.length===1?t[0]:void 0,r=s==null?void 0:s.models.find(n=>n.id===hn);if(s&&r)return{provider:"openai-codex",channelId:s.id,modelId:r.id,speed:r.fast?"fast":"standard"}}',
          to: 'function So({channels:t}){const s=t.length===1?t[0]:void 0;if(s&&s.provider)return s.models.length?{provider:s.provider,channelId:s.id,modelId:s.models[0].id}:void 0;const r=s==null?void 0:s.models.find(n=>n.id===hn);if(s&&r)return{provider:"openai-codex",channelId:s.id,modelId:r.id,speed:r.fast?"fast":"standard"}}' },
        { tag: "0.25.62", from: 'function pi({channels:t}){const s=t.length===1?t[0]:void 0,r=s==null?void 0:s.models.find(n=>n.id===Fn);if(s&&r)return{provider:"openai-codex",channelId:s.id,modelId:r.id,speed:r.fast?"fast":"standard"}}',
          to: 'function pi({channels:t}){const s=t.length===1?t[0]:void 0;if(s&&s.provider)return s.models.length?{provider:s.provider,channelId:s.id,modelId:s.models[0].id}:void 0;const r=s==null?void 0:s.models.find(n=>n.id===Fn);if(s&&r)return{provider:"openai-codex",channelId:s.id,modelId:r.id,speed:r.fast?"fast":"standard"}}' },
      ],
      'if(s&&s.provider)return s.models.length?{provider:s.provider,channelId:s.id,modelId:s.models[0].id}:void 0;',
    );
    // W4–W7（2026-12-15 真机实测补漏）：上游渲染层把选项写死成 codex 路由 ——
    //   onClick: r({provider:"openai-codex",channelId,modelId,speed})、选中态判定也写死 openai-codex、
    //   分组标题写死「ChatGPT (Codex) ·」、底部说明写死「Codex 使用 ChatGPT 订阅」。
    //   主进程已接受通用渠道路由，但点 OpenCode 的模型时渲染层仍把 provider 报成 openai-codex
    //   → 主进程走 codex 账号校验 → 报「ChatGPT 订阅登录已失效」。实测抓出，静态检查/冒烟测不到。
    //   主进程 V4 给用户渠道条目带了 provider 字段，渲染层据此分流。
    r = patchIdemCands(
      "W4 BotWindow onClick：用户渠道用真实 provider（不带 speed）", r,
      [
        { tag: "0.25.6", from: 'd=m=>r({provider:"openai-codex",channelId:a.id,modelId:c.id,speed:m});',
          to: 'd=m=>a.provider&&a.provider!=="openai-codex"?r({provider:a.provider,channelId:a.id,modelId:c.id}):r({provider:"openai-codex",channelId:a.id,modelId:c.id,speed:m});' },
        { tag: "0.25.62", from: 'd=m=>r({provider:"openai-codex",channelId:o.id,modelId:c.id,speed:m});',
          to: 'd=m=>o.provider&&o.provider!=="openai-codex"?r({provider:o.provider,channelId:o.id,modelId:c.id}):r({provider:"openai-codex",channelId:o.id,modelId:c.id,speed:m});' },
      ],
    );
    r = patchIdemCands(
      "W5 BotWindow 选中态：用户渠道按 provider+channelId+modelId 匹配", r,
      [
        { tag: "0.25.6", from: 'const l=(s==null?void 0:s.provider)==="openai-codex"&&s.channelId===a.id&&s.modelId===c.id&&(s.speed==="standard"||c.fast)?s.speed:void 0,',
          to: 'const __pua=!!a.provider&&a.provider!=="openai-codex";const l=__pua?((s==null?void 0:s.provider)===a.provider&&(s==null?void 0:s.channelId)===a.id&&(s==null?void 0:s.modelId)===c.id?"standard":void 0):((s==null?void 0:s.provider)==="openai-codex"&&(s==null?void 0:s.channelId)===a.id&&(s==null?void 0:s.modelId)===c.id&&(s.speed==="standard"||c.fast)?s.speed:void 0),' },
        { tag: "0.25.62", from: 'const l=(s==null?void 0:s.provider)==="openai-codex"&&s.channelId===o.id&&s.modelId===c.id&&(s.speed==="standard"||c.fast)?s.speed:void 0,',
          to: 'const __pua=!!o.provider&&o.provider!=="openai-codex";const l=__pua?((s==null?void 0:s.provider)===o.provider&&(s==null?void 0:s.channelId)===o.id&&(s==null?void 0:s.modelId)===c.id?"standard":void 0):((s==null?void 0:s.provider)==="openai-codex"&&(s==null?void 0:s.channelId)===o.id&&(s==null?void 0:s.modelId)===c.id&&(s.speed==="standard"||c.fast)?s.speed:void 0),' },
      ],
    );
    r = patchIdemCands(
      "W6 BotWindow 分组标题：用户渠道不显示「ChatGPT (Codex) ·」", r,
      [
        { tag: "0.25.6", from: 'children:["ChatGPT (Codex) · ",a.name]',
          to: 'children:[a.provider&&a.provider!=="openai-codex"?"": "ChatGPT (Codex) · ",a.name]' },
        { tag: "0.25.62", from: 'children:["ChatGPT (Codex) · ",o.name]',
          to: 'children:[o.provider&&o.provider!=="openai-codex"?"": "ChatGPT (Codex) · ",o.name]' },
      ],
    );
    // W7：底部「Codex 使用 ChatGPT 订阅，云工具另计费」只在列表含 codex 渠道时显示
    r = patchIdem(
      "W7 BotWindow 底部说明：无 codex 渠道时不显示订阅提示", r,
      'e.jsx("p",{children:"Codex 使用 ChatGPT 订阅，云工具另计费。"})',
      't.channels.some(function(x){return!x.provider||x.provider==="openai-codex"})&&e.jsx("p",{children:"Codex 使用 ChatGPT 订阅，云工具另计费。"})',
      't.channels.some(function(x){return!x.provider||x.provider==="openai-codex"})&&e.jsx("p",{children:"Codex',
    );
    if (failures === 0 && r !== before) {
      fs.writeFileSync(bwPath, r, "utf-8");
      console.log("  渲染层已写回");
    } else if (failures !== 0) {
      rendererFailed = true;
    }
  }
} else {
  console.log("  · 未提供 renderer-assets-dir，跳过渲染层");
}

console.log(`补丁 V 结束：applied=${applied} skipped=${skipped} failures=${failures}`);
process.exit(failures === 0 ? 0 : 1);
