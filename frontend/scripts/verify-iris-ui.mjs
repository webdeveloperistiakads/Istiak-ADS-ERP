/** Live B16-5 verification. Start Django :8002 and Next :3002 in HTTP mode first.
 * Create a disposable admin with create_admin and place its username/password in
 * %TEMP%/iris-b16-5-credentials.json. Credentials and TOTP never enter the report.
 */
import { chromium, expect } from "@playwright/test";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";

const origin = "http://127.0.0.1:3002";
const credentialsPath = join(tmpdir(), "iris-b16-5-credentials.json");
const credentials = JSON.parse(await readFile(credentialsPath, "utf8"));
const output = resolve("../docs/qa/screenshots/iris-ui-v2");
await mkdir(output, { recursive: true });
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const page = await context.newPage();
const evidence = {
  origin,
  backend: "http://127.0.0.1:8002",
  checks: [],
  screenshots: [],
  browserErrors: [],
  streamDeltas: 0,
};
page.on("pageerror", (error) => evidence.browserErrors.push(error.message));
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
    ["-c", "import os,pyotp; print(pyotp.TOTP(os.environ['IRIS_TEST_TOTP']).now())"],
    { env: { ...process.env, IRIS_TEST_TOTP: secret }, encoding: "utf8" },
  );
  if (result.status) throw new Error("pyotp failed");
  return result.stdout.trim();
}
async function screenshot(name, width) {
  await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
  await expect(page.locator("textarea")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator(".page-loader-overlay")).toHaveCount(0);
  await page.screenshot({
    path: join(output, `${width}-${name}.png`),
    fullPage: true,
    animations: "disabled",
  });
  evidence.screenshots.push(`${width}-${name}.png`);
}
async function chats() {
  return await api("assistant/conversations");
}
async function newChat() {
  if (page.viewportSize().width < 768) await page.getByRole("button", { name: "Chats", exact: true }).click();
  await page.getByRole("button", { name: "New chat", exact: true }).click();
}
async function options(title) {
  await page.getByRole("button", { name: `Chat options: ${title}`, exact: true }).click();
}
async function ask(question) {
  const input = page.getByRole("textbox", { name: "Message Iris" });
  await input.fill(question);
  const reply = page.waitForResponse(
    (response) => response.url().includes("/assistant/chat") && response.status() === 200,
    { timeout: 180000 },
  );
  await input.press("Enter");
  const response = await reply;
  expect(response.status()).toBe(200);
  const stream = await response.text();
  evidence.streamDeltas += (stream.match(/"delta"/g) ?? []).length;
  expect(stream).toContain('"done": true');
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0, { timeout: 180000 });
  await expect(page.getByRole("button", { name: "Copy", exact: true }).last()).toBeVisible();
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
  evidence.checks.push("Real admin login and pyotp TOTP authentication");
  for (const chat of await chats()) await api(`assistant/conversations/${chat.id}`, undefined, "DELETE");
  await page.goto(`${origin}/admin/istiak-ai/`);
  await expect(page.getByRole("heading", { name: "Hi Iris, what would you like to know?" })).toBeVisible({
    timeout: 180000,
  });
  await screenshot("empty", 1440);
  await screenshot("empty", 390);
  await page.setViewportSize({ width: 1440, height: 1000 });
  const initialIds = new Set((await chats()).map((chat) => chat.id));
  await ask("How many employees do we have?");
  const first = (await chats()).find((chat) => !initialIds.has(chat.id));
  await screenshot("answer", 1440);
  await screenshot("answer", 390);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await options(first.title);
  await screenshot("menu", 1440);
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
  await page.getByRole("textbox", { name: "Chat title" }).fill("Team overview");
  await screenshot("rename", 1440);
  await page.getByRole("textbox", { name: "Chat title" }).press("Enter");
  await expect(page.getByRole("button", { name: "Chat options: Team overview" })).toBeEnabled();
  await options("Team overview");
  await page.getByRole("menuitem", { name: "Pin chat", exact: true }).click();
  await expect(page.getByRole("region", { name: "Pinned", exact: true })).toBeVisible();
  await newChat();
  await ask("Which tasks need attention?");
  const second = (await chats()).find((chat) => !initialIds.has(chat.id) && chat.id !== first.id);
  await newChat();
  await ask("Summarize today's attendance");
  const third = (await chats()).find(
    (chat) => !initialIds.has(chat.id) && ![first.id, second.id].includes(chat.id),
  );
  await options(third.title);
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Delete this chat?" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Delete chat", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Hi Iris, what would you like to know?" })).toBeVisible();
  await page.getByRole("textbox", { name: "Search chats" }).fill("team OVER");
  await expect(page.getByRole("button", { name: "Chat options: Team overview" })).toBeVisible();
  await expect(page.getByRole("button", { name: `Chat options: ${second.title}`, exact: true })).toHaveCount(
    0,
  );
  await page.getByRole("textbox", { name: "Search chats" }).fill("");
  await page.reload();
  await expect(page.getByRole("region", { name: "Pinned", exact: true })).toBeVisible();
  const persisted = await chats();
  expect(persisted.find((chat) => chat.id === first.id)).toMatchObject({
    title: "Team overview",
    pinned: true,
  });
  expect(persisted.some((chat) => chat.id === third.id)).toBe(false);
  expect(persisted.some((chat) => chat.id === second.id)).toBe(true);
  await page
    .getByRole("region", { name: "Pinned", exact: true })
    .getByText("Team overview", { exact: true })
    .click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Chats", exact: true }).click();
  await options("Team overview");
  await screenshot("menu", 390);
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click();
  await page.getByRole("textbox", { name: "Chat title" }).fill("Team overview");
  await screenshot("rename", 390);
  await page.getByRole("textbox", { name: "Chat title" }).press("Escape");
  await page
    .getByRole("dialog", { name: "Chats", exact: true })
    .getByRole("button", { name: "Close", exact: true })
    .click();
  const bounds = await page.getByRole("textbox", { name: "Message Iris" }).boundingBox();
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflow).toBe(false);
  evidence.checks.push(
    "Created three streamed chats via composer",
    "Renamed and pinned first chat",
    "Deleted open third chat with confirmation and empty-chat reset",
    "Case-insensitive instant title search",
    "Refresh persisted rename, pin, remaining chat and deletion",
    "Mobile drawer, menu, inline rename and composer visible without horizontal overflow",
  );
  expect(evidence.streamDeltas).toBeGreaterThan(3);
  expect(evidence.browserErrors).toEqual([]);
  await writeFile(join(output, "live-result.json"), JSON.stringify(evidence, null, 2));
  console.log(JSON.stringify(evidence, null, 2));
} catch (error) {
  await page.screenshot({ path: join(output, "failure.png"), fullPage: true });
  console.error(error);
  process.exitCode = 1;
} finally {
  await browser.close();
}
