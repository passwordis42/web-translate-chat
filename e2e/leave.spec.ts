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
  await expect(page.getByTestId("screen-list")).toBeVisible();
  return { context, page };
}

async function enterGroup(page: Page, index = 0) {
  await page.locator(".group-row").nth(index).click();
  await page.getByTestId("digit-0").fill(String(index + 1));
  await page.getByTestId("digit-1").fill(String(index + 1));
  await page.getByTestId("enter-group").click();
  const trTitle = page.getByTestId("tr-lang-title");
  const draft = page.getByTestId("draft");
  await expect(draft).toBeVisible();
  if (await trTitle.isVisible()) await page.getByTestId("tr-confirm").click();
  await expect(trTitle).toHaveCount(0);
  await expect(page.getByTestId("name-title")).toHaveCount(0);
}

const enterGroupOne = (page: Page) => enterGroup(page, 0);

const leave = (page: Page) =>
  page.locator("[data-testid=leave]:visible, [data-testid=leave-rail]:visible").first().click();

const localState = (page: Page) =>
  page.evaluate(() => ({
    name: sessionStorage.getItem("wtc_display_name"),
    storedName: localStorage.getItem("wtc_display_name"),
    member: localStorage.getItem("wtc_member_id"),
    history: localStorage.getItem("wtc_history_g1") ?? "",
    cursor: localStorage.getItem("wtc_cursor_g1"),
    cookie: document.cookie,
  }));

test("leaving drops you from everyone's member bar, keeps messages and the nickname, and forgets the code", async ({ browser }) => {
  test.setTimeout(60_000);
  const relay = createRelay();
  const a = await openPage(browser, relay, "kai");
  const b = await openPage(browser, relay, "chiyu");
  await enterGroupOne(a.page);
  await enterGroupOne(b.page);
  await a.page.getByTestId("draft").fill("走之前说一句");
  await a.page.getByTestId("draft").press("Enter");
  await expect(b.page.getByTestId("bubble")).toHaveCount(1);
  await expect(b.page.getByTestId("member")).toHaveCount(2);
  const rowsBefore = relay.rows.length;
  const joinNotesOnB = await b.page.getByTestId("join-note").count();
  const latestSeq = String(Math.max(...relay.rows.map((row) => row.seq)));
  await expect.poll(async () => (await localState(a.page)).cursor).toBe(latestSeq);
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
  expect(after.name).toBe("kai");
  expect(after.storedName).toBeNull();
  expect(after.cookie).not.toContain("11");
  expect(after.member).toBe(before.member);
  expect(after.history).toContain("走之前说一句");
  expect(after.cursor).toBe(before.cursor);

  await enterGroupOne(a.page);
  await expect(a.page.getByTestId("original")).toContainText("走之前说一句");
  await expect(b.page.getByTestId("member")).toHaveCount(2);
  await expect(b.page.getByTestId("member").filter({ hasText: "kai" })).toHaveCount(1);
  await leave(a.page);

  await a.page.reload();
  await a.page.getByTestId("ui-confirm").click();
  await expect(a.page.getByTestId("name-title")).toHaveCount(0);
  await expect(a.page.getByTestId("screen-list")).toBeVisible();
  await enterGroupOne(a.page);
  await a.context.close();
  await b.context.close();
});

test("leaving still works when the cloud function has no /leave yet", async ({ browser }) => {
  const relay = createRelay({ leaveSupported: false });
  const { context, page } = await openPage(browser, relay, "kai", { width: 360, height: 780 });
  await enterGroupOne(page);
  await page.getByTestId("leave").click();
  await expect(page.getByTestId("screen-list")).toBeVisible();
  await expect(page.locator(".group-row")).toHaveCount(5);
  expect(relay.leaveCalls).toHaveLength(1);
  const state = await localState(page);
  expect(state.name).toBe("kai");
  expect(state.cookie).not.toContain("11");
  await context.close();
});

test("the leave button reads 退出, 退出する and Leave and keeps the phone header on one row", async ({ browser }) => {
  for (const width of [360, 390]) {
    const relay = createRelay();
    const { context, page } = await openPage(browser, relay, "kai", { width, height: 780 });
    const titles = {
      中文: "kai和chiyu 的专属翻译器",
      日本語: "kaiとchiyuの専属翻訳器",
      English: "kai and chiyu's Exclusive Translator",
    } as const;
    for (const [lang, label] of [
      ["中文", "退出"],
      ["日本語", "退出する"],
      ["English", "Leave"],
    ] as const) {
      if (lang !== "中文") {
        await page.getByTestId("leave").click();
        await expect(page.getByTestId("screen-list")).toBeVisible();
        await expect(page.locator(".brand-name")).toBeVisible();
        await page.locator(".lang-pill").click();
        await page.getByTestId("ui-lang-options").getByRole("button", { name: lang }).click();
        await page.getByTestId("ui-confirm").click();
        await enterGroupOne(page);
      } else {
        await enterGroupOne(page);
      }
      await expect(page.getByTestId("leave")).toHaveText(label);
      await expect(page).toHaveTitle(titles[lang]);
      await expect(page.locator(".lang-pill")).toHaveCount(0);
      await expect(page.locator(".brand-name")).toHaveCount(0);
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
  await page.getByTestId("name-input").fill("kai");
  await page.getByTestId("name-confirm").click();
  await enterGroupOne(page);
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

test("the nickname is asked once, right after the language, and never again inside the five groups", async ({ browser }) => {
  test.setTimeout(60_000);
  const relay = createRelay();
  const context = await browser.newContext({ viewport: { width: 360, height: 780 } });
  const page = await context.newPage();
  await page.route(RELAY_GLOB, (route) => relay.handle(route));
  await page.goto(home);
  await expect(page.getByTestId("ui-lang-title")).toBeVisible();
  await expect(page.getByTestId("name-title")).toHaveCount(0);
  await page.getByTestId("ui-confirm").click();
  await expect(page.getByTestId("name-title")).toHaveText("先设定你的名字");
  await page.getByTestId("name-input").fill("kai");
  await page.getByTestId("name-confirm").click();
  await expect(page.getByTestId("screen-list")).toBeVisible();
  for (let index = 0; index < 5; index += 1) {
    await enterGroup(page, index);
    const code = String(index + 1).repeat(2);
    await expect.poll(() => relay.members.filter((member) => member.groupCode === code).map((member) => member.name)).toEqual(["kai"]);
    await page.getByTestId("leave").click();
    await expect(page.getByTestId("screen-list")).toBeVisible();
  }
  expect(relay.members).toHaveLength(0);
  await context.close();
});

test("a new page session asks for the nickname again, even with an old saved one around", async ({ browser }) => {
  const relay = createRelay();
  const context = await browser.newContext();
  const first = await context.newPage();
  await first.route(RELAY_GLOB, (route) => relay.handle(route));
  await first.goto(home);
  await first.evaluate(() => localStorage.setItem("wtc_display_name", "旧名字"));
  await first.getByTestId("ui-confirm").click();
  await first.getByTestId("name-input").fill("kai");
  await first.getByTestId("name-confirm").click();
  await enterGroupOne(first);
  expect(await first.evaluate(() => localStorage.getItem("wtc_display_name"))).toBeNull();
  await first.close();

  const second = await context.newPage();
  await second.route(RELAY_GLOB, (route) => relay.handle(route));
  await second.goto(home);
  await second.evaluate(() => localStorage.setItem("wtc_display_name", "旧名字"));
  await second.reload();
  await second.getByTestId("ui-confirm").click();
  await expect(second.getByTestId("name-title")).toBeVisible();
  await expect(second.getByTestId("name-input")).toHaveValue("");
  await second.getByTestId("name-input").fill("chiyu");
  await second.getByTestId("name-confirm").click();
  await expect(second.getByTestId("draft")).toBeVisible();
  expect(await second.evaluate(() => sessionStorage.getItem("wtc_display_name"))).toBe("chiyu");
  expect(await second.evaluate(() => localStorage.getItem("wtc_display_name"))).toBeNull();
  await context.close();
});

test("the picker can reset the nickname, and the groups use the new one without asking", async ({ browser }) => {
  test.setTimeout(90_000);
  for (const viewport of [{ width: 360, height: 780 }, { width: 1280, height: 860 }]) {
    const relay = createRelay();
    const watcher = await openPage(browser, relay, "chiyu", viewport);
    await enterGroupOne(watcher.page);
    const { context, page } = await openPage(browser, relay, "kai", viewport);
    const reset = page.getByTestId("name-reset");
    await expect(reset).toHaveText("重新设定昵称");
    await reset.click();
    await expect(page.getByTestId("name-title")).toHaveText("重新设定昵称");
    await expect(page.getByTestId("name-input")).toHaveValue("kai");
    await page.getByTestId("name-cancel").click();
    await expect(page.getByTestId("name-title")).toHaveCount(0);
    await reset.click();
    await page.getByTestId("name-input").fill("小凯");
    await page.getByTestId("name-confirm").click();
    await expect(page.getByTestId("name-title")).toHaveCount(0);
    await expect(page.getByTestId("screen-list")).toBeVisible();
    await enterGroupOne(page);
    await expect(page.getByTestId("name-reset")).toHaveCount(0);
    await expect(watcher.page.getByTestId("member").filter({ hasText: "小凯" })).toHaveCount(1);
    expect(relay.members.map((member) => member.name).sort()).toEqual(["chiyu", "小凯"]);
    for (const [lang, label] of [
      ["日本語", "ニックネームを再設定"],
      ["English", "Reset nickname"],
    ] as const) {
      await leave(page);
      await page.locator(".lang-pill").click();
      await page.getByTestId("ui-lang-options").getByRole("button", { name: lang }).click();
      await page.getByTestId("ui-confirm").click();
      await expect(page.getByTestId("name-reset")).toHaveText(label);
      await expect(page.getByTestId("name-title")).toHaveCount(0);
      await enterGroupOne(page);
    }
    await context.close();
    await watcher.context.close();
  }
});
