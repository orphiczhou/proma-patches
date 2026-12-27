#!/usr/bin/env node
// 一次性工具：从原版 main.cjs 抽取补丁 V 的真实锚点，生成锚点表（供 patch 脚本引用）。
// 用法：node gen-bot-anchors.cjs <原版 main.cjs> [版本标签]（标签默认 0256；0.25.62 用 02562）
// v0.26 (2026-12-27)：适配 0.25.62 —— V6 的 identity3→identity4、V9d 的 id2→id3 改为自动探测；
//   输出文件名带版本标签（bot-channel-anchors-<标签>.json）。
const fs = require("fs");
const m = fs.readFileSync(process.argv[2], "utf8");
const VER = process.argv[3] || "0256";
// 字面量自适应：0.25.6 用 identity3/id2，0.25.62 改名 identity4/id3。取 main.cjs 里实际存在的那个。
const pick = (...alts) => { for (const a of alts) if (m.includes(a)) return a; throw new Error("NONE of: " + alts.join(" | ")); };
const ID_REV = pick("identity3.revision, assertActive2, safeFetch);", "identity4.revision, assertActive2, safeFetch);");
const MODEL_ROUTE_ARG = pick("tasks.modelRoute(owner, bot, id2)", "tasks.modelRoute(owner, bot, id3)");
const at = (s, n) => { const i = m.indexOf(s); if (i < 0) throw new Error("NOT FOUND: " + s); if (m.indexOf(s, i + 1) >= 0) throw new Error("NOT UNIQUE: " + s); return m.slice(i, i + n); };
const until = (s, endMarker) => { const i = m.indexOf(s); if (i < 0) throw new Error("NOT FOUND: " + s); const j = m.indexOf(endMarker, i); if (j < 0) throw new Error("NO END: " + endMarker); return m.slice(i, j + endMarker.length); };

const A = {
  V1: until("function canConfigureBotModels() {", "isBotModelOwner(auth2.user?.id);\n}"),
  V2: at("allowed: (ownerId) => canConfigureBotModels()", 150).replace(/\n      channels: $/, "\n      channels: listCodexChannels,"),
  V3: until('if (provider !== "openai-codex" || !isId(channelId)', "throw new Error(invalid);"),
  V4: until("function botModelChannels(channels) {", "return models.length ? [{ id: c2.id, name: c2.name, models }] : [];\n  });\n}"),
  V5: until("const model = botModelChannels(host4.channels()).find", "const accountId = host4.accountId(route.channelId);"),
  V6: until("const selected = route?.provider", ID_REV),
  V7: until("const origin2 = route?.provider", "new URL(host4.baseUrl).origin;"),
  V9a: until('if (route?.provider === "openai-codex") {\n    assertCurrent();', "return run2(route);\n  }"),
  V9b: until('if (!routineEnabled() || route?.provider !== "openai-codex"', "await mainBotService.chatAccess(owner, bot))"),
  V9c: until("let blocked;\n      try {", 'if (route?.provider !== "openai-codex") {'),
  V9d: until("if (bill && !received && " + MODEL_ROUTE_ARG, "await mainBotService.chatAccess(owner, bot))"),
  V9e: until('} else if (route?.provider !== "openai-codex" && await quota.blocked', "await quota.blocked(ownerId, botId)"),
  V10: until("function sameBotModelRoute(a = official, b = official) {", "a.modelId === b.modelId;"),
  V11: until('return mainBotService.create(owner, input, route?.provider === "openai-codex" ?', "void 0);"),
  V12: until('const sameModel = old?.current.provider === "openai-codex"', "old?.current.provider === current2.provider;"),
};
for (const [k, v] of Object.entries(A)) {
  const c = m.split(v).length - 1;
  console.error(k, "count=" + c, "len=" + v.length);
  if (c !== 1) throw new Error(k + " not unique");
}
const OUT = require("path").join(__dirname, `bot-channel-anchors-${VER}.json`);
fs.writeFileSync(OUT, JSON.stringify(A, null, 1));
console.error("written " + OUT);
