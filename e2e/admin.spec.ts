import { expect, test, type Browser, type Page } from "@playwright/test";
import { RELAY_GLOB, createRelay } from "./relay-mock";

const home = "/web-translate-chat/";

type Relay = ReturnType<typeof createRelay>;

async function openPage(browser: Browser, relay: Relay, viewport = { width: 1280, height: 860 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.route(RELAY_GLOB, (route) => relay.handle(route));
  await page.goto(home);
  await page.getByTestId("ui-confirm").click();
  return { context, page };
}

async function enterGroupOne(page: Page, name: string) {
  await page.getByRole("button", { name: /群组一/ }).click();
  await page.getByTestId("digit-0").fill("1");
  await page.getByTestId("digit-1").fill("1");
  await page.getByTestId("enter-group").click();
  const marked = page.waitForResponse((response) => response.url().includes("/cursor") && response.ok());
  await page.getByTestId("tr-confirm").click();
  await marked;
  await page.getByTestId("name-input").fill(name);
  await page.getByTestId("name-confirm").click();
  await expect(page.getByTestId("draft")).toBeVisible();
}

async function reenterGroupOne(page: Page, name: string) {
  await page.getByRole("button", { name: /群组一/ }).click();
  await page.getByTestId("digit-0").fill("1");
  await page.getByTestId("digit-1").fill("1");
  await page.getByTestId("enter-group").click();
  await page.getByTestId("name-input").fill(name);
  await page.getByTestId("name-confirm").click();
  await expect(page.getByTestId("draft")).toBeVisible();
}

async function openAdmin(page: Page) {
  await page.getByRole("button", { name: /群组三/ }).click();
  await page.getByTestId("digit-0").click();
  await page.keyboard.type("888");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("screen-admin")).toBeVisible();
}

async function send(page: Page, text: string) {
  await page.getByTestId("draft").fill(text);
  await page.getByTestId("draft").press("Enter");
  await expect(page.getByTestId("delivery").last()).toHaveText("已发送");
}

test("typing 888 opens the admin page, and two-digit group codes still work as before", async ({ browser }) => {
  const relay = createRelay();
  const { context, page } = await openPage(browser, relay);

  await page.getByRole("button", { name: /群组五/ }).click();
  await expect(page.getByTestId("digit-2")).toHaveCount(0);
  await page.getByTestId("digit-0").click();
  await page.keyboard.type("88");
  await expect(page.getByTestId("digit-2")).toBeVisible();
  await expect(page.getByTestId("digit-2")).toBeFocused();
  await expect(page.locator(".code-error")).toHaveCount(0);
  await page.getByTestId("enter-group").click();
  await expect(page.getByRole("alert").filter({ hasText: "群组码不对" })).toBeVisible();
  await page.getByTestId("digit-1").fill("5");
  await expect(page.getByTestId("digit-2")).toHaveCount(0);

  await page.getByTestId("digit-0").fill("");
  await page.getByTestId("digit-0").click();
  await page.keyboard.type("55");
  await expect(page.getByTestId("digit-2")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("tr-lang-title")).toBeVisible();
  await expect(page.getByTestId("screen-chat")).toBeVisible();
  await page.getByTestId("tr-confirm").click();
  await page.getByTestId("name-input").fill("kai");
  await page.getByTestId("name-confirm").click();
  await page.locator(".back-link").first().click();

  await openAdmin(page);
  await expect(page.getByTestId("screen-chat")).toHaveCount(0);
  await expect(page.getByTestId("admin-clear")).toHaveText("清空所有聊天记录");
  const cookies = await context.cookies();
  expect(cookies.find((cookie) => cookie.value === "888")).toBeUndefined();

  await page.getByTestId("admin-back").click();
  await expect(page.getByTestId("screen-list")).toBeVisible();
  await context.close();
});

test("the clear button asks once more, and only the confirm button clears", async ({ browser }) => {
  const relay = createRelay();
  const { context, page } = await openPage(browser, relay);
  await openAdmin(page);

  await page.getByTestId("admin-clear").click();
  await expect(page.getByTestId("clear-confirm")).toBeVisible();
  await expect(page.getByTestId("clear-cancel")).toBeFocused();
  await page.getByTestId("clear-cancel").click();
  await expect(page.getByTestId("clear-confirm")).toHaveCount(0);
  await page.getByTestId("admin-clear").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("clear-confirm")).toHaveCount(0);
  expect(relay.clearCalls).toHaveLength(0);

  await page.getByTestId("admin-clear").click();
  await page.getByTestId("clear-yes").click();
  await expect(page.getByTestId("admin-result")).toContainText("已清空");
  expect(relay.clearCalls).toEqual([{ code: "888" }]);
  expect(relay.epoch()).toBe(1);
  await context.close();
});

test("admin copy is in all three interface languages", async ({ browser }) => {
  const relay = createRelay();
  const { context, page } = await openPage(browser, relay);
  await openAdmin(page);
  for (const [lang, label, yes] of [
    ["日本語", "チャット履歴をすべて消す", "すべて消す"],
    ["English", "Clear all chat history", "Clear everything"],
  ] as const) {
    await page.locator(".lang-pill").click();
    await page.getByTestId("ui-lang-options").getByRole("button", { name: lang }).click();
    await page.getByTestId("ui-confirm").click();
    await expect(page.getByTestId("admin-clear")).toHaveText(label);
    await page.getByTestId("admin-clear").click();
    await expect(page.getByTestId("clear-yes")).toHaveText(yes);
    await page.getByTestId("clear-cancel").click();
  }
  await context.close();
});

test("an older cloud function without the clear endpoint shows a failure, not success, and chat still works", async ({
  browser,
}) => {
  const relay = createRelay({ clearSupported: false });
  const { context, page } = await openPage(browser, relay);
  await openAdmin(page);
  await page.getByTestId("admin-clear").click();
  await page.getByTestId("clear-yes").click();
  await expect(page.getByTestId("admin-result")).toContainText("清空失败");
  await expect(page.getByTestId("admin-result")).not.toContainText("已清空");

  await page.getByTestId("admin-back").click();
  await enterGroupOne(page, "kai");
  await send(page, "还能用吗");
  await expect(page.getByTestId("member")).toHaveCount(1);
  await context.close();
});

for (const resetSeq of [false, true]) {
  test(`after a clear every open browser drops its history and keeps receiving (sequence ${resetSeq ? "reset" : "kept"})`, async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const relay = createRelay();
    const a = await openPage(browser, relay);
    const b = await openPage(browser, relay);
    await enterGroupOne(a.page, "kai");
    await enterGroupOne(b.page, "chiyu");
    await send(a.page, "旧消息一");
    await send(a.page, "旧消息二");
    await send(a.page, "旧消息三");
    await expect(b.page.getByTestId("bubble")).toHaveCount(3);
    await expect(a.page.getByTestId("member")).toHaveCount(2);
    const before = await a.page.evaluate(() => Number(localStorage.getItem("wtc_cursor_g1")));
    expect(before).toBeGreaterThanOrEqual(5);

    relay.clearAll({ resetSeq });

    for (const { page } of [a, b]) {
      await expect(page.getByTestId("bubble")).toHaveCount(0);
      await expect(page.getByTestId("join-note")).toHaveCount(0);
      await expect(page.getByTestId("member").filter({ hasText: "我" })).toHaveCount(1);
    }
    await expect(a.page.getByTestId("member")).toHaveCount(2);
    await expect(a.page.getByTestId("empty")).toHaveCount(0);
    expect(relay.rows.filter((row) => row.kind === "join")).toHaveLength(0);

    await send(b.page, "清空后的第一条");
    await expect(a.page.getByTestId("bubble")).toHaveCount(1);
    await expect(a.page.getByTestId("original")).toContainText("清空后的第一条");
    await send(a.page, "回复");
    await expect(b.page.getByTestId("bubble")).toHaveCount(2);
    await expect(b.page.locator(".msg.mine")).toHaveCount(1);

    const stored = await a.page.evaluate(() => ({
      epoch: localStorage.getItem("wtc_clear_g1"),
      history: localStorage.getItem("wtc_history_g1") ?? "",
    }));
    expect(stored.epoch).toBe("1");
    expect(stored.history).not.toContain("旧消息");

    await a.page.reload();
    await a.page.getByTestId("ui-confirm").click();
    await a.page.getByTestId("name-confirm").click();
    await expect(a.page.getByTestId("bubble")).toHaveCount(2);
    await expect(a.page.getByText("旧消息一")).toHaveCount(0);
    await a.context.close();
    await b.context.close();
  });
}

test("a browser that was away during the clear resets when it opens the group again", async ({ browser }) => {
  test.setTimeout(60_000);
  const relay = createRelay();
  const a = await openPage(browser, relay);
  await enterGroupOne(a.page, "kai");
  await send(a.page, "清空前");
  await a.page.locator(".back-link").first().click();

  relay.clearAll();
  const b = await openPage(browser, relay);
  await enterGroupOne(b.page, "chiyu");
  await send(b.page, "清空后");

  await reenterGroupOne(a.page, "kai");
  await expect(a.page.getByTestId("original")).toHaveCount(1);
  await expect(a.page.getByTestId("original")).toContainText("清空后");
  await expect(a.page.getByText("清空前")).toHaveCount(0);
  await expect(a.page.getByTestId("member")).toHaveCount(2);
  await a.context.close();
  await b.context.close();
});
