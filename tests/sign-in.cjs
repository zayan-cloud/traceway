/* node tests/sign-in.cjs <configured-loopback-url> [unconfigured-loopback-url] */
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { credentials, completeLogin } = require("./workspace-login.cjs");
const url = new URL(process.argv[2] || "http://127.0.0.1:4176/");
const missingOwner = process.argv[3];

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
  });
  try {
    const desktop = await browser.newContext({
      viewport: { width: 1340, height: 900 },
    });
    const page = await desktop.newPage();
    const route = (path) => new URL(path, url).href;
    const signInButton = () =>
      page.getByRole("button", { name: "Sign in", exact: true });
    const email = page.getByLabel("Email address");
    const password = page.getByLabel("Password", { exact: true });
    const heading = (name) =>
      page.getByRole("heading", { name, exact: true, level: 1 });
    await page.goto(route("/"));
    assert.match(
      await heading(/Trace your supply chain/).innerText(),
      /Share the evidence/,
    );
    assert(
      await page
        .getByRole("heading", { name: "Product Map", exact: true })
        .isVisible(),
    );
    assert(
      await page.getByText("Baseline sources", { exact: true }).isVisible(),
    );
    assert.equal((await page.request.get(route("/app.js"))).status(), 401);
    await page
      .getByRole("link", { name: "Sign in", exact: true })
      .last()
      .click();
    await heading("Sign in").waitFor();
    await email.focus();
    assert(
      await email.evaluate(
        (field) => getComputedStyle(field).outlineStyle !== "none",
      ),
    );
    await page.keyboard.press("Tab");
    assert(
      await password.evaluate((field) => field === document.activeElement),
    );
    await page.getByRole("button", { name: "Show password" }).click();
    assert.equal(await password.getAttribute("type"), "text");
    await page.getByRole("button", { name: "Hide password" }).click();
    assert.equal(await password.getAttribute("type"), "password");

    let release,
      intercepted = 0;
    const pauseResponse = new Promise((resolve) => {
      release = resolve;
    });
    await page.route("**/api/auth/login", async (request) => {
      intercepted++;
      await pauseResponse;
      await request.continue();
    });
    await completeLogin(page, {
      ...credentials(),
      password: "incorrect-demo-password",
    });
    await page.getByRole("button", { name: "Signing in…" }).waitFor();
    assert(
      await page.getByRole("button", { name: "Signing in…" }).isDisabled(),
    );
    await page.locator("#login-form").evaluate((form) => form.requestSubmit());
    release();
    const error = page.getByRole("alert");
    await error.waitFor();
    assert.equal(intercepted, 1);
    assert.equal(await password.getAttribute("aria-invalid"), "true");
    assert.equal(
      await password.getAttribute("aria-describedby"),
      "login-error",
    );
    const genericError = await error.innerText();
    await page.unroute("**/api/auth/login");
    await completeLogin(page, {
      email: "unknown@traceway.invalid",
      password: "incorrect-demo-password",
    });
    await error.waitFor();
    assert.equal(await error.innerText(), genericError);
    assert(await signInButton().isEnabled());
    await completeLogin(page);
    await heading("Dashboard setup").waitFor();
    assert.equal(new URL(page.url()).pathname, "/dashboard");
    const cookie = (await desktop.cookies()).find(
      (value) => value.name === "traceway_session",
    );
    assert(cookie?.httpOnly && cookie.sameSite === "Strict");

    await page.goto(route("/"));
    await page
      .getByRole("link", { name: "Open dashboard", exact: true })
      .last()
      .click();
    await heading("Dashboard setup").waitFor();
    await page.goto(route("/login?view=map&next=https://example.invalid"));
    await heading("Product map").waitFor();
    assert.equal(page.url(), route("/dashboard#map"));
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page
      .getByRole("link", { name: "Sign in", exact: true })
      .last()
      .waitFor();
    const stale = await page.request.get(route("/api/auth/session"), {
      headers: { Cookie: `${cookie.name}=${cookie.value}` },
    });
    assert.equal((await stale.json()).authenticated, false);

    await page.goto(route("/dashboard#tracker"));
    await heading("Sign in").waitFor();
    assert.equal(new URL(page.url()).pathname, "/login");
    await completeLogin(page);
    await heading("CUSMA tracker").waitFor();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await page
      .getByRole("link", { name: "Sign in", exact: true })
      .last()
      .waitFor();
    await page.goto(route("/#map"));
    await heading("Sign in").waitFor();
    await completeLogin(page);
    await heading("Product map").waitFor();
    await page.waitForURL(route("/#map"));
    await page.reload();
    await heading("Product map").waitFor();
    await page.waitForURL(route("/#map"));
    assert.equal(
      (
        await page.request.post(route("/api/auth/logout"), {
          headers: { Origin: "http://localhost:1" },
          data: {},
        })
      ).status(),
      403,
    );

    const phone = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    await phone.goto(route("/"));
    const cta = await phone
      .getByRole("link", { name: "Sign in", exact: true })
      .last()
      .boundingBox();
    assert(cta && cta.y + cta.height <= 844 && cta.height >= 44);
    await phone
      .getByRole("link", { name: "Sign in", exact: true })
      .last()
      .tap();
    await phone
      .getByRole("heading", { name: "Sign in", exact: true })
      .waitFor();
    assert(
      await phone.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (process.env.FRONT_DOOR_QA_DIR)
      await phone.screenshot({
        path: process.env.FRONT_DOOR_QA_DIR + "/phone-login.png",
      });
    await phone.getByRole("link", { name: "Back to Traceway" }).tap();
    await phone
      .getByRole("heading", { name: /Trace your supply chain/ })
      .waitFor();
    assert(
      await phone.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    if (process.env.FRONT_DOOR_QA_DIR)
      await phone.screenshot({
        path: process.env.FRONT_DOOR_QA_DIR + "/phone-intro.png",
        fullPage: true,
      });
    await page.goto(route("/"));
    await page
      .getByRole("link", { name: "Open dashboard", exact: true })
      .last()
      .waitFor();
    if (process.env.FRONT_DOOR_QA_DIR)
      await page.screenshot({
        path: process.env.FRONT_DOOR_QA_DIR + "/desktop-intro.png",
        fullPage: true,
      });

    if (missingOwner) {
      const unconfigured = await browser.newPage();
      await unconfigured.goto(new URL("/dashboard#tracker", missingOwner).href);
      await unconfigured
        .getByText(/Sign-in is unavailable until the workspace owner/)
        .waitFor();
      assert(
        await unconfigured
          .getByRole("button", { name: "Sign in", exact: true })
          .isDisabled(),
      );
      assert.equal(
        (
          await unconfigured.request.get(
            new URL("/reader.js", missingOwner).href,
          )
        ).status(),
        401,
      );
      await unconfigured.getByRole("button", { name: "Try Avonbrook demo" }).click();
      await unconfigured.getByRole("heading", { name: "CUSMA tracker", exact: true }).waitFor();
      assert.equal(unconfigured.url(), new URL("/dashboard#tracker", missingOwner).href);
    }
    console.log(
      "Sign-in passed: intro, retry, pending lock, form focus, session reuse, logout, guarded dashboard, preserved hash links, mobile and unconfigured access.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
