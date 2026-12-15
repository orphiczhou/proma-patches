// 补丁 W 行为冒烟：node smoke-bot-session-tools.cjs <proma-dev-patches.cjs> [补丁后的 main.cjs]
// 从 proma-dev-patches.cjs 抽出「补丁 W」整段，用桩渲染器实际执行钩子，验证：
//   白名单只放行 20 个工具（不含 tree、不含 fork/get_my_session_id、含 W2 的 archive/remote_archive、上游新增工具不自动进 Bot）、
//   W2 归档限额（10/分钟、30/10分钟、100/24小时，与建会话/发消息独立）与归档审计（archived 方向）、
//   assertActive 先于每次调用且抛错即中止、只读工具透传、
//   建会话限额（8/分钟、20/10分钟、50/24小时）与发消息限额（20/分钟、60/10分钟、200/24小时）互相独立、
//   本实例与跨实例共用同一预算、预算按 Bot 隔离、被拒不记账、
//   建会话/发消息落盘审计（成功与异常各一条，只含元数据）、PROMA_BOT_SESSION_TOOLS=0 两处生效。
// 传入第 2 个参数（补丁后的 main.cjs）时，额外断言 W-a / W-b 落点各恰好 1 次。
// 审计文件写到临时 HOME 下的 .proma-smoketest/（测试结束删除），不碰真实 profile。
const fs = require("fs");
const os = require("os");
const path = require("path");
const mainPath = process.argv[3];
const s = fs.readFileSync(process.argv[2], "utf8");
const a = s.indexOf("// 补丁 W (v0.25, 2026-12-15): Bot 会话指挥工具");
const a0 = s.lastIndexOf("\n// ============================================================", a);
const b = s.indexOf("// ---- 启动外部 MCP HTTP bridge ----");
if (a < 0 || a0 < 0 || b < 0) throw new Error("补丁 W 整段未找到（文件未包含补丁 W？）");
const block = s.slice(a0, b);

// 隔离的临时 HOME：钩子的审计文件按 ~/.proma-<INSTANCE>/ 规则落盘
const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), "w-smoke-home-"));
const auditDir = path.join(tmpHome, ".proma-smoketest");
fs.mkdirSync(auditDir, { recursive: true });
const auditFile = path.join(auditDir, "bot-session-tools.jsonl");
process.env.USERPROFILE = tmpHome;            // Windows 下 os.homedir() 取 USERPROFILE
process.env.HOME = tmpHome;
process.env.PROMA_INSTANCE_NAME = "smoketest";
process.env.PROMA_INSTANCE_ISOLATED = "1";
delete process.env.PROMA_BOT_SESSION_TOOLS;

let calls = [];
const mk = (name) => ({ name, description: "d-" + name, parameters: {}, async execute(id, params, sig) { calls.push([name, id, params, !!sig]); return { content: [{ type: "text", text: "{}" }], details: { ok: true, raw: name } }; } });
const renderPi = (table) => table.tools.map((t) => mk(`mcp__${table.serverName}__${t.name}`));
const piJsonToolResult = (p) => ({ content: [{ type: "text", text: JSON.stringify(p) }], details: p });
const logs = [];
const SESSION = ["get_my_session_id", "list_channels", "list_workspaces", "list_sessions", "get_session_info", "get_session_context", "list_messages", "create_session", "fork_session", "send_message", "archive_session", "discover_instances", "brand_new_upstream_tool"];
const REMOTE = ["remote_list_channels", "remote_list_workspaces", "remote_list_sessions", "remote_get_session_info", "remote_get_session_context", "remote_list_messages", "remote_create_session", "remote_fork_session", "remote_send_message", "remote_archive_session", "remote_get_my_session_id", "remote_discover_instances"];
const t1 = { serverName: "remote-session", tools: REMOTE.map((n) => ({ name: n })) };
const t2 = { serverName: "session", tools: SESSION.map((n) => ({ name: n })) };
const g = {};
const mod = { exports: {} };
// 钩子内部 require("zod") 固定解析到仓库自带的 assets/vendor/zod（与部署进实例的是同一份）
const zodShim = (name) => (name === "zod" ? require(path.join(__dirname, "vendor", "zod")) : require(name));
new Function("renderPi", "piJsonToolResult", "log", "buildRemoteSessionTable", "buildSessionTable", "global", "require", "path", "fs", "module",
  block + "\nmodule.exports = { hook: global.__proma_getPiSessionTools__, guidance: global.__proma_botSessionGuidance__ };")(
  renderPi, piJsonToolResult, (m) => logs.push(m), () => t1, () => t2, g, zodShim, path, fs, mod);
const M = mod.exports;

let pass = 0, fail = 0;
const t = (n, c, x) => { if (c) pass++; else { fail++; console.log("  FAIL", n, x === undefined ? "" : JSON.stringify(x).slice(0, 220)); } };
const auditLines = () => (fs.existsSync(auditFile) ? fs.readFileSync(auditFile, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);

(async () => {
  try {
    let tools = M.hook({}, { assertActive: () => { calls.push(["__assert"]); }, budgetKey: "bot:o1:b1" });
    const names = tools.map((x) => x.name);
    t("白名单：共 20 个工具（W2 加入两个 archive）", tools.length === 20, names);
    t("不含 tree 组", !names.some((n) => n.startsWith("mcp__tree__")));
    t("不含 fork 与 get_my_session_id 及 remote 对应项（W2 只放开 archive）", !names.some((n) => /fork_session|get_my_session_id/.test(n)));
    t("含 archive_session / remote_archive_session（W2）", names.includes("mcp__session__archive_session") && names.includes("mcp__remote-session__remote_archive_session"));
    t("上游新增工具不自动进 Bot（白名单）", !names.includes("mcp__session__brand_new_upstream_tool"));
    t("保留 create/send/list（本实例与跨实例）", ["mcp__session__create_session", "mcp__session__send_message", "mcp__session__list_sessions", "mcp__session__discover_instances", "mcp__remote-session__remote_create_session", "mcp__remote-session__remote_send_message", "mcp__remote-session__remote_discover_instances"].every((n) => names.includes(n)));
    const by = (n) => tools.find((x) => x.name === n);
    const run = (n, params, id) => by(n).execute(id || "id", params || {}, undefined);

    calls = [];
    const r = await run("mcp__session__list_sessions", { a: 1 }, "id1");
    t("只读工具透传 (toolCallId, params, signal) 并返回原结果", r.details && r.details.raw === "mcp__session__list_sessions" && calls.some((c) => c[0] === "mcp__session__list_sessions" && c[1] === "id1" && c[2].a === 1 && c[3] === false), r);
    t("每次调用先执行 assertActive", calls.filter((c) => c[0] === "__assert").length >= 1);
    t("只读工具不写审计", auditLines().length === 0, auditLines());

    // assertActive 抛错 → 中止且不触达原工具
    {
      let reached = false;
      const tA = { serverName: "session", tools: [{ name: "list_messages" }] };
      const renderA = () => [{ name: "mcp__session__list_messages", description: "d", parameters: {}, async execute() { reached = true; return {}; } }];
      const modA = { exports: {} };
      new Function("renderPi", "piJsonToolResult", "log", "buildRemoteSessionTable", "buildSessionTable", "global", "require", "path", "fs", "module",
        block + "\nmodule.exports = { hook: global.__proma_getPiSessionTools__ };")(
        renderA, piJsonToolResult, () => {}, () => ({ tools: [] }), () => tA, {}, zodShim, path, fs, modA);
      let msg = "";
      try { await modA.exports.hook({}, { assertActive: () => { throw new Error("登录账号已变更"); } }).find((x) => x.name === "mcp__session__list_messages").execute("i", {}, undefined); }
      catch (e) { msg = e.message; }
      t("assertActive 抛错即中止该次调用（不触达原工具）", /登录账号已变更/.test(msg) && reached === false, { msg, reached });
    }

    // ---- 建会话限额：8 / 分钟 ----
    let ok = 0;
    for (let i = 0; i < 8; i++) { if ((await run("mcp__session__create_session", { title: "t" + i })).details.ok !== false) ok++; }
    t("建会话：第 1 分钟内前 8 次放行", ok === 8);
    const d1 = (await run("mcp__session__create_session", {})).details;
    t("建会话：第 9 次被拒 E_BOT_SESSION_BUDGET，文案点名限额", d1.ok === false && d1.error.code === "E_BOT_SESSION_BUDGET" && /1 分钟最多 8 个/.test(d1.error.msg), d1);
    const d2 = (await run("mcp__remote-session__remote_create_session", { instance: "pro" })).details;
    t("remote_create_session 与 create_session 共用预算（也被拒）", d2.ok === false);
    const aud1 = auditLines();
    t("建会话审计：8 条成功记录（被拒的不记）", aud1.length === 8 && aud1.every((x) => x.tool === "create_session" && x.ok === true && x.bot === "bot:o1:b1"), aud1.slice(0, 2));
    t("审计行含 ts/bot/tool/title 等元数据", aud1[0] && typeof aud1[0].ts === "string" && aud1[0].title === "t0" && !("message" in aud1[0]));

    // ---- 发消息限额：20 / 分钟，与建会话预算互相独立 ----
    let sent = 0;
    for (let i = 0; i < 20; i++) { if ((await run("mcp__session__send_message", { session_id: "s" + i, message: "去干活 ".repeat(10) })).details.ok !== false) sent++; }
    t("发消息：建会话已被拒的情况下仍可发（预算独立），前 20 条放行", sent === 20);
    const d3 = (await run("mcp__session__send_message", { session_id: "sx", message: "x" })).details;
    t("发消息：第 21 条被拒，文案点名「发消息」「1 分钟最多 20 条」", d3.ok === false && /发消息已达限额（每 1 分钟最多 20 条）/.test(d3.error.msg), d3);
    const d4 = (await run("mcp__remote-session__remote_send_message", { instance: "pro", session_id: "s", message: "x" })).details;
    t("remote_send_message 与 send_message 共用预算（也被拒）", d4.ok === false);
    const aud2 = auditLines();
    t("发消息审计：新增 20 条 send_message 记录，含 session_id 与 message_chars、不含正文", aud2.length === 28 && aud2.slice(8).every((x) => x.tool === "send_message" && typeof x.message_chars === "number" && x.session_id && !("message" in x)), aud2.slice(8, 10));

    // ---- W2 归档限额：10 / 分钟，与建会话/发消息独立 ----
    {
      const TA = M.hook({}, { budgetKey: "bot:o1:b1arch" });
      const runA = (n, p) => TA.find((x) => x.name === n).execute("i", p || {}, undefined);
      const n0 = auditLines().length;
      let archOk = 0;
      for (let i = 0; i < 10; i++) { if ((await runA("mcp__session__archive_session", { session_id: "s" + i })).details.ok !== false) archOk++; }
      t("归档：第 1 分钟内前 10 次放行", archOk === 10, archOk);
      const da = (await runA("mcp__session__archive_session", { session_id: "sx" })).details;
      t("归档：第 11 次被拒 E_BOT_SESSION_BUDGET，文案点名「归档操作」", da.ok === false && da.error.code === "E_BOT_SESSION_BUDGET" && /归档操作已达限额/.test(da.error.msg), da);
      const da2 = (await runA("mcp__remote-session__remote_archive_session", { instance: "pro", session_id: "s", archived: false })).details;
      t("remote_archive_session 与 archive_session 共用预算（也被拒）", da2.ok === false);
      const aa = auditLines().slice(n0);
      t("归档审计：10 条成功记录，archived 默认 true，被拒不记", aa.length === 10 && aa.every((x) => x.tool === "archive_session" && x.ok === true) && aa[0].archived === true, aa.slice(0, 1));
      const TZ = M.hook({}, { budgetKey: "bot:o1:b1arch2" });
      const nz = auditLines().length;
      await TZ.find((x) => x.name === "mcp__session__archive_session").execute("i", { session_id: "s1", archived: false }, undefined);
      const az = auditLines().slice(nz);
      t("取消归档：审计记 archived=false", az.length === 1 && az[0].archived === false && az[0].session_id === "s1", az[0]);
    }

    // ---- 预算按 Bot 隔离 ----
    const toolsB = M.hook({}, { budgetKey: "bot:o1:b2" });
    const runB = (n, params) => toolsB.find((x) => x.name === n).execute("i", params || {}, undefined);
    let okB = 0; for (let i = 0; i < 8; i++) { if ((await runB("mcp__session__create_session", {})).details.ok !== false) okB++; }
    t("预算按 Bot 隔离（另一个 Bot 不受影响）", okB === 8 && (await runB("mcp__session__create_session", {})).details.ok === false);

    // ---- 异常路径：原工具抛错 → 审计记 ok:false 且异常冒泡给模型 ----
    const t2bad = { serverName: "session", tools: SESSION.map((n) => ({ name: n, bad: n === "send_message" })) };
    const renderBad = (table) => table.tools.map((tt) => { const x = mk(`mcp__${table.serverName}__${tt.name}`); if (tt.bad) x.execute = async () => { throw new Error("bridge down"); }; return x; });
    const mod2 = { exports: {} };
    new Function("renderPi", "piJsonToolResult", "log", "buildRemoteSessionTable", "buildSessionTable", "global", "require", "path", "fs", "module",
      block + "\nmodule.exports = { hook: global.__proma_getPiSessionTools__ };")(
      renderBad, piJsonToolResult, (m) => logs.push(m), () => t1, () => t2bad, {}, zodShim, path, fs, mod2);
    const before = auditLines().length;
    let threw = false;
    try { await mod2.exports.hook({}, { budgetKey: "bot:o1:be" }).find((x) => x.name === "mcp__session__send_message").execute("i", { session_id: "s9", message: "m" }, undefined); }
    catch (e) { threw = /bridge down/.test(e.message); }
    const last = auditLines().slice(-1)[0];
    t("原工具抛错：异常冒泡给模型，且审计记 ok:false + error", threw && auditLines().length === before + 1 && last.ok === false && /bridge down/.test(last.error), last);

    // ---- 失败形态与脱敏（审计 n1 / n2）----
    {
      const tStr = { serverName: "session", tools: SESSION.map((n) => ({ name: n, mode: n === "send_message" ? "strErr" : n === "create_session" ? "urlErr" : "" })) };
      const renderStr = (table) => table.tools.map((tt) => { const x = mk(`mcp__${table.serverName}__${tt.name}`);
        if (tt.mode === "strErr") x.execute = async () => ({ content: [], details: { error: "session not found: s1" } });
        if (tt.mode === "urlErr") x.execute = async () => ({ content: [], details: { ok: false, error: { code: "E_X", msg: "request to https://example.com/v1?key=SECRET failed at C:/Users/x/secret.json" } } });
        return x; });
      const modS = { exports: {} };
      new Function("renderPi", "piJsonToolResult", "log", "buildRemoteSessionTable", "buildSessionTable", "global", "require", "path", "fs", "module",
        block + "\nmodule.exports = { hook: global.__proma_getPiSessionTools__ };")(
        renderStr, piJsonToolResult, () => {}, () => ({ tools: [] }), () => tStr, {}, zodShim, path, fs, modS);
      const n0 = auditLines().length;
      const S = modS.exports.hook({}, { budgetKey: "bot:o1:bf" });
      const r1 = (await S.find((x) => x.name === "mcp__session__send_message").execute("i", { session_id: "s1", message: "m" }, undefined)).details;
      const r2 = (await S.find((x) => x.name === "mcp__session__create_session").execute("i", {}, undefined)).details;
      const a1 = auditLines().slice(n0);
      t("上游 {error:'字符串'} 形态：审计记 ok:false（不被记成成功）", r1.ok === undefined && a1[0] && a1[0].ok === false && a1[0].error === "session not found: s1", a1[0]);
      t("上游 {ok:false,error:{msg}} 形态：审计记 ok:false，URL 被脱敏，长度 ≤200", r2.ok === false && a1[1] && a1[1].ok === false && !/https?:\/\//.test(a1[1].error) && /<url>/.test(a1[1].error) && a1[1].error.length <= 200, a1[1]);
      t("审计文件里没有 URL 与密钥样式字符串", !auditLines().some((x) => /https?:\/\/|SECRET/.test(x.error || "")), auditLines().slice(-2));
    }

    // ---- 10 分钟与 24 小时窗口（假时钟，突发节奏）----
    const realNow = Date.now; let tick = 1000000000000; Date.now = () => tick;
    try {
      const T = M.hook({}, { budgetKey: "bot:o1:b3" }); const C = async (n, p) => !!(await T.find((x) => x.name === n).execute("i", p || {}, undefined)).details.ok;
      const burst = async (n, kind) => { let k = 0; for (let i = 0; i < n; i++) { if (await C("mcp__session__" + (kind === "send" ? "send_message" : "create_session"), kind === "send" ? { session_id: "s" + i, message: "m" } : {})) k++; } return k; };
      t("建会话 突发 1：8 次放行", (await burst(8)) === 8); tick += 61000;
      t("建会话 突发 2：再 8 次放行（累计 16）", (await burst(8)) === 8); tick += 61000;
      t("建会话 突发 3：10 分钟窗口只剩 4 个额度", (await burst(8)) === 4);
      const msg10 = (await T.find((x) => x.name === "mcp__session__create_session").execute("i", {}, undefined)).details.error.msg;
      t("建会话 10 分钟档文案点名限额并建议复用", /10 分钟最多 20 个/.test(msg10) && /send_message/.test(msg10), msg10);
      let total = 20; for (let k = 0; k < 3; k++) { tick += 11 * 60000; total += (await burst(8)); }
      t("建会话 之后每 11 分钟一波各 8 个（累计 44）", total === 44, { total });
      tick += 11 * 60000; const lastC = await burst(8);
      t("建会话 24 小时档：第 45–50 放行，第 51 起被拒", lastC === 6, { lastC });
      tick += 24 * 3600000 + 1000;
      t("建会话 24 小时后额度恢复", (await burst(1)) === 1);
      // 发消息 10 分钟档：60
      tick += 24 * 3600000; // 让建会话/发消息窗口都清空
      let sTotal = 0;
      for (let wave = 0; wave < 3; wave++) { sTotal += (await burst(20, "send")); tick += 61000; }   // 3 波共 60 条
      t("发消息 三波共 60 条放行（10 分钟档上限）", sTotal === 60, { sTotal });
      const dS = (await T.find((x) => x.name === "mcp__session__send_message").execute("i", { session_id: "s", message: "m" }, undefined)).details;
      t("发消息 第 61 条（10 分钟内）被拒", dS.ok === false && /10 分钟最多 60 条/.test(dS.error.msg), dS);

      // ---- W2 归档三档窗口（假时钟）：10 / 60 秒，30 / 10 分钟，100 / 24 小时 ----
      tick += 24 * 3600000;
      const TA = M.hook({}, { budgetKey: "bot:o1:b4" });   // 新 Bot key，干净
      const A = async (p) => (await TA.find((x) => x.name === "mcp__session__archive_session").execute("i", p || {}, undefined)).details;
      const aburst = async (n) => { let k = 0; for (let i = 0; i < n; i++) { if ((await A({ session_id: "s" + i })).ok !== false) k++; } return k; };
      t("归档 突发 1：10 次放行（1 分钟档）", (await aburst(10)) === 10);
      const a1 = await A({ session_id: "sx" });
      t("归档 1 分钟档：第 11 次被拒，文案点名「归档操作」「1 分钟最多 10 次」", a1.ok === false && a1.error.code === "E_BOT_SESSION_BUDGET" && /Bot 归档操作已达限额（每 1 分钟最多 10 次）/.test(a1.error.msg), a1.error);
      tick += 61000; t("归档 突发 2：+61 秒 再 10 次放行（累计 20）", (await aburst(10)) === 10);
      tick += 61000; t("归档 突发 3：+61 秒 再 10 次放行（累计 30，撞 10 分钟档）", (await aburst(10)) === 10);
      tick += 61000; const a10 = await A({ session_id: "sy" });
      t("归档 10 分钟档：第 31 次被拒并点名 10 分钟最多 30 次", a10.ok === false && /10 分钟最多 30 次/.test(a10.error.msg), a10.error);
      let atot = 30;
      for (let w = 0; w < 7; w++) { tick += 11 * 60000; atot += (await aburst(10)); }
      t("归档 24 小时档：每 11 分钟一波 ×7，累计到 100 全放行", atot === 100, { atot });
      tick += 11 * 60000; const a24 = await A({ session_id: "sz" });
      t("归档 24 小时档：第 101 次被拒并点名 24 小时最多 100 次", a24.ok === false && /24 小时最多 100 次/.test(a24.error.msg), a24.error);
      tick += 24 * 3600000 + 1000;
      t("归档 24 小时后额度恢复", (await A({ session_id: "s1" })).ok !== false);
    } finally { Date.now = realNow; }

    // ---- 开关 ----
    process.env.PROMA_BOT_SESSION_TOOLS = "0";
    t("开关 =0 时钩子返回空数组", M.hook({}, {}).length === 0);
    t("开关 =0 时指引为空串", M.guidance() === "");
    delete process.env.PROMA_BOT_SESSION_TOOLS;
    const gz = M.guidance();
    t("指引含工具前缀、边界与「对方会话收到消息就会直接执行」的提醒", gz.includes("<proma-session-commanding>") && gz.includes("mcp__session__*") && gz.includes("mcp__remote-session__*") && gz.includes("收到消息就会直接执行") && gz.includes("只给用户点名的会话") && gz.includes("IM 消息触发的回合，不要主动使用这些工具"), gz.slice(0, 100));
    t("指引 W2：说明可用 archive_session（archived:false 可恢复），只禁 fork", gz.includes("你可以用 archive_session 归档会话") && gz.includes("archived:false 可恢复") && gz.includes("不能 fork 会话") && !gz.includes("不能 fork 或归档"), gz.slice(0, 200));
    t("有日志记录注入数量", logs.some((l) => /bot session tools injected: 20/.test(l)), logs);
  } finally {
    delete process.env.PROMA_BOT_SESSION_TOOLS;
    try { fs.rmSync(tmpHome, { recursive: true, force: true }); } catch (_) {}
  }
  if (mainPath) {
    console.log("== main.cjs 落点 ==");
    const m = fs.readFileSync(mainPath, "utf8");
    const once = (x) => m.split(x).length - 1 === 1;
    t("W-a customTools 注入标记", once("/* proma-patch:bot-session-tools */"));
    t("W-a 以外部语义调用钩子（不传 sessionId）并带 budgetKey", once('return global.__proma_getPiSessionTools__(sdk, { assertActive: assertActive2, budgetKey: "bot:" + deps.ownerId + ":" + deps.agentId });'));
    t("W-a 仅主对话（purpose=main）注入", once('const __botSessionTools = deps.purpose !== "main" || process.env.PROMA_BOT_SESSION_TOOLS === "0"'));
    t("W-a customTools 已并入", once("const customTools = [...deps.customTools ?? [], ...guarded, ...__botSessionTools];"));
    t("W-a 工具名已加进 tools 白名单（否则 customTool 不激活）", once("const allowed2 = [...deps.allowTools ?? [], ...guarded.map((tool) => tool.name), ...__botSessionTools.map((tool) => tool.name)];"));
    t("W-b 系统提示词仅主对话拼接指引", once('systemPromptOverride: () => `${deps.systemPrompt()}${deps.purpose === "main" && typeof global.__proma_botSessionGuidance__ === "function" ? global.__proma_botSessionGuidance__() : ""}'));
  }
  console.log(`\n冒烟结果：pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
})();
