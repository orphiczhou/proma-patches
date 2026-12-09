# 补丁 T — 修复子会话在侧栏完全不显示

日期：2026-12-09 17:52
实例：pro（Proma-green.exe，19877）+ release（Proma-blue.exe，19876）
基线：Proma 商业版 0.23.62 补丁版

---

## 一、用户现象

pro 实例的子会话在会话列表里不能正常显示（多选：完全不出现 / 出现但没有层级 / 其他异常）。

> **我的第一次判断是错的**：我先说"商业版原版就没有会话树层级"。
> 用户纠正："商业版至少有一层子会话的显示啊" —— 这个纠正把我拉回正确方向。

---

## 二、根因：商业版把「是否子会话」硬绑在 `sourceDelegationId`

```js
function Ute(e){ return !!e.parentSessionId && !!e.sourceDelegationId }        // 是否委派子会话
function LC(e,t){ return e.filter(n => n.parentSessionId===t && !!n.sourceDelegationId) }  // 收集子会话
function KLt(e,t){ ... i.sourceDelegationId && (i.parentSessionId && n.has(...) || ...) ... }  // 子孙集合
```

`Hte`（侧栏 root 分组）：
```js
function Hte(e,t,n="activity"){
  for(const o of e){
    if(Ute(o) && o.parentSessionId && r.has(o.parentSessionId)){ 挂到父的 children; continue }
    s.push(o)   // 否则当 root 显示
  }
}
```
→ **只有 `Ute` 为真的会话才会挂到父下**。`Ute` 假 → 当 root 平铺（表现"出现但没有层级"），若再被分组/隐藏集合挡掉就"完全不出现"。

### 数据实测（关键证据）

| 实例 | 总数 | 两者都有（被认可） | **只有 parentSessionId（被过滤）** | 未归档中能被认可 |
|---|---|---|---|---|
| pro `~/.proma-pro` | 873 | 109 | **553** | **0** |
| release `~/.proma` | 992 | 143 | **198** | 5 |
| easy `~/.proma-easy` | 27 | 6 | 0 | 6 |

pro 的 553 个里：父不存在 0 / 父已归档 534 / 父仍在 19（其中 18 个自己也归档，**1 个活跃**）。
→ pro 活跃视图里**一个子会话都认不出来**，所以"完全不显示"。

### 谁创建了这些缺 `sourceDelegationId` 的会话

- `04a0f843`「深度探索：方法论自指迭代改进（多模型并行多轮V2）」父 `48b14560`，2026-08 创建
- `6ee6dfaf`「模型可用性测试-muse-spark-1.3-contributor」父 `3cbb2572`，2026-12-09 创建

两个都是 **proma 自身某条路径只写 `parentSessionId` 不写 `sourceDelegationId`**（模型可用性测试、早期多模型并行），
而出自 `delegate_agent` / collaboration 的会话两个字段都写（release 里那 5 个正常显示的就是这类）。

**结论：这是长期存在的显示 bug，不是我们改坏的，也不是版本新旧问题。**

---

## 三、改动（补丁 T，4 处，只改渲染层）

脚本：`assets/patch-delegated-child-visibility.cjs`（幂等，marker 识别）

| 补丁 | 位置 | 改法 |
|---|---|---|
| **T1** | `Ute` | `!!e.parentSessionId && !!e.sourceDelegationId` → `!!e.parentSessionId` |
| **T2** | `LC` | `e.filter(n=>n.parentSessionId===t&&!!n.sourceDelegationId)` → `e.filter(n=>n.parentSessionId===t)` |
| **T3** | `KLt` | 去掉 `i.sourceDelegationId &&` 前置（级联删除 / 祖先递归跟着放宽） |
| **T4** | `SWe` | 子会话图标集合：`filter(t=>!!t.sourceDelegationId)` → `filter(t=>!!t.parentSessionId)` |

### 安全性论证

1. **不会让会话消失**：`Hte` 里 `r.has(o.parentSessionId)` 要求父在同一批可见会话里；
   父归档/缺失时自动走 `s.push(o)` 当 root 显示。实测 pro 534 个父已归档的会话都有明确可见去向。
2. **孤儿数为 0**：两实例 `parentSessionId` 指向不存在父的会话都是 0 个。
3. **红线**：只改渲染层。`sourceDelegationId` 在**主进程**被 `nanju-router-gate.ts` 的
   `isDelegationChildSession()` 用于豁免 W19 项目写保护 —— 主进程侧一个字节都没动。
4. **`Ege`（父 pinned 时排除子会话）自动跟着放宽**：避免子会话在 pinned 区重复出现。

---

## 四、验证

| 项 | 结果 |
|---|---|
| 副本试跑（4 处锚点唯一性） | ✅ 全 1 次命中 |
| `node --check`（按 ESM 解析） | ✅ |
| 部署 pro + release | ✅ 各 4 处 |
| pro 重启后 | 侧栏出现 `验证-OpenCodeGo补丁 1/1`（子会话计数） |
| 点「展开子会话」后 | ✅ `模型可用性测试-muse-spark-1.3-contributor` 作为子会话行显示（top 386，父 top 352） |
| `深度探索：方法论自指…`（父已归档） | ✅ 作为 root 正常显示（未消失） |

---

## 五、纳入重建流程

`apply-patches.sh` v0.22 增加补丁 T 段（`PROMA_SKIP_T=1` 可跳过），
渲染层补丁在 `$TMPDIR` 阶段执行、随 renderer 一起部署，重建不会丢。

---

## 六、仍需用户操作

release（19876）当前进程启动于 17:40，**早于补丁写入（17:47）**，需重启才生效。
本会话宿主就是 release，不能自行重启。
