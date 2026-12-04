import { expect, test, type Page } from "@playwright/test";
import { RELAY_GLOB, createRelay } from "./relay-mock";

const home = "/web-translate-chat/";

async function enterGroupOne(page: Page) {
  await page.goto(home);
  await page.getByTestId("ui-confirm").click();
  await page.getByRole("button", { name: /群组一/ }).click();
  await page.getByTestId("digit-0").fill("1");
  await page.getByTestId("digit-1").fill("1");
  await page.getByTestId("enter-group").click();
  const marked = page.waitForResponse((response) => response.url().includes("/cursor") && response.ok());
  await page.getByTestId("tr-confirm").click();
  await marked;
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
  await enterGroupOne(pageA);
  await enterGroupOne(pageB);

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
  await expect(pageB.getByText("from-a")).toBeVisible();
  await expect(pageB.getByTestId("bubble").filter({ hasText: "from-a" })).toHaveCount(1);
  await first.close();
  await second.close();
});
