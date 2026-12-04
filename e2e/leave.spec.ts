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
  const trTitle = page.getByTestId("tr-lang-title");
  const nameInput = page.getByTestId("name-input");
  await expect(trTitle.or(nameInput)).toBeVisible();
  if (await trTitle.isVisible()) await page.getByTestId("tr-confirm").click();
  await nameInput.fill(name);
  await page.getByTestId("name-confirm").click();
  await expect(page.getByTestId("draft")).toBeVisible();
}

const localState = (page: Page) =>
  page.evaluate(() => ({
    name: localStorage.getItem("wtc_display_name"),
    member: localStorage.getItem("wtc_member_id"),
    history: localStorage.getItem("wtc_history_g1") ?? "",
    cursor: localStorage.getItem("wtc_cursor_g1"),
    cookie: document.cookie,
  }));

test("leaving drops you from everyone's member bar, keeps messages, and forgets the code and name", async ({ browser }) => {
  test.setTimeout(60_000);
  const relay = createRelay();
  const a = await openPage(browser, relay);
  const b = await openPage(browser, relay);
  await enterGroupOne(a.page, "kai");
  await enterGroupOne(b.page, "chiyu");
  await a.page.getByTestId("draft").fill("走之前说一句");
  await a.page.getByTestId("draft").press("Enter");
  await expect(b.page.getByTestId("bubble")).toHaveCount(1);
  await expect(b.page.getByTestId("member")).toHaveCount(2);
  const rowsBefore = relay.rows.length;
  const joinNotesOnB = await b.page.getByTestId("join-note").count();
  const before = await localState(a.page);
  expect(before.cookie).toContain("11");

  await expect(a.page.getByTestId("leave-rail")).toHaveText("退出");
  await a.page.getByTestId("leave-rail").click();
  await expect(a.page.getByTestId("screen-list")).toBeVisible();
  await expect(a.page.getByRole("heading", { name: "选一个群进去聊天" })).toBeVisible();
  await expect(a.page.locator(".group-row")).toHaveCount(5);
  await expect(a.page.getByTestId("screen-code")).toHaveCount(0);
  await expect(a.page.getByTestId("digit-0")).toHaveCount(0);

  await expect(b.page.getByTestId("member")).toHaveCount(1);
  await expect(b.page.getByTestId("member")).toContainText("chiyu");
  await b.page.waitForTimeout(2500);
  await expect(b.page.getByTestId("join-note")).toHaveCount(joinNotesOnB);
  await expect(b.page.locator(".scroller").getByText(/退出|离开/)).toHaveCount(0);
  expect(relay.rows.length).toBe(rowsBefore);
  expect(relay.leaveCalls).toEqual([{ groupCode: "11", memberId: before.member }]);

  const after = await localState(a.page);
  expect(after.name).toBeNull();
  expect(after.cookie).not.toContain("11");
  expect(after.member).toBe(before.member);
  expect(after.history).toContain("走之前说一句");
  expect(after.cursor).toBe(before.cursor);

  await a.page.reload();
  await a.page.getByTestId("ui-confirm").click();
  await expect(a.page.getByTestId("screen-list")).toBeVisible();
  await a.page.getByRole("button", { name: /群组一/ }).click();
  await a.page.getByTestId("digit-0").fill("1");
  await a.page.getByTestId("digit-1").fill("1");
  await a.page.getByTestId("enter-group").click();
  await expect(a.page.getByTestId("name-input")).toHaveValue("");
  await a.page.getByTestId("name-input").fill("kai");
  await a.page.getByTestId("name-confirm").click();
  await expect(a.page.getByTestId("original")).toContainText("走之前说一句");
  await expect(b.page.getByTestId("member")).toHaveCount(2);
  await a.context.close();
  await b.context.close();
});

test("leaving still works when the cloud function has no /leave yet", async ({ browser }) => {
  const relay = createRelay({ leaveSupported: false });
  const { context, page } = await openPage(browser, relay, { width: 360, height: 780 });
  await enterGroupOne(page, "kai");
  await page.getByTestId("leave").click();
  await expect(page.getByTestId("screen-list")).toBeVisible();
  await expect(page.locator(".group-row")).toHaveCount(5);
  expect(relay.leaveCalls).toHaveLength(1);
  const state = await localState(page);
  expect(state.name).toBeNull();
  expect(state.cookie).not.toContain("11");
  await context.close();
});

test("the leave button reads 退出, 退出する and Leave and keeps the phone header on one row", async ({ browser }) => {
  for (const width of [360, 390]) {
    const relay = createRelay();
    const { context, page } = await openPage(browser, relay, { width, height: 780 });
    await enterGroupOne(page, "kai");
    for (const [lang, label] of [
      ["中文", "退出"],
      ["日本語", "退出する"],
      ["English", "Leave"],
    ] as const) {
      await page.locator(".lang-pill").click();
      await page.getByTestId("ui-lang-options").getByRole("button", { name: lang }).click();
      await page.getByTestId("ui-confirm").click();
      await expect(page.getByTestId("leave")).toHaveText(label);
      const layout = await page.evaluate(() => {
        const leave = document.querySelector("[data-testid=leave]")!;
        const range = document.createRange();
        range.selectNodeContents(leave);
        const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
        const pill = document.querySelector(".tr-pill")!.getBoundingClientRect();
        const name = document.querySelector(".presence-name")!.getBoundingClientRect();
        const head = document.querySelector(".thread-head")!;
        return {
          lines,
          sameRow: pill.top < name.bottom && name.top < pill.bottom,
          fits: head.scrollWidth <= head.clientWidth,
        };
      });
      expect(layout, `${width} ${lang}`).toEqual({ lines: 1, sameRow: true, fits: true });
    }
    await context.close();
  }
});

test("after leaving in Japanese, entering group one says グループに入る without a stray ー", async ({ browser }) => {
  const relay = createRelay();
  const context = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const page = await context.newPage();
  await page.route(RELAY_GLOB, (route) => relay.handle(route));
  await page.goto(home);
  await page.getByTestId("ui-lang-options").getByRole("button", { name: "日本語" }).click();
  await page.getByTestId("ui-confirm").click();
  await page.locator(".group-row").first().click();
  await page.getByTestId("digit-0").fill("1");
  await page.getByTestId("digit-1").fill("1");
  await page.getByTestId("enter-group").click();
  await page.getByTestId("tr-confirm").click();
  await page.getByTestId("name-input").fill("kai");
  await page.getByTestId("name-confirm").click();
  await expect(page.getByTestId("leave")).toHaveText("退出する");
  await page.getByTestId("leave").click();
  await expect(page.getByRole("heading", { name: "入るグループを選ぶ" })).toBeVisible();
  for (let index = 0; index < 5; index += 1) {
    await page.locator(".group-row").nth(index).click();
    await expect(page.locator(".code-title")).toHaveText("グループに入る");
    await expect(page.getByTestId("code-group")).toContainText(String(index + 1));
    await page.locator(".code-card .back-link").click();
  }
  expect(await page.locator("body").innerText()).not.toMatch(/グループー/);
  await context.close();
});
