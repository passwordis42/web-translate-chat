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
  await expect(page.getByTestId("empty")).toBeVisible();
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
