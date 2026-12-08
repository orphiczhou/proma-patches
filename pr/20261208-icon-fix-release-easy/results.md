# results.md — release 内建图标 + easy 快捷方式 修复结果

## 一、release（D:/Proma-release）：内建图标已全部指向蓝色

根因是**目录缺失**而非配色错误：`createWorkspaceWindow()` 用 `join(__dirname,"resources","icon.ico")` 取窗口图标，而 `resources/app/dist/resources/` 这个目录在 0.23.62 重建后不存在 → `iconExists=false` → `icon: undefined` → Windows 任务栏/Alt-Tab 回落到 Electron 默认黑色图标。

| 来源 | 修复后 |
|---|---|
| exe 嵌入图标 | 蓝（原本就对） |
| **窗口/任务栏图标** `app/dist/resources/icon.ico` | **新建，蓝 RGB(65,85,137)** |
| `app/dist/resources/icon.png` | 新建，蓝 |
| `resources/icon.png`（应用内默认图标） | 黑 → **蓝 RGB(61,81,134)** |
| `resources/icon.ico` | 新建，蓝 |
| 托盘图标 | 蓝（原本就对） |

## 二、easy（D:/Proma-easy-pilot）：桌面快捷方式已改白

- 桌面真实路径确认为 `D:\桌面`
- 新建 `D:\Proma-easy-pilot\PromaEasy.ico`（源 proma-white.png，7 层 16→256，采样 RGB 215 白）
- `D:\桌面\Proma-Easy.lnk` → `IconLocation = D:\Proma-easy-pilot\PromaEasy.ico,0`（新路径，无缓存）
- 补齐 easy 窗口/任务栏白图标 `resources/app/dist/resources/{icon.ico,icon.png}`
- 删除误建在 `C:\Users\sir_c\Desktop` 的孤立快捷方式

## 三、验证

- ico 采样：PromaEasy.ico RGB(215,215,215)；blue.ico 与 release 窗口 ico 均 RGB(65,85,137)
- `resources/icon.png`（release）RGB(61,81,134)
- easy 快捷方式解析：`target=start-easy.bat  icon=PromaEasy.ico,0` ✅
- release 窗口图标存在性检查：`app/dist/resources/icon.ico` 408142B 存在 → `iconExists=true` ✅

## 四、未做实测的部分

release 与原版共用 `~/.proma` 及 `@proma/electron` userData，原版正在运行 → 撞单实例锁，**release 无法同时启动**。切到 release 后目视确认：任务栏图标应为蓝色、Alt-Tab 缩略图蓝色、托盘蓝色。

## 五、命令备查

```bash
# 生成任意颜色 ico（7 层）
node /tmp/gen_ico.cjs <src.png> <out.ico>

# 改快捷方式图标（真实桌面 D:\桌面）
powershell -NoProfile -Command "\$s=New-Object -ComObject WScript.Shell; \$l=\$s.CreateShortcut('D:\桌面\Proma-Easy.lnk'); \$l.IconLocation='D:\Proma-easy-pilot\PromaEasy.ico,0'; \$l.Save()"

# 刷新图标缓存
ie4uinit.exe -show
```
