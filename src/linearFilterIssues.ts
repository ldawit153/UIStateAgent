import { chromium, Page } from "playwright";
import { mkdirSync, writeFileSync } from "fs";
import path from "path";

const WORKSPACE_DISPLAY = "LdTakeHome";   
const TEAM_KEY = "LDT";                   
const OUT = "dataset/linear/filter_issues";

async function save(page: Page, label: string) {
  const dir = path.join(OUT, label); mkdirSync(dir, { recursive: true });
  const png = path.join(dir, "screenshot.png");
  const meta = {
    app: "linear",
    task: "filter_issues",
    state_label: label,
    url: page.url(),
    timestamp: new Date().toISOString(),
    screenshot_file: "screenshot.png",
  };
  await page.screenshot({ path: png, fullPage: true });
  writeFileSync(path.join(dir, "metadata.json"), JSON.stringify(meta, null, 2));
}

async function enterWorkspaceAndTeam(page: Page) {
  // Start from root; if cookies are valid, you’ll land in Linear UI
  await page.goto("https://linear.app/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(500);

  // If we see an error/login page, try the “Back to Linear” link
  const errorText = page.getByText(/authentication error|workspace does not exist|not found|sign in|log in/i).first();
  if (await errorText.isVisible().catch(() => false)) {
    const backLink = page.getByRole("link", { name: /back to linear/i }).first();
    if (await backLink.isVisible().catch(() => false)) {
      await backLink.click();
      await page.waitForTimeout(400);
    }
  }

  // Click the workspace link/card if visible
  const wsLink = page.getByRole("link", { name: new RegExp(WORKSPACE_DISPLAY, "i") }).first();
  if (await wsLink.isVisible().catch(() => false)) {
    await wsLink.click();
    await page.waitForTimeout(500);
  }

  // Ensure we’re in the correct TEAM (look for team badge text in the sidebar)
  const teamBadge = page.getByText(new RegExp(`\\b${TEAM_KEY}\\b`, "i")).first();
  if (!(await teamBadge.isVisible().catch(() => false))) {
    // Try keyboard navigation to bring us somewhere inside the app
    await page.keyboard.press("g").catch(() => {});
    await page.keyboard.press("i").catch(() => {});
    await page.waitForTimeout(500);
  }
}

(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 250 });
  const ctx = await browser.newContext({
    storageState: "auth/linear.json",
    viewport: { width: 1440, height: 900 },
  });
  const page = await ctx.newPage();

  // 0) Enter workspace/team via UI to avoid stale deep-links
  await enterWorkspaceAndTeam(page);

  // 1) Open Issues from the sidebar (preferred) or use hotkey
  const issuesLink = page.getByRole("link", { name: /^issues$/i }).first();
  if (await issuesLink.isVisible().catch(() => false)) {
    await issuesLink.click();
  } else {
    await page.keyboard.press("g").catch(() => {});
    await page.keyboard.press("i").catch(() => {});
  }
  await page.waitForTimeout(600);
  await save(page, "01-issues-list");

  // 2) Open the Filter panel (button or shortcut)
  const filterBtn = page.getByRole("button", { name: /filter/i }).first();
  if (await filterBtn.isVisible().catch(() => false)) {
    await filterBtn.click();
  } else {
    await page.keyboard.press("f").catch(() => {});
  }

  const panel = page.locator('[role="dialog"], [data-testid*="filter"], [class*="Filter"]');
  await panel.first().waitFor({ state: "visible", timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(300);
  await save(page, "02-filter-panel-open");

  // 3) Apply a simple filter (if present) — Assignee: Me
  const assignee = page.getByText(/assignee/i).first();
  if (await assignee.isVisible().catch(() => false)) {
    await assignee.click();
    const me = page.getByText(/^me$/i).first();
    if (await me.isVisible().catch(() => false)) {
      await me.click();
    }
  }
  await page.waitForTimeout(400);
  await save(page, "03-filter-assignee-me");

  await browser.close();
  console.log("✅ Captured Linear filter-issues states → dataset/linear/filter_issues");
})();
