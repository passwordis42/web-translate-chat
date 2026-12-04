import { expect, test, type Page } from "@playwright/test";
import { RELAY_GLOB, createRelay } from "./relay-mock";

const home = "/web-translate-chat/";

async function enterGroupOne(page: Page, name: string) {
  await page.goto(home);
  await page.getByTestId("ui-confirm").click();
  await page.getByRole("button", { name: /群组一/ }).click();
  await page.getByTestId("digit-0").fill("1");
  await page.getByTestId("digit-1").fill("1");
  await page.getByTestId("enter-group").click();
  const marked = page.waitForResponse((response) => response.url().includes("/cursor") && response.ok());
  await page.getByTestId("tr-confirm").click();
  await marked;
  await page.getByTestId("name-input").fill(name);
  await page.getByTestId("name-confirm").click();
  await expect(page.getByTestId("name-title")).toHaveCount(0);
  await expect(page.getByTestId("draft")).toBeVisible();
}

test("a second browser receives a new message after it returns to the foreground", async ({ browser }) => {
  test.setTimeout(60_000);
  const relay = createRelay();
  const first = await browser.newContext();
  const second = await browser.newContext();
  const pageA = await first.newPage();
  const pageB = await second.newPage();
  await pageA.route(RELAY_GLOB, (route) => relay.handle(route));
  await pageB.route(RELAY_GLOB, (route) => relay.handle(route));
  await enterGroupOne(pageA, "七U");
  await enterGroupOne(pageB, "医生");

  await pageB.evaluate(() => {
    let state: DocumentVisibilityState = "hidden";
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => state,
    });
    (window as Window & { __setVis?: (next: DocumentVisibilityState) => void }).__setVis = (next) => {
      state = next;
      document.dispatchEvent(new Event("visibilitychange"));
    };
    (window as Window & { __setVis?: (next: DocumentVisibilityState) => void }).__setVis?.("hidden");
  });

  await pageA.getByTestId("draft").fill("from-a");
  await pageA.getByTestId("draft").press("Enter");
  await expect(pageA.getByText("已发送")).toBeVisible();
  await pageB.waitForTimeout(2500);
  await expect(pageB.getByText("from-a")).toHaveCount(0);
  await pageB.evaluate(() => {
    (window as Window & { __setVis?: (next: DocumentVisibilityState) => void }).__setVis?.("visible");
  });
  const incoming = pageB.getByTestId("bubble").filter({ hasText: "from-a" });
  await expect(incoming).toHaveCount(1);
  await expect(incoming.getByText("七U")).toBeVisible();
  await expect(incoming.getByText("译好了")).toBeVisible();
  const original = await incoming.getByTestId("original").boundingBox();
  const translation = await incoming.getByTestId("translation").boundingBox();
  expect(original && translation && original.y < translation.y).toBeTruthy();
  await expect(pageA.getByTestId("bubble").filter({ hasText: "from-a" }).getByTestId("translation")).toHaveCount(0);
  await first.close();
  await second.close();
});

test("an incoming translation failure keeps the original and can be retried", async ({ browser }) => {
  test.setTimeout(60_000);
  const relay = createRelay();
  const first = await browser.newContext();
  const second = await browser.newContext();
  const pageA = await first.newPage();
  const pageB = await second.newPage();
  await pageA.route(RELAY_GLOB, (route) => relay.handle(route));
  await pageB.route(RELAY_GLOB, (route) => relay.handle(route));
  await enterGroupOne(pageA, "七U");
  await enterGroupOne(pageB, "医生");
  await pageA.getByTestId("draft").fill("FAIL");
  await pageA.getByTestId("draft").press("Enter");
  const incoming = pageB.getByTestId("bubble").filter({ hasText: "FAIL" });
  await expect(incoming.getByTestId("original")).toContainText("FAIL");
  await expect(incoming.getByText("译文失败")).toBeVisible();
  await incoming.getByRole("button", { name: "重试" }).click();
  await expect(incoming.getByText("译好了")).toBeVisible();
  await expect(incoming.getByTestId("original")).toContainText("FAIL");
  await expect(pageA.getByTestId("bubble").filter({ hasText: "FAIL" }).getByTestId("translation")).toHaveCount(0);
  await first.close();
  await second.close();
});

test("both devices see who joined and the member nicknames", async ({ browser }) => {
  test.setTimeout(60_000);
  const relay = createRelay();
  const first = await browser.newContext();
  const second = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pageA = await first.newPage();
  const pageB = await second.newPage();
  await pageA.route(RELAY_GLOB, (route) => relay.handle(route));
  await pageB.route(RELAY_GLOB, (route) => relay.handle(route));
  await enterGroupOne(pageA, "kai");
  await expect(pageA.getByTestId("join-note").filter({ hasText: "kai 进入了这个聊天" })).toHaveCount(1);
  await expect(pageA.getByTestId("members")).toContainText("kai");

  await enterGroupOne(pageB, "chiyu");
  await expect(pageB.getByTestId("join-note").filter({ hasText: "chiyu 进入了这个聊天" })).toHaveCount(1);
  await expect(pageB.getByTestId("member")).toHaveCount(2);
  await expect(pageB.getByTestId("member").filter({ hasText: "chiyu" })).toContainText("我");

  await expect(pageA.getByTestId("join-note").filter({ hasText: "chiyu 进入了这个聊天" })).toHaveCount(1);
  await expect(pageA.getByTestId("member")).toHaveCount(2);
  await expect(pageA.getByTestId("members")).toContainText("chiyu");
  await expect(pageA.getByTestId("empty")).toHaveCount(0);
  await expect(pageB.getByTestId("empty")).toHaveCount(0);

  await pageB.getByTestId("draft").fill("hello kai");
  await pageB.getByTestId("draft").press("Enter");
  const incoming = pageA.getByTestId("bubble").filter({ hasText: "hello kai" });
  await expect(incoming.getByText("译好了")).toBeVisible();
  await expect(pageA.getByTestId("empty")).toHaveCount(0);
  await expect(pageA.getByTestId("join-note")).toHaveCount(2);
  expect(relay.rows.filter((row) => row.kind === "join")).toHaveLength(2);
  await first.close();
  await second.close();
});

test("an older relay without join support still lets people chat", async ({ browser }) => {
  test.setTimeout(60_000);
  const relay = createRelay({ joinSupported: false });
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.route(RELAY_GLOB, (route) => relay.handle(route));
  await enterGroupOne(page, "kai");
  await expect(page.getByTestId("empty")).toBeVisible();
  await page.getByTestId("draft").fill("still works");
  await page.getByTestId("draft").press("Enter");
  await expect(page.getByTestId("bubble").filter({ hasText: "still works" }).getByText("已发送")).toBeVisible();
  await expect(page.getByTestId("members")).toHaveCount(0);
  await expect(page.getByTestId("join-note")).toHaveCount(0);
  await context.close();
});

test("desktop chat paper leaves the scenery around it, phone chat paper fills the screen", async ({ browser }) => {
  test.setTimeout(60_000);
  for (const viewport of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
    { width: 360, height: 780 },
  ]) {
    const relay = createRelay();
    const context = await browser.newContext({ viewport });
    const page = await context.newPage();
    await page.route(RELAY_GLOB, (route) => relay.handle(route));
    await page.goto(home);
    await page.getByTestId("ui-confirm").click();
    await expect(page.locator(".sc-narrow")).toHaveCount(2);
    await expect(page.locator(".sc-narrow").first()).toBeHidden();
    await enterGroupOne(page, "kai");
    await expect(page.locator(".scenery .sc-main")).toBeVisible();
    const thread = (await page.locator(".thread").boundingBox())!;
    const topbar = (await page.locator(".topbar").boundingBox())!;
    const paper = await page.locator(".thread").evaluate((node) => {
      const style = getComputedStyle(node);
      return { background: style.backgroundColor, border: style.borderTopWidth, radius: style.borderTopLeftRadius };
    });
    const alpha = Number(paper.background.match(/rgba\([^)]*,\s*([\d.]+)\)/)?.[1] ?? 1);
    const label = `${viewport.width}`;
    await expect(page.locator(".sc-narrow").first(), label).toBeHidden();
    await expect(page.locator(".sc-narrow").nth(1), label).toBeHidden();
    if (viewport.width > 900) {
      expect(thread.x, label).toBeGreaterThanOrEqual(10);
      expect(viewport.width - (thread.x + thread.width), label).toBeGreaterThanOrEqual(10);
      expect(thread.y - (topbar.y + topbar.height), label).toBeGreaterThanOrEqual(10);
      expect(viewport.height - (thread.y + thread.height), label).toBeGreaterThanOrEqual(16);
      expect(alpha, label).toBeLessThan(0.9);
      expect(paper.border, label).not.toBe("0px");
    } else {
      expect(Math.abs(thread.x), label).toBeLessThanOrEqual(0.5);
      expect(Math.abs(viewport.width - (thread.x + thread.width)), label).toBeLessThanOrEqual(0.5);
      expect(Math.abs(thread.y - (topbar.y + topbar.height)), label).toBeLessThanOrEqual(0.5);
      expect(Math.abs(viewport.height - (thread.y + thread.height)), label).toBeLessThanOrEqual(0.5);
      expect(paper.border, label).toBe("0px");
      expect(paper.radius, label).toBe("0px");
      expect(alpha, label).toBeLessThan(0.75);
      expect(alpha, label).toBeGreaterThan(0.3);
    }
    await context.close();
  }
});

test("a phone chat keeps the header, the join note and the placeholder on one line", async ({ browser }) => {
  test.setTimeout(60_000);
  for (const width of [390, 360]) {
    const relay = createRelay();
    const context = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await context.newPage();
    await page.route(RELAY_GLOB, (route) => relay.handle(route));
    await enterGroupOne(page, "甲核");
    const note = page.getByTestId("join-note").filter({ hasText: "甲核 进入了这个聊天" });
    await expect(note).toHaveCount(1);
    await page.evaluate(() => document.fonts.ready);
    const result = await page.evaluate(`(() => {
      const box = (s) => document.querySelector(s).getBoundingClientRect();
      const pill = box(".tr-pill"), presence = box(".presence");
      const note = document.querySelector("[data-testid=join-note] span");
      const noteLines = note.getClientRects().length;
      const draft = document.querySelector(".draft");
      const cs = getComputedStyle(draft);
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.font = cs.fontSize + " " + cs.fontFamily;
      return {
        sameRow: Math.abs((pill.top + pill.bottom) / 2 - (presence.top + presence.bottom) / 2) < 6,
        backOneLine: box(".mobile-back").height < 24,
        noteHeight: box("[data-testid=join-note]").height,
        noteLines,
        placeholder: draft.placeholder,
        fits: ctx.measureText(draft.placeholder).width <= draft.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) + 0.5,
      };
    })()`) as { sameRow: boolean; backOneLine: boolean; noteHeight: number; noteLines: number; placeholder: string; fits: boolean };
    expect(result.sameRow, `${width}`).toBe(true);
    expect(result.backOneLine, `${width}`).toBe(true);
    expect(result.noteLines, `${width}`).toBe(1);
    expect(result.noteHeight, `${width}`).toBeLessThan(34);
    expect(result.placeholder).toBe("打字发消息，按回车发送");
    expect(result.fits, `${width}`).toBe(true);
    const send = (await page.locator(".send").boundingBox())!;
    expect(send.width).toBeGreaterThanOrEqual(44);
    expect(send.height).toBeGreaterThanOrEqual(44);
    await context.close();
  }
});

test("people in the member list hide the empty hint even without a join note on screen", async ({ browser }) => {
  test.setTimeout(60_000);
  const relay = createRelay();
  const first = await browser.newContext();
  const second = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const pageA = await first.newPage();
  const pageB = await second.newPage();
  await pageA.route(RELAY_GLOB, (route) => relay.handle(route));
  await pageB.route(RELAY_GLOB, (route) => relay.handle(route));
  await enterGroupOne(pageA, "甲核");
  await enterGroupOne(pageB, "乙");
  await expect(pageB.getByTestId("member")).toHaveCount(2);

  await pageB.evaluate(() => {
    for (const key of Object.keys(localStorage)) if (key.startsWith("wtc_history_")) localStorage.removeItem(key);
  });
  await pageB.reload();
  await pageB.getByTestId("ui-confirm").click();
  await pageB.getByTestId("name-input").fill("乙");
  await pageB.getByTestId("name-confirm").click();
  await expect(pageB.getByTestId("member")).toHaveCount(2);
  await expect(pageB.getByTestId("join-note")).toHaveCount(0);
  await expect(pageB.getByTestId("bubble")).toHaveCount(0);
  await expect(pageB.getByTestId("empty")).toHaveCount(0);
  await first.close();
  await second.close();
});

test("Japanese and English phone chats keep the header on one row and show the whole placeholder", async ({ browser }) => {
  test.setTimeout(90_000);
  const cases = [
    { lang: "日本語", placeholder: "メッセージを入力。Enter で送信" },
    { lang: "English", placeholder: "Type a message, press Enter to send" },
  ];
  for (const width of [390, 360]) {
    for (const { lang, placeholder } of cases) {
      for (const group of [2, 4]) {
        const relay = createRelay();
        const context = await browser.newContext({ viewport: { width, height: 800 } });
        const page = await context.newPage();
        await page.route(RELAY_GLOB, (route) => relay.handle(route));
        await page.goto(home);
        await page.getByTestId("ui-lang-options").getByRole("button", { name: lang }).click();
        await page.getByTestId("ui-confirm").click();
        await page.locator(".group-row").nth(group).click();
        await page.getByTestId("digit-0").fill(String(group + 1));
        await page.getByTestId("digit-1").fill(String(group + 1));
        await page.getByTestId("enter-group").click();
        await page.getByTestId("tr-confirm").click();
        await page.getByTestId("name-input").fill("kai");
        await page.getByTestId("name-confirm").click();
        await page.getByTestId("draft").waitFor();
        await page.evaluate(() => document.fonts.ready);
        const result = (await page.evaluate(`(() => {
          const box = (s) => document.querySelector(s).getBoundingClientRect();
          const head = document.querySelector(".thread-head");
          const back = document.querySelector(".mobile-back");
          const name = document.querySelector(".presence-name");
          const pill = box(".tr-pill"), nameBox = name.getBoundingClientRect();
          const draft = document.querySelector(".draft");
          const ph = getComputedStyle(draft, "::placeholder");
          const ctx = document.createElement("canvas").getContext("2d");
          ctx.font = ph.fontSize + " " + ph.fontFamily;
          const inner = draft.clientWidth - parseFloat(getComputedStyle(draft).paddingLeft) - parseFloat(getComputedStyle(draft).paddingRight);
          return {
            sameRow: pill.top < nameBox.bottom && nameBox.top < pill.bottom,
            gap: pill.left - nameBox.right,
            headFits: head.scrollWidth <= head.clientWidth,
            nameWhole: name.scrollWidth <= name.clientWidth + 1,
            backLines: Math.round(back.getBoundingClientRect().height / parseFloat(getComputedStyle(back).lineHeight)),
            placeholder: draft.placeholder,
            fits: ctx.measureText(draft.placeholder).width <= inner + 0.5,
          };
        })()`)) as { sameRow: boolean; gap: number; headFits: boolean; nameWhole: boolean; backLines: number; placeholder: string; fits: boolean };
        const label = `${width} ${lang} group ${group + 1}`;
        expect(result.sameRow, label).toBe(true);
        expect(result.gap, label).toBeGreaterThanOrEqual(0);
        expect(result.headFits, label).toBe(true);
        expect(result.nameWhole, label).toBe(true);
        expect(result.backLines, label).toBeLessThanOrEqual(2);
        expect(result.placeholder, label).toBe(placeholder);
        expect(result.fits, label).toBe(true);
        const send = (await page.locator(".send").boundingBox())!;
        expect(send.width, label).toBeGreaterThanOrEqual(44);
        expect(send.height, label).toBeGreaterThanOrEqual(40);
        await context.close();
      }
    }
  }
});

test("Japanese phone chat only breaks the back link and the hint between phrases", async ({ browser }) => {
  test.setTimeout(60_000);
  for (const width of [390, 360]) {
    for (const group of [2, 4]) {
      const relay = createRelay();
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      const page = await context.newPage();
      await page.route(RELAY_GLOB, (route) => relay.handle(route));
      await page.goto(home);
      await page.getByTestId("ui-lang-options").getByRole("button", { name: "日本語" }).click();
      await page.getByTestId("ui-confirm").click();
      await page.locator(".group-row").nth(group).click();
      await page.getByTestId("digit-0").fill(String(group + 1));
      await page.getByTestId("digit-1").fill(String(group + 1));
      await page.getByTestId("enter-group").click();
      await page.getByTestId("tr-confirm").click();
      await page.getByTestId("name-input").fill("kai");
      await page.getByTestId("name-confirm").click();
      await page.getByTestId("draft").waitFor();
      await page.evaluate(() => document.fonts.ready);
      await expect(page.locator(".mobile-back")).toHaveText("グループ一覧へ戻る");
      await expect(page.locator(".composer-hint")).toHaveText("文字だけ送れます。空白は送信されません。");
      const result = (await page.evaluate(`(() => {
        const lines = (node) => {
          const range = document.createRange();
          range.selectNodeContents(node);
          return new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size;
        };
        const phrases = (selector) =>
          [...document.querySelectorAll(selector + " .phrase")].map((node) => ({ text: node.textContent, lines: lines(node) }));
        const box = (s) => document.querySelector(s).getBoundingClientRect();
        const back = document.querySelector(".mobile-back");
        const hint = document.querySelector(".composer-hint");
        const head = document.querySelector(".thread-head");
        const pill = box(".tr-pill"), name = box(".presence-name");
        return {
          back: phrases(".mobile-back"),
          hint: phrases(".composer-hint"),
          backLines: lines(back),
          backInside: back.scrollWidth <= back.clientWidth + 1,
          hintInside: hint.scrollWidth <= hint.clientWidth + 1,
          sameRow: pill.top < name.bottom && name.top < pill.bottom && name.right <= pill.left,
          headFits: head.scrollWidth <= head.clientWidth,
        };
      })()`)) as {
        back: { text: string; lines: number }[];
        hint: { text: string; lines: number }[];
        backLines: number;
        backInside: boolean;
        hintInside: boolean;
        sameRow: boolean;
        headFits: boolean;
      };
      const label = `${width} group ${group + 1}`;
      expect(result.back.map((item) => item.text), label).toEqual(["グループ一覧", "へ戻る"]);
      expect(result.hint.map((item) => item.text), label).toEqual(["文字だけ送れます。", "空白は", "送信されません。"]);
      for (const item of [...result.back, ...result.hint]) expect(item.lines, `${label} ${item.text}`).toBe(1);
      expect(result.backLines, label).toBeLessThanOrEqual(2);
      expect(result.backInside, label).toBe(true);
      expect(result.hintInside, label).toBe(true);
      expect(result.sameRow, label).toBe(true);
      expect(result.headFits, label).toBe(true);
      await context.close();
    }
  }
});
