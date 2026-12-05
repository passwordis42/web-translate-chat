import { expect, test, type Page } from "@playwright/test";
import { RELAY_GLOB, createRelay } from "./relay-mock";

const home = "/web-translate-chat/";

async function enterChat(page: Page) {
  await page.goto(home);
  await page.getByTestId("ui-lang-options").getByRole("button", { name: "中文" }).click();
  await page.getByTestId("ui-confirm").click();
  await page.getByTestId("name-input").fill("kai");
  await page.getByTestId("name-confirm").click();
  await page.locator(".group-row").first().click();
  await page.getByTestId("digit-0").fill("1");
  await page.getByTestId("digit-1").fill("1");
  await page.getByTestId("enter-group").click();
  await page.getByTestId("tr-confirm").click();
  await expect(page.getByTestId("draft")).toBeVisible();
}

test("emoji picker inserts glyphs, pure emoji skips translation, and a reaction toggles", async ({ page }) => {
  const relay = createRelay();
  await page.route(RELAY_GLOB, (route) => relay.handle(route));
  await enterChat(page);

  await expect(page.getByTestId("emoji-button")).toHaveAttribute("aria-expanded", "false");
  const calm = await page.evaluate(() => {
    const style = (selector: string) => getComputedStyle(document.querySelector(selector)!);
    return {
      sway: style(".sc-sway").animationName,
      drift: style(".sc-drift").animationName,
      twinkle: style(".sc-twinkle").animationName,
      threadBlur: style(".thread").backdropFilter,
      topbarBlur: style(".topbar").backdropFilter,
      fontPreloads: document.querySelectorAll('link[rel="preload"][as="font"]').length,
      sendTransition: style(".send").transitionProperty,
    };
  });
  expect(calm.sway).toBe("none");
  expect(calm.drift).toBe("none");
  expect(calm.twinkle).toBe("none");
  expect(calm.threadBlur).toBe("none");
  expect(calm.topbarBlur).toBe("none");
  expect(calm.fontPreloads).toBeLessThanOrEqual(3);
  expect(calm.sendTransition).toBe("transform");
  await page.getByTestId("emoji-button").click();
  const picker = page.getByTestId("emoji-picker");
  await expect(picker).toBeVisible();
  await expect(picker).toHaveCSS("animation-duration", "0.16s");
  await expect(picker).toHaveAttribute("data-mode", "insert");
  await expect(picker.getByRole("heading", { name: "表情" })).toBeVisible();
  await expect(picker.getByText("常用表情 · 表情本身不翻译")).toBeVisible();
  const pop = await picker.boundingBox();
  const button = await page.getByTestId("emoji-button").boundingBox();
  expect(pop && button && pop.y + pop.height <= button.y + 12).toBeTruthy();
  expect(pop && pop.width).toBeGreaterThan(300);
  expect(pop && pop.width).toBeLessThan(360);

  await picker.getByRole("button", { name: "庆祝" }).click();
  await picker.getByRole("button", { name: "闪闪" }).click();
  await expect(page.getByTestId("draft")).toHaveValue("🎉✨");
  await page.getByRole("button", { name: "发送" }).click();

  const bubble = page.getByTestId("bubble").last();
  await expect(bubble).toHaveAttribute("data-emoji-only", "1");
  await expect(bubble.getByTestId("translation")).toHaveCount(0);
  await expect(bubble.getByTestId("original")).toContainText("🎉✨");
  await expect(bubble.locator(".bubble-text")).toHaveCSS("font-size", "44px");

  await bubble.getByTestId("reaction-add").click();
  await expect(bubble.getByTestId("quickbar")).toBeVisible();
  await bubble.getByTestId("quick-emoji").filter({ hasText: "👍" }).click();
  const chip = bubble.getByTestId("reaction-chip");
  await expect(chip).toHaveAttribute("aria-pressed", "true");
  await expect(chip).toHaveAttribute("aria-label", "赞同，1 人，你已反应");
  await expect(chip).toContainText("1");
  await chip.click();
  await expect(bubble.getByTestId("reaction-chip")).toHaveCount(0);

  relay.addMessage("11", "🎉🥳✨");
  relay.addMessage("11", "吃饭了没有 😊");
  const incoming = page.getByTestId("bubble").filter({ hasText: "吃饭了没有" });
  await expect(incoming).toBeVisible();
  await expect(incoming).not.toHaveAttribute("data-emoji-only", "1");
  await expect(incoming.getByTestId("translation")).toBeVisible();
  await expect(incoming.getByTestId("original")).toContainText("😊");
  const emojiOnly = page.getByTestId("bubble").filter({ hasText: "🎉🥳✨" });
  await expect(emojiOnly).toHaveAttribute("data-emoji-only", "1");
  await expect(emojiOnly.getByTestId("translation")).toHaveCount(0);
  await expect(page.getByTestId("join-note").getByTestId("reaction-add")).toHaveCount(0);
  await expect.poll(() => relay.translateCalls.some((call) => call.text.includes("吃饭了没有"))).toBe(true);
  expect(relay.translateCalls.some((call) => call.text.includes("🎉"))).toBe(false);
});

test("on a phone the emoji sheet sits above the composer and the send button stays visible", async ({ page }) => {
  const relay = createRelay();
  await page.route(RELAY_GLOB, (route) => relay.handle(route));
  await page.setViewportSize({ width: 390, height: 700 });
  await enterChat(page);
  await page.getByTestId("draft").fill("今晚一起吃饭吗");
  await page.getByTestId("emoji-button").click();
  const picker = page.getByTestId("emoji-picker");
  await expect(picker).toHaveClass(/picker-sheet/);
  await expect(page.getByRole("button", { name: "发送" })).toBeVisible();
  const layout = await page.evaluate(() => {
    const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
    const pickerBox = box(".picker-sheet");
    const composer = box(".composer");
    const send = box(".send");
    const draft = document.querySelector(".draft") as HTMLInputElement;
    return {
      sheetAboveComposer: pickerBox.bottom <= composer.top + 1,
      sendInside: send.right <= window.innerWidth + 0.5 && send.bottom <= window.innerHeight + 0.5,
      draftFont: getComputedStyle(draft).fontSize,
      sheetRatio: pickerBox.height / window.innerHeight,
      pageScroll: document.scrollingElement!.scrollWidth - window.innerWidth,
      focused: document.activeElement === draft,
    };
  });
  expect(layout.sheetAboveComposer).toBe(true);
  expect(layout.sendInside).toBe(true);
  expect(layout.draftFont).toBe("16px");
  expect(layout.sheetRatio).toBeGreaterThan(0.36);
  expect(layout.sheetRatio).toBeLessThan(0.44);
  expect(layout.pageScroll).toBeLessThanOrEqual(1);
  expect(layout.focused).toBe(false);

  await page.getByRole("button", { name: "关闭" }).click();
  await page.getByTestId("draft").fill("你好");
  await page.getByRole("button", { name: "发送" }).click();
  const bubble = page.getByTestId("bubble").last();
  await expect(bubble.getByTestId("reaction-add")).toBeVisible();
  const box = await bubble.boundingBox();
  await bubble.dispatchEvent("pointerdown", {
    pointerType: "touch",
    clientX: box ? box.x + 24 : 40,
    clientY: box ? box.y + 24 : 40,
  });
  await expect(bubble.getByTestId("quickbar")).toBeVisible({ timeout: 2000 });
});

test("more opens the same emoji set for reactions and does not insert into the draft", async ({ page }) => {
  const relay = createRelay();
  await page.route(RELAY_GLOB, (route) => relay.handle(route));
  await enterChat(page);
  await page.getByTestId("draft").fill("吃饭了没有");
  await page.getByRole("button", { name: "发送" }).click();
  const bubble = page.getByTestId("bubble").last();
  await expect(bubble.getByTestId("reaction-add")).toBeVisible();
  await bubble.hover();
  await expect(bubble.getByTestId("quickbar")).toBeVisible();
  await bubble.getByTestId("quick-more").click();
  const picker = page.getByTestId("emoji-picker");
  await expect(picker).toHaveAttribute("data-mode", "react");
  await picker.getByRole("button", { name: "小花" }).click();
  await expect(page.getByTestId("draft")).toHaveValue("");
  await expect(bubble.getByTestId("reaction-chip")).toHaveAttribute("aria-label", "小花，1 人，你已反应");
  await page.keyboard.press("Escape");
  await expect(picker).toHaveCount(0);
});
