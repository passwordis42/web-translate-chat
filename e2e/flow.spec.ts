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
  await expect(page.getByRole("heading", { name: "Choose a group to enter" })).toBeVisible();
  await expect(page.getByTestId("ui-confirm")).toHaveText("OK");
  await page.screenshot({ path: `${shots}/list-english.png` });

  await page.getByTestId("ui-lang-options").getByRole("button", { name: "日本語" }).click();
  await expect(page.getByRole("heading", { name: "入るグループを選ぶ" })).toBeVisible();
  await expect(page.getByTestId("ui-confirm")).toHaveText("確定");
  await expect(page.getByRole("button", { name: /グループ一/ })).toBeVisible();

  await page.getByTestId("ui-lang-options").getByRole("button", { name: "中文" }).click();
  await expect(page.getByRole("heading", { name: "选一个群进去聊天" })).toBeVisible();
  await page.getByTestId("ui-confirm").click();
  await expect(page.getByTestId("ui-lang-title")).toHaveCount(0);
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

  await expect(page.getByTestId("empty")).toBeVisible();
  await page.screenshot({ path: `${shots}/empty.png` });
  await page.getByTestId("draft").fill("   ");
  await page.getByTestId("draft").press("Enter");
  await expect(page.getByTestId("bubble")).toHaveCount(0);

  await page.getByTestId("draft").fill("Hello");
  await page.getByTestId("draft").press("Enter");
  await expect(page.getByText("译好了")).toBeVisible();
  const bubble = page.getByTestId("bubble").first();
  const original = await bubble.getByTestId("original").boundingBox();
  const translation = await bubble.getByTestId("translation").boundingBox();
  expect(original && translation && original.y < translation.y).toBeTruthy();
  await page.screenshot({ path: `${shots}/chat-ok.png` });

  await page.getByTestId("draft").fill("SAME");
  await page.getByTestId("draft").press("Enter");
  await expect(page.getByText("与原文同语言")).toBeVisible();

  await page.getByTestId("draft").fill("FAIL");
  await page.getByTestId("draft").press("Enter");
  const failed = page.getByTestId("bubble").filter({ hasText: "FAIL" });
  await expect(failed.getByText("译文失败")).toBeVisible();
  await expect(failed.getByTestId("original")).toContainText("FAIL");
  await failed.getByRole("button", { name: "重试" }).click();
  await expect(failed.getByText("译好了")).toBeVisible();
  await expect(page.getByTestId("bubble").filter({ hasText: "FAIL" })).toHaveCount(1);
  const failOriginal = await failed.getByTestId("original").boundingBox();
  const failTranslation = await failed.getByTestId("translation").boundingBox();
  expect(failOriginal && failTranslation && failOriginal.y < failTranslation.y).toBeTruthy();
  await page.screenshot({ path: `${shots}/chat-fail.png` });

  await page.reload();
  await expect(page.getByTestId("ui-lang-title")).toBeVisible();
  await expect(page.getByTestId("tr-lang-title")).toHaveCount(0);
  await expect(page.getByTestId("digit-0")).toHaveCount(0);
  await page.getByTestId("ui-confirm").click();
  await expect(page.getByTestId("tr-lang-title")).toHaveCount(0);
  await expect(page.getByTestId("screen-chat")).toBeVisible();
  await expect(page.getByText("Hello")).toBeVisible();
  await expect(page.getByText("译好了").first()).toBeVisible();
  await expect(page.getByTestId("bubble").filter({ hasText: "FAIL" })).toHaveCount(1);
  await expect(page.getByTestId("bubble").filter({ hasText: "FAIL" }).getByText("译好了")).toBeVisible();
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
