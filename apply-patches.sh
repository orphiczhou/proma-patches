#!/bin/bash
# Proma 会话管理补丁 — 一键安装脚本 (v0.25)
# v0.25 (2026-12-15): 补丁 W —— Bot 会话指挥（session / remote-session 工具注入 Bot 的 pi 会话 + 建会话限速 + 提示词指引）
# v0.24 (2026-12-15): 适配商业版 0.25.6 升级 —— 补丁 R/S/T 三个脚本的 6 个改名锚点改成「新旧双版本候选」
#   （S1 id→id2、R10 moe→Aoe、S2a cs→is、T1 Ute→sne、T2 LC→DC、T4 SWe→tQe），对 0.23.62 仍幂等可用；
#   补丁 U 退役（目标版本 ≥ 0.25 时不再调用：上游 0.25.6 原生支持 delegate_agent 的 channelId/modelId，
#   原生跨渠道必须传 modelId；< 0.25 仍打，脚本文件保留）；新增补丁 V（BOT 渠道解绑，仅 ≥ 0.25 调用）。
# v0.23 (2026-12-09): 补丁 U —— delegate_agent 跨渠道委派（channelId 参数 + availableChannels）
# v0.22 (2026-12-09): 补丁 T —— 修复子会话在侧栏完全不显示（放宽 sourceDelegationId 硬绑定）
# v0.21 续 (2026-12-09): 补丁 R 补全 R6/R7/R8/R9/R10/R11（拉模型/测试/默认地址/Key 去空白）
#   关键：R1/R2/R3 必须同时打到 agent-runtime.cjs（会话运行时的独立打包），并部署该文件
# 用法: bash apply-patches.sh  （多目标用 apply-patches-multi.sh --target=dev|release|all --rebuild）
# 在 Proma 商业版 v0.23.62 上创建 Dev/Release 版并打补丁（2026-12-08 重建适配）
#
# v0.18 补丁清单：保留 B/E/I/J/K/补丁3/补丁L/补丁P/补丁Q（8 个）；
#   废弃 A（上游 0.23.x 移除 claude 运行时 → 纯 pi 架构，锚点落入 pi 分支且无 sdk 变量，
#   注入会 ReferenceError，pi 会话工具由补丁 P 全量覆盖）；废弃 C/D/F/G/H（v0.17 已废弃）
#   补丁 P 锚点适配：`piBuiltinTools = result2.tools;` → `piBuiltinTools = builtinMcpResult.tools;`
#   （0.23.62 重构），注入 ctx.agentRuntime 改为显式 void 0（pi IIFE 已无该变量，简写属性会 ReferenceError）
# v0.19 (2026-12-08): 补 zod —— 上游 0.23.x 移除 zod 依赖（改用自带 @earendil-works/pi-schema），
#   补丁 P/A 的 MCP/customTools 钩子依赖 zod v4 API，缺失时三组工具静默返回空
#   （会话里看不到 mcp__tree__* / mcp__session__* / mcp__remote-session__*）。
#   修复：解包后若 app/node_modules/zod 缺失，从 assets/vendor/zod（4.4.3，取自 0.15.7 官方包）补入。
# 补丁 Q (v0.20): Pi 运行时 collaboration 注入条件对齐 Claude（修复 delegationDepth 伪可用陷阱）
# v0.21 (2026-12-09): 新增补丁 R（恢复 OpenCode Go 渠道）+ 补丁 S（Proma 官方渠道可关闭）
#   R11: decryptKey 去首尾空白（粘贴的 key 常带前导空格；pi SDK 用 fetch 不 trim，
#   会出现「配置里测试通过、会话里 401 requires an API key」）。
#   注意 agent-runtime.cjs 是独立打包（会话运行时），R1/R2/R3 必须同时打到它——
#   只打 main.cjs 会表现为「渠道配置里测试通过，但会话里仍报渠道已停用」。
#   0.23.62 商业版主动移除了 opencode-go-openai：加载时 purge 直接删存量渠道、buildModel 硬抛停用、
#   isCommercialChannelAllowed 拉黑、normalizePiApi/candidatePiProviders 无该分支、renderer 供应商下拉也删了。
#   补丁 R 逐处还原；补丁 S 解除官方渠道 enabled 硬编码 true。
# v0.16.6 单目录多实例: 同一份 D:\Proma-dev\ 代码，不同 BAT 文件 → 不同实例
# 两变量体系:
#   PROMA_INSTANCE_NAME     — 实例身份标识（remote-session 发现、AppUserModelId、托盘图标）
#   PROMA_INSTANCE_ISOLATED — 数据隔离开关（1=独立, 0=共享正式版）

set -e

PROMA_SRC="${PROMA_SRC:-D:/Proma}"
PROMA_DEV="${PROMA_DEV:-D:/Proma-dev}"
TMPDIR="/tmp/proma-patch-$$"
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"

echo "============================================"
echo " Proma 会话管理补丁 — 一键安装 (v0.25)"
echo " 源: $PROMA_SRC"
echo " 目标: $PROMA_DEV"
echo "============================================"

# ---- 步骤 1: 创建 Dev 版 ----
echo ""
echo "[1/6] 创建 Dev 版..."
if [ -d "$PROMA_DEV" ]; then
  echo "  ⚠ $PROMA_DEV 已存在，跳过复制。如需重建请先删除。"
else
  cp -r "$PROMA_SRC" "$PROMA_DEV"
  echo "  已复制到 $PROMA_DEV"
fi

# 解包 ASAR
cd "$PROMA_DEV/resources"
if [ -f app.asar ] && [ ! -d app ]; then
  echo "  解包 app.asar..."
  npx asar extract app.asar app
  mv app.asar app.asar.disabled
  echo "  解包完成"
else
  echo "  app 目录已存在，跳过解包"
fi

# 合并原生模块
if [ -d app.asar.unpacked/node_modules ]; then
  cp -r app.asar.unpacked/node_modules/* app/node_modules/ 2>/dev/null || true
  echo "  原生模块已合并"
fi

# 补齐 zod（v0.19）——0.23.x 上游移除 zod 依赖，补丁 P/A 钩子依赖 zod v4 API；
#   缺失时 __proma_getPiCustomTools__ 返回 []，pi 会话静默失去 mcp__tree__*/mcp__session__*/mcp__remote-session__*
if [ ! -d "$PROMA_DEV/resources/app/node_modules/zod" ]; then
  ZOD_SRC="$SCRIPT_DIR/assets/vendor/zod"
  if [ -d "$ZOD_SRC" ]; then
    cp -r "$ZOD_SRC" "$PROMA_DEV/resources/app/node_modules/zod"
    echo "  已补入 zod 4.4.3（上游 0.23.x 已移除，源: assets/vendor/zod）"
  else
    echo "  ⚠ 缺 zod 源（assets/vendor/zod），pi 三组工具将不可用"
  fi
fi

# 独立 profile 初始化（dev/pro；release 公用正式版 ~/.proma 不需同步）
# 注：cloud-auth.json 含 safeStorage 加密 token，跨实例(userData)无法解密，不同步——dev/pro 需各自登录配置 API Key
#
# ⚠ v0.24 修复（2026-12-15 数据事故）：此处原先无条件 cp 覆盖 ~/.proma-{dev,pro}/channels.json。
#   channels.json 里每个渠道的 apiKey 是用**各实例 userData 的 safeStorage 密钥**加密的密文，
#   用原版 profile 的文件覆盖后：① 原版没有的渠道（如 OpenCode Go）被直接抹掉；
#   ② 原版带来的密文在本实例下解不开。实测 0.25.6 重建时把 pro 的 OpenCode Go 渠道覆盖丢失
#   （靠启动前备份恢复）。user-profile.json 同理不该在已有 profile 上覆盖。
#   规则改为：**仅当目标 profile 尚无该文件时**才从 ~/.proma 初始化一次；已存在则一律不动。
for _p in dev pro; do
  mkdir -p "$HOME/.proma-$_p"
  for _f in channels.json user-profile.json; do
    if [ -e "$HOME/.proma-$_p/$_f" ]; then
      echo "  ~/.proma-$_p/$_f 已存在，保留不覆盖"
    elif [ -f "$HOME/.proma/$_f" ]; then
      cp "$HOME/.proma/$_f" "$HOME/.proma-$_p/" && echo "  ~/.proma-$_p/$_f 不存在，已从 ~/.proma 初始化"
    fi
  done
done
[ -n "$(ls "$HOME/.proma-dev/channels.json" "$HOME/.proma-pro/channels.json" 2>/dev/null)" ] \
  && echo "  注意：首次在独立 profile 运行时，从 ~/.proma 拷来的渠道密文无法解密，需在各实例重新填 API Key"

# ---- 步骤 2: 提取 main.cjs ----
echo ""
echo "[2/6] 提取 main.cjs..."
mkdir -p "$TMPDIR"
# v0.24：任何退出路径（含补丁失败 exit 1）都清理临时目录；原先只在正常结尾 rm，出错会残留。
trap 'rm -rf -f "$TMPDIR" 2>/dev/null' EXIT
npx asar extract "$PROMA_SRC/resources/app.asar" "$TMPDIR/app"
cp "$TMPDIR/app/dist/main.cjs" "$TMPDIR/main-patched.cjs"
echo "  已提取到 $TMPDIR/main-patched.cjs"

# 目标 app 版本（asar 内 package.json）—— v0.24：补丁 U 退役 / 补丁 V 接入按它判断
APP_VERSION=$(grep -o '"version": "[0-9.]*"' "$TMPDIR/app/package.json" 2>/dev/null | head -1 | grep -o '[0-9.]*' || echo "0")
echo "  目标版本: $APP_VERSION"
# version_ge A B → A ≥ B（取不到版本时按 "0" 处理：U 照打、V 跳过）
version_ge() { [ "$(printf '%s\n%s\n' "$1" "$2" | sort -V | head -1)" = "$2" ]; }
# 审计 M-C：版本取不到时原先按 "0" 处理 → 补丁 V 会被「跳过」而不是终止，绕过了「V 失败即终止」。
#   版本未知 = 锚点是否匹配未知，一律终止（此时实例目录是步骤 1 重建出的未打补丁原版，勿启动）。
if [ "$APP_VERSION" = "0" ]; then
  echo "  !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
  echo "  !!! 无法从 app/package.json 确定目标版本，补丁门控（U 退役 / V 接入）无法判断 !!!"
  echo "  !!! —— 终止部署。实例目录是未打补丁的原版，勿在此状态启动。              !!!"
  echo "  !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
  exit 1
fi

# ---- 步骤 3: 打补丁 ----
echo ""
echo "[3/6] 打 sed 补丁..."

# 补丁 A: [v0.18 废弃] claude 运行时 MCP 钩子 — 上游 0.23.x 移除 claude 运行时（纯 pi 架构，claude-agent-sdk 痕迹 0）
#   0.23.62 中锚点 const dynamicCtx = buildDynamicContext({ 落在 pi IIFE（212162），作用域无 sdk 变量：
#   注入行引用 sdk 会 ReferenceError 崩会话创建；且与补丁 P 重复注入 session/remote-session/tree 三组。
#   pi 会话的三组工具由补丁 P（__proma_getPiCustomTools__）全量提供。
echo "  补丁 A: 跳过（v0.18 废弃：上游 0.23.x 移除 claude 运行时，pi 由补丁 P 覆盖）"

# 补丁 P (v0.20, v0.18 锚点适配): pi 运行时注入 tree/session/remote-session customTools
#   pi IIFE 内 buildPiBuiltinTools 之后，调 patches 的 __proma_getPiCustomTools__ 把三组工具作为 customTools 注入。
#   v0.18 锚点: `piBuiltinTools = builtinMcpResult.tools;`（0.23.62 重构，piSdk 在 212105 定义、锚点在 212153，10 空格缩进唯一）
#   agentRuntime: void 0 — 0.23.62 pi IIFE 已无 agentRuntime 变量，简写属性会 ReferenceError；patches 仅透传，undefined 无害
echo "  补丁 P: pi customTools 注入..."
sed -i 's|          piBuiltinTools = builtinMcpResult.tools;|          piBuiltinTools = builtinMcpResult.tools;\n          if(typeof global.__proma_getPiCustomTools__==="function"){try{piBuiltinTools.push(...await global.__proma_getPiCustomTools__(piSdk,{sessionId,workspaceSlug,channelId,modelId,workspaceId,agentRuntime: void 0,agentCwd,sessionMeta}));}catch(e){console.warn("[Proma] pi custom tools load failed:",e);}}|' "$TMPDIR/main-patched.cjs"
grep -q '__proma_getPiCustomTools__' "$TMPDIR/main-patched.cjs" && echo "    (补丁 P 已打)" || { echo "    (补丁 P 未匹配!!! pi MCP 兼容)"; }

# 补丁 Q (v0.20): Pi 运行时 collaboration 注入条件对齐 Claude（修复 delegationDepth 伪可用陷阱）
#   Pi 路径缺 delegationDepth 检查 → depth>0 的 pi 子会话看到 collaboration 工具但调用即 throw
#   锚点 triggeredBy !== "delegation";（带分号，Pi 独有特征），sed 对齐 Claude 的完整条件
#   效果：depth>0 的 pi 子会话不再看到 collaboration 工具，与 Claude 行为一致
echo "  补丁 Q: Pi collaboration 注入条件对齐 Claude（delegationDepth 检查）..."
sed -i 's|triggeredBy !== "delegation";|triggeredBy !== "delegation" \&\& (ctx.sessionMeta?.delegationDepth ?? 0) === 0;|' "$TMPDIR/main-patched.cjs"
grep -q '(ctx.sessionMeta?.delegationDepth ?? 0) === 0' "$TMPDIR/main-patched.cjs" && echo "    (补丁 Q 已打)" || { echo "    (补丁 Q 未匹配!!! P0 delegationDepth)"; }

# 补丁 B: API 桥接 + 插件加载
echo "  补丁 B: API 桥接..."
sed -i 's|^init_index();$|init_index();\ntry{global.__proma__={createAgentSession,forkAgentSession,listAgentSessions,getAgentSessionMeta,updateAgentSessionMeta,deleteAgentSession,listChannels,getChannelById,getAgentWorkspace,listAgentWorkspaces,getAgentSessionSDKMessages,runAgentHeadless};require("./proma-dev-patches.cjs");}catch(e){console.error("[Plugin] load failed:",e);}|' "$TMPDIR/main-patched.cjs"
grep -q 'global.__proma__=' "$TMPDIR/main-patched.cjs" && grep -q 'require("./proma-dev-patches.cjs")' "$TMPDIR/main-patched.cjs" && echo "    (补丁 B 已打)" || { echo "    (补丁 B 未匹配!!! P0 地基)"; }

# 补丁 C: [v0.17 废弃] 频道/模型元数据覆盖 — 上游 v0.15.7 渲染层 AgentView.tsx:485-486 已 sessionMeta 优先 + IPC 透传
#   主进程 10 处 sed 冗余；插件走 getAgentSessionMeta 独立链路，不依赖 __effChannelId/resolvedModel
echo "  补丁 C: 跳过（上游 v0.15.7 渲染层已 sessionMeta 优先，废弃）"

# 补丁 D: [v0.17 废弃] DeepSeek 子Agent → V4 Pro — DEEPSEEK_SUBAGENT_MODEL_ID 是幽灵常量(全仓0命中)
#   main.cjs 的 deepseek-v4-flash(2处) 是频道模型注册表(channel-manager.ts)，sed 会改坏频道配置
echo "  补丁 D: 跳过（幽灵常量，sed 会改坏频道注册表，废弃）"

# 补丁 E: 实例隔离 — userData 路径（v0.16.5 两变量体系）
echo "  补丁 E: userData 隔离..."
sed -i 's/if (!\(import_electron[0-9]*\)\.app\.isPackaged) {/if (!\1.app.isPackaged || process.env.PROMA_INSTANCE_ISOLATED === "1") {/g' "$TMPDIR/main-patched.cjs"

# 补丁 F: [v0.17 废弃] 跨频道 sdkSessionId 断裂防护 — 上游 v0.15.7 已原生实现
#   见 ipc.ts:2449 (切内核) + agent-orchestrator.ts:728/1002/1979/2360 (sdkSessionId=undefined)
#   旧 sed 在 minified 单行 main.cjs 上匹配多处+\\&转义产生 \let 非法码，破坏语法
echo "  补丁 F: 跳过（上游 v0.15.7 已实现 sdkSessionId 跨内核/频道清理，废弃）"

# 补丁 G: [v0.17 废弃] CLAUDE_CONFIG_DIR 无条件覆盖 — 上游 v0.15.7 已无条件化
#   main.cjs 3处 CLAUDE_CONFIG_DIR 全无 PROMA_DEV 守卫(agent-session-manager.ts:28-30 + spawn env)，fork 0/3→3/3 已原生修复
echo "  补丁 G: 跳过（上游 v0.15.7 已无条件覆盖 CLAUDE_CONFIG_DIR，废弃）"

# 补丁 H: [v0.17 废弃] 跨频道/模型切换全清 sdkSessionId — 上游 v0.15.7 已原生实现
#   见 agent-orchestrator.ts:1002/1979/2360 (sdkSessionId: undefined)。废弃理由同补丁 F
echo "  补丁 H: 跳过（上游 v0.15.7 已实现，废弃）"

# 补丁 I: 禁用更新检查（v0.17 单行版 — 上游无开关，autoDownload=true 硬编码，必须补丁）
#   main.cjs 里 function initAutoUpdater(mainWindow2) { 唯一匹配，{ 后即换行，函数体非深度 minify
echo "  补丁 I: 禁用更新检查（单行注入 return）..."
sed -i 's/function initAutoUpdater(mainWindow2) {/function initAutoUpdater(mainWindow2) {return;/' "$TMPDIR/main-patched.cjs"
grep -q 'function initAutoUpdater(mainWindow2) {return;' "$TMPDIR/main-patched.cjs" && echo "    (补丁 I 已打)" || echo "    (补丁 I 未匹配!!!)"

# 补丁 J: AppUserModelId 动态隔离（v0.17 修复 $$ bug — 模板串应为 ${...} 非 $${...}）
#   旧 sed 实际已成功应用(requestSingleInstanceLock 区域保留换行)，但注入的 com.proma.$${...} 多了一个 $
#   运行时 AUMID 成 com.proma.$dev(多前导$)，功能上仍区分实例但不规范；本次修正为单 $
echo "  补丁 J: AppUserModelId 动态隔离（修复 $$ → $）..."
sed -i 's/if (!\(import_electron[0-9]*\)\.app\.requestSingleInstanceLock())/if (process.env.PROMA_INSTANCE_NAME) {\n      \1.app.setAppUserModelId(`com.proma.${process.env.PROMA_INSTANCE_NAME}`);\n    }\n    if (!\1.app.requestSingleInstanceLock())/' "$TMPDIR/main-patched.cjs"
grep -q 'com\.proma\.\${process.env.PROMA_INSTANCE_NAME}' "$TMPDIR/main-patched.cjs" && echo "    (补丁 J 已打)" || echo "    (补丁 J 未匹配!!!)"

# 补丁 K: userData 路径动态化（v0.17 单行版 — 适配 minified main.cjs）
#   旧多行版用 \n 匹配，但 main.cjs 是单行 minified，永远不匹配。改为单行字符串替换。
echo "  补丁 K: userData 路径动态化..."
sed -i 's/"@proma\/electron-dev"/"@proma\/electron-"+(process.env.PROMA_INSTANCE_NAME||"dev")/g' "$TMPDIR/main-patched.cjs"
grep -q '@proma/electron-"+(process.env.PROMA_INSTANCE_NAME' "$TMPDIR/main-patched.cjs" && echo "    (补丁 K 已打)" || echo "    (补丁 K 未匹配!!!)"

# 补丁 L: 独立 profile 通用标识（PROMA_INDEPENDENT_PROFILE=1 → .proma-<INSTANCE_NAME>）
#   bat 设 PROMA_INDEPENDENT_PROFILE=1 时，profile 按 PROMA_INSTANCE_NAME 建立（dev→.proma-dev / pro→.proma-pro）
#   不设则走原逻辑（release ~/.proma A方案 / 正式版 ~/.proma）
#   通用机制：任何实例设此标识即独立 profile（不只 pro）；pro 独立后需重新配置 channels/API Key
echo "  补丁 L: 独立 profile 标识（PROMA_INDEPENDENT_PROFILE=1 → .proma-<INSTANCE>）..."
sed -i 's/function getConfigDirName() {/function getConfigDirName() {if(process.env.PROMA_INDEPENDENT_PROFILE==="1"\&\&process.env.PROMA_INSTANCE_NAME)return ".proma-"+process.env.PROMA_INSTANCE_NAME;/' "$TMPDIR/main-patched.cjs"
grep -q 'PROMA_INDEPENDENT_PROFILE' "$TMPDIR/main-patched.cjs" && echo "    (补丁 L 已打)" || echo "    (补丁 L 未匹配!!!)"

# 补丁 R (v0.21, 2026-12-09)：恢复 OpenCode Go 渠道（商业版主动移除）
#   五处：normalizePiApi 协议分支（缺了会误判 anthropic-messages）、candidatePiProviders 模型目录、
#   buildModel 硬抛「渠道已停用」、isCommercialChannelAllowed 黑名单（加载时 purge 会直接删存量渠道）、
#   renderer 的 nfn 供应商下拉列表（否则 UI 里选不到）。
# 补丁 S (v0.21)：Proma 官方渠道可关闭 —— updateChannel 原硬编码 enabled:true，UI 开关点了会被改回。
#   设 PROMA_SKIP_S_OFFICIAL=1 可跳过此补丁。
echo "  补丁 R/S: 恢复 OpenCode Go + 官方渠道可关闭..."
node "$SCRIPT_DIR/assets/patch-opencode-and-official.cjs" "$TMPDIR/main-patched.cjs" "$TMPDIR/app/dist/renderer/assets" "$TMPDIR/app/dist/agent-runtime.cjs" \
  && echo "    (补丁 R/S 已打)" || echo "    (补丁 R/S 未完全匹配，见上方明细!!!)"

# 补丁 V (v0.24, 2026-12-15)：BOT 渠道解绑 —— Bot 可使用用户自己的渠道（OpenCode Go / custom 等）
#   0.25.6 的 Bot 不走普通 Agent 的模型链路（channels.json → createAgentSession → buildModel），
#   而是独立的 BotModelRoute（官方 / openai-codex 两种），canConfigureBotModels() 对普通用户恒 false，
#   所以补丁 R 对 Bot 无效。本补丁新增「用户渠道」路由形态，会话构建复用 channel-manager 的 buildModel。
#   只改 main.cjs（$TMPDIR/main-patched.cjs，与 R/S 同一份）+ renderer 的 BotWindow-*.js（$TMPDIR/app 内）。
#   锚点针对 0.25.6，仅目标版本 ≥ 0.25 时调用（0.23.62 也有 BotWindow-*.js，但不能靠文件存在判断）。
#   失败（exit 1）时终止部署、不静默；运行时可用 PROMA_BOT_CHANNEL_UNLOCK=0 回到上游行为。
#   共 23 处：main.cjs 16（V0–V7 / V9×5 / V10–V12）+ 渲染层 BotWindow 7（W1–W7）。
#   冒烟：node assets/smoke-bot-channel-unlock.cjs <main.cjs> [BotWindow-*.js]
PATCH_V_STATUS="跳过（版本 < 0.25）"
if version_ge "$APP_VERSION" 0.25; then
  echo "  补丁 V: BOT 渠道解绑（Bot 可用用户自己的渠道，如 OpenCode Go）..."
  if node "$SCRIPT_DIR/assets/patch-bot-channel-unlock.cjs" "$TMPDIR/main-patched.cjs" "$TMPDIR/app/dist/renderer/assets"; then
    echo "    (补丁 V 已打)"
    PATCH_V_STATUS="已打"
  else
    echo "    !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
    echo "    !!! 补丁 V 未完全打上（exit 1，见上方明细）：main.cjs / 渲染层可能只改了一半， !!!"
    echo "    !!! Bot 可能仍只能用官方渠道，或点选自有渠道时报「订阅登录已失效」。           !!!"
    echo "    !!! 补丁 V 是本次升级的主要目的，不允许「没打上却报安装完成」——终止部署。 !!!"
    echo "    !!! 实例目录已被重建为未打补丁的原版（步骤 1 已完成），勿在此状态启动。   !!!"
    echo "    !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
    PATCH_V_STATUS="失败"
    # 指挥官裁决（2026-12-15）：V 失败即终止。BOT 解绑是升级的主要目的，静默降级 = 虚假完成。
    # 此时实例目录状态：步骤 1 已把原版复制并解包（= 未打补丁的原版），后续补丁尚未部署。
    # profile 独立于实例目录、不受影响；修复锚点后重跑即可（--rebuild 会再次重建）。
    exit 1
  fi
else
  echo "  补丁 V: 跳过（目标版本 $APP_VERSION < 0.25，补丁 V 锚点针对 0.25.x 的 Bot 窗口）"
fi

# 补丁 W (v0.25, 2026-12-15)：Bot 会话指挥 —— Bot 的主对话 pi 会话注入 session / remote-session 工具
#   Bot 用精简工具集（openHostedPiSession 里 customTools = [...deps.customTools, ...guarded]），
#   补丁 P 注入的三组工具进不了它。工具本体在 proma-dev-patches.cjs（__proma_getPiSessionTools__），
#   本脚本只改 main.cjs 两处：customTools 组装处 + 系统提示词追加用法指引。
#   调用方按外部语义：可列会话/读消息/建会话/发消息/归档（W2）；不能 fork 会话；建会话、发消息、归档各有滚动窗口限额，
#   每次建会话/发消息/归档追加一行到 <profile>/bot-session-tools.jsonl。仅 purpose=main 的会话注入。
#   开关 PROMA_BOT_SESSION_TOOLS=0。锚点针对 0.25.6；失败即终止（与补丁 V 同口径）。
PATCH_W_STATUS="跳过（版本 < 0.25）"
if version_ge "$APP_VERSION" 0.25; then
  echo "  补丁 W: Bot 会话指挥（session / remote-session 工具注入 Bot）..."
  if node "$SCRIPT_DIR/assets/patch-bot-session-tools.cjs" "$TMPDIR/main-patched.cjs"; then
    echo "    (补丁 W 已打)"
    PATCH_W_STATUS="已打"
  else
    echo "    !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
    echo "    !!! 补丁 W 未完全打上（exit 1，见上方明细）：Bot 可能仍无法指挥会话，或只带了工具没有用法指引 !!!"
    echo "    !!! —— 终止部署。实例目录是未打完补丁的原版，勿在此状态启动。                          !!!"
    echo "    !!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!!"
    PATCH_W_STATUS="失败"
    exit 1
  fi
else
  echo "  补丁 W: 跳过（目标版本 $APP_VERSION < 0.25）"
fi

# 补丁 T (v0.22, 2026-12-09)：修复子会话在侧栏完全不显示
#   商业版把「是否子会话」硬绑 sourceDelegationId（Ute/LC/KLt），但库里大量会话
#   只有 parentSessionId、没有 sourceDelegationId（实测 pro 553 个 / release 198 个），
#   于是这些会话既不是 root 也挂不上父 → 彻底消失。
#   放宽为「有 parentSessionId 即视为子会话」；父不在场时 Hte 自带兜底当 root 显示，不会消失。
#   ⚠️ 只改渲染层；主进程 nanju-router-gate 用 sourceDelegationId 做 W19 写权限豁免，绝不触碰。
#   设 PROMA_SKIP_T=1 可跳过。
echo "  补丁 T: 修复子会话在侧栏完全不显示..."
node "$SCRIPT_DIR/assets/patch-delegated-child-visibility.cjs" "$TMPDIR/app/dist/renderer/assets" \
  && echo "    (补丁 T 已打)" || echo "    (补丁 T 未完全匹配，见上方明细!!!)"

# 补丁 U (v0.23, 2026-12-09)：delegate_agent/delegate_agents 支持跨渠道委派
#   原实现双重锁在父会话渠道：assertEnabledModelForChannel 校验 + createAgentSession 创建。
#   加 channelId 参数后，子会话可用任意已启用渠道的模型；record.channelId 决定 API Key 来源。
#   同时 list_available_agent_models 返回 availableChannels（全渠道清单），父渠道不可用时不抛错。
#   设 PROMA_SKIP_U=1 可跳过。
# v0.24：目标版本 ≥ 0.25 时退役 —— 上游 0.25.6 原生实现跨渠道委派（delegate_agent 已带 channelId/channelName/modelId，
#   resolveDelegationRoute），补丁 U 的 7 个锚点全部消失；脚本文件保留不删。< 0.25 仍调用。
if version_ge "$APP_VERSION" 0.25; then
  echo "  补丁 U: 跳过（v0.24 退役：上游 0.25.6 原生支持 delegate_agent 的 channelId/modelId）"
else
  echo "  补丁 U: 跨渠道委派..."
  node "$SCRIPT_DIR/assets/patch-cross-channel-delegation.cjs" "$TMPDIR/main-patched.cjs" \
    && echo "    (补丁 U 已打)" || echo "    (补丁 U 未完全匹配，见上方明细!!!)"
fi

echo "  补丁处理完成（v0.25 保留 B/E/I/J/K/补丁3/补丁L/补丁P/补丁Q/补丁R/补丁S/补丁T；补丁 V $PATCH_V_STATUS；补丁 W $PATCH_W_STATUS；补丁 U 在 ≥0.25 退役、<0.25 仍打；A/C/D/F/G/H 已废弃）"

# 补丁 3: 托盘图标颜色化（v0.17 重新实现 — 用户要实例颜色对应；上游 iconTemplate.png 是 macOS Template 单色，Windows 渲染黑）
#   按 PROMA_INSTANCE_NAME 映射 proma-logos 彩色 png（dev=白/pro=绿/release=蓝），Electron Tray 自动缩放
echo "  补丁 3: 托盘图标颜色化（iconTemplate.png → 按 INSTANCE 彩色 png）..."
sed -i 's#"iconTemplate\.png"#{dev:"proma-white.png",pro:"proma-emerald.png",release:"proma-blue.png"}[process.env.PROMA_INSTANCE_NAME]||"proma-white.png"#' "$TMPDIR/main-patched.cjs"
grep -q '{dev:"proma-white.png",pro:"proma-emerald.png",release:"proma-blue.png"}' "$TMPDIR/main-patched.cjs" && echo "    (补丁 3 已打)" || echo "    (补丁 3 未匹配!!!)"

# ---- 步骤 4: 部署 ----
echo ""
echo "[4/6] 部署文件..."
mkdir -p "$PROMA_DEV/resources/app/dist"
cp "$TMPDIR/main-patched.cjs" "$PROMA_DEV/resources/app/dist/main.cjs"
cp "$SCRIPT_DIR/proma-dev-patches.cjs" "$PROMA_DEV/resources/app/dist/"
cp "$SCRIPT_DIR/proma-mcp-server.cjs" "$PROMA_DEV/resources/app/dist/"
cp "$SCRIPT_DIR/tree-engine.cjs" "$PROMA_DEV/resources/app/dist/"
# agent-runtime.cjs 是会话运行时的独立打包（模型构建在这里），补丁 R1/R2/R3 已打进 $TMPDIR 版本
if [ -f "$TMPDIR/app/dist/agent-runtime.cjs" ]; then
  cp "$TMPDIR/app/dist/agent-runtime.cjs" "$PROMA_DEV/resources/app/dist/agent-runtime.cjs"
  echo "  agent-runtime.cjs 已部署（含补丁 R1/R2/R3）"
else
  echo "  ⚠ 缺 $TMPDIR/app/dist/agent-runtime.cjs，会话仍会报渠道已停用"
fi
echo "  文件已部署到 $PROMA_DEV/resources/app/dist/"

# 同步 renderer
echo "  同步 renderer..."
cp -r "$TMPDIR/app/dist/renderer/"* "$PROMA_DEV/resources/app/dist/renderer/" 2>/dev/null || true
# 移除 hydration 幂等守卫（补丁 E renderer）
sed -i 's/if(qe.has(e))return qe;//g' "$PROMA_DEV/resources/app/dist/renderer/assets/index-"*.js 2>/dev/null || echo "   (renderer 补丁跳过)"

# 部署 Tree 面板 UI（tree-harness 自定义文件，不在商业版 asar；renderer 同步带不过来）
echo "  部署 Tree 面板 UI（proma-tree-view）..."
_TREE_VIEW_SRC="$SCRIPT_DIR/release/tree-system-v0.2.2/patch-l"
if [ -f "$_TREE_VIEW_SRC/proma-tree-view.js" ]; then
  cp "$_TREE_VIEW_SRC/proma-tree-view.js" "$PROMA_DEV/resources/app/dist/renderer/assets/" && echo "    (proma-tree-view.js 已部署)"
  cp "$_TREE_VIEW_SRC/proma-tree-view.css" "$PROMA_DEV/resources/app/dist/renderer/assets/" 2>/dev/null || true
  # 往 index.html 注入 link + script（幂等：grep -q 守卫，重复 rebuild 不双重注入）
  _IDX="$PROMA_DEV/resources/app/dist/renderer/index.html"
  grep -q 'proma-tree-view.css' "$_IDX" 2>/dev/null || sed -i 's#</head>#<link rel="stylesheet" href="./assets/proma-tree-view.css">\n  </head>#' "$_IDX" 2>/dev/null
  grep -q 'proma-tree-view.js' "$_IDX" 2>/dev/null || sed -i 's#</body>#<script src="./assets/proma-tree-view.js"></script>\n  </body>#' "$_IDX" 2>/dev/null
  echo "    (index.html 注入 link+script，幂等)"
else
  echo "  ⚠ Tree 面板源缺失（$_TREE_VIEW_SRC/proma-tree-view.js），跳过"
fi

# 部署 Tree 面板 preload 桥接（promaTreeIpc 追加到商业 preload 末尾，幂等）
# 根因：商业 preload.cjs 只 exposeInMainWorld("electronAPI")，未暴露 window.promaTreeIpc
# → proma-tree-view.js getIpc() 返回 null → "IPC不可用"。此处追加 patch-l 的 promaTreeIpc 块。
echo "  部署 Tree 面板 preload 桥接（promaTreeIpc）..."
_PRELOAD="$PROMA_DEV/resources/app/dist/preload.cjs"
if [ -f "$SCRIPT_DIR/proma-tree-preload-snippet.js" ]; then
  # 前置换行防合并（printf '\n' 始终安全，即使 preload 已带尾换行也只多一空行）
  grep -q 'promaTreeIpc' "$_PRELOAD" 2>/dev/null || { printf '\n'; cat "$SCRIPT_DIR/proma-tree-preload-snippet.js"; } >> "$_PRELOAD"
  echo "    (preload promaTreeIpc 桥接已追加，幂等)"
else
  echo "  ⚠ proma-tree-preload-snippet.js 缺失，Tree 面板 IPC 将不可用"
fi

# 对齐版本号
echo "  对齐版本号..."
VERSION=$(grep -o '"version": "[0-9.]*"' "$PROMA_DEV/package.json" 2>/dev/null | head -1 | grep -o '[0-9.]*' || echo "0.12.23")
sed -i "s/\"version\": \"0.12.X\"/\"version\": \"$VERSION\"/g" "$PROMA_DEV/resources/app/package.json" 2>/dev/null || true

# ---- 步骤 4.5: exe 副本 + rcedit 染色图标（dev=白/pro=绿/release=蓝）----
echo ""
echo "[4.5/6] 复制 exe 副本 + rcedit 染色图标..."
ICO_ASSETS="$SCRIPT_DIR/assets"
ICO_DIR="$ICO_ASSETS/ico"
mkdir -p "$ICO_DIR"

# 首次安装 npm 工具（rcedit@5.0.2 + jimp@0.22.10 + png-to-ico）
# ⚠️ jimp 必须 pin 0.22.10（latest 1.6.1 破坏 jimp.read API）
if [ ! -d "$ICO_ASSETS/node_modules/rcedit" ]; then
  echo "  首次安装 rcedit@5.0.2 + jimp@0.22.10 + png-to-ico..."
  (cd "$ICO_ASSETS" && { [ -f package.json ] || npm init -y >/dev/null 2>&1; } && \
   npm install rcedit@5.0.2 jimp@0.22.10 png-to-ico --no-audit --no-fund 2>&1 | tail -2) \
    || echo "    (npm install 失败，exe 染色将跳过)"
fi

if [ -d "$ICO_ASSETS/node_modules/rcedit" ] && [ -f "$SCRIPT_DIR/scripts/build-ico.cjs" ]; then
  # 生成三色多尺寸 ico（含 16x16 状态栏小图标；源 PNG 全部来自商业版 proma-logos，无需染色）
  [ -f "$ICO_DIR/dev.ico" ]     || node "$SCRIPT_DIR/scripts/build-ico.cjs" "$PROMA_SRC/resources/proma-logos/proma-white.png"    "$ICO_DIR/dev.ico"     || echo "    (dev.ico 生成失败)"
  [ -f "$ICO_DIR/pro.ico" ]     || node "$SCRIPT_DIR/scripts/build-ico.cjs" "$PROMA_SRC/resources/proma-logos/proma-emerald.png"  "$ICO_DIR/pro.ico"     || echo "    (pro.ico 生成失败)"
  [ -f "$ICO_DIR/release.ico" ] || node "$SCRIPT_DIR/scripts/build-ico.cjs" "$PROMA_SRC/resources/proma-logos/proma-blue.png"     "$ICO_DIR/release.ico" || echo "    (release.ico 生成失败)"
  # 复制三份 exe 副本 + rcedit 注入对应图标（rcedit 改副本，原 Proma.exe 不动 — 进程锁保护）
  cp "$PROMA_DEV/Proma.exe" "$PROMA_DEV/Proma-white.exe"
  cp "$PROMA_DEV/Proma.exe" "$PROMA_DEV/Proma-green.exe"
  cp "$PROMA_DEV/Proma.exe" "$PROMA_DEV/Proma-blue.exe"
  node "$SCRIPT_DIR/scripts/set-exe-icon.cjs" "$PROMA_DEV/Proma-white.exe" "$ICO_DIR/dev.ico"     || echo "    (Proma-white.exe 染色失败)"
  node "$SCRIPT_DIR/scripts/set-exe-icon.cjs" "$PROMA_DEV/Proma-green.exe" "$ICO_DIR/pro.ico"     || echo "    (Proma-green.exe 染色失败)"
  node "$SCRIPT_DIR/scripts/set-exe-icon.cjs" "$PROMA_DEV/Proma-blue.exe"  "$ICO_DIR/release.ico" || echo "    (Proma-blue.exe 染色失败)"
  echo "  exe 副本染色完成: Proma-white.exe(白) / Proma-green.exe(绿) / Proma-blue.exe(蓝)"
else
  echo "  ⚠ rcedit/build-ico 未就绪，仅复制未染色副本（bat 仍可启动，但图标是默认色）"
  cp "$PROMA_DEV/Proma.exe" "$PROMA_DEV/Proma-white.exe" 2>/dev/null
  cp "$PROMA_DEV/Proma.exe" "$PROMA_DEV/Proma-green.exe" 2>/dev/null
  cp "$PROMA_DEV/Proma.exe" "$PROMA_DEV/Proma-blue.exe" 2>/dev/null
fi

# ---- 步骤 4.6: 窗口/任务栏图标按实例选色（v0.24 固化） ----
# 背景：主窗口 BrowserWindow 的 icon 走 getIconPath2() → app/dist/resources/icon.ico。
# 该目录不在 asar 里（上游打包后由 resourcesPath 提供），解包形态下不存在 → icon: undefined →
# Windows 用 Electron 默认黑图标（任务栏黑）。重建会丢，所以固化在本脚本而不是手工补。
# dev 与 pro 共用同一份 dist，所以不能放固定色：把三个 ico 都放进去，并让 getIconPath2()
# 按 PROMA_INSTANCE_NAME 选色（与补丁 3 托盘图标同一映射）。非 win32 分支不动。
if [ -f "$ICO_DIR/dev.ico" ] && [ -f "$ICO_DIR/pro.ico" ] && [ -f "$ICO_DIR/release.ico" ]; then
  _ICON_DIR="$PROMA_DEV/resources/app/dist/resources"
  mkdir -p "$_ICON_DIR"
  cp "$ICO_DIR/dev.ico" "$_ICON_DIR/icon-dev.ico"
  cp "$ICO_DIR/pro.ico" "$_ICON_DIR/icon-pro.ico"
  cp "$ICO_DIR/release.ico" "$_ICON_DIR/icon-release.ico"
  cp "$ICO_DIR/dev.ico" "$_ICON_DIR/icon.ico"   # 兜底（无 PROMA_INSTANCE_NAME 时）
  node -e '
    const fs = require("fs"); const p = process.argv[1]; let s = fs.readFileSync(p, "utf-8");
    const from = "    return (0, import_path9.join)(resourcesDir, \"icon.ico\");";
    const marker = "proma-patch:window-icon-by-instance";
    if (s.includes(marker)) { console.log("    (窗口图标按实例选色：已打过)"); process.exit(0); }
    if (s.split(from).length - 1 !== 1) { console.log("    !!! 窗口图标补丁锚点不唯一/缺失，未修改（任务栏可能黑）"); process.exit(0); }
    s = s.replace(from, () => "    /* " + marker + " */\n    const __instIcon = process.env.PROMA_INSTANCE_NAME;\n    if (__instIcon === \"pro\" || __instIcon === \"release\") return (0, import_path9.join)(resourcesDir, \"icon-\" + __instIcon + \".ico\");\n" + from);
    fs.writeFileSync(p, s, "utf-8"); console.log("    (窗口图标按实例选色：已打)");
  ' "$PROMA_DEV/resources/app/dist/main.cjs"
  node --check "$PROMA_DEV/resources/app/dist/main.cjs" && echo "    (main.cjs 语法 OK)" || echo "    !!! 窗口图标补丁后 main.cjs 语法错误!!"
else
  echo "  ⚠ 三色 ico 未就绪，跳过窗口图标补丁（dist/resources/icon.ico 不存在 → 任务栏默认黑图标）"
fi

# ---- 步骤 5: 创建启动脚本 ----
echo ""
echo "[5/6] 创建启动脚本..."
cat > "$PROMA_DEV/start-dev.bat" << 'BATEOF'
@echo off
set PROMA_INSTANCE_NAME=dev
set PROMA_INSTANCE_ISOLATED=1
set PROMA_DEV=1
set PROMA_INDEPENDENT_PROFILE=1
start "PromaDev" "%~dp0Proma-white.exe"
exit
BATEOF
echo "  已创建 $PROMA_DEV/start-dev.bat"

cat > "$PROMA_DEV/start-pro.bat" << 'BATEOF'
@echo off
set PROMA_INSTANCE_NAME=pro
set PROMA_INSTANCE_ISOLATED=1
set PROMA_DEV=1
set PROMA_INDEPENDENT_PROFILE=1
start "PromaPro" "%~dp0Proma-green.exe"
exit
BATEOF
echo "  已创建 $PROMA_DEV/start-pro.bat"

cat > "$PROMA_DEV/start-release.bat" << 'BATEOF'
@echo off
REM release 实例公用正式版 profile（~/.proma + userData @proma/electron）：不设 PROMA_DEV/ISOLATED
REM 仅 PROMA_INSTANCE_NAME=release 用于 AUMID 区分单实例锁（数据公用正式版，请勿同时运行）
set PROMA_INSTANCE_NAME=release
start "PromaRelease" "%~dp0Proma-blue.exe"
exit
BATEOF
echo "  已创建 $PROMA_DEV/start-release.bat"

# ---- 步骤 6: 清理 ----
echo ""
echo "[6/6] 清理临时文件..."
rm -rf "$TMPDIR"

# ---- 完成 ----
echo ""
if [ "$PATCH_V_STATUS" = "失败" ]; then
  echo " !!! 补丁 V（BOT 渠道解绑）失败，Bot 仍只能用官方渠道 —— 回看上方明细 !!!"
fi
echo "============================================"
echo " 安装完成！(v0.25, 保留 B/E/I/J/K/补丁3/补丁L/补丁P/补丁Q + 补丁 R/S/T/V/W, 废弃 A/C/D/F/G/H（上游 v0.23.62 移除 claude 运行时，pi 全覆盖）；补丁 U 在 ≥0.25 退役)"
echo ""
echo " 启动方式（单目录多实例，每个实例独立 exe + 颜色图标）:"
echo "   Dev:     双击 start-dev.bat     → Proma-white.exe  (白)"
echo "   Pro:     双击 start-pro.bat     → Proma-green.exe  (绿)"
echo "   Release: 双击 start-release.bat → Proma-blue.exe   (蓝)"
echo ""
echo " 实例隔离: PROMA_INSTANCE_NAME + PROMA_INSTANCE_ISOLATED + userData 动态路径（补丁 E/K）"
echo " 图标: rcedit 嵌多尺寸 .ico（窗口+任务栏+状态栏小图标）到各 exe 副本"
echo ""
echo " 验证方式:"
echo "   1. 确认 D:\\Proma-dev\\resources\\app\\dist\\proma-dev-patches.cjs 存在"
echo "   2. 确认 D:\\Proma-dev\\resources\\app\\dist\\proma-mcp-server.cjs 存在"
echo "   3. 启动后打开 Proma Agent 会话"
echo "   4. 输入: 用 list_channels 列出可用的 AI 渠道"
echo "   5. 外部 MCP: node proma-mcp-server.cjs --dev 测试自动发现"
echo "============================================"

# ====================================================================
# 注：tree skill（tree-commander / tree-worker / tree-auditor）在 **profile workspace 级**，
#     不在代码目录。
#     ~/.proma-dev/agent-workspaces/default/skills/   (dev)
#     ~/.proma-pro/agent-workspaces/default/skills/   (pro)
#     ~/.proma/agent-workspaces/default/skills/       (release 正式版 profile)
#
# apply-patches.sh 只操作 D:/Proma-dev 代码目录（辅助组件层 tree-engine.cjs /
# proma-dev-patches.cjs / proma-mcp-server.cjs 等 dist 补丁），**不部署 skill**。
# v0.2.2 打包也已剥离 skills 目录，故 skill 必须从源工作区手动 cp。
#
# 手动部署 skill（三实例对齐 commander v2.8 / worker v2.5 / auditor v1.0）：
#   SRC="$SCRIPT_DIR/skills"
#   for profile in "$HOME/.proma-dev" "$HOME/.proma-pro" "$HOME/.proma"; do
#     DST="$profile/agent-workspaces/default/skills"
#     [ -d "$DST" ] || mkdir -p "$DST"
#     cp -r "$SRC/tree-commander" "$SRC/tree-worker" "$SRC/tree-auditor" "$DST/"
#   done
#
# 详见 ~/.proma/agent-workspaces/proma/workspace-files/.context/v0.17-skill-check.md
# ====================================================================
