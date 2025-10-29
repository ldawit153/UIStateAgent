// src/runner.ts
import { chromium } from "playwright";
import { mkdirSync } from "fs";

(async () => {
  try {
    const browser = await chromium.launch({
      headless: false,  // show the browser window
      slowMo: 300       // slow actions so you can see them
    });

    const context = await browser.newContext({
      viewport: { width: 1280, height: 800 }
    });
    const page = await context.newPage();

    // Render simple HTML without needing network access
    await page.setContent(`
      <main style="font:16px/1.4 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto;padding:2rem">
        <h1>Playwright smoke</h1>
        <p>If you can see this, the browser is fine. Network not required.</p>
      </main>
    `);

    // Ensure output directory exists
    mkdirSync("dataset", { recursive: true });

    // Take a full-page screenshot
    await page.screenshot({
      path: "dataset/smoke-offline.png",
      fullPage: true
    });

    await browser.close();
    console.log("✅ Saved dataset/smoke-offline.png");
  } catch (err) {
    console.error("❌ Error running smoke test:", err);
    process.exit(1);
  }
})();
