import { chromium, expect, test, type Browser, type BrowserContextOptions, type Page } from "@playwright/test";
import { RELAY_GLOB, createRelay } from "./relay-mock";

const home = "/web-translate-chat/";
const chrome = process.env.CHROME_PATH || "/usr/bin/google-chrome";
type Relay = ReturnType<typeof createRelay>;

const LANGS = [
  ["中文", "zh"],
  ["日本語", "ja"],
  ["English", "en"],
] as const;

async function openChat(
  browser: Browser,
  relay: Relay,
  options: BrowserContextOptions & { lang?: string; messages?: number } = {},
) {
  const { lang = "中文", messages = 14, ...contextOptions } = options;
  const context = await browser.newContext({ baseURL: "http://127.0.0.1:43123", ...contextOptions });
  const page = await context.newPage();
  await page.route(RELAY_GLOB, (route) => relay.handle(route));
  await page.goto(home);
  await page.getByTestId("ui-lang-options").getByRole("button", { name: lang }).click();
  await page.getByTestId("ui-confirm").click();
  await page.getByTestId("name-input").fill("kai");
  await page.getByTestId("name-confirm").click();
  await page.locator(".group-row").first().click();
  await page.getByTestId("digit-0").fill("1");
  await page.getByTestId("digit-1").fill("1");
  await page.getByTestId("enter-group").click();
  await page.getByTestId("tr-confirm").click();
  await expect(page.getByTestId("draft")).toBeVisible();
  for (let index = 1; index <= messages; index += 1) {
    relay.addMessage("11", `第 ${index} 条：今天下午三点在医院门口见，记得带上病历本。`);
  }
  if (messages > 0) await expect(page.getByTestId("bubble")).toHaveCount(messages);
  return { context, page };
}

const chatLayout = (page: Page) =>
  page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const scroller = document.querySelector(".scroller") as HTMLElement;
    const head = document.querySelector(".thread-head") as HTMLElement;
    const inside = [...document.querySelectorAll(".topbar *, .thread-head *, .composer *")].every((node) => {
      const rect = node.getBoundingClientRect();
      return rect.width === 0 || (rect.left >= -0.5 && rect.right <= innerWidth + 0.5);
    });
    return {
      pageScroll: document.scrollingElement!.scrollHeight - innerHeight,
      sideScroll: document.scrollingElement!.scrollWidth - innerWidth,
      topbarTop: Math.round(box(".topbar").top),
      composerGap: Math.round(innerHeight - box(".composer").bottom),
      sendInside: box(".send").right <= innerWidth && box(".draft").left >= 0,
      headFits: head.scrollWidth <= head.clientWidth,
      inside,
      listScrolls: scroller.scrollHeight > scroller.clientHeight,
    };
  });

test("the phone chat fills the visible screen: fixed header, only the list scrolls, composer flush at the bottom", async ({ browser }) => {
  test.setTimeout(120_000);
  for (const width of [320, 360, 390, 412]) {
    for (const [lang, code] of LANGS) {
      const relay = createRelay();
      const { context, page } = await openChat(browser, relay, {
        lang,
        viewport: { width, height: 700 },
        isMobile: true,
        hasTouch: true,
      });
      const label = `${width} ${code}`;
      await page.mouse.wheel(0, 3000);
      await page.evaluate(() => window.scrollTo(0, 9999));
      expect(await chatLayout(page), label).toEqual({
        pageScroll: 0,
        sideScroll: 0,
        topbarTop: 0,
        composerGap: 0,
        sendInside: true,
        headFits: true,
        inside: true,
        listScrolls: true,
      });
      const list = page.locator(".scroller");
      const bottom = await list.evaluate((node) => node.scrollTop);
      expect(bottom, label).toBeGreaterThan(0);
      await list.evaluate((node) => node.scrollTo(0, 0));
      expect(await list.evaluate((node) => node.scrollTop), label).toBe(0);
      expect((await chatLayout(page)).topbarTop, label).toBe(0);
      await expect(page.getByTestId("leave")).toBeInViewport({ ratio: 1 });
      await expect(page.locator(".send")).toBeInViewport({ ratio: 1 });
      await context.close();
    }
  }
});

test("the phone input is at least 16px so iOS Safari does not zoom the page on focus", async ({ browser }) => {
  const relay = createRelay();
  const { context, page } = await openChat(browser, relay, { viewport: { width: 320, height: 640 }, isMobile: true, messages: 0 });
  await page.getByTestId("draft").focus();
  const size = await page.getByTestId("draft").evaluate((node) => parseFloat(getComputedStyle(node).fontSize));
  expect(size).toBeGreaterThanOrEqual(16);
  await context.close();
});

test("the chat shell stays pinned to the top so the landscape cannot show above the header", async ({ browser }) => {
  const relay = createRelay();
  const { context, page } = await openChat(browser, relay, { viewport: { width: 390, height: 700 }, isMobile: true, hasTouch: true, messages: 2 });
  const frame = await page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const app = box(".app");
    const composer = box(".composer");
    const header = box(".topbar");
    const scenery = box(".scenery");
    return {
      appTop: app.top,
      appBottom: app.bottom,
      headerTop: header.top,
      headerBottom: header.bottom,
      composerTop: composer.top,
      composerBottom: composer.bottom,
      sceneryTop: scenery.top,
      sceneryBottom: scenery.bottom,
      composerTransform: getComputedStyle(document.querySelector(".composer")!).transform,
    };
  });
  expect(frame.appTop).toBe(0);
  expect(frame.headerTop).toBe(0);
  expect(Math.abs(frame.composerBottom - frame.appBottom)).toBeLessThan(2);
  expect(frame.composerTop).toBeGreaterThan(frame.headerBottom + 40);
  expect(frame.sceneryTop).toBeGreaterThanOrEqual(frame.appTop - 1);
  expect(frame.sceneryBottom).toBeLessThanOrEqual(frame.appBottom + 1);
  expect(["none", "matrix(1, 0, 0, 1, 0, 0)"]).toContain(frame.composerTransform);
  await context.close();
});

test("when the window itself gets shorter the composer stays flush and the header stays at the top", async ({ browser }) => {
  const relay = createRelay();
  const { context, page } = await openChat(browser, relay, { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
  await page.getByTestId("draft").focus();
  await page.setViewportSize({ width: 360, height: 400 });
  await expect.poll(() => page.evaluate(() => document.documentElement.style.getPropertyValue("--vv-h"))).toBe("400px");
  const layout = await chatLayout(page);
  expect(layout.pageScroll).toBe(0);
  expect(layout.composerGap).toBe(0);
  expect(layout.topbarTop).toBe(0);
  await expect(page.getByTestId("draft")).toBeInViewport({ ratio: 1 });
  await expect(page.locator(".send")).toBeInViewport({ ratio: 1 });
  const atBottom = await page.locator(".scroller").evaluate((node) => node.scrollHeight - node.scrollTop - node.clientHeight < 2);
  expect(atBottom).toBe(true);
  await context.close();
});

test("desktop chat also stays inside the window with only the list scrolling", async ({ browser }) => {
  for (const [lang, code] of LANGS) {
    const relay = createRelay();
    const { context, page } = await openChat(browser, relay, { lang, viewport: { width: 1440, height: 900 } });
    await page.mouse.wheel(0, 3000);
    const layout = await chatLayout(page);
    expect(layout, code).toMatchObject({ pageScroll: 0, sideScroll: 0, topbarTop: 0, sendInside: true, headFits: true, listScrolls: true });
    await context.close();
  }
});

test("the page is locked to the light palette under a dark system preference", async ({ browser }) => {
  const read = async (page: Page) =>
    page.evaluate(() => {
      const style = (selector: string) => {
        const computed = getComputedStyle(document.querySelector(selector)!);
        return `${computed.backgroundColor} / ${computed.color}`;
      };
      return {
        scheme: getComputedStyle(document.documentElement).colorScheme,
        meta: document.querySelector('meta[name="color-scheme"]')?.getAttribute("content"),
        bubble: style(".bubble"),
        mine: style(".msg.mine .bubble"),
        draft: style(".draft"),
        composer: style(".composer"),
      };
    });
  const results = [];
  for (const colorScheme of ["light", "dark"] as const) {
    const relay = createRelay();
    const { context, page } = await openChat(browser, relay, { colorScheme, viewport: { width: 360, height: 740 }, isMobile: true, messages: 2 });
    await page.getByTestId("draft").fill("我的消息");
    await page.getByTestId("draft").press("Enter");
    await expect(page.locator(".msg.mine")).toHaveCount(1);
    results.push(await read(page));
    await context.close();
  }
  expect(results[0].scheme).toBe("light only");
  expect(results[0].meta).toBe("only light");
  expect(results[1]).toEqual(results[0]);
});

test("Chrome's forced dark (Android auto dark) does not turn the bubbles dark", async () => {
  const browser = await chromium.launch({ executablePath: chrome, args: ["--enable-features=WebContentsForceDark"] });
  const relay = createRelay();
  const { context, page } = await openChat(browser, relay, { colorScheme: "dark", viewport: { width: 360, height: 740 }, messages: 3 });
  await page.getByTestId("draft").fill("我的消息");
  await page.getByTestId("draft").press("Enter");
  await expect(page.locator(".msg.mine")).toHaveCount(1);
  const sample = async (selector: string) => {
    const box = (await page.locator(selector).last().boundingBox())!;
    const shot = await page.screenshot({ clip: { x: box.x + box.width - 30, y: box.y + box.height - 6, width: 1, height: 1 } });
    return page.evaluate(async (data) => {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
      const canvas = new OffscreenCanvas(1, 1);
      const context2d = canvas.getContext("2d")!;
      context2d.drawImage(image, 0, 0);
      return [...context2d.getImageData(0, 0, 1, 1).data.slice(0, 3)];
    }, shot.toString("base64"));
  };
  for (const selector of [".bubble-original", ".msg.mine .bubble", ".draft"]) {
    const [r, g, b] = await sample(selector);
    expect(Math.min(r, g, b), selector).toBeGreaterThan(190);
  }
  await context.close();
  await browser.close();
});

test("without the push stream, messages are pulled every 500 ms while visible and not at all while hidden", async ({ browser }) => {
  const relay = createRelay({ eventsSupported: false });
  const { context, page } = await openChat(browser, relay, { messages: 0 });
  await expect.poll(() => relay.eventsCalls.length).toBeGreaterThanOrEqual(3);
  await page.waitForTimeout(800);
  const polls: number[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET" && new URL(request.url()).pathname.endsWith("/messages")) polls.push(Date.now());
  });
  await page.waitForTimeout(3000);
  expect(polls.length).toBeGreaterThanOrEqual(4);
  expect(polls.length).toBeLessThanOrEqual(8);
  const gaps = polls.slice(1).map((time, index) => time - polls[index]);
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(400);

  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(300);
  const hiddenStart = polls.length;
  await page.waitForTimeout(2500);
  expect(polls.length).toBe(hiddenStart);

  relay.addMessage("11", "藏起来时发的消息");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(page.getByTestId("original").filter({ hasText: "藏起来时发的消息" })).toHaveCount(1, { timeout: 1500 });
  const resumed = polls.length;
  await page.waitForTimeout(1500);
  expect(polls.length - resumed).toBeGreaterThanOrEqual(2);
  await context.close();
});

test("phone chat drops the site title, keeps members in a popover, and hides the extra header when the keyboard is open", async ({ browser }) => {
  const relay = createRelay();
  const { context, page } = await openChat(browser, relay, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    messages: 1,
  });
  await expect(page.locator(".brand-name")).toHaveCount(0);
  await expect(page.locator(".lang-pill")).toHaveCount(0);
  await expect(page.locator(".globe-icon")).toHaveCount(0);
  await expect(page).toHaveTitle("kai和chiyu 的专属翻译器");
  await expect(page.getByTestId("leave")).toBeVisible();
  await expect(page.locator(".presence-name")).toHaveText("群组一");
  await expect(page.locator(".tr-pill")).toBeVisible();
  await expect(page.locator(".composer-hint")).toBeVisible();
  await expect(page.locator(".members-pop")).toBeHidden();

  const scrollerTop = () => page.locator(".scroller").evaluate((node) => Math.round(node.getBoundingClientRect().top));
  const before = await scrollerTop();
  await page.getByTestId("members-toggle").click();
  await expect(page.locator(".members-pop")).toBeVisible();
  await expect(page.getByTestId("member").filter({ hasText: "kai" })).toBeVisible();
  expect(await scrollerTop()).toBe(before);
  await page.getByTestId("members-toggle").click();
  await expect(page.locator(".members-pop")).toBeHidden();

  const opened = await page.evaluate(() => {
    const viewport = window.visualViewport;
    if (!viewport) return false;
    const proto = Object.getPrototypeOf(viewport) as VisualViewport;
    const height = Object.getOwnPropertyDescriptor(proto, "height");
    const offset = Object.getOwnPropertyDescriptor(proto, "offsetTop");
    if (!height?.get || !offset?.get) return false;
    Object.defineProperty(viewport, "height", { configurable: true, get: () => 390 });
    Object.defineProperty(viewport, "offsetTop", { configurable: true, get: () => 0 });
    viewport.dispatchEvent(new Event("resize"));
    return true;
  });
  expect(opened).toBe(true);
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.keyboard)).toBe("open");
  await expect(page.getByTestId("members-toggle")).toBeHidden();
  await expect(page.locator(".tr-pill")).toBeHidden();
  await expect(page.locator(".composer-hint")).toBeHidden();
  await expect(page.getByTestId("leave")).toBeVisible();
  await expect(page.locator(".presence-name")).toBeVisible();
  await expect(page.getByTestId("draft")).toBeInViewport({ ratio: 1 });
  const shell = await page.evaluate(() => ({
    keyboard: document.documentElement.dataset.keyboard,
    height: document.documentElement.style.getPropertyValue("--vv-h"),
  }));
  expect(shell).toEqual({ keyboard: "open", height: "390px" });
  await context.close();
});
