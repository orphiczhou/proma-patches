// 补丁 V 运行时冒烟：node smoke-bot-channel-unlock.cjs <补丁后的 main.cjs> [补丁后的 BotWindow-*.js]
// 末尾的退出码：main 部分任一 FAIL → 1；传了 BotWindow 且渲染层任一 FAIL → 同样 1。
// 抽取补丁改写过的、自包含的三个函数实际执行 + 对其余改写点做文件级结构断言。
const fs = require("fs");
const m = fs.readFileSync(process.argv[2], "utf8");

let pass = 0, fail = 0;
const t = (name, cond, extra) => { if (cond) { pass++; console.log("  ok  ", name); } else { fail++; console.log("  FAIL", name, extra ?? ""); } };

// ---------- 自包含函数实际执行 ----------
const cut = (start, end) => {
  const a = m.indexOf(start); if (a < 0) throw new Error("not found: " + start);
  const b = m.indexOf(end, a); if (b < 0) throw new Error("end not found: " + end);
  return m.slice(a, b + end.length);
};
let B;
try {
  const code = [
    "const invalid='invalid', unavailable2='unavailable', locked='locked'; const official = { provider: 'proma' };",
    cut("function isId(value) {", "value.trim() === value;\n}"),
    cut("function parseBotModelRoute(value) {", "...accountKey ? { accountKey } : {} };\n}"),
    cut("function sameBotModelRoute(a = official, b = official) {", "a.speed === b.speed;\n}"),
    cut("function botModelChannels(channels) {", "return [...codex, ...__promaOwn];\n}"),
    "const __promaIsBotChannelRoute = (route) => !!route && typeof route === 'object' && route.provider !== 'proma' && route.provider !== 'openai-codex' && typeof route.channelId === 'string' && typeof route.modelId === 'string';",
    "module.exports = { parseBotModelRoute, sameBotModelRoute, botModelChannels };",
  ].join("\n");
  const mod = { exports: {} };
  new Function("module", "isCodexModelAllowed", "getCodexSpeeds", code)(mod, () => true, () => ["standard"]);
  B = mod.exports;
} catch (error) {
  // 审计 N-1：未打补丁的文件在这里抽不出函数，原先直接抛栈。改成记一条前置 FAIL 再走统一汇总，
  // 让「对原版跑冒烟」也有逐项 FAIL 行（退出码仍为 1）。
  console.log("  FAIL 前置：无法从 main.cjs 抽出补丁改写过的函数（未打补丁 V？）—— " + String(error && error.message ? error.message : error).slice(0, 120));
  fail += 1;
  console.log(`\n冒烟结果：pass=${pass} fail=${fail}`);
  process.exit(1);
}

console.log("== 路由解析 ==");
const r1 = B.parseBotModelRoute({ provider: "opencode-go-openai", channelId: "ch1", modelId: "glm-5.3-flash" });
t("用户渠道形态被接受", r1.provider === "opencode-go-openai" && r1.channelId === "ch1" && r1.modelId === "glm-5.3-flash", JSON.stringify(r1));
t("官方形态不变", JSON.stringify(B.parseBotModelRoute({ provider: "proma" })) === JSON.stringify({ provider: "proma" }));
t("官方带 modelId 不变", JSON.stringify(B.parseBotModelRoute({ provider: "proma", modelId: "m" })) === JSON.stringify({ provider: "proma", modelId: "m" }));
const rejects = (v) => { try { B.parseBotModelRoute(v); return false; } catch { return true; } };
t("用户渠道带 speed 被拒", rejects({ provider: "custom", channelId: "x", modelId: "y", speed: "fast" }));
t("用户渠道带多余字段被拒", rejects({ provider: "custom", channelId: "x", modelId: "y", evil: 1 }));
t("用户渠道 modelId 带空白被拒", rejects({ provider: "custom", channelId: "x", modelId: " y " }));
t("codex 缺 speed 仍被拒（原校验未破坏）", rejects({ provider: "openai-codex", channelId: "x", modelId: "y" }));
const rc = B.parseBotModelRoute({ provider: "openai-codex", channelId: "cx", modelId: "g", speed: "fast" });
t("codex 正常形态不变", rc.speed === "fast");

console.log("== 渠道列表 ==");
const channels = [
  { id: "proma-official", name: "Proma Cloud", provider: "proma", enabled: true, models: [{ id: "gpt-x", enabled: true }] },
  { id: "oc", name: "OpenCode Go", provider: "opencode-go-openai", enabled: true, agentModels: [{ id: "m1", enabled: true, name: "M1" }, { id: "m2", enabled: false, name: "M2" }, { id: "m3", enabled: true, accessBlockedReason: "plan" }], __promaUserChannel: true },
  { id: "cx", name: "Codex", provider: "openai-codex", enabled: true, models: [{ id: "gpt-6.3-astra", enabled: true, name: "Astra" }] },
];
const list = B.botModelChannels(channels);
t("含 OpenCode 渠道", list.some((c) => c.id === "oc" && c.provider === "opencode-go-openai"));
t("OpenCode 只列启用且未封锁的模型", JSON.stringify(list.find((c) => c.id === "oc")?.models.map((x) => x.id)) === JSON.stringify(["m1"]));
t("codex 渠道保留", list.some((c) => c.id === "cx"));
t("官方渠道不进列表", !list.some((c) => c.id === "proma-official"));
t("没有 userChannel 标记的普通渠道不重复列出", B.botModelChannels([{ id: "z", provider: "deepseek", enabled: true, models: [{ id: "a", enabled: true }] }]).length === 0);

console.log("== sameBotModelRoute ==");
t("同渠道同模型=true", B.sameBotModelRoute(r1, { provider: "opencode-go-openai", channelId: "ch1", modelId: "glm-5.3-flash" }));
t("不同渠道=false", !B.sameBotModelRoute(r1, { provider: "opencode-go-openai", channelId: "ch2", modelId: "glm-5.3-flash" }));
t("不同模型=false", !B.sameBotModelRoute(r1, { provider: "opencode-go-openai", channelId: "ch1", modelId: "other" }));
t("用户渠道 vs 官方=false", !B.sameBotModelRoute(r1, { provider: "proma" }));
t("官方 vs 官方沿用原逻辑", B.sameBotModelRoute({ provider: "proma" }, { provider: "proma" }));

console.log("== 文件级落点 ==");
const once = (s) => m.split(s).length - 1 === 1;
t("V0 helper 定义在", once("function __promaIsBotChannelRoute(route) {") && once("async function __promaBuildBotChannelModel(sdk, route) {"));
t("V0 buildModel 复用 channel-manager（apiKey 走 decryptApiKey）", m.includes("apiKey: decryptApiKey(channel.id),"));
t("V1 canConfigureBotModels 放开", once('PROMA_BOT_CHANNEL_UNLOCK !== "0") return getAuthState().isAuthenticated'));
t("V2 allowed 放开", once("allowed: () => canConfigureBotModels(),"));
t("V2 channels 返回无悬空变量", m.split("return [...codex, ...__promaOwn.map((c2) => ({ ...c2, __promaUserChannel: true }))];").length - 1 === 1 && m.split("const __promaOwn = listChannels().filter(").length - 1 === 1);
t("V5 validate3 用户渠道：交叉校验 provider 后返回", once("if (!__promaChEntry || __promaChEntry.provider !== route.provider) throw new Error(unavailable2);\n      return route;"));
t("V11 BOT_IPC.create：用户渠道路由也写 initialize", once("__promaIsBotBypassRoute(route) ? (dir) => botModels.initialize(dir, route)"));
t("V12 select 同模型：用户渠道按 channelId+modelId", once("const sameModel = __promaIsBotChannelRoute(old?.current) || __promaIsBotChannelRoute(current2) ? sameBotModelRoute(old?.current, current2) : "));
t("V6 openHostedPiSession 三分支", once(": __promaIsBotChannelRoute(route) ? await __promaBuildBotChannelModel(sdk, route) : await buildOfficialBotModel("));
t("V7 origin2 改 let", once("let origin2 = route?.provider === \"openai-codex\""));
t("V7 用户渠道取渠道 origin（无 baseUrl 保持原值）", once("if (__promaCh?.baseUrl) origin2 = new URL(__promaCh.baseUrl).origin;"));
t("V7 safeFetch 校验保持 fail-closed（未被放宽）", once("if (target.origin !== origin2 || target.username || target.password) throw new Error("));
t("V9a runBotChat 门禁", once("if (__promaIsBotBypassRoute(route)) {\n    assertCurrent();\n    return run2(route);\n  }"));
t("V9b authorizeReport 门禁", once("!__promaIsBotBypassRoute(route) && \"blocked\" in await mainBotService.chatAccess(owner, bot)) throw new Error("));
t("V9c routines.execute 门禁", once("let blocked;\n      try {\n        if (!__promaIsBotBypassRoute(route)) {"));
t("V9d taskAction 门禁", once("!__promaIsBotBypassRoute(tasks.modelRoute(owner, bot, id2))") || once("!__promaIsBotBypassRoute(tasks.modelRoute(owner, bot, id3))"));
t("V9e quota 门禁", once("} else if (!__promaIsBotBypassRoute(route) && await quota.blocked(ownerId, botId)) {"));
t("V10 sameBotModelRoute 用户渠道分支", once("if (__promaIsBotChannelRoute(a) || __promaIsBotChannelRoute(b))"));
t("登录门禁未动（Bot 仍要求登录）", once('if (!getAuthState().isAuthenticated) throw new Error("\\u8BF7\\u5148\\u767B\\u5F55 Proma\\uFF0C\\u518D\\u6253\\u5F00 Bot\\u3002");'));
t("官方 buildOfficialBotModel 未动", once("const providerId = `proma-${deps.purpose}-${deps.agentId}-${revision}`;"));

// ---------- 可选：渲染层 BotWindow 行为测试 ----------
// 用法第 2 个参数（argv[3]）传入补丁后的 BotWindow-*.js。抽取 So/pn/js/vr 连续段实际执行——
// 这几个函数在压缩代码里，主进程放行后「点选报订阅失效 / 自动选型误判」这类问题只有它们能暴露。
const bwPath = process.argv[3];
if (bwPath) {
  console.log("== 渲染层 BotWindow ==");
  const b = fs.readFileSync(bwPath, "utf8");
  const cutB = (start, end) => {
    const x = b.indexOf(start); if (x < 0) throw new Error("not found: " + start);
    const y = b.indexOf(end, x); if (y < 0) throw new Error("end not found: " + end);
    return b.slice(x, y);
  };
  const has = (x) => b.split(x).length - 1 === 1;
  // 前置：补丁必须已打，否则下面的行为断言没有意义
  t("前置：W3 已打", has("if(s&&s.provider)return s.models.length?{provider:s.provider,channelId:s.id,modelId:s.models[0].id}:void 0;"));
  const mod = { exports: {} };
  // v0.26：0.25.6 函数名 So/pn/js/vr（hn），0.25.62 改名 pi/qn/Ls/zr（Fn）——按实际命中选抽取段与导出名。
  const is062 = b.includes('const Fn="gpt-6.3-astra";');
  const seg = is062 ? cutB('const Fn="gpt-6.3-astra";', "function gi(t,s){") : cutB('const hn="gpt-6.3-astra";', "function Ao(t,s){");
  new Function("module", seg + (is062 ? "\nmodule.exports={So:pi,pn:qn,js:Ls,vr:zr};" : "\nmodule.exports={So,pn,js,vr};"))(mod);
  const R = mod.exports;
  const userCh = { id: "oc", name: "OpenCode Go", provider: "opencode-go-openai", models: [{ id: "m1", name: "M1" }, { id: "m2", name: "M2" }] };
  const codexCh = { id: "cx", name: "Codex", models: [{ id: "gpt-6.3-astra", name: "Astra", fast: true }] };
  const codexPlain = { id: "oc2", name: "Codex Plain", models: [{ id: "gpt-plain", name: "Plain" }] };
  const state = { channels: [userCh, codexCh, codexPlain] };
  const ur = (modelId) => ({ provider: "opencode-go-openai", channelId: "oc", modelId });
  const eq = (a, c) => JSON.stringify(a) === JSON.stringify(c);
  t("So：唯一渠道是用户渠道 → 自动选其第一个模型", eq(R.So({ channels: [userCh] }), { provider: "opencode-go-openai", channelId: "oc", modelId: "m1" }), JSON.stringify(R.So({ channels: [userCh] })));
  t("So：唯一渠道是 codex → 仍按上游逻辑选 astra（不退化）", eq(R.So({ channels: [codexCh] }), { provider: "openai-codex", channelId: "cx", modelId: "gpt-6.3-astra", speed: "fast" }), JSON.stringify(R.So({ channels: [codexCh] })));
  t("So：多渠道 → 不自动选", R.So({ channels: [userCh, codexCh] }) === undefined);
  t("So：唯一用户渠道无模型 → 不自动选", R.So({ channels: [{ ...userCh, models: [] }] }) === undefined);
  t("js：用户渠道路由（无 speed）模型存在 → 可用", R.js(state, ur("m1")) === true);
  t("js：用户渠道路由模型不存在 → 不可用", !R.js(state, ur("zz")));
  t("js：官方路由恒可用（上游行为）", R.js(state, { provider: "proma" }) === true);
  t("js：codex standard 恒可用（上游行为）", R.js(state, { provider: "openai-codex", channelId: "cx", modelId: "gpt-6.3-astra", speed: "standard" }) === true);
  t("js：codex fast 但模型不支持 fast → 不可用（上游行为）", !R.js(state, { provider: "openai-codex", channelId: "oc2", modelId: "gpt-plain", speed: "fast" }));
  t("vr：用户渠道不显示速度后缀", R.vr(state, ur("m1")) === "M1", JSON.stringify(R.vr(state, ur("m1"))));
  t("vr：codex 仍显示 · 快速/标准", R.vr(state, { provider: "openai-codex", channelId: "cx", modelId: "gpt-6.3-astra", speed: "fast" }) === "Astra · 快速");
  const hasAny = (arr) => arr.some((x) => b.split(x).length - 1 >= 1);
  t("W4 onClick：用户渠道报真实 provider（不带 speed）", hasAny(['d=m=>a.provider&&a.provider!=="openai-codex"?r({provider:a.provider,channelId:a.id,modelId:c.id}):', 'd=m=>o.provider&&o.provider!=="openai-codex"?r({provider:o.provider,channelId:o.id,modelId:c.id}):']));
  t("W5 选中态按 provider+channelId+modelId", hasAny(["const __pua=!!a.provider&&a.provider!==\"openai-codex\";const l=__pua?", "const __pua=!!o.provider&&o.provider!==\"openai-codex\";const l=__pua?"]));
  t("W6 分组标题不误标 ChatGPT (Codex)", hasAny(['children:[a.provider&&a.provider!=="openai-codex"?"": "ChatGPT (Codex) · ",a.name]', 'children:[o.provider&&o.provider!=="openai-codex"?"": "ChatGPT (Codex) · ",o.name]']));
  t("W7 底部订阅提示按需显示", has('t.channels.some(function(x){return!x.provider||x.provider==="openai-codex"})&&e.jsx("p",{children:"Codex 使用 ChatGPT 订阅，云工具另计费。"})'));
}

console.log(`\n冒烟结果：pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
