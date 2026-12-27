// 补丁 R12 行为冒烟：node smoke-opencode-selfheal.cjs <proma-dev-patches.cjs> [补丁后的 main.cjs]
// 从 proma-dev-patches.cjs 抽出 __promaOpenCodeSelfHeal__ 整段，用假的 electron.app.getPath（临时 userData）
// 实际执行，验证：
//   1. 无快照时缺渠道 → 不凭空造（healed=false）
//   2. 渠道在场 → capture 落快照；key 更新后快照跟着更新
//   3. 渠道被（原版）删掉 → heal 从快照补回，且带的是最新加密 key
//   4. 用户主动删（forget）→ 快照清掉，之后不再复活
//   5. 同 id 渠道被用户改成别的 provider → 删快照不复活
//   6. 开关 PROMA_OPENCODE_SELFHEAL=0 → 三个钩子全部 no-op
//   7. 渲染无关的其它渠道不受影响（原数组顺序保持，快照追加在末尾）
//   8. （传了 main.cjs 时）三处钩子 marker 都在、hook 调用形态正确
const fs = require("fs");
const os = require("os");
const path = require("path");

const patchesPath = process.argv[2];
const mainPath = process.argv[3];
if (!patchesPath) { console.error("用法: node smoke-opencode-selfheal.cjs <proma-dev-patches.cjs> [main.cjs]"); process.exit(2); }

let pass = 0, fail = 0;
const t = (name, ok, detail) => { if (ok) { pass++; console.log("  ok   " + name); } else { fail++; console.log("  FAIL " + name + (detail !== undefined ? "  → " + JSON.stringify(detail) : "")); } };

const src = fs.readFileSync(patchesPath, "utf-8");
const start = src.indexOf("global.__promaOpenCodeSelfHeal__ = (function () {");
t("patches.cjs 含 __promaOpenCodeSelfHeal__ 定义", start >= 0);
const end = src.indexOf("\n})();", start);
t("IIFE 闭合完整", end > start);
const block = src.slice(start, end + "\n})();".length);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "r12-smoke-"));
const userData = path.join(tmp, "userData");
fs.mkdirSync(userData, { recursive: true });
const snapPath = path.join(userData, "proma-opencode-go-channel.snapshot.json");
const logs = [];
const realRequire = require;
const reqShim = (name) => name === "electron" ? { app: { getPath: () => userData } } : realRequire(name);
const mod = { exports: {} };
new Function("require", "global", "process", "log", "module",
  block + "\nmodule.exports = global.__promaOpenCodeSelfHeal__;")(reqShim, {}, process, (m) => logs.push(String(m)), mod);
const S = mod.exports;
t("导出 capture/heal/forget", typeof S.capture === "function" && typeof S.heal === "function" && typeof S.forget === "function");
const exists = () => fs.existsSync(snapPath);
const readSnap = () => JSON.parse(fs.readFileSync(snapPath, "utf-8"));

const other = { id: "ch-zhipu", name: "ZLM", provider: "zhipu-coding", models: [] };
const oc = (apiKey) => ({ id: "oc-1", name: "OpenCode Go", provider: "opencode-go-openai", baseUrl: "https://opencode.ai/zen/go/v1", apiKey, models: [{ id: "m1", name: "M1" }] });

// 1. 无快照 → 不凭空造
let r = S.heal([other]);
t("无快照时缺渠道 → 不补", r.healed === false && r.channels.length === 1 && !exists(), r);

// 2. capture
t("capture：渠道在场 → 落快照", S.capture([other, oc("")]) === true && exists() && readSnap().apiKey === "");
const before = fs.statSync(snapPath).mtimeMs;
t("capture：内容相同不重写", S.capture([other, oc("")]) === true && fs.statSync(snapPath).mtimeMs === before);
t("capture：key 更新后快照跟着更新", S.capture([other, oc("enc:v1:KEY")]) === true && readSnap().apiKey === "enc:v1:KEY");
t("capture：渠道不在场 → 不写也不删", S.capture([other]) === false && exists());

// 3. heal
r = S.heal([other]);
t("heal：渠道缺失 → 从快照补回（healed=true）", r.healed === true && r.channels.length === 2, r);
t("heal：补回的是最新加密 key", r.channels[1].apiKey === "enc:v1:KEY" && r.channels[1].provider === "opencode-go-openai", r.channels[1]);
t("heal：原渠道顺序保持、快照追加在末尾", r.channels[0].id === "ch-zhipu");
r = S.heal([other, oc("enc:v1:KEY2")]);
t("heal：渠道在场 → 不动、顺带 capture", r.healed === false && r.channels.length === 2 && readSnap().apiKey === "enc:v1:KEY2");

// 4. forget
t("forget：非 OpenCode 渠道 → 不动快照", S.forget(other) === false && exists());
t("forget：用户删 OpenCode → 清快照", S.forget(oc("x")) === true && !exists());
r = S.heal([other]);
t("forget 之后不再复活", r.healed === false && r.channels.length === 1);

// 5. provider 被改
S.capture([other, oc("enc:v1:K3")]);
r = S.heal([other, { id: "oc-1", name: "OpenCode Go", provider: "custom", models: [] }]);
t("同 id 渠道被改成别的 provider → 不复活且删快照", r.healed === false && r.channels.length === 2 && !exists(), r);

// 6. 开关
S.capture([other, oc("enc:v1:K4")]);
process.env.PROMA_OPENCODE_SELFHEAL = "0";
r = S.heal([other]);
t("开关=0：heal no-op", r.healed === false && r.channels.length === 1 && exists());
t("开关=0：capture no-op", S.capture([other, oc("enc:v1:K5")]) === false && readSnap().apiKey === "enc:v1:K4");
t("开关=0：forget no-op", S.forget(oc("x")) === false && exists());
delete process.env.PROMA_OPENCODE_SELFHEAL;

// 7. 边界
r = S.heal(undefined);
t("heal(undefined) 不崩（快照在场则补回，返回形态正确）", Array.isArray(r.channels) && typeof r.healed === "boolean" && r.healed === true && r.channels.length === 1, r);
S.forget(oc("x"));
t("清理：快照已移除，后续从空状态开始", !exists());
r = S.heal([]);
t("快照损坏 → 不崩不补", (fs.writeFileSync(snapPath, "{not json", "utf-8"), r = S.heal([]), r.healed === false && r.channels.length === 0), r);
t("全程无 error 日志（capture 路径）", !logs.some((l) => /failed/.test(l)), logs);

// 8. main.cjs 落点
if (mainPath && fs.existsSync(mainPath)) {
  const m = fs.readFileSync(mainPath, "utf-8");
  const once = (s) => m.split(s).length - 1 === 1;
  console.log("== main.cjs 落点 ==");
  t("R12a readConfig 钩子在（唯一）", once("/* proma-patch:opencode-selfheal-read */") && once("global.__promaOpenCodeSelfHeal__.heal(migratedConfig.channels)"));
  t("R12a：heal 成功后落盘", m.includes("if (__heal && __heal.healed) {\n        migratedConfig.channels = __heal.channels;\n        writeConfig(migratedConfig);"));
  t("R12a：位于迁移写盘之后、return migratedConfig 之前", (() => { const a = m.indexOf("/* proma-patch:opencode-selfheal-read */"); const w = m.lastIndexOf("writeConfig(migratedConfig);", a - 1); const ret = m.indexOf("return migratedConfig;", a); return w > 0 && w < a && ret > a; })());
  t("R12b writeConfig 钩子在（唯一）", once("/* proma-patch:opencode-selfheal-write */") && once("global.__promaOpenCodeSelfHeal__.capture(config2.channels)"));
  t("R12c deleteChannel 钩子在（唯一）", once("/* proma-patch:opencode-selfheal-delete */") && once("global.__promaOpenCodeSelfHeal__.forget(removed)"));
  t("R12c：forget 在 writeConfig 之前", (() => { const a = m.indexOf("/* proma-patch:opencode-selfheal-delete */"); return m.indexOf("writeConfig(config2);", a) > a; })());
  t("原版 purge 分支未被改动（仍由 isCommercialChannelAllowed 决定）", m.includes("if (isCommercialChannelAllowed(channel)) return true;"));
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\nR12 自愈冒烟结果：pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
