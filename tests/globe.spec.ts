import { test, expect, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const ids = ['heaven-hell', 'zhuyin', 'emoji', 'keyword', 'secret-santa', 'anonymous-wishlist', 'draw-wishlist'];
const artifactRoot = 'artifacts/homepage-layout/regression';
mkdirSync(artifactRoot, { recursive: true });
async function ready(page: Page) {
  await page.goto('/');
  await expect(page.locator('.globe-render')).toHaveAttribute('data-status', 'ready');
  await page.waitForFunction(() => !!window.__globe);
  await page.evaluate(() => document.fonts.ready);
}
async function diagnostics(page: Page) { return page.evaluate(() => window.__globe!.diagnostics()); }
async function drag(page: Page, pixels: number) {
  const box = (await page.locator('canvas').boundingBox())!;
  const x = box.x + box.width * (pixels < 0 ? 0.78 : 0.22); const y = box.y + box.height * 0.43;
  await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + pixels, y, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(160);
}
async function front(page: Page, id: string) {
  await page.getByRole('button', { name: '玩法一覽', exact: true }).click();
  const entry = page.locator('.mode-menu-item').filter({ hasText: new RegExp(`^${({ 'heaven-hell': '天堂地獄', zhuyin: '注音猜謎', emoji: 'Emoji 猜謎', keyword: '關鍵字猜謎', 'secret-santa': '小天使小主人', 'anonymous-wishlist': '匿名願望池', 'draw-wishlist': '你畫我猜' } as Record<string, string>)[id]}`) });
  await entry.click(); await expect(page.locator('.mode-menu')).toHaveCount(0);
  await expect(page.locator('.mode-panel')).toHaveCount(0);
  await page.waitForTimeout(150);
}

test('actual scene and four-angle evidence', async ({ page }) => {
  const errors: string[] = []; page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.emulateMedia({ reducedMotion: 'reduce' }); await ready(page);
  const initial = await diagnostics(page);
  expect(initial.visibleModes.length).toBeGreaterThanOrEqual(2); expect(initial.visibleModes.length).toBeLessThanOrEqual(3);
  expect(initial.objects).toHaveLength(7);
  expect(initial.triangles).toBeGreaterThan(10000);
  expect(initial.framing.top).toBeGreaterThanOrEqual(0); expect(initial.framing.bottom).toBeLessThan(initial.bounds.height);
  mkdirSync('artifacts', { recursive: true });
  const angles = [];
  const sensitivity = initial.rotation.radiansPerPixel;
  for (const angle of [0, 90, 180, 270]) {
    if (angle) await drag(page, -Math.PI / 2 / sensitivity);
    const state = await diagnostics(page); angles.push({ angle, yaw: state.yaw, visible: state.visibleModes, objects: state.objects });
    await page.screenshot({ path: `${artifactRoot}/angle-${angle}.png`, fullPage: true });
  }
  expect(new Set(angles.map(a => a.visible.join(','))).size).toBe(4);
  writeFileSync(`${artifactRoot}/angles.json`, JSON.stringify(angles, null, 2));
  expect(errors).toEqual([]);
});

test('labels and all seven meshes remain explorable without opening descriptions', async ({ page }) => {
  test.setTimeout(180000);
  await page.emulateMedia({ reducedMotion: 'reduce' }); await ready(page);
  await page.locator('.scene-label[data-mode="heaven-hell"]').click();
  await expect(page.locator('.discovery-count')).toContainText('1 / 7');
  await expect(page.locator('.mode-panel')).toHaveCount(0);
  for (const id of ids) {
    await front(page, id);
    const state = await diagnostics(page); const object = state.objects.find(o => o.id === id)!; const bounds = (await page.locator('canvas').boundingBox())!;
    await page.mouse.click(bounds.x + object.screen.x, bounds.y + object.screen.y);
    await expect(page.locator('.mode-panel')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '選擇此玩法', exact: true })).toHaveCount(0);
    expect((await diagnostics(page)).yaw).toBeCloseTo(state.yaw, 2);
  }
  await expect(page.locator('.discovery-count')).toContainText('7 / 7');
});

test('opaque geometry blocks rear selections and labels', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const id of ['keyword', 'secret-santa']) {
    await ready(page);
    const state = await diagnostics(page); const bounds = (await page.locator('canvas').boundingBox())!;
    await expect(page.locator(`.scene-label[data-mode="${id}"]`)).toBeHidden();
    const object = state.objects.find(o => o.id === id)!;
    await page.mouse.click(bounds.x + object.screen.x, bounds.y + object.screen.y);
    await expect(page.locator('.discovery-dots i').nth(ids.indexOf(id))).not.toHaveClass(/discovered/);
  }
});

test('the focused globe toy opens its playable demo and creation wizard',async({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await ready(page);
  await front(page,'emoji');
  await page.getByRole('button',{name:'直接試玩'}).click();
  await expect(page).toHaveURL(/\/demo\?mode=emoji$/);
  await expect(page.getByRole('dialog',{name:'聖誕任務信'})).toBeVisible();
  await page.getByRole('button',{name:'收起信件'}).click();
  await expect(page.getByRole('heading',{name:'Emoji 猜謎'})).toBeVisible();
  await page.getByRole('button',{name:'用這個玩法建立真的房間'}).click();
  await expect(page.getByRole('radio',{name:'Emoji 猜謎'})).toBeChecked();
  await page.getByRole('button',{name:'回到小村落'}).click();
  await expect(page.locator('.globe-render')).toHaveAttribute('data-status','ready');
  await front(page,'anonymous-wishlist');
  await page.getByRole('button',{name:'創建房間'}).click();
  await expect(page.getByRole('radio',{name:'匿名願望池'})).toBeChecked();
});

test('drag does not select, continuous turns cross zero, and arrows use the same scene', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await ready(page);
  for (let i = 0; i < 4; i++) await drag(page, 220);
  expect((await diagnostics(page)).yaw).toBeGreaterThan(Math.PI * 2);
  await expect(page.locator('.mode-panel')).toHaveCount(0);
  for (let i = 0; i < 8; i++) await drag(page, -220);
  expect((await diagnostics(page)).yaw).toBeLessThan(-Math.PI * 2);
  await page.locator('canvas').focus(); const before = (await diagnostics(page)).yaw;
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await diagnostics(page)).yaw).toBeCloseTo(before - Math.PI * 2 / 7, 2);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await diagnostics(page)).yaw).toBeCloseTo(before, 2);
});

test('reduced motion disables snow and inertia', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await ready(page);
  expect((await diagnostics(page)).particles).toBe(false);
  await drag(page, 120); const yaw = (await diagnostics(page)).yaw; await page.waitForTimeout(500);
  expect((await diagnostics(page)).yaw).toBeCloseTo(yaw, 5);
});

test('GPU initialization failure retains menu and retry', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(this: HTMLCanvasElement, type: string, ...args: unknown[]) { if (type.startsWith('webgl')) return null; return Reflect.apply(original, this, [type, ...args]); } as typeof original;
  });
  await page.goto('/'); await expect(page.locator('.globe-render')).toHaveAttribute('data-status', 'error');
  await page.getByRole('button', { name: '開啟玩法選單' }).click();
  await page.locator('.mode-menu-item').filter({ hasText: '匿名願望池' }).click();
  await expect(page.locator('.mode-menu')).toHaveCount(0);
  await expect(page.locator('.mode-panel')).toHaveCount(0);
  await expect(page.locator('.discovery-count')).toContainText('1 / 7');
  await page.getByRole('button', { name: '重新載入雪景球' }).click();
  await expect(page.locator('.globe-render')).toHaveAttribute('data-status', 'error');
});

test('context loss shows recoverable error', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await ready(page);
  await page.locator('canvas').evaluate(c => (c as HTMLCanvasElement).getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext());
  await expect(page.locator('.globe-render')).toHaveAttribute('data-status', 'error');
  await page.getByRole('button', { name: '重新載入雪景球' }).click();
  await expect(page.locator('.globe-render')).toHaveAttribute('data-status', 'ready');
  await expect.poll(async () => (await diagnostics(page)).triangles).toBeGreaterThan(10000);
});

for (const size of [{ width: 1920, height: 1080 }, { width: 390, height: 844 }, { width: 320, height: 740 }]) {
  test(`responsive framing and picking ${size.width}x${size.height}`, async ({ page }) => {
    await page.setViewportSize(size); await page.emulateMedia({ reducedMotion: 'reduce' }); await ready(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const framing = await diagnostics(page);
    expect(framing.framing.left).toBeGreaterThanOrEqual(0); expect(framing.framing.right).toBeLessThan(framing.bounds.width);
    expect(framing.framing.top).toBeGreaterThanOrEqual(0); expect(framing.framing.bottom).toBeLessThan(framing.bounds.height);
    await page.screenshot({ path: `${artifactRoot}/viewport-${size.width}.png`, fullPage: true });
    await front(page, 'draw-wishlist');
    const state = await diagnostics(page); const object = state.objects.find(o => o.id === 'draw-wishlist')!; const bounds = (await page.locator('canvas').boundingBox())!;
    await page.mouse.click(bounds.x + object.screen.x, bounds.y + object.screen.y);
    await expect(page.locator('.mode-panel')).toHaveCount(0);
    await expect(page.locator('.discovery-dots i').nth(ids.indexOf('draw-wishlist'))).toHaveClass(/discovered/);
    await page.screenshot({ path: `${artifactRoot}/explored-${size.width}.png`, fullPage: true });
  });
}

test('measure actual browser frame cadence', async ({ page }) => {
  await ready(page);
  await page.waitForFunction(() => window.__globe!.diagnostics().frameTimes.length >= 90, undefined, { polling: 1000, timeout: 45000 });
  const state = await diagnostics(page); const samples = state.frameTimes.slice(20); const sorted = [...samples].sort((a, b) => a - b);
  const glInfo = await page.locator('canvas').evaluate(c => { const gl = (c as HTMLCanvasElement).getContext('webgl2')!; const ext = gl.getExtension('WEBGL_debug_renderer_info'); return { vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : '', gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '' }; });
  const averageMs = samples.reduce((a, b) => a + b, 0) / samples.length;
  const report = { browser: await page.evaluate(() => navigator.userAgent), viewport: page.viewportSize(), ...glInfo, hardwareRequested: !!process.env.SNOW_GLOBE_HARDWARE_GPU, drawCalls: state.drawCalls, triangles: state.triangles, samples: samples.length, averageMs, averageFps: 1000 / averageMs, p95Ms: sorted[Math.floor(sorted.length * 0.95)], dpr: await page.evaluate(() => devicePixelRatio) };
  writeFileSync(`${artifactRoot}/performance.json`, JSON.stringify(report, null, 2));
  expect(samples.length).toBeGreaterThan(20);
});

test('real touch rotates horizontally and preserves vertical page scrolling', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
  const page = await context.newPage();
  try {
    await ready(page);
    const cdp = await context.newCDPSession(page); const bounds = (await page.locator('canvas').boundingBox())!;
    const y = bounds.y + bounds.height * 0.45;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y }] });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 300 - i * 30, y }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(async () => Math.abs((await diagnostics(page)).yaw)).toBeGreaterThan(1);
    await expect(page.locator('.mode-panel')).toHaveCount(0);
    // The footer-free homepage may fit the viewport; provide scrollable content for this gesture check.
    await page.evaluate(() => {
      if (document.documentElement.scrollHeight - innerHeight > 210) return;
      const spacer = document.createElement('div'); spacer.dataset.testScrollSpacer = ''; spacer.style.height = '240px'; document.body.appendChild(spacer);
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 195, y }] });
    for (let i = 1; i <= 6; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 195, y: y - i * 35 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(10);
    await page.evaluate(() => document.querySelector('[data-test-scroll-spacer]')?.remove());
    await front(page, 'emoji'); await page.evaluate(() => scrollTo(0, 0));
    const object = (await diagnostics(page)).objects.find(o => o.id === 'emoji')!;
    const currentBounds = (await page.locator('canvas').boundingBox())!;
    await page.touchscreen.tap(currentBounds.x + object.screen.x, currentBounds.y + object.screen.y);
    await expect(page.locator('.mode-panel')).toHaveCount(0);
    await expect(page.locator('.discovery-dots i').nth(ids.indexOf('emoji'))).toHaveClass(/discovered/);
  } finally { await context.close(); }
});

test('keyboard menu, resize and pointer cancellation keep interactions usable', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' }); await ready(page);
  await page.getByRole('button', { name: '玩法一覽', exact: true }).focus(); await page.keyboard.press('Enter');
  await page.locator('.mode-menu-item').filter({ hasText: '匿名願望池' }).focus(); await page.keyboard.press('Enter');
  await expect(page.locator('.mode-menu')).toHaveCount(0);
  await expect(page.locator('canvas')).toBeFocused();
  await page.keyboard.press('Escape'); await expect(page.locator('.mode-panel')).toHaveCount(0);
  const yaw = (await diagnostics(page)).yaw;
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => (await diagnostics(page)).bounds.width).toBeLessThan(500);
  const bounds = (await page.locator('canvas').boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2); await page.mouse.down();
  await page.locator('canvas').dispatchEvent('pointercancel', { pointerId: 1 }); await page.mouse.up();
  const object = (await diagnostics(page)).objects.find(o => o.id === 'anonymous-wishlist')!;
  await page.mouse.click(bounds.x + object.screen.x, bounds.y + object.screen.y);
  await expect(page.locator('.mode-panel')).toHaveCount(0);
  await expect(page.locator('.discovery-dots i').nth(ids.indexOf('anonymous-wishlist'))).toHaveClass(/discovered/);
  expect((await diagnostics(page)).yaw).toBeCloseTo(yaw, 2);
});

test('normal motion includes snow and decaying inertia without drag selection', async ({ page }) => {
  await ready(page); expect((await diagnostics(page)).particles).toBe(true);
  await drag(page, 100); const first = (await diagnostics(page)).yaw;
  await page.waitForTimeout(650); const after = (await diagnostics(page)).yaw;
  expect(after).toBeGreaterThan(first); await expect(page.locator('.mode-panel')).toHaveCount(0);
  const state = await diagnostics(page); const id = state.visibleModes[0]; const object = state.objects.find(o => o.id === id)!; const bounds = (await page.locator('canvas').boundingBox())!;
  await page.mouse.click(bounds.x + object.screen.x, bounds.y + object.screen.y);
  await expect(page.locator('.mode-panel')).toHaveCount(0);
  await expect(page.locator('.discovery-dots i').nth(ids.indexOf(id))).toHaveClass(/discovered/);
});
