import { expect, test, type Browser, type Page } from "@playwright/test";
import { RELAY_GLOB, createRelay } from "./relay-mock";

const home = "/web-translate-chat/";

type Relay = ReturnType<typeof createRelay>;

async function openPage(browser: Browser, relay: Relay, name = "kai", viewport = { width: 1280, height: 860 }) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  await page.route(RELAY_GLOB, (route) => relay.handle(route));
  await page.goto(home);
  await page.getByTestId("ui-confirm").click();
  await page.getByTestId("name-input").fill(name);
  await page.getByTestId("name-confirm").click();
  return { context, page };
}

async function enterGroupOne(page: Page) {
  await page.getByRole("button", { name: /群组一/ }).click();
  await page.getByTestId("digit-0").fill("1");
  await page.getByTestId("digit-1").fill("1");
  await page.getByTestId("enter-group").click();
  const marked = page.waitForResponse((response) => response.url().includes("/cursor") && response.ok());
  await page.getByTestId("tr-confirm").click();
  await marked;
  await expect(page.getByTestId("name-title")).toHaveCount(0);
  await expect(page.getByTestId("draft")).toBeVisible();
}

async function reenterGroupOne(page: Page) {
  await page.getByRole("button", { name: /群组一/ }).click();
  await page.getByTestId("digit-0").fill("1");
  await page.getByTestId("digit-1").fill("1");
  await page.getByTestId("enter-group").click();
  await expect(page.getByTestId("name-title")).toHaveCount(0);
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
  await expect(page.getByTestId("name-title")).toHaveCount(0);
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
  await enterGroupOne(page);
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
    const a = await openPage(browser, relay, "kai");
    const b = await openPage(browser, relay, "chiyu");
    await enterGroupOne(a.page);
    await enterGroupOne(b.page);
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
    await expect(a.page.getByTestId("name-title")).toHaveCount(0);
    await expect(a.page.getByTestId("bubble")).toHaveCount(2);
    await expect(a.page.getByText("旧消息一")).toHaveCount(0);
    await a.context.close();
    await b.context.close();
  });
}

test("a browser that was away during the clear resets when it opens the group again", async ({ browser }) => {
  test.setTimeout(60_000);
  const relay = createRelay();
  const a = await openPage(browser, relay, "kai");
  await enterGroupOne(a.page);
  await send(a.page, "清空前");
  await a.page.locator(".back-link").first().click();

  relay.clearAll();
  const b = await openPage(browser, relay, "chiyu");
  await enterGroupOne(b.page);
  await send(b.page, "清空后");

  await reenterGroupOne(a.page);
  await expect(a.page.getByTestId("original")).toHaveCount(1);
  await expect(a.page.getByTestId("original")).toContainText("清空后");
  await expect(a.page.getByText("清空前")).toHaveCount(0);
  await expect(a.page.getByTestId("member")).toHaveCount(2);
  await a.context.close();
  await b.context.close();
});

for (const resetSeq of [false, true]) {
  test(`a browser from before the clear feature drops records older than the clear and keeps receiving (sequence ${resetSeq ? "reset" : "kept"})`, async ({
    browser,
  }) => {
    test.setTimeout(60_000);
    const relay = createRelay();
    for (let index = 0; index < 40; index += 1) relay.addMessage("11", `早先的第 ${index + 1} 条`);
    const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
    const page = await context.newPage();
    await page.route(RELAY_GLOB, (route) => relay.handle(route));
    await page.goto(home);

    const stored = (id: string, text: string, createdAt: number, seq: number | null) => ({
      id,
      kind: "text",
      mine: false,
      text,
      sourceLang: "zh",
      translation: "old",
      targetLang: "zh",
      status: "ok",
      sameLanguage: true,
      createdAt,
      seq,
      delivery: "sent",
      authorName: "chiyu",
    });
    const before = Date.now() - 60_000;
    relay.clearAll({ resetSeq });
    const clearTime = Date.now();
    await page.waitForTimeout(20);
    const after = Date.now();
    relay.addMessage("11", "清空后的新消息");
    await page.evaluate(
      ({ history }) => {
        localStorage.setItem("wtc_history_g1", JSON.stringify(history));
        localStorage.setItem("wtc_cursor_g1", "40");
        localStorage.removeItem("wtc_clear_g1");
        localStorage.setItem("wtc_tr_lang", "zh");
        sessionStorage.setItem("wtc_display_name", "kai");
        document.cookie = "wtc_group=11; Path=/; SameSite=Lax";
      },
      {
        history: [
          stored("old-1", "清空前的旧记录一", before, 39),
          stored("old-2", "清空前的旧记录二", before + 1000, 40),
          stored("local-after", "清空后才存下的本地记录", after, null),
        ],
      },
    );
    expect(after).toBeGreaterThan(clearTime);

    await page.reload();
    await page.getByTestId("ui-confirm").click();
    await expect(page.getByTestId("original").filter({ hasText: "清空后的新消息" })).toHaveCount(1);
    await expect(page.getByText("清空前的旧记录一")).toHaveCount(0);
    await expect(page.getByText("清空前的旧记录二")).toHaveCount(0);
    await expect(page.getByText("清空后才存下的本地记录")).toHaveCount(1);

    relay.addMessage("11", "再来一条");
    await expect(page.getByTestId("original").filter({ hasText: "再来一条" })).toHaveCount(1);
    const local = await page.evaluate(() => ({
      epoch: localStorage.getItem("wtc_clear_g1"),
      history: localStorage.getItem("wtc_history_g1") ?? "",
    }));
    expect(local.epoch).toBe("1");
    expect(local.history).not.toContain("清空前的旧记录");
    await context.close();
  });
}

test("on the admin page the header title goes back to the group picker", async ({ browser }) => {
  for (const viewport of [{ width: 360, height: 780 }, { width: 1280, height: 860 }]) {
    const relay = createRelay();
    const { context, page } = await openPage(browser, relay, "kai", viewport);
    await expect(page.getByTestId("brand-home")).toHaveCount(0);
    await openAdmin(page);
    const title = page.getByTestId("brand-home");
    await expect(title).toHaveText("kai和chiyu 的专属翻译器");
    const look = await title.evaluate((node) => {
      const style = getComputedStyle(node);
      return { border: style.borderTopWidth, background: style.backgroundColor };
    });
    expect(look).toEqual({ border: "0px", background: "rgba(0, 0, 0, 0)" });
    await title.click();
    await expect(page.getByTestId("screen-list")).toBeVisible();
    await expect(page.locator(".group-row")).toHaveCount(5);
    await expect(page.getByTestId("brand-home")).toHaveCount(0);
    await page.getByRole("button", { name: /群组一/ }).click();
    await expect(page.getByTestId("screen-code")).toBeVisible();
    await expect(page.getByTestId("brand-home")).toHaveCount(0);
    await context.close();
  }
});
