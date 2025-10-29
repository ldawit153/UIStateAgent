import { chromium, Browser, Page, Locator } from "playwright";
import { mkdirSync, writeFileSync } from "fs";
import path from "path";

type StepMeta = {
  app: string;
  task: string;
  state_label: string;
  url?: string;
  notes?: string;
  selectors_used?: string[];
  detected?: Record<string, unknown>;
  timestamp: string;
  screenshot_file: string;
};

function saveStep(outDir: string, label: string, pageUrl: string, notes?: string, detected?: Record<string, unknown>) {
  const stepDir = path.join(outDir, label.replace(/\s+/g, "-"));
  mkdirSync(stepDir, { recursive: true });
  const png = path.join(stepDir, "screenshot.png");
  const meta: StepMeta = {
    app: "linear",
    task: "create_project",
    state_label: label,
    url: pageUrl,
    notes,
    detected,
    timestamp: new Date().toISOString(),
    screenshot_file: "screenshot.png"
  };
  return { stepDir, png, meta };
}

async function stabilize(page: Page) {
  await page.waitForTimeout(400);
}

// helper: return the first locator that resolves to a visible, editable input/textarea
async function firstEditable(...candidates: Locator[]): Promise<Locator | null> {
  for (const loc of candidates) {
    try {
      const count = await loc.count();
      if (!count) continue;
      const candidate = loc.first();
      // ensure it's an input/textarea or role=textbox and visible/enabled
      const el = await candidate.elementHandle();
      if (!el) continue;
      const tag = await el.evaluate((n) => n.tagName.toLowerCase());
      const role = await el.evaluate((n) => (n as HTMLElement).getAttribute?.("role") || "");
      if (
        ["input", "textarea"].includes(tag) ||
        role.toLowerCase() === "textbox" ||
        (await candidate.isEditable().catch(() => false))
      ) {
        if (await candidate.isVisible().catch(() => false)) return candidate;
      }
    } catch { /* ignore and try next */ }
  }
  return null;
}

(async () => {
  const WORKSPACE_SLUG = "ldtakehome";
  const TEAM_KEY = "LDT";
  const TEAM_PROJECTS = `https://linear.app/${WORKSPACE_SLUG}/team/${TEAM_KEY}/projects/all`;

  const OUT_BASE = "dataset/linear/create_project";

  const browser: Browser = await chromium.launch({ headless: false, slowMo: 250 });
  const context = await browser.newContext({
    storageState: "auth/linear.json",
    viewport: { width: 1440, height: 900 }
  });
  const page = await context.newPage();

  // 01: Projects list
  await page.goto(TEAM_PROJECTS, { waitUntil: "domcontentloaded", timeout: 60000 });
  await stabilize(page);
  const s1 = saveStep(OUT_BASE, "01-projects-list", page.url(), "Projects list loaded");
  await page.screenshot({ path: s1.png, fullPage: true });
  writeFileSync(path.join(s1.stepDir, "metadata.json"), JSON.stringify(s1.meta, null, 2));

  // 02: Create project button visible
  const createBtn =
    page.getByRole("button", { name: /add project|create project/i }).first()
      .or(page.getByText(/\+?\s*add project/i).filter({ has: page.locator('[role="button"]') }));
  await createBtn.waitFor({ state: "visible", timeout: 15000 });
  await stabilize(page);
  const s2 = saveStep(OUT_BASE, "02-create-button-visible", page.url(), "Create/Add Project button is visible");
  await (await createBtn.elementHandle())?.screenshot({ path: s2.png });
  writeFileSync(path.join(s2.stepDir, "metadata.json"), JSON.stringify(s2.meta, null, 2));

  // 03: Open modal (non-URL state)
  await createBtn.click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor({ state: "visible", timeout: 15000 });
  await stabilize(page);
  const s3 = saveStep(OUT_BASE, "03-create-modal-open", page.url(), "Modal opened", { modal: true });
  await dialog.screenshot({ path: s3.png });
  writeFileSync(path.join(s3.stepDir, "metadata.json"), JSON.stringify(s3.meta, null, 2));

  // 04: Fill fields — find *editable* inputs INSIDE the dialog, not sidebar buttons
  const nameLocatorCandidates: Locator[] = [
    dialog.getByLabel(/project name|name|title/i),
    dialog.getByPlaceholder(/project name|name|title/i),
    dialog.getByRole("textbox", { name: /name|title/i }),
    dialog.locator('input[type="text"]'),
    dialog.locator("input, textarea") // last resort
  ];
  const nameField = await firstEditable(...nameLocatorCandidates);
  if (nameField) {
    await nameField.fill("UI State Capture Demo");
  } else {
    console.warn("⚠️ Could not find an editable Name/Title field; skipping fill for name.");
  }

  const descLocatorCandidates: Locator[] = [
    dialog.getByLabel(/description|notes/i),
    dialog.getByPlaceholder(/description|notes/i),
    dialog.getByRole("textbox", { name: /description|notes/i }),
    dialog.locator('textarea, [role="textbox"]')
  ];
  const descField = await firstEditable(...descLocatorCandidates);
  if (descField) {
    await descField.fill("Captured by Agent B");
  } else {
    console.warn("⚠️ Could not find an editable Description field; skipping fill for description.");
  }

  await stabilize(page);
  const s4 = saveStep(OUT_BASE, "04-form-filled", page.url(), "Form fields populated (best-effort)", {
    form_fields: [
      !!nameField && "Name",
      !!descField && "Description"
    ].filter(Boolean) as string[]
  });
  await dialog.screenshot({ path: s4.png });
  writeFileSync(path.join(s4.stepDir, "metadata.json"), JSON.stringify(s4.meta, null, 2));

  // 05: Submit and capture success/toast
  const submitBtn =
    dialog.getByRole("button", { name: /^create$/i })
      .or(dialog.getByRole("button", { name: /create project|add project/i }));
  await submitBtn.click({ trial: false }).catch(() => { /* ignore if disabled */ });

  const toast = page.locator('[role="status"], [data-testid*="toast"], [class*="Toast"], [class*="toast"]');
  await toast.first().waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
  await stabilize(page);

  const s5 = saveStep(OUT_BASE, "05-submit-success", page.url(), "Submitted; captured page (toast if present)");
  await page.screenshot({ path: s5.png, fullPage: true });
  writeFileSync(path.join(s5.stepDir, "metadata.json"), JSON.stringify(s5.meta, null, 2));

  await browser.close();
  console.log("✅ Captured Linear create-project states → dataset/linear/create_project");
})();
