# design.md — release 内建图标改蓝 + easy 桌面快捷方式改白

## 一、release「任务栏等内建图标是黑色」的根因

0.23.62 有三处独立的图标来源，之前只修了 exe 嵌图标，漏掉了运行时图标：

| 来源 | 代码位置 | 修复前状态 |
|---|---|---|
| exe 嵌入图标（资源管理器/固定到任务栏） | rcedit 写入 | ✅ 已是蓝色（16:05 重建时染色） |
| **窗口图标（任务栏按钮 / Alt-Tab / 标题栏）** | `createWorkspaceWindow()` → `getIconPath2()` → `join(__dirname,"resources","icon.ico")` → `icon: iconExists ? iconPath : void 0` | ❌ `D:/Proma-release/resources/app/dist/resources/` **目录不存在** → `iconExists=false` → `icon: undefined` → Windows 回落到默认（黑）图标 |
| 托盘图标 | 补丁 3 映射 `{dev:white, pro:emerald, release:blue}` | ✅ 已是蓝色 |

另有一处：`resolveAppIconPath("default")` → `process.resourcesPath/icon.png`（应用内展示用的图标），该文件是官方黑色 Logo。

**结论**：黑色不是配色配错，而是「窗口图标文件整个缺失」，Windows 用了 Electron 默认图标。

## 二、release 修复动作（全部为运行时资源，不改代码、不需重打包）

| 文件 | 改前 | 改后 |
|---|---|---|
| `resources/icon.png` | 黑 RGB(35,35,35) | **蓝 RGB(61,81,134)** ← proma-blue.png |
| `resources/icon.ico` | 不存在 | **新建，蓝色 7 层 ico**（256→16） |
| `resources/app/dist/resources/icon.ico` | **目录不存在** | **新建，蓝色 7 层 ico** ← 这是窗口/任务栏图标的真正来源 |
| `resources/app/dist/resources/icon.png` | 目录不存在 | **新建，蓝色** |

备份：`resources/icon.png.bak-black-20261208`。

## 三、easy 桌面快捷方式改白

问题不在 exe（上一轮已染白 RGB221），而在快捷方式：
- 桌面真实路径是 `D:\桌面`（不是 `C:\Users\sir_c\Desktop`）
- `D:\桌面\Proma-Easy.lnk` 原来指向 `Proma-white.exe,0`；Windows 按「路径」缓存快捷方式图标，该路径此前一直是黑的，缓存未失效

修复：新建独立 ico 文件并改指向，绕开缓存
- 生成 `D:\Proma-easy-pilot\PromaEasy.ico`（源 proma-white.png，7 层）
- 快捷方式 `IconLocation` → `D:\Proma-easy-pilot\PromaEasy.ico,0`
- 顺带补齐 easy 的窗口/任务栏白图标：`resources/app/dist/resources/{icon.ico,icon.png}`（同样原本缺失）

清理：删除上一轮误建在 `C:\Users\sir_c\Desktop`（非真实桌面）的孤立 `Proma-Easy.lnk`。

## 四、验证

| 项 | 结果 |
|---|---|
| PromaEasy.ico 采样 32x32 | avg RGB(215,215,215) 白 ✅ |
| blue.ico / release app/dist/resources/icon.ico | avg RGB(65,85,137) 蓝 ✅ |
| resources/icon.png（release） | avg RGB(61,81,134) 蓝 ✅ |
| easy 快捷方式解析 | target=start-easy.bat, icon=PromaEasy.ico,0 ✅ |
| `D:\桌面` 四个快捷方式 | Proma / Proma-Release / Proma-Pro / Proma-Easy 各指向正确 exe/ico ✅ |
| release 窗口图标路径存在性 | `resources/app/dist/resources/icon.ico` 存在 408142B → `iconExists=true` ✅ |

因原版 Proma 正在运行（与 release 共用 `~/.proma` 与 userData，撞单实例锁），**release 未启动实测**；静态链路已完整（`icon: iconExists ? iconPath : void 0` 必为 true）。用户切到 release 后目视确认即可。

## 五、未改动

- dev（Proma-white.exe，白）/ pro（Proma-green.exe，绿）exe 图标：符合实例区分要求
- 原版 D:/Proma：红线不动
- 托盘映射逻辑：release→proma-blue.png 本就正确
