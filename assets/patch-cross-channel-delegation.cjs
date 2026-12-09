#!/usr/bin/env node
"use strict";
/**
 * 补丁 U：让 delegate_agent / delegate_agents 支持跨渠道委派
 *
 * 现状：委派子会话被双重锁在父会话渠道上
 *   assertEnabledModelForChannel({ channelId: ctx.channelId, ... })   // 校验
 *   createAgentSession(title, ctx.channelId, ...)                      // 创建
 * 于是只能在同一渠道内换模型（list_available_agent_models 也只返回父渠道的模型）。
 *
 * 改动：
 *   U1 delegateItemType（批量委派每项）加 channelId 参数
 *   U2 单数 delegate_agent schema 加 channelId 参数
 *   U3 startDelegation 支持渠道覆盖；跨渠道且未指定 modelId 时自动取该渠道第一个启用模型
 *   U4 record.channelId 改用目标渠道（这条决定 API Key 从哪个渠道解析）
 *   U5 list_available_agent_models 描述放宽为"所有已启用渠道"
 *   U6 getAvailableAgentModels 返回 availableChannels（全渠道 + 各自启用模型）
 *   U7 父渠道不可用时不 throw，仍能列出其他渠道
 *
 * 链路已确认：record.channelId → runInput.channelId → orchestrator.sendMessage
 *            → decryptApiKey(channelId)，改 record.channelId 即整条链路切渠道。
 *
 * 用法：
 *   node patch-cross-channel-delegation.cjs <main.cjs>
 * 环境变量：
 *   PROMA_SKIP_U=1  跳过
 */

const fs = require("fs");

const mainPath = process.argv[2];
const skip = process.env.PROMA_SKIP_U === "1";

if (!mainPath) {
  console.error("用法: node patch-cross-channel-delegation.cjs <main.cjs>");
  process.exit(2);
}
if (skip) {
  console.log("  - 补丁 U 跳过（PROMA_SKIP_U=1）");
  process.exit(0);
}

let failures = 0;
let applied = 0;
let skipped = 0;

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
  return text.replace(from, to);
}

let main = fs.readFileSync(mainPath, "utf-8");
const before = main;

/* ---------------------------------------------------------------- */
/* U1 共享 item schema（批量委派）                                     */
/* ---------------------------------------------------------------- */
main = patchIdem(
  "U1 delegateItemType 增加 channelId 参数",
  main,
  '    modelId: Type2.Optional(Type2.String({ description: "\\u53EF\\u9009\\u76EE\\u6807\\u6A21\\u578B ID\\uFF1B\\u4EC5\\u5728\\u7528\\u6237\\u660E\\u786E\\u8981\\u6C42\\u4F7F\\u7528\\u4E0D\\u540C\\u6A21\\u578B\\u65F6\\u586B\\u5199\\uFF0C\\u5176\\u4ED6\\u60C5\\u51B5\\u7701\\u7565\\u4EE5\\u7EE7\\u627F\\u4E3B\\u4F1A\\u8BDD\\u6A21\\u578B" })),\n    thinkingLevel: thinkingLevelType\n  });',
  '    modelId: Type2.Optional(Type2.String({ description: "\\u53EF\\u9009\\u76EE\\u6807\\u6A21\\u578B ID\\uFF1B\\u4EC5\\u5728\\u7528\\u6237\\u660E\\u786E\\u8981\\u6C42\\u4F7F\\u7528\\u4E0D\\u540C\\u6A21\\u578B\\u65F6\\u586B\\u5199\\uFF0C\\u5176\\u4ED6\\u60C5\\u51B5\\u7701\\u7565\\u4EE5\\u7EE7\\u627F\\u4E3B\\u4F1A\\u8BDD\\u6A21\\u578B" })),\n    channelId: Type2.Optional(Type2.String({ description: "可选：目标渠道 ID（跨渠道委派时填写）。不传则继承主会话渠道；与 modelId 一起用时模型必须属于该渠道" })),\n    thinkingLevel: thinkingLevelType\n  });',
  '\n    channelId: Type2.Optional(Type2.String({ description: "可选：目标渠道 ID（跨渠道委派时填写）'
);

/* ---------------------------------------------------------------- */
/* U2 单数 delegate_agent schema                                      */
/* ---------------------------------------------------------------- */
main = patchIdem(
  "U2 delegate_agent 增加 channelId 参数",
  main,
  '        modelId: Type2.Optional(Type2.String({ description: "\\u53EF\\u9009\\u76EE\\u6807\\u6A21\\u578B ID\\uFF1B\\u4EC5\\u5728\\u7528\\u6237\\u660E\\u786E\\u8981\\u6C42\\u4F7F\\u7528\\u4E0D\\u540C\\u6A21\\u578B\\u65F6\\u586B\\u5199\\uFF0C\\u5176\\u4ED6\\u60C5\\u51B5\\u7701\\u7565\\u4EE5\\u7EE7\\u627F\\u4E3B\\u4F1A\\u8BDD\\u6A21\\u578B" })),\n        thinkingLevel: thinkingLevelType',
  '        modelId: Type2.Optional(Type2.String({ description: "\\u53EF\\u9009\\u76EE\\u6807\\u6A21\\u578B ID\\uFF1B\\u4EC5\\u5728\\u7528\\u6237\\u660E\\u786E\\u8981\\u6C42\\u4F7F\\u7528\\u4E0D\\u540C\\u6A21\\u578B\\u65F6\\u586B\\u5199\\uFF0C\\u5176\\u4ED6\\u60C5\\u51B5\\u7701\\u7565\\u4EE5\\u7EE7\\u627F\\u4E3B\\u4F1A\\u8BDD\\u6A21\\u578B" })),\n        channelId: Type2.Optional(Type2.String({ description: "可选：目标渠道 ID（跨渠道委派时填写）。不传则继承主会话渠道；与 modelId 一起用时模型必须属于该渠道" })),\n        thinkingLevel: thinkingLevelType',
  '\n        channelId: Type2.Optional(Type2.String({ description: "可选：目标渠道 ID（跨渠道委派时填写）'
);

/* ---------------------------------------------------------------- */
/* U3 startDelegation 渠道覆盖                                        */
/* ---------------------------------------------------------------- */
main = patchIdem(
  "U3 startDelegation 支持目标渠道覆盖",
  main,
  '  const effectiveModelId = args.modelId !== void 0 ? assertEnabledModelForChannel({\n    channelId: ctx.channelId,\n    modelId: args.modelId,\n    purpose: "\\u521B\\u5EFA\\u534F\\u4F5C\\u5B50\\u4F1A\\u8BDD"\n  }) : ctx.modelId?.trim() || void 0;\n  const child = createAgentSession(title, ctx.channelId, ctx.workspaceId, effectiveModelId);',
  '  // [补丁 U] 支持跨渠道委派：args.channelId 覆盖父会话渠道\n' +
    '  const requestedChannelId = typeof args.channelId === "string" ? args.channelId.trim() : "";\n' +
    '  const targetChannelId = requestedChannelId || ctx.channelId;\n' +
    '  const crossChannel = targetChannelId !== ctx.channelId;\n' +
    '  let effectiveModelId;\n' +
    '  if (args.modelId !== void 0) {\n' +
    '    effectiveModelId = assertEnabledModelForChannel({\n' +
    '      channelId: targetChannelId,\n' +
    '      modelId: args.modelId,\n' +
    '      purpose: "\\u521B\\u5EFA\\u534F\\u4F5C\\u5B50\\u4F1A\\u8BDD"\n' +
    '    });\n' +
    '  } else if (crossChannel) {\n' +
    '    const targetChannel = getChannelById(targetChannelId);\n' +
    '    if (!targetChannel || !targetChannel.enabled) {\n' +
    '      throw new Error("\\u521B\\u5EFA\\u534F\\u4F5C\\u5B50\\u4F1A\\u8BDD\\u5F15\\u7528\\u7684\\u6E20\\u9053\\u4E0D\\u5B58\\u5728\\u6216\\u672A\\u542F\\u7528: " + targetChannelId);\n' +
    '    }\n' +
    '    const firstEnabledModel = getEnabledAgentModelSource(targetChannel).find((item) => item.enabled);\n' +
    '    if (!firstEnabledModel) {\n' +
    '      throw new Error("\\u6E20\\u9053 " + targetChannelId + " \\u6CA1\\u6709\\u542F\\u7528\\u7684 Agent \\u6A21\\u578B\\uFF0C\\u8BF7\\u663E\\u5F0F\\u4F20 modelId \\u6216\\u5148\\u5728\\u6E20\\u9053\\u8BBE\\u7F6E\\u4E2D\\u542F\\u7528\\u6A21\\u578B");\n' +
    '    }\n' +
    '    effectiveModelId = firstEnabledModel.id;\n' +
    '  } else {\n' +
    '    effectiveModelId = ctx.modelId?.trim() || void 0;\n' +
    '  }\n' +
    '  const child = createAgentSession(title, targetChannelId, ctx.workspaceId, effectiveModelId);',
  "[补丁 U] 支持跨渠道委派"
);

/* ---------------------------------------------------------------- */
/* U4 record.channelId 用目标渠道                                     */
/* ---------------------------------------------------------------- */
main = patchIdem(
  "U4 record.channelId 改用目标渠道（决定 API Key 来源）",
  main,
  '    channelId: ctx.channelId,\n    modelId: effectiveModelId,',
  '    channelId: targetChannelId, // [补丁 U] 决定子会话 API Key 从哪个渠道解析\n    modelId: effectiveModelId,',
  "// [补丁 U] 决定子会话 API Key 从哪个渠道解析"
);

/* ---------------------------------------------------------------- */
/* U5 list_available_agent_models 描述放宽                            */
/* ---------------------------------------------------------------- */
main = patchIdem(
  "U5 list_available_agent_models 描述放宽为全渠道",
  main,
  '\\u5217\\u51FA\\u5F53\\u524D\\u7236\\u4F1A\\u8BDD\\u6E20\\u9053\\u4E0B\\u5DF2\\u542F\\u7528\\u3001\\u53EF\\u7528\\u4E8E\\u534F\\u4F5C\\u5B50 Agent \\u7684\\u6A21\\u578B',
  '\\u5217\\u51FA\\u6240\\u6709\\u5DF2\\u542F\\u7528\\u6E20\\u9053\\u53CA\\u5176\\u53EF\\u7528\\u4E8E\\u534F\\u4F5C\\u5B50 Agent \\u7684\\u6A21\\u578B\\uFF08availableChannels \\u5305\\u542B\\u8DE8\\u6E20\\u9053\\u9009\\u9879\\uFF09',
  '\\u5217\\u51FA\\u6240\\u6709\\u5DF2\\u542F\\u7528\\u6E20\\u9053\\u53CA\\u5176\\u53EF\\u7528\\u4E8E\\u534F\\u4F5C\\u5B50 Agent \\u7684\\u6A21\\u578B'
);

/* ---------------------------------------------------------------- */
/* U7 父渠道不可用时降级（先于 U6，避免 summary 为 null 导致 U6 报错）   */
/* ---------------------------------------------------------------- */
main = patchIdem(
  "U7 父渠道不可用时不抛错（仍可列出其他渠道）",
  main,
  '  const summary = listEnabledAgentModelsForChannel(ctx.channelId, "\\u8BFB\\u53D6\\u534F\\u4F5C\\u5B50\\u4F1A\\u8BDD\\u53EF\\u7528\\u6A21\\u578B");',
  '  // [补丁 U] 父渠道不可用时不抛错，仍返回其他渠道信息\n' +
    '  let summary;\n' +
    '  try {\n' +
    '    summary = listEnabledAgentModelsForChannel(ctx.channelId, "\\u8BFB\\u53D6\\u534F\\u4F5C\\u5B50\\u4F1A\\u8BDD\\u53EF\\u7528\\u6A21\\u578B");\n' +
    '  } catch (error) {\n' +
    '    summary = { channelId: ctx.channelId, channelName: null, provider: null, models: [] };\n' +
    '  }',
  "[补丁 U] 父渠道不可用时不抛错"
);

/* ---------------------------------------------------------------- */
/* U6 返回 availableChannels                                          */
/* ---------------------------------------------------------------- */
main = patchIdem(
  "U6 getAvailableAgentModels 返回全渠道清单",
  main,
  '    modelCount: summary.models.length,',
  '    modelCount: summary.models.length,\n' +
    '    availableChannels: listChannels().filter((channel) => channel.enabled).map((channel) => ({\n' +
    '      channelId: channel.id,\n' +
    '      channelName: channel.name,\n' +
    '      provider: channel.provider,\n' +
    '      models: getEnabledAgentModelSource(channel).filter((item) => item.enabled).map((item) => ({ id: item.id, name: item.name }))\n' +
    '    })),',
  "availableChannels: listChannels().filter((channel) => channel.enabled)"
);

if (main !== before) {
  fs.writeFileSync(mainPath, main, "utf-8");
  console.log(`  已写入: ${mainPath}`);
} else {
  console.log("  无改动");
}

console.log("");
console.log(`汇总：应用 ${applied} 处，跳过 ${skipped} 处，失败 ${failures} 处`);
if (failures > 0) {
  console.error("存在未匹配的补丁点，请人工核对。");
  process.exit(1);
}
console.log("补丁 U 就绪。");
