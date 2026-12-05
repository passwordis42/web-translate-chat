import { expect, test, type Browser, type Page } from "@playwright/test";
import { RELAY_GLOB, createRelay } from "./relay-mock";

const home = "/web-translate-chat/";
type Relay = ReturnType<typeof createRelay>;

async function openChat(browser: Browser, relay: Relay, name: string) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.route(RELAY_GLOB, (route) => relay.handle(route));
  await page.goto(home);
  await page.getByTestId("ui-confirm").click();
  await page.getByTestId("name-input").fill(name);
  await page.getByTestId("name-confirm").click();
  await page.getByRole("button", { name: /群组一/ }).click();
  await page.getByTestId("digit-0").fill("1");
  await page.getByTestId("digit-1").fill("1");
  await page.getByTestId("enter-group").click();
  await page.getByTestId("tr-confirm").click();
  await expect(page.getByTestId("draft")).toBeVisible();
  return { context, page };
}

function countPolls(page: Page) {
  const polls: number[] = [];
  page.on("request", (request) => {
    if (request.method() === "GET" && new URL(request.url()).pathname.endsWith("/messages")) polls.push(Date.now());
  });
  return polls;
}

const setVisibility = (page: Page, state: "visible" | "hidden") =>
  page.evaluate((value) => {
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value });
    document.dispatchEvent(new Event("visibilitychange"));
  }, state);

test("the other person's original arrives by push in well under a second, before the slow translation", async ({ browser }) => {
  test.setTimeout(90_000);
  const relay = createRelay({ translateDelayMs: 3000 });
  const a = await openChat(browser, relay, "kai");
  const b = await openChat(browser, relay, "chiyu");
  await expect(a.page.getByTestId("thread")).toHaveAttribute("data-receive", "push");
  await expect(b.page.getByTestId("thread")).toHaveAttribute("data-receive", "push");
  const pollsOnB = countPolls(b.page);

  const delays: number[] = [];
  for (let index = 1; index <= 5; index += 1) {
    const text = `推送测试 ${index}：下午三点见`;
    const original = b.page.getByTestId("original").filter({ hasText: text });
    await a.page.getByTestId("draft").fill(text);
    const sentAt = Date.now();
    await a.page.getByTestId("draft").press("Enter");
    await original.waitFor({ timeout: 3000 });
    delays.push(Date.now() - sentAt);
    const bubble = b.page.getByTestId("bubble").filter({ hasText: text });
    await expect(bubble.locator(".bubble-tr.is-pending")).toHaveCount(1);
  }
  await expect(b.page.locator(".bubble-tr.is-pending")).toHaveCount(0, { timeout: 15_000 });
  await expect(b.page.getByText("译好了")).toHaveCount(5);

  const sorted = [...delays].sort((x, y) => x - y);
  test.info().annotations.push({ type: "push delays (ms)", description: delays.join(", ") });
  console.log(`push delays ms: ${delays.join(", ")} (median ${sorted[2]}, max ${sorted[4]})`);
  expect(sorted[4]).toBeLessThan(1000);
  expect(sorted[2]).toBeLessThan(600);
  expect(pollsOnB.length).toBeLessThanOrEqual(2);
  await a.context.close();
  await b.context.close();
});

test("while the push stream is up the page polls only as a slow catch-up", async ({ browser }) => {
  const relay = createRelay();
  const { context, page } = await openChat(browser, relay, "kai");
  await expect(page.getByTestId("thread")).toHaveAttribute("data-receive", "push");
  const polls = countPolls(page);
  await page.waitForTimeout(4000);
  expect(polls.length).toBeLessThanOrEqual(1);
  relay.addMessage("11", "推送来的");
  await expect(page.getByTestId("original").filter({ hasText: "推送来的" })).toHaveCount(1, { timeout: 1500 });
  expect(polls.length).toBeLessThanOrEqual(1);
  await context.close();
});

test("an old cloud function without /events falls back to polling every 500 ms", async ({ browser }) => {
  const relay = createRelay({ eventsSupported: false });
  const { context, page } = await openChat(browser, relay, "kai");
  await expect.poll(() => relay.eventsCalls.length).toBeGreaterThanOrEqual(3);
  await page.waitForTimeout(1500);
  const tried = relay.eventsCalls.length;
  const polls = countPolls(page);
  await page.waitForTimeout(3000);
  expect(polls.length).toBeGreaterThanOrEqual(4);
  expect(relay.eventsCalls.length).toBe(tried);
  await expect(page.getByTestId("thread")).toHaveAttribute("data-receive", "poll");
  relay.addMessage("11", "旧函数也能收到");
  await expect(page.getByTestId("original").filter({ hasText: "旧函数也能收到" })).toHaveCount(1, { timeout: 2000 });
  await context.close();
});

test("a dropped stream reconnects, catches up, and loses nothing", async ({ browser }) => {
  const relay = createRelay();
  const { context, page } = await openChat(browser, relay, "kai");
  await expect(page.getByTestId("thread")).toHaveAttribute("data-receive", "push");
  relay.failEvents(3);
  relay.addMessage("11", "掉线前");
  await expect(page.getByTestId("thread")).toHaveAttribute("data-receive", "poll");
  relay.addMessage("11", "掉线时一");
  relay.addMessage("11", "掉线时二");
  await expect(page.getByTestId("thread")).toHaveAttribute("data-receive", "push", { timeout: 15_000 });
  relay.addMessage("11", "恢复后");
  for (const text of ["掉线前", "掉线时一", "掉线时二", "恢复后"]) {
    await expect(page.getByTestId("original").filter({ hasText: text })).toHaveCount(1);
  }
  await expect(page.getByTestId("original")).toHaveCount(4);
  const history = await page.evaluate(() => localStorage.getItem("wtc_history_g1") ?? "");
  for (const text of ["掉线前", "掉线时一", "掉线时二", "恢复后"]) expect(history).toContain(text);
  await context.close();
});

test("a hidden tab drops the stream and catches up when it comes back", async ({ browser }) => {
  const relay = createRelay();
  const { context, page } = await openChat(browser, relay, "kai");
  await expect(page.getByTestId("thread")).toHaveAttribute("data-receive", "push");
  await setVisibility(page, "hidden");
  await expect(page.getByTestId("thread")).toHaveAttribute("data-receive", "poll");
  await page.waitForTimeout(1600);
  const calls = relay.eventsCalls.length;
  relay.addMessage("11", "藏起来时发的");
  await page.waitForTimeout(2000);
  expect(relay.eventsCalls.length).toBe(calls);
  await setVisibility(page, "visible");
  await expect(page.getByTestId("original").filter({ hasText: "藏起来时发的" })).toHaveCount(1, { timeout: 1500 });
  await expect(page.getByTestId("thread")).toHaveAttribute("data-receive", "push");
  await context.close();
});
