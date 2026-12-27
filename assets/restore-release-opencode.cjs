#!/usr/bin/env node
"use strict";
/**
 * restore-release-opencode.cjs — 把 OpenCode Go 渠道条目恢复进 ~/.proma/channels.json（release 实例用）。
 *
 * 背景：release 与原版共用 ~/.proma profile。原版（无补丁 R）每次 readConfig 都会因
 * isCommercialChannelAllowed 黑名单把 opencode-go-openai 渠道从磁盘 purge 掉（上游行为，
 * 绝不改原版）——2026-12-27 实锤：原版 electron/logs/main.log「已删除不再支持的渠道: OpenCode Go」。
 *
 * 本脚本是「首次引导」：被原版删到连快照都没有时，用它把渠道条目补回 channels.json。
 * 之后由补丁 R12 自愈（release 侧 readConfig/writeConfig/deleteChannel 三钩子 + userData 快照）接管，
 * 不必反复跑本脚本。
 *
 * 渠道字段模板来自 ~/.proma-pro/channels.json 的 opencode-go-openai 条目（用户 2026-12-09 配置）。
 * ⚠️ apiKey 不拷贝：渠道密钥是各实例 userData 的 safeStorage 密文，跨 profile 解不开
 *   （20261209 档案已确认）。本脚本写入的 apiKey 为空串，**需要用户在 release 的
 *   渠道设置里粘贴一次 OpenCode API Key**（明文即可，补丁 R11b 对明文同样 trim）。
 *
 * 用法：node assets/restore-release-opencode.cjs [--pro-file <channels.json 路径>]
 * 幂等：~/.proma 已有 opencode-go-openai 渠道时不动作。写前自动备份。
 */

const fs = require("fs");
const path = require("path");
const os = require("os");

const proChannelsPath = (() => {
  const i = process.argv.indexOf("--pro-file");
  return i > 0 ? process.argv[i + 1] : path.join(os.homedir(), ".proma-pro", "channels.json");
})();
const releaseChannelsPath = path.join(os.homedir(), ".proma", "channels.json");

for (const p of [proChannelsPath, releaseChannelsPath]) {
  if (!fs.existsSync(p)) {
    console.error(`✗ 文件不存在: ${p}`);
    process.exit(2);
  }
}

const pro = JSON.parse(fs.readFileSync(proChannelsPath, "utf8"));
const release = JSON.parse(fs.readFileSync(releaseChannelsPath, "utf8"));
const template = (pro.channels || []).find((c) => c.provider === "opencode-go-openai");
if (!template) {
  console.error(`✗ ${proChannelsPath} 里没有 opencode-go-openai 渠道（模板来源缺失）`);
  process.exit(2);
}

release.channels = release.channels || [];
const existing = release.channels.find((c) => c.provider === "opencode-go-openai");
if (existing) {
  console.log(`· ~/.proma 已有 OpenCode Go 渠道（id=${existing.id.slice(0, 8)}），不动作。`);
  process.exit(0);
}

const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
const backupPath = `${releaseChannelsPath}.bak-pre-opencode-restore-${stamp}`;
fs.copyFileSync(releaseChannelsPath, backupPath);

const entry = { ...template, apiKey: "" };
release.channels.push(entry);
fs.writeFileSync(releaseChannelsPath, JSON.stringify(release, null, 2), "utf8");
console.log(`✓ 已恢复 OpenCode Go 渠道（id=${entry.id.slice(0, 8)}，${(entry.models || []).length} 个模型，apiKey 留空）`);
console.log(`  备份: ${backupPath}`);
console.log(`  ⚠ apiKey 需要在 release 渠道设置里粘贴一次（safeStorage 密文绑实例 userData，不能跨 profile 拷）`);
console.log(`  ⚠ 原版（无补丁 R）每次读配置仍会 purge 此条目；release 重启后由补丁 R12 从快照自动补回，`);
console.log(`    快照也没有时才需要重跑本脚本`);
