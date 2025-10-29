import { chromium, Page, Locator } from "playwright";
import { mkdirSync, writeFileSync } from "fs";
import path from "path";

const WORKSPACE_DISPLAY = "LdTakeHome";   // as shown top-left
const WORKSPACE_SLUG = "ldtakehome";      // lowercase slug in URLs
const INVITE_EMAIL = process.env.INVITE_EMAIL ?? "newmember@email.com";
const OUT = "dataset/linear/invite_member";

/** ---------- helpers ---------- **/

async function save(page: Page, label: string, notes?: string) {
  const dir = path.join(OUT, label); mkdirSync(dir, { recursive: true });
  const png = path.join(dir, "screenshot.png");
  const meta = {
    app: "linear",
    task: "invite_member",
    state_label: label,
    notes,
    url: page.url(),
    timestamp: new Date().toISOString(),
    screenshot_file: "screenshot.png",
  };
  await page.screenshot({ path: png, fullPage: true });
  writeFileSync(path.join(dir, "metadata.json"), JSON.stringify(meta, null, 2));
}

async function enterWorkspace(page: Page) {
  await page.goto("https://linear.app/", { waitUntil: "domcontentloaded", timeout: 60000 });
  await page.waitForTimeout(400);

  // Recover from auth/error pages if needed
  const err = page.getByText(/authentication error|workspace does not exist|not found|sign in|log in/i).first();
  if (await err.isVisible().catch(() => false)) {
    const back = page.getByRole("link", { name: /back to linear/i }).first();
    if (await back.isVisible().catch(() => false)) { await back.click(); await page.waitForTimeout(400); }
  }

  // Click workspace card/link if visible
  const wsLink = page.getByRole("link", { name: new RegExp(WORKSPACE_DISPLAY, "i") }).first();
  if (await wsLink.isVisible().catch(() => false)) { await wsLink.click(); await page.waitForTimeout(500); }
}

async function firstVisible(...locs: Locator[]) {
  for (const l of locs) {
    if (await l.first().isVisible().catch(() => false)) return l.first();
  }
  return null;
}

/** Attempts to open the Invite UI from the Members page (works for modal or dedicated page). */
async function openInvite(page: Page) {
  // Try members page first
  await page.goto(`https://linear.app/${WORKSPACE_SLUG}/members`, { waitUntil: "domcontentloaded" }).catch(() => {});
  await page.waitForTimeout(400);

  // Top-right button, header actions, or sidebar “Invite people”
  const inviteCandidates: Locator[] = [
    page.getByRole("button", { name: /^\+?\s*invite$/i }),
    page.locator('button:has-text("Invite")'),
    page.getByRole("link", { name: /^invite people$/i }),
    page.getByText(/^Invite people$/i),
  ];

  for (const c of inviteCandidates) {
    if (await c.isVisible().catch(() => false)) {
      await c.click().catch(() => {});
      break;
    }
  }

  // If click navigated to a new page, wait a beat
  await page.waitForTimeout(400);

  // We support two flows:
  //   A) Modal dialog appears
  //   B) Dedicated /members/invite page
  const dialog = page.locator('[role="dialog"], [data-testid*="modal"], [class*="Modal"]');
  const modalVisible = await dialog.first().isVisible().catch(() => false);
  const inviteRoute = /\/members\/invite/i.test(page.url());

  if (!modalVisible && !inviteRoute) {
    // Some UIs show a dropdown first with “Invite people”
    const menuInvite = page.getByRole("menuitem", { name: /invite/i }).first();
    if (await menuInvite.isVisible().catch(() => false)) {
      await menuInvite.click();
      await page.waitForTimeout(300);
    }
  }

  return { dialog, inviteRoute: /\/members\/invite/i.test(page.url()) };
}

/** Types an email into whatever input Linear uses for invites (supports chips/contenteditable). */
async function typeInviteEmail(root: Page | Locator, email: string) {
  const candidates: Locator[] = [
    // Plain inputs
    root.locator('input[type="email"]'),
    root.locator('input[autocomplete="email"]'),
    root.locator('input[placeholder*="email" i]'),
    root.getByRole("textbox", { name: /email|invite/i }),
    root.locator('input[type="text"]'),

    // Token/chip inputs sometimes use contenteditable
    root.locator('[contenteditable="true"]'),
    root.locator('[data-testid*="input"][contenteditable="true"]'),
  ];

  const input = await firstVisible(...candidates);
  if (!input) return { ok: false, reason: "No email input found" };

  // Focus and type
  await input.click({ force: true }).catch(() => {});
  await input.fill(email).catch(async () => {
    // If it's contenteditable, .fill() may fail; fallback to type
    await input.type(email).catch(() => {});
  });

  // Many UIs require Enter to create a token/chip
  await input.press("Enter").catch(() => {});

  // Detect a chip/pill/token
  const chip = (root as Locator).locator
    ? (root as Locator).locator('[data-testid*="chip"], [class*="Token"], [class*="Pill"], [class*="pill"], [data-token]')
    : (root as Page).locator('[data-testid*="chip"], [class*="Token"], [class*="Pill"], [class*="pill"], [data-token]');
  const chipVisible = await chip.first().isVisible().catch(() => false);

  return { ok: true, chipVisible };
}

/** Clicks the final Invite/Send button once enabled. */
async function clickSend(root: Page | Locator) {
  const send = await firstVisible(
    (root as any).getByRole?.("button", { name: /send invites?|invite|add/i }),
    (root as any).locator?.('button:has-text("Send")'),
    (root as any).locator?.('button:has-text("Invite")')
  );

  if (!send) return { clicked: false, reason: "No send button" };

  // If disabled, give it a nudge (sometimes needs a small delay after chip creation)
  const disabled = await send.isDisabled().catch(() => false);
  if (disabled) await new Promise(r => setTimeout(r, 250));

  if (!(await send.isDisabled().catch(() => false))) {
    await send.click().catch(() => {});
    return { clicked: true };
  }
  return { clicked: false, reason: "Send button disabled" };
}

/** ---------- main ---------- **/

(async () => {
  const browser = await chromium.launch({ headless: false, slowMo: 250 });
  const ctx = await browser.newContext({
    storageState: "auth/linear.json",
    viewport: { width: 1440, height: 900 },
  });
  const page = await ctx.newPage();

  // 1) Enter workspace & members
  await enterWorkspace(page);
  await page.goto(`https://linear.app/${WORKSPACE_SLUG}/members`, { waitUntil: "domcontentloaded" }).catch(() => {});
  await page.waitForTimeout(400);
  await save(page, "01-members-open");

  // 2) Open the Invite UI (modal or /members/invite page)
  const { dialog, inviteRoute } = await openInvite(page);
  await Promise.race([
    dialog.first().waitFor({ state: "visible", timeout: 3000 }),
    page.waitForURL(/\/members\/invite/i, { timeout: 3000 }).catch(() => {})
  ]).catch(() => {});
  await save(page, "02-invite-ui-open", inviteRoute ? "invite page" : "invite modal");

  // 3) Fill the email field & create a chip
  const root: Page | Locator = inviteRoute ? page : dialog.first();
  const typeRes = await typeInviteEmail(root, INVITE_EMAIL);
  await save(page, "03-email-entered", typeRes.chipVisible ? `Chip created for ${INVITE_EMAIL}` : "Chip not detected (may still work)");

  // 4) Optional: select default role/team if present (helps enable button in some orgs)
  const roleDropdown = await firstVisible(
    (root as any).getByRole?.("button", { name: /role/i }),
    (root as any).getByLabel?.(/role/i)
  );
  if (roleDropdown) {
    await roleDropdown.click().catch(() => {});
    const roleOption = await firstVisible(
      page.getByRole("option", { name: /member/i }),
      page.getByText(/^member$/i)
    );
    if (roleOption) await roleOption.click().catch(() => {});
  }

  const teamDropdown = await firstVisible(
    (root as any).getByRole?.("button", { name: /team/i }),
    (root as any).getByLabel?.(/team/i)
  );
  if (teamDropdown) {
    await teamDropdown.click().catch(() => {});
    const anyTeam = page.locator('[role="option"]').first();
    if (await anyTeam.isVisible().catch(() => false)) await anyTeam.click().catch(() => {});
  }

  // 5) Click Invite/Send
  const sendRes = await clickSend(root);
  await save(page, "04-invite-submitted-or-error", sendRes.clicked ? "Clicked send/invite" : `Not clicked: ${sendRes.reason ?? "unknown"}`);

  // 6) Capture success toast or error banner
  const toast = page.locator('[role="status"], [data-testid*="toast"], [class*="Toast"], [class*="toast"]');
  const banner = page.locator('[role="alert"], [data-testid*="banner"], [class*="Banner"]');
  await Promise.race([
    toast.first().waitFor({ state: "visible", timeout: 6000 }),
    banner.first().waitFor({ state: "visible", timeout: 6000 })
  ]).catch(() => {});
  await save(page, "05-final");

  await browser.close();
  console.log("✅ Captured Linear invite-member states → dataset/linear/invite_member");
})();
