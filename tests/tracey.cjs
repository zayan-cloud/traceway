/* Run against an isolated server. Pass TRACEWAY_TEST_SETUP_CODE and a real or mocked GPT integration to test both modes. */
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = new URL(process.argv[2] || "http://127.0.0.1:4176/");
const route = (path) => new URL(path, base).href;
const button = (page, name) => page.getByRole("button", { name, exact: true });
const heading = (page, name) => page.getByRole("heading", { name, exact: true, level: 1 });
const order = (page) => page.locator(".dashboard-widget").evaluateAll(
  (elements) => elements.map((element) => element.dataset.widget),
);

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const errors = [];
    phone.on("pageerror", (error) => errors.push(error.message));
    const requests = [];
    phone.on("request", (request) => { if (request.method() === "POST" && request.url() === route("/api/tracey")) requests.push(request.postData()); });
    await phone.goto(route("/sample#dashboard"));
    await heading(phone, "My dashboard").waitFor();
    const start = await order(phone);
    assert.equal(start.length, 3);
    const companion = phone.getByRole("complementary", { name: "Tracey companion" });
    assert(await companion.evaluate((element) => {
      const bounds = element.getBoundingClientRect();
      return getComputedStyle(element).position === "fixed" &&
        innerWidth - bounds.right <= 20 && innerHeight - bounds.bottom <= 20;
    }));
    assert.equal(await companion.getByRole("button").count(), 1);
    const tracey = button(phone, "Ask Tracey");
    await tracey.tap();
    const dialog = phone.getByRole("dialog", { name: "Tracey" });
    await dialog.waitFor();
    await button(phone, "Customize dashboard").tap();
    assert(await dialog.evaluate((element) => element.getBoundingClientRect().width < innerWidth && element.scrollWidth === element.clientWidth));
    const prompt = phone.getByLabel("What do you want to see first?");
    assert(await prompt.evaluate((input) => input === document.activeElement));
    await button(phone, "Passport only").tap();
    await button(phone, "Draft layout").tap();
    await phone.getByText(/Local draft ready/).waitFor();
    assert.deepEqual(await order(phone), start);
    await button(phone, "Add Product Map").tap();
    await button(phone, "Move Product Map up").tap();
    await button(phone, "Apply to my dashboard").tap();
    await dialog.waitFor({ state: "hidden" });
    assert.deepEqual(await order(phone), ["map", "passport"]);
    await phone.reload();
    await heading(phone, "My dashboard").waitFor();
    assert.deepEqual(await order(phone), ["map", "passport"]);
    await tracey.tap();
    await phone.getByLabel("Ask a question about your files").press("Escape");
    await dialog.waitFor({ state: "hidden" });
    assert(await tracey.evaluate((element) => element === document.activeElement));
    await phone.getByRole("link", { name: "Open Product Map", exact: true }).click();
    await heading(phone, "Product map").waitFor();
    assert(await tracey.isVisible());
    await tracey.press("Enter");
    await dialog.waitFor();
    await phone.setViewportSize({ width: 320, height: 700 });
    assert(await dialog.evaluate((element) => element.scrollWidth === element.clientWidth));
    await button(phone, "Hide Tracey").tap();
    await dialog.waitFor({ state: "hidden" });
    await tracey.waitFor({ state: "hidden" });
    await phone.waitForFunction(() => document.activeElement?.matches('[data-action="menu"]'));
    await phone.reload();
    await heading(phone, "Product map").waitFor();
    await tracey.waitFor({ state: "hidden" });
    await button(phone, "Toggle navigation").tap();
    await button(phone, "Show Tracey").tap();
    await tracey.waitFor();
    assert(await tracey.evaluate((element) => element === document.activeElement));
    await tracey.tap();
    await dialog.waitFor();
    assert.deepEqual(requests, []);
    assert.deepEqual(errors, []);
    console.log("Tracey sample passed: corner control, tap and keyboard, preview/apply, and hiding, refreshing, and restoring Tracey on Product Map.");

    const setupCode = process.env.TRACEWAY_TEST_SETUP_CODE;
    if (!setupCode) return;
    const page = await browser.newPage();
    const login = { email: "traceway-feature-test@example.invalid", password: "Synthetic account password" };
    await page.goto(route("/dashboard"));
    await button(page, "Create a local account").click();
    await page.getByLabel("Local setup code").fill("incorrect-code");
    await page.getByLabel("Email address").fill(login.email);
    await page.getByLabel("Password", { exact: true }).fill(login.password);
    await button(page, "Create account and sign in").click();
    await page.getByRole("alert").getByText(/Check the setup code/).waitFor();
    await page.getByLabel("Local setup code").fill(setupCode);
    await button(page, "Create account and sign in").click();
    await heading(page, "Dashboard setup").waitFor();
    await button(page, "Ask Tracey").click();
    await button(page, "Customize dashboard").click();
    await page.getByText(/GPT draft · your typed preference/).waitFor();
    await page.getByLabel("What do you want to see first?").fill("Show shipping and buyer passport.");
    await button(page, "Draft layout").click();
    await page.getByText(/GPT draft ready/).waitFor();
    await button(page, "Apply to my dashboard").click();
    await heading(page, "My dashboard").waitFor();
    assert.deepEqual(await order(page), ["map", "passport"]);
    await button(page, "Sign out").click();
    await page.waitForURL(route("/"));
    await page.goto(route("/login"));
    await page.getByLabel("Email address").fill(login.email);
    await page.getByLabel("Password", { exact: true }).fill(login.password);
    await button(page, "Sign in").click();
    await heading(page, "My dashboard").waitFor();
    assert.deepEqual(await order(page), ["map", "passport"]);
    console.log("Tracey account passed: first-owner setup, bad-code retry, GPT request and preview, sign-out and sign-in, and stable saved layout.");
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
