import { expect, type Page } from '@playwright/test';

export async function waitTitle(page: Page) {
  await expect(page.locator('#pk-title')).toBeVisible({ timeout: 20_000 });
}
export async function waitCity(page: Page) {
  await page.waitForFunction(() => (window as any).__PK_READY__ === true, null, { timeout: 20_000 });
  await expect(page.locator('#pk-hud')).toBeVisible();
}
export async function newGame(page: Page, name: string) {
  await page.click('#pk-new');
  await page.fill('#pk-name-input', name);
  await page.click('#pk-newgame-ok');
  await waitCity(page);
  await expect(page.locator('#pk-hud-name')).toHaveText(name);
}
/** 直接改写 IndexedDB 中的键（模拟写入中断导致的损坏） */
export async function idbPut(page: Page, key: string, value: string) {
  await page.evaluate(([k, v]) => new Promise<void>((res, rej) => {
    const r = indexedDB.open('project-kingdom');
    r.onsuccess = () => { const tx = r.result.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = () => { r.result.close(); res(); }; tx.onerror = () => rej(tx.error); };
    r.onerror = () => rej(r.error);
  }), [key, value]);
}
