/**
 * 弹窗栈（与 DOM 无关，可单元测试）。
 * 返回键 / Esc：先关闭最上层可关闭的弹窗；栈空时返回 false，交给场景处理。
 */
export interface StackEntry { id: number; closable: boolean; close: () => void }

export class DialogStack {
  private entries: StackEntry[] = [];
  private seq = 0;

  push(close: () => void, closable = true): number {
    const id = ++this.seq;
    this.entries.push({ id, close, closable });
    return id;
  }

  /** 从栈中移除（弹窗自己关闭时调用），不触发 close */
  remove(id: number) { this.entries = this.entries.filter((e) => e.id !== id); }

  get size() { return this.entries.length; }
  get top(): StackEntry | undefined { return this.entries[this.entries.length - 1]; }

  /** 处理返回操作。返回 true 表示已被弹窗消费 */
  back(): boolean {
    const top = this.top;
    if (!top) return false;
    if (top.closable) top.close();
    return true; // 不可关闭的弹窗（如确认框）也吞掉返回键，避免误退出
  }

  closeAll() { [...this.entries].reverse().forEach((e) => e.close()); this.entries = []; }
}
