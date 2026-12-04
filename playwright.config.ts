import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 45_000,
  use: {
    baseURL: "http://127.0.0.1:43123",
    viewport: { width: 1280, height: 820 },
    launchOptions: {
      executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
    },
  },
  webServer: {
    command: "npm run dev",
    url: "http://127.0.0.1:43123/web-translate-chat/",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
