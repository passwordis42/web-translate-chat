import { expect, test } from "@playwright/test";
import fs from "node:fs";
import { RELAY_GLOB, createRelay } from "./relay-mock";

const shots = "/tmp/wtc-shots";
const home = "/web-translate-chat/";

test.beforeAll(() => {
  fs.mkdirSync(shots, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  const relay = createRelay();
  await page.route(RELAY_GLOB, (route) => relay.handle(route));
});

test("language gate, codes, layout, failure, and local history", async ({ page }) => {
  await page.goto(home);
  await expect(page).toHaveTitle("kai和chiyu 的专属翻译器");
  await expect(page.getByTestId("ui-lang-title")).toBeVisible();
  const title = await page.getByTestId("ui-lang-title").innerText();
  expect(title).toContain("网页界面语言");
  expect(title).toContain("表示言語");
  expect(title).toContain("Interface language");
  await expect(page.getByTestId("ui-lang-options").getByRole("button")).toHaveCount(3);
  const options = await page.getByTestId("ui-lang-options").innerText();
  expect(options).toContain("中文");
  expect(options).toContain("日本語");
  expect(options).toContain("English");
  expect(options).not.toMatch(/韩语|한국어|西班牙|Español|越南|Tiếng/);
  await page.screenshot({ path: `${shots}/modal-desktop.png` });

  await page.getByTestId("ui-lang-options").getByRole("button", { name: "English" }).click();
  await expect(page).toHaveTitle("kai and chiyu's Exclusive Translator");
  await expect(page.locator(".brand-name")).toHaveText("kai and chiyu's Exclusive Translator");
  await expect(page.getByRole("heading", { name: "Choose a group to enter" })).toBeVisible();
  await expect(page.getByTestId("ui-confirm")).toHaveText("OK");
  await page.screenshot({ path: `${shots}/list-english.png` });

  await page.getByTestId("ui-lang-options").getByRole("button", { name: "日本語" }).click();
  await expect(page).toHaveTitle("kaiとchiyuの専属翻訳器");
  await expect(page.locator(".brand-name")).toHaveText("kaiとchiyuの専属翻訳器");
  await expect(page.getByRole("heading", { name: "入るグループを選ぶ" })).toBeVisible();
  await expect(page.getByTestId("ui-confirm")).toHaveText("確定");
  await expect(page.getByRole("button", { name: /グループ一/ })).toBeVisible();

  await page.getByTestId("ui-lang-options").getByRole("button", { name: "中文" }).click();
  await expect(page.getByRole("heading", { name: "选一个群进去聊天" })).toBeVisible();
  await expect(page).toHaveTitle("kai和chiyu 的专属翻译器");
  await expect(page.locator(".brand-name")).toHaveText("kai和chiyu 的专属翻译器");
  await page.getByTestId("ui-confirm").click();
  await expect(page.getByTestId("ui-lang-title")).toHaveCount(0);
  await expect(page.getByTestId("name-title")).toBeVisible();
  await page.getByTestId("name-confirm").click();
  await expect(page.getByText("请先填一个名字")).toBeVisible();
  await page.getByTestId("name-input").fill("七U");
  await page.getByTestId("name-confirm").click();
  await expect(page.getByTestId("name-title")).toHaveCount(0);
  await page.screenshot({ path: `${shots}/groups.png` });

  await expect(page.getByRole("button", { name: /新建/ })).toHaveCount(0);
  await page.getByRole("button", { name: /群组一/ }).click();
  await page.getByTestId("digit-0").fill("9");
  await page.getByTestId("digit-1").fill("9");
  await page.getByTestId("enter-group").click();
  await expect(page.getByRole("alert").filter({ hasText: "群组码不对" })).toBeVisible();
  await expect(page.getByTestId("screen-chat")).toHaveCount(0);
  await page.screenshot({ path: `${shots}/code-wrong.png` });

  await page.getByTestId("digit-0").fill("1");
  await page.getByTestId("digit-1").fill("1");
  await page.getByTestId("enter-group").click();
  await expect(page.getByTestId("tr-lang-title")).toHaveText("把别人的消息译成哪种语言");
  await expect(page.getByTestId("tr-lang-options").getByRole("button")).toHaveCount(3);
  const trText = await page.getByRole("dialog").innerText();
  expect(trText).not.toContain("表示言語");
  expect(trText).not.toContain("Interface language");
  await page.screenshot({ path: `${shots}/tr-modal.png` });
  await page.getByTestId("tr-confirm").click();
  await expect(page.getByTestId("name-title")).toHaveCount(0);

  await expect(page.getByTestId("join-note").filter({ hasText: "七U 进入了这个聊天" })).toHaveCount(1);
  await expect(page.getByTestId("empty")).toHaveCount(0);
  await page.screenshot({ path: `${shots}/join-only.png` });
  await page.getByTestId("draft").fill("   ");
  await page.getByTestId("draft").press("Enter");
  await expect(page.getByTestId("bubble")).toHaveCount(0);

  await page.getByTestId("draft").fill("Hello");
  await page.getByTestId("draft").press("Enter");
  const bubble = page.getByTestId("bubble").first();
  await expect(bubble.getByText("七U")).toBeVisible();
  await expect(bubble.getByText("已发送")).toBeVisible();
  await expect(bubble.getByTestId("translation")).toHaveCount(0);
  await expect(bubble.getByText("译好了")).toHaveCount(0);
  await page.screenshot({ path: `${shots}/chat-ok.png` });

  await page.reload();
  await expect(page.getByTestId("ui-lang-title")).toBeVisible();
  await expect(page.getByTestId("tr-lang-title")).toHaveCount(0);
  await expect(page.getByTestId("digit-0")).toHaveCount(0);
  await page.getByTestId("ui-confirm").click();
  await expect(page.getByTestId("name-title")).toHaveCount(0);
  await expect(page.getByTestId("tr-lang-title")).toHaveCount(0);
  await expect(page.getByTestId("screen-chat")).toBeVisible();
  await expect(page.getByText("Hello")).toBeVisible();
  await expect(page.getByTestId("bubble").first().getByTestId("translation")).toHaveCount(0);
  await expect(page.getByTestId("digit-0")).toHaveCount(0);
});

test("opening modal stays one row on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(home);
  const box = await page.getByTestId("ui-lang-title").boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeLessThanOrEqual(390);
  expect(box!.height).toBeLessThan(36);
  await expect(page.getByTestId("ui-lang-options").getByRole("button")).toHaveCount(3);
  await page.screenshot({ path: `${shots}/modal-390.png` });
});

test("a failed send retries with the same id and stays one bubble", async ({ page }) => {
  const dashscope: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("dashscope.aliyuncs.com")) dashscope.push(request.url());
  });
  await page.goto(home);
  await page.getByTestId("ui-confirm").click();
  await page.getByTestId("name-input").fill("七U");
  await page.getByTestId("name-confirm").click();
  await page.getByRole("button", { name: /群组一/ }).click();
  await page.getByTestId("digit-0").fill("1");
  await page.getByTestId("digit-1").fill("1");
  await page.getByTestId("enter-group").click();
  await page.getByTestId("tr-confirm").click();
  await page.getByTestId("draft").fill("DROP");
  await page.getByTestId("draft").press("Enter");
  await expect(page.getByText("没发出去")).toBeVisible();
  await expect(page.getByTestId("bubble")).toHaveCount(1);
  await page.getByRole("button", { name: "重试发送" }).click();
  await expect(page.getByTestId("bubble").filter({ hasText: "DROP" }).getByText("已发送")).toBeVisible();
  await expect(page.getByTestId("bubble").filter({ hasText: "DROP" })).toHaveCount(1);
  expect(dashscope).toEqual([]);
});

test("the page name and the interface button stay on one line on phones", async ({ page }) => {
  for (const width of [390, 375, 360]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(home);
    for (const [lang, title] of [
      ["中文", "kai和chiyu 的专属翻译器"],
      ["日本語", "kaiとchiyuの専属翻訳器"],
      ["English", "kai and chiyu's Exclusive Translator"],
    ] as const) {
      await page.getByTestId("ui-lang-options").getByRole("button", { name: lang }).click();
      const name = page.locator(".brand-name");
      await expect(name).toHaveText(title);
      await expect(page).toHaveTitle(title);
      const metrics = await name.evaluate((node) => {
        const style = getComputedStyle(node);
        const range = document.createRange();
        range.selectNodeContents(node);
        return {
          lines: range.getClientRects().length,
          height: node.getBoundingClientRect().height,
          lineHeight: parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2,
          clipped: node.scrollWidth > node.clientWidth + 1,
        };
      });
      expect(metrics.height, `${width} ${lang}`).toBeLessThan(metrics.lineHeight * 1.6);
      expect(metrics.clipped, `${width} ${lang}`).toBe(false);
      const pill = page.locator(".lang-pill-value");
      await expect(pill).toHaveText(lang);
      const pillBox = await pill.boundingBox();
      const topbar = await page.locator(".topbar").boundingBox();
      expect(pillBox!.height, `${width} ${lang}`).toBeLessThan(24);
      expect(pillBox!.x + pillBox!.width).toBeLessThanOrEqual(topbar!.width);
    }
  }
});
