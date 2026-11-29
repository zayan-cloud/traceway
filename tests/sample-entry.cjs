/* node tests/sample-entry.cjs http://127.0.0.1:4176/ */
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const origin = process.argv[2] || "http://127.0.0.1:4176/";
const route = (path) => new URL(path, origin).href;
const heading = (page, name) =>
  page.getByRole("heading", { name, exact: true, level: 1 });
const demo = (page) =>
  page.getByRole("button", { name: "Try Avonbrook demo", exact: true });
const sample = (page) =>
  page.getByRole("link", { name: "Use sample data", exact: true });

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1420, height: 960 },
    });
    await page.goto(route("/"));
    await sample(page).click();
    await heading(page, "My dashboard").waitFor();
    assert.equal(
      new URL(page.url()).pathname + new URL(page.url()).hash,
      "/sample#dashboard",
    );
    await page
      .getByText("Fictional sample workspace", { exact: true })
      .waitFor();
    const features = page.getByRole("navigation", {
      name: "Explore sample features",
    });
    await features.getByRole("link", { name: "Explore trade impacts" }).click();
    await heading(page, "CUSMA Updates").waitFor();
    await page
      .getByText("Fictional sample workspace", { exact: true })
      .waitFor();
    await page.getByRole("link", { name: "My dashboard", exact: true }).click();
    await features
      .getByRole("link", { name: "Review component origins" })
      .click();
    await heading(page, "CUSMA tracker").waitFor();
    await page
      .getByRole("heading", { name: "Released bill of materials" })
      .waitFor();
    await page.getByRole("link", { name: "My dashboard", exact: true }).click();
    await features
      .getByRole("link", { name: "Inspect the sample passport" })
      .click();
    await heading(page, "Buyer passport").waitFor();
    await page
      .getByRole("button", { name: "Preview buyer view", exact: true })
      .waitFor();
    await page.getByRole("link", { name: "My dashboard", exact: true }).click();
    await page
      .getByRole("link", { name: "Open sample evidence", exact: true })
      .click();
    await heading(page, "Evidence Workspace").waitFor();
    await page
      .getByRole("button", {
        name: "Import sample supplier declaration",
        exact: true,
      })
      .waitFor();
    await page.getByRole("link", { name: "My dashboard", exact: true }).click();
    await page
      .getByRole("link", { name: "Open Product Map", exact: true })
      .click();
    await page.locator(".pm-stage.pm-ready").waitFor();
    await page.getByText(/USD 20.00 per mount/).waitFor();
    assert(
      await page.evaluate(() =>
        state.sources.every(({ document }) => document.id.startsWith("mock-")),
      ),
    );

    const phone = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await phone.goto(route("/login"));
    await sample(phone).tap();
    await heading(phone, "My dashboard").waitFor();
    assert(
      await phone.evaluate(
        () => document.documentElement.scrollWidth === innerWidth,
      ),
    );
    await phone.goto(route("/sample#tracker"));
    await heading(phone, "CUSMA tracker").waitFor();
    assert(await phone.evaluate(() => document.documentElement.scrollWidth === innerWidth));
    assert(
      await phone.locator(".table-scroll").evaluate((table) =>
        table.scrollWidth > table.clientWidth,
      ),
    );
    await phone.setViewportSize({ width: 740, height: 360 });
    const menu = phone.getByRole("button", { name: "Toggle navigation" });
    const sidebar = phone.getByRole("navigation", { name: "Workspace" });
    await menu.press("Enter");
    assert.equal(await menu.getAttribute("aria-expanded"), "true");
    const firstLink = sidebar.getByRole("link").first();
    assert(await firstLink.evaluate((link) => link === document.activeElement));
    await firstLink.press("Escape");
    assert.equal(await menu.getAttribute("aria-expanded"), "false");
    assert(await menu.evaluate((button) => button === document.activeElement));
    await menu.press("Enter");
    await phone.getByRole("button", { name: "Sign out", exact: true }).click();
    await phone.waitForURL(route("/"));

    const importer = await browser.newPage();
    await importer.goto(route("/login"));
    await demo(importer).click();
    await heading(importer, "Dashboard setup").waitFor();
    const file = (name) => ({
      name,
      mimeType: "text/plain",
      buffer: Buffer.from("Test file for workspace isolation."),
    });
    await importer
      .locator("#setup-files")
      .setInputFiles(file("saved-record.txt"));
    await importer
      .getByRole("button", { name: "Import files", exact: true })
      .click();
    await importer
      .getByText("Imported · 1 added · 0 already present", { exact: true })
      .waitFor();
    await importer
      .locator("#setup-files")
      .setInputFiles(file("queued-record.txt"));
    await importer.getByText("Ready to import", { exact: true }).waitFor();
    const realWorkspace = await importer.evaluate(
      async () => (await TracewaySession.get()).workspace,
    );
    await sample(importer).click();
    await heading(importer, "My dashboard").waitFor();
    assert(
      await importer.evaluate(() =>
        state.sources.every(({ document }) => document.id.startsWith("mock-")),
      ),
    );
    assert.equal(
      await importer.evaluate(
        async () => (await TracewaySession.get()).workspace,
      ),
      realWorkspace,
    );
    await importer
      .getByRole("link", { name: "Open real workspace", exact: true })
      .click();
    await heading(importer, "Dashboard setup").waitFor();
    await importer.getByText("Ready to import", { exact: true }).waitFor();
    assert.deepEqual(
      await importer.evaluate(() =>
        state.sources.map(({ document }) => document.name),
      ),
      ["saved-record.txt"],
    );
    console.log(
      "Sample entry passed: landing, sign-in, file import, populated features, mobile, and private workspace isolation.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
