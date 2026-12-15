// 补丁 W2 行为冒烟：node smoke-bot-archive-ownership.cjs <proma-dev-patches.cjs>
// 从 proma-dev-patches.cjs 抽出 assertOwnership 与 archive_session handler，用桩 api() 实际执行，验证：
//   1. 外部（sourceSessionId=null）archive：callerKind 缺省被拒（R6-external-deny）——普通外部 MCP 客户端不变；
//   2. 外部 archive 且 callerKind='bot' → 放行（W2-bot-archive，audit=true）并真的调用 updateAgentSessionMeta；
//   3. 跨实例 bridge：sourceSessionId=null 且 args._callerKind='bot' → 放行；有源会话时 _callerKind 被忽略；
//   4. callerKind 只影响 !sourceSid 分支：带 sourceSid 的普通 Agent archive 判定不受 callerKind 影响（E_NO_OWNERSHIP 仍拒）；
//   5. fork 仍被拒（external + bot → R6-external-deny）；send 照旧放行（R6-external-send）；
//   6. 无回归：R1 自循环 / R2 下行 / 旧会话 both-legacy send 放行、fork/archive 拒；
//   7. archived:false 取消归档同样走 updateAgentSessionMeta（archived=false）。
//   8. 静态接线：Bot 钩子以 callerKind='bot' 构建两张表；remote_archive_session 在 Bot 上下文转发 _callerKind。
const fs = require("fs");
const s = fs.readFileSync(process.argv[2], "utf8");

function extractBlock(src, startIdx) {
  // startIdx 指向 "{" 开头；返回匹配到对应 "}" 的完整文本
  let depth = 0, inStr = null, esc = false, inLine = false, inBlock = false;
  for (let i = startIdx; i < src.length; i++) {
    const c = src[i], p = src[i - 1];
    if (inLine) { if (c === "\n") inLine = false; continue; }
    if (inBlock) { if (c === "/" && p === "*") inBlock = false; continue; }
    if (inStr) { if (esc) { esc = false; continue; } if (c === "\\") { esc = true; continue; } if (c === inStr) inStr = null; continue; }
    if (c === "/" && src[i + 1] === "/") { inLine = true; continue; }
    if (c === "/" && src[i + 1] === "*") { inBlock = true; continue; }
    if (c === '"' || c === "'" || c === "`") { inStr = c; continue; }
    if (c === "{") depth++;
    else if (c === "}") { depth--; if (depth === 0) return src.slice(startIdx, i + 1); }
  }
  throw new Error("unbalanced block from " + startIdx);
}

// --- 抽 assertOwnership ---
const ao = s.indexOf("function assertOwnership(sourceSid, targetSid, action, callerKind) {");
if (ao < 0) throw new Error("assertOwnership(sourceSid, targetSid, action, callerKind) 未找到");
const aoText = "function assertOwnership(sourceSid, targetSid, action, callerKind) " + extractBlock(s, s.indexOf("{", ao));
// --- 抽 archive_session handler 体（createToolHandlers 内的那一个）---
const cth = s.indexOf("function createToolHandlers(sourceSessionId, callerKind)");
const ar = s.indexOf("archive_session: async (args) => {", cth);
if (ar < 0) throw new Error("archive_session handler 未找到");
const arText = "async (args) => " + extractBlock(s, s.indexOf("{", ar + "archive_session: async (args) => ".length));

// --- 桩 ---
let sessionMeta = {};
let updates = [];
let logs = [];
const apiStub = () => ({
  getAgentSessionMeta: (id) => sessionMeta[id] || null,
  updateAgentSessionMeta: (id, patch) => { updates.push([id, patch]); return true; },
});
const aoFn = new Function("api", "log", "isAncestorOrDescendant", "isSystemPrivileged", "MAX_DELEGATION_DEPTH",
  aoText + "\nreturn assertOwnership;")(apiStub, (m) => logs.push(m), () => false, () => false, 5);

let pass = 0, fail = 0;
const t = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL", n, x === undefined ? "" : JSON.stringify(x).slice(0, 260)); } };
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  // ---- 1. assertOwnership 直接判定 ----
  {
    const r1 = aoFn(null, "t1", "send");
    t("外部 send 照旧放行 R6-external-send", r1.allow === true && r1.rule === "R6-external-send" && r1.audit === true, r1);

    const r2 = aoFn(null, "t1", "archive");
    t("外部 archive（callerKind 缺省）仍被拒 R6-external-deny", r2.allow === false && r2.rule === "R6-external-deny", r2);

    const r3 = aoFn(null, "t1", "archive", "someone");
    t("外部 archive（callerKind 非 bot）仍被拒", r3.allow === false && r3.rule === "R6-external-deny", r3);

    const r4 = aoFn(null, "t1", "archive", "bot");
    t("Bot archive 放行 W2-bot-archive 并审计", r4.allow === true && r4.rule === "W2-bot-archive" && r4.audit === true, r4);

    const r5 = aoFn(null, "t1", "fork", "bot");
    t("Bot fork 仍被拒 R6-external-deny", r5.allow === false && r5.rule === "R6-external-deny" && /fork not allowed/.test(r5.reason), r5);

    const r6 = aoFn(null, "t1", "send", "bot");
    t("Bot send 仍走 R6-external-send", r6.allow === true && r6.rule === "R6-external-send", r6);

    // 双方各有不同的 parent（不同树），排除 both-legacy 与 R7 兄弟 → 真无关
    sessionMeta = { src: { sessionId: "src", parentSessionId: "pA" }, tgt: { sessionId: "tgt", parentSessionId: "pB" } };
    const r7 = aoFn("src", "tgt", "archive", "bot");
    t("带 sourceSid 的 archive 仍按 R1-R7：无关会话 + callerKind=bot → E_NO_OWNERSHIP", r7.allow === false && r7.rule === "E_NO_OWNERSHIP", r7);
    const r7b = aoFn("src", "tgt", "archive");
    t("带 sourceSid 的 archive 无关会话（无 callerKind）→ E_NO_OWNERSHIP", r7b.allow === false && r7b.rule === "E_NO_OWNERSHIP", r7b);

    sessionMeta = { src: { sessionId: "src" }, child: { sessionId: "child", parentSessionId: "src" } };
    const r8 = aoFn("src", "child", "archive");
    t("无回归：R2 下行（父归档自己子会话）仍放行", r8.allow === true && r8.rule === "R2-downstream", r8);

    const r9 = aoFn("src", "src", "archive");
    t("无回归：R1 自循环放行", r9.allow === true && r9.rule === "R1-self", r9);

    sessionMeta = { old1: { sessionId: "old1" }, old2: { sessionId: "old2" } };
    const r10 = aoFn("old1", "old2", "send");
    t("无回归：both-legacy send 放行 ALLOW_AUDIT-legacy", r10.allow === true && r10.rule === "ALLOW_AUDIT-legacy", r10);
    const r11 = aoFn("old1", "old2", "archive");
    t("无回归：both-legacy archive 拒 DENY-legacy-no-lineage", r11.allow === false && r11.rule === "DENY-legacy-no-lineage", r11);
    const r12 = aoFn("old1", "old2", "fork");
    t("无回归：both-legacy fork 拒 DENY-legacy-no-lineage", r12.allow === false && r12.rule === "DENY-legacy-no-lineage", r12);
  }

  // ---- 2. archive_session handler 实际执行 ----
  {
    sessionMeta = { s1: { sessionId: "s1", title: "T1", parentSessionId: "pB" }, s2: { sessionId: "s2", title: "T2", parentSessionId: "src" }, src: { sessionId: "src", parentSessionId: "pA" } };
    const mkHandler = (sourceSessionId, callerKind) => new Function("assertOwnership", "api", "logOwnership", "log", "sourceSessionId", "callerKind",
      "return (" + arText + ");")(aoFn, apiStub, (action, src, tgt, dec) => logs.push(["ownership", action, src, tgt, dec && dec.rule]), (m) => logs.push(m), sourceSessionId, callerKind);

    updates = [];
    const hBot = mkHandler(undefined, "bot");
    const res1 = await hBot({ session_id: "s1" });
    t("handler：Bot(callerKind=bot) 归档成功，archived 默认 true 写 updateAgentSessionMeta", res1 && res1.archived === true && eq(updates, [["s1", { archived: true }]]), { res1, updates });

    updates = [];
    const res2 = await hBot({ session_id: "s2", archived: false });
    t("handler：archived:false → 取消归档（updateAgentSessionMeta 传 false）", res2 && res2.archived === false && eq(updates, [["s2", { archived: false }]]), { res2, updates });

    const hBridge = mkHandler(null, undefined);
    updates = [];
    const res3 = await hBridge({ instance: "pro", session_id: "s1", _callerKind: "bot" });
    t("handler：bridge（sourceSessionId=null）+ _callerKind=bot → 放行并写 archived", res3 && res3.archived === true && updates.length === 1 && updates[0][1].archived === true, res3);

    updates = [];
    const res4 = await hBridge({ instance: "pro", session_id: "s1" });
    t("handler：bridge 无 _callerKind → 拒绝 R6-external-deny，不写 updateAgentSessionMeta", res4 && res4.ok === false && res4.error.code === "R6-external-deny" && updates.length === 0, res4);

    const hAgent = mkHandler("src", undefined);
    updates = [];
    const res5 = await hAgent({ session_id: "s1", _callerKind: "bot" });
    t("handler：有源会话的 Agent 传 _callerKind=bot 无效（只在无源会话采信）→ E_NO_OWNERSHIP", res5 && res5.ok === false && res5.error.code === "E_NO_OWNERSHIP" && updates.length === 0, res5);

    const hAgent2 = mkHandler("src", "bot");
    updates = [];
    const res6 = await hAgent2({ session_id: "s1" });
    t("handler：callerKind='bot' 但带 sourceSid → 仍走 R1-R7（无关会话被拒）", res6 && res6.ok === false && res6.error.code === "E_NO_OWNERSHIP", res6);

    const res7 = await hAgent2({ session_id: "s2" });
    t("handler：父归档子会话仍放行（R2）", res7 && res7.archived === true, res7);

    t("archive_session 只改 archived 标记（不调用 deleteAgentSession）", !/deleteAgentSession/.test(arText));
  }

  // ---- 3. 静态接线 ----
  {
    t("钩子以 callerKind='bot' 构建本实例 session 表", s.includes("renderPi(buildSessionTable({ callerKind: 'bot' }), piSdk, {})"));
    t("钩子以 'bot' 构建 remote-session 表", s.includes("renderPi(buildRemoteSessionTable('bot'), piSdk, {})"));
    t("buildSessionTable 把 ctx.callerKind 传给 createToolHandlers", s.includes("createToolHandlers(ctx.sessionId, ctx.callerKind)"));
    t("buildRemoteSessionTable(callerKind) → createRemoteToolHandlers(callerKind)", s.includes("createRemoteToolHandlers(callerKind)"));
    t("remote_archive_session 显式白名单载荷（只带 session_id / archived）", s.includes("const fwd = { session_id: args.session_id, archived: args.archived };"));
    t("remote_archive_session 仅 Bot 上下文加 _callerKind", s.includes("if (callerKind === 'bot') fwd._callerKind = 'bot';"));
    t("archive_session handler 采信 _callerKind 仅在无源会话", s.includes("!sourceSessionId && args && args._callerKind === 'bot'"));
    t("W2 规则名在 assertOwnership", s.includes("W2-bot-archive"));
  }

  // ---- 4. 跨实例转发运行期：显式白名单载荷（审计 ms 项）----
  {
    const crhStart = s.indexOf("function createRemoteToolHandlers(callerKind) {");
    const crhText = "function createRemoteToolHandlers(callerKind) " + extractBlock(s, s.indexOf("{", crhStart));
    const mkRemote = (callerKind) => new Function("discoverRemoteInstance", "remoteHttpPost", "log", "discoverInstances",
      crhText + "\nreturn createRemoteToolHandlers;")(async () => ({ host: "127.0.0.1", port: 19876 }),
      async (port, tool, payload, host) => { lastCalls.push([port, tool, payload, host]); return { ok: true }; },
      () => {}, async () => ({ instances: [] }))(callerKind);
    let lastCalls = [];
    const r1 = await mkRemote("bot").remote_archive_session({ instance: "pro", session_id: "s1", archived: true, _callerKind: "evil", extra: 1 });
    const p1 = lastCalls[0] && lastCalls[0][2];
    t("Bot 转发：payload 精确为 {session_id, archived, _callerKind:'bot'}（不含 extra / 伪造的 _callerKind）",
      lastCalls.length === 1 && lastCalls[0][1] === "archive_session" && eq(p1, { session_id: "s1", archived: true, _callerKind: "bot" }) && r1.ok === true, lastCalls[0]);

    lastCalls = [];
    await mkRemote(undefined).remote_archive_session({ instance: "pro", session_id: "s1", archived: false, _callerKind: "bot" });
    const p2 = lastCalls[0] && lastCalls[0][2];
    t("非 Bot 转发：白名单载荷剥掉 _callerKind，只留 session_id / archived",
      lastCalls.length === 1 && !("_callerKind" in p2) && p2.session_id === "s1" && p2.archived === false && !("extra" in p2), lastCalls[0]);
  }

  console.log(`\nW2 归属冒烟结果：pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error("smoke crashed:", e && e.stack || e); process.exit(2); });
