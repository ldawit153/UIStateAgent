import { chromium } from "playwright";

(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 200 });
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto("https://linear.app/login", { waitUntil: "domcontentloaded" });
  console.log("➡️  Log in fully and open your team workspace. When you see it, press Ctrl+C in this terminal to save auth.");

  process.on("SIGINT", async () => {
    await context.storageState({ path: "auth/linear.json" });
    await browser.close();
    console.log("💾 Saved auth to auth/linear.json");
    process.exit(0);
  });
})();
