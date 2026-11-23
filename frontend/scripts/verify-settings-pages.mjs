/** Live B17-5 verification of the one-page-per-section settings. Start Django :8052 and
 * Next :3052 (HTTP mode) first. Create a disposable admin with create_admin and place its
 * username/password in %TEMP%/settings-pages-credentials.json. Credentials and TOTP never
 * enter the report.
 */
import { chromium, expect } from "@playwright/test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const origin = "http://127.0.0.1:3052";
const credentialsPath = join(tmpdir(), "settings-pages-credentials.json");
const credentials = JSON.parse(await readFile(credentialsPath, "utf8"));
const output = resolve("../docs/qa/screenshots/settings-pages");
await mkdir(output, { recursive: true });

const pages = [
  ["company", "Company info"],
  ["late-policy", "Late policy"],
  ["stellar", "Stellar API"],
  ["two-factor", "Employee 2FA"],
  ["office-hours", "Office hours"],
  ["points-salary", "Points & salary"],
  ["notifications", "Notifications"],
];
const href = (id) => `${origin}/admin/settings/${id}/`;

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const evidence = { origin, backend: "http://127.0.0.1:8052", checks: [], screenshots: [], browserErrors: [] };
page.on("pageerror", (error) => evidence.browserErrors.push(error.message));
const check = (text) => {
  evidence.checks.push(text);
  console.log("ok -", text);
};

async function api(path, data, method = data === undefined ? "GET" : "POST") {
  const token = (await context.cookies(origin)).find((cookie) => cookie.name === "XSRF-TOKEN")?.value;
  const response = await context.request.fetch(`${origin}/api/v1/${path}/`, {
    method,
    data,
    headers: { Origin: origin, ...(token ? { "X-XSRF-TOKEN": decodeURIComponent(token) } : {}) },
  });
  if (!response.ok()) throw new Error(`${method} ${path}: ${response.status()} ${await response.text()}`);
  return response.status() === 204 ? null : await response.json();
}
function totp(secret) {
  const result = spawnSync(
    resolve("../backend/.venv/Scripts/python.exe"),
    ["-c", "import os,pyotp; print(pyotp.TOTP(os.environ['SETTINGS_TEST_TOTP']).now())"],
    { env: { ...process.env, SETTINGS_TEST_TOTP: secret }, encoding: "utf8" },
  );
  if (result.status) throw new Error("pyotp failed");
  return result.stdout.trim();
}
const nav = () => page.locator("[data-settings-nav]");
const menuItem = (label) => nav().getByRole("link", { name: label });
async function settled() {
  await expect(page.locator(".page-loader-overlay")).toHaveCount(0, { timeout: 20000 });
  await expect(page.locator('[data-testid^="settings-page-"]')).toBeVisible({ timeout: 120000 });
  await page.waitForTimeout(350); // let the 220 ms reveal finish
}
async function shot(name) {
  await page.evaluate(() => document.fonts.ready);
  const width = page.viewportSize().width;
  await page.screenshot({ path: join(output, `${width}-${name}.png`), fullPage: true });
  evidence.screenshots.push(`${width}-${name}.png`);
}
async function expectActive(label) {
  await expect(menuItem(label)).toHaveAttribute("aria-current", "page");
  // The sliding highlight ends on the active item.
  await page.waitForTimeout(300);
  const [mark, item] = await Promise.all([
    page.getByTestId("settings-indicator").boundingBox(),
    menuItem(label).boundingBox(),
  ]);
  expect(Math.abs(mark.x - item.x) + Math.abs(mark.y - item.y)).toBeLessThan(2);
}

try {
  await api("auth/csrf");
  const login = await api("auth/login", {
    username: credentials.username,
    password: credentials.password,
    remember: false,
  });
  if (login.authStep === "two_factor_setup") {
    const setup = await api("auth/two-factor/setup");
    credentials.totp = setup.setupKey.replace(/\s/g, "");
    await api("auth/two-factor/confirm", { code: totp(credentials.totp) });
    await api("auth/backup-codes");
    await api("auth/onboarding/finish", {});
    await writeFile(credentialsPath, JSON.stringify(credentials));
  } else if (login.authStep === "verify")
    await api("auth/verify", { code: totp(credentials.totp), trustDevice: false });
  check("Real admin login with pyotp TOTP");

  // 1. Every page opens directly by URL, with its own tab title and highlighted menu item.
  for (const [id, label] of pages) {
    await page.goto(href(id));
    await settled();
    await expect(page).toHaveTitle(new RegExp(`^${label.replace("&", "&")} · Settings`));
    await expectActive(label);
  }
  check("All 7 pages open directly by URL with their own title and active menu item");

  await page.goto(`${origin}/admin/settings/`);
  await expect(page).toHaveURL(href("company"));
  await page.goto(`${origin}/admin/settings/#stellar`);
  await expect(page).toHaveURL(href("stellar"));
  await page.goto(`${origin}/admin/settings/#points-salary`);
  await expect(page).toHaveURL(href("points-salary"));
  check("/admin/settings/ opens Company info; old #stellar / #points-salary links open their pages");

  // 2. From the menu, then Back / Forward.
  await page.goto(href("company"));
  await settled();
  for (const [id, label] of pages.slice(1)) {
    await menuItem(label).click();
    await expect(page).toHaveURL(href(id));
    await settled();
    await expectActive(label);
  }
  await page.goBack();
  await expect(page).toHaveURL(href("points-salary"));
  await expectActive("Points & salary");
  await page.goBack();
  await expect(page).toHaveURL(href("office-hours"));
  await page.goForward();
  await expect(page).toHaveURL(href("points-salary"));
  await settled();
  check("Menu opens every page; highlight slides to it; Back/Forward move between pages");

  // 3. Save on three pages, reload, still saved.
  await page.goto(href("company"));
  await settled();
  const name = "Istiak Ads QA " + Date.now().toString().slice(-4);
  await page.locator("#company-name").fill(name);
  await expect(menuItem("Company info").locator("span")).toHaveCount(1); // unsaved dot
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Settings saved").first()).toBeVisible();
  await page.reload();
  await settled();
  await expect(page.locator("#company-name")).toHaveValue(name);

  await page.goto(href("late-policy"));
  await settled();
  const grace = String(11 + (Date.now() % 7));
  await page.locator("#graceMinutes").fill(grace);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await page.reload();
  await settled();
  await expect(page.locator("#graceMinutes")).toHaveValue(grace);

  await page.goto(href("notifications"));
  await settled();
  const points = page.locator("#notify-points");
  const before = await points.getAttribute("aria-checked");
  await points.click();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await page.reload();
  await settled();
  await expect(points).not.toHaveAttribute("aria-checked", before);
  check("Saved Company name, Late policy grace minutes and a Notifications switch; all survived reload");

  // 4. Unsaved changes dialog: menu click, sidebar link, browser Back.
  await page.goto(href("points-salary"));
  await settled();
  await page.locator("#pointValue").fill("123");
  await menuItem("Notifications").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("Unsaved changes")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Keep editing" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Discard changes" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Save and continue" })).toBeVisible();
  await page.waitForTimeout(250);
  await shot("unsaved-dialog");
  await dialog.getByRole("button", { name: "Keep editing" }).click();
  await expect(page).toHaveURL(href("points-salary"));
  await expect(page.locator("#pointValue")).toHaveValue("123");

  await page.goBack();
  await expect(page.getByRole("dialog").getByText("Unsaved changes")).toBeVisible();
  await expect(page).toHaveURL(href("points-salary"));
  await page.getByRole("dialog").getByRole("button", { name: "Keep editing" }).click();
  check("Menu click and browser Back with unsaved edits show the app dialog; Keep editing stays");

  await page.locator("nav").getByRole("link", { name: "Dashboard", exact: true }).first().click();
  await expect(page.getByRole("dialog").getByText("Unsaved changes")).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Save and continue" }).click();
  await expect(page).toHaveURL(`${origin}/admin/dashboard/`);
  await page.goto(href("points-salary"));
  await settled();
  await expect(page.locator("#pointValue")).toHaveValue("123");
  await page.locator("#pointValue").fill("124");
  await menuItem("Company info").click();
  await page.getByRole("dialog").getByRole("button", { name: "Discard changes" }).click();
  await expect(page).toHaveURL(href("company"));
  await page.goto(href("points-salary"));
  await settled();
  await expect(page.locator("#pointValue")).toHaveValue("123");
  check("Sidebar link + Save and continue saves then leaves; Discard leaves without saving");

  // 5. Screenshots and the skeleton mid-load (admin data held back for 3 s on a fresh load).
  for (const id of ["company", "late-policy", "two-factor"]) {
    await page.goto(href(id));
    await settled();
    await shot(id);
  }
  await page.route(
    (url) => url.pathname.replace(/\/$/, "") === "/api/v1/admin",
    async (route) => {
      await new Promise((done) => setTimeout(done, 3000));
      await route.continue();
    },
  );
  await page.goto(href("late-policy"));
  await expect(page.locator(".page-loader-overlay")).toHaveCount(0, { timeout: 20000 });
  await expect(page.getByTestId("settings-skeleton-late-policy")).toBeVisible();
  await shot("skeleton-late-policy");
  await settled();
  await page.unroute((url) => url.pathname.replace(/\/$/, "") === "/api/v1/admin");
  check("Skeleton shaped like the Late policy card shows while its data loads, then the page fades in");

  // 6. Phone: horizontal tab bar, active tab scrolled into view.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(href("notifications"));
  await settled();
  await page.waitForTimeout(400);
  const bar = await nav().evaluate((el) => ({
    horizontal: el.scrollWidth > el.clientWidth,
    height: el.getBoundingClientRect().height,
    pageScroll: document.documentElement.scrollWidth > window.innerWidth,
  }));
  expect(bar.horizontal).toBe(true);
  expect(bar.height).toBeLessThan(70);
  expect(bar.pageScroll).toBe(false);
  const [navBox, activeBox] = await Promise.all([nav().boundingBox(), menuItem("Notifications").boundingBox()]);
  expect(activeBox.x).toBeGreaterThanOrEqual(navBox.x - 1);
  expect(activeBox.x + activeBox.width).toBeLessThanOrEqual(navBox.x + navBox.width + 1);
  await expectActive("Notifications");
  await shot("notifications");
  await menuItem("Company info").click();
  await expect(page).toHaveURL(href("company"));
  await settled();
  await page.waitForTimeout(400);
  await shot("company");
  check("390 px: menu is a one-row horizontal tab bar, active tab in view, no page side-scroll");

  // 7. Reduced motion: no reveal animation.
  const still = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: "reduce",
    storageState: await context.storageState(),
  });
  const stillPage = await still.newPage();
  await stillPage.goto(href("office-hours"));
  await expect(stillPage.getByTestId("settings-page-office-hours")).toBeVisible({ timeout: 60000 });
  expect(await stillPage.getByTestId("settings-page-office-hours").getAttribute("class")).not.toContain(
    "animate-settings-in",
  );
  await still.close();
  check("prefers-reduced-motion: content swaps in without the slide");
} finally {
  await writeFile(join(output, "evidence.json"), JSON.stringify(evidence, null, 2) + "\n");
  await browser.close();
}
console.log(JSON.stringify(evidence, null, 2));
