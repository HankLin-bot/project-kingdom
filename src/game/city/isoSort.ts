/**
 * 等距遮挡排序（拓扑排序）。
 *
 * 仅用“落地点 y”排序在不同尺寸的建筑相邻时会出错（例如 1×1 房子紧贴 3×3 城堡的右侧）。
 * 对于互不重叠的轴对齐占地 A、B：
 *   若 A 完全位于 B 的 +列 方向（A.col ≥ B.col+B.w），且两者在行方向有交集或 A 更靠前，则 A 在前；
 *   行方向同理。
 * 用这些前后关系建图后做拓扑排序；无关系的物体按 (col+row) 打破平局，结果稳定。
 */
export interface SortItem { id: string; col: number; row: number; w: number; h: number }

export function inFront(a: SortItem, b: SortItem): boolean {
  if (a.col >= b.col + b.w && a.row + a.h > b.row) return true;
  if (a.row >= b.row + b.h && a.col + a.w > b.col) return true;
  return false;
}

/** 返回从后到前的绘制顺序（id 数组） */
export function isoSort(items: SortItem[]): string[] {
  const n = items.length;
  const indeg = new Array(n).fill(0);
  const out: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (i !== j && inFront(items[i], items[j])) { out[j].push(i); indeg[i]++; } // j 先画，i 后画
  }
  const key = (i: number) => {
    const it = items[i];
    return (it.col + it.w + it.row + it.h) * 1000 + (it.col - it.row);
  };
  // 简单优先队列（n 通常 < 300）
  const ready: number[] = [];
  for (let i = 0; i < n; i++) if (indeg[i] === 0) ready.push(i);
  const order: number[] = [];
  const done = new Array(n).fill(false);
  while (order.length < n) {
    if (ready.length === 0) {
      // 出现环（理论上不会出现在不重叠的占地中）：取剩余中 key 最小者强制打破
      let best = -1;
      for (let i = 0; i < n; i++) if (!done[i] && (best < 0 || key(i) < key(best))) best = i;
      ready.push(best);
      indeg[best] = 0;
    }
    let bi = 0;
    for (let k = 1; k < ready.length; k++) if (key(ready[k]) < key(ready[bi])) bi = k;
    const i = ready.splice(bi, 1)[0];
    if (done[i]) continue;
    done[i] = true;
    order.push(i);
    for (const j of out[i]) if (--indeg[j] === 0 && !done[j]) ready.push(j);
  }
  return order.map((i) => items[i].id);
}
