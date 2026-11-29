/* Runs against an isolated Traceway server offering tests/trade-fixtures.json. */
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const [zip, declaration, base = "http://127.0.0.1:4202/"] =
  process.argv.slice(2);
if (!zip || !declaration)
  throw Error(
    "Pass the authorized Avonbrook ZIP and Kestwood declaration file.",
  );
const route = (path) => new URL(path, base).href;
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH,
    headless: true,
  });
  try {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 940 },
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(20000);
    const dataSent = [];
    const external = [];
    ctx.on("request", (request) => {
      const url = new URL(request.url());
      if (url.pathname.startsWith("/api/cusma") && request.postData())
        dataSent.push(request.postData());
      if (
        ["http:", "https:"].includes(url.protocol) &&
        url.origin !== new URL(base).origin
      )
        external.push(url.origin);
    });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const heading = (name) =>
      page.getByRole("heading", { name, exact: true }).first();
    const detail = () => page.locator(".trade-detail");
    const openFixture = async (id) => {
      await page
        .locator(`[data-update="${id}"][data-action="trade-open"]`)
        .first()
        .click();
      await detail()
        .getByRole("heading", { name: "How this could affect Avonbrook" })
        .waitFor();
    };
    const assertPriority = async (name) =>
      detail()
        .locator(".trade-impact")
        .getByText(name, { exact: true })
        .waitFor();
    assert.equal((await page.request.get(route("/api/cusma"))).status(), 401);
    assert.equal(
      (
        await page.request.post(route("/api/cusma/refresh"), {
          headers: { Origin: new URL(base).origin },
        })
      ).status(),
      401,
    );
    await page.goto(route("/"));
    await page
      .getByRole("link", { name: "Sign in", exact: true })
      .last()
      .click();
    await button("Try Avonbrook demo").click();
    await heading("Import your files").waitFor();
    await page.locator("#setup-files").setInputFiles(zip);
    await button("Import files").click();
    await heading("Product map").waitFor({ timeout: 180000 });
    await button("Import or review files").click();
    await page
      .getByText(/37 source files and captures · 9 BOM inputs/)
      .waitFor();
    await button("Continue to layouts").click();
    await heading("Choose your dashboard").waitFor();
    await button("Build dashboard").click();
    await heading("My dashboard").waitFor();
    await page.getByRole("link", { name: "Open CUSMA Updates" }).click();
    await heading("CUSMA Updates").waitFor();

    const fixtures = () => button("Show test fixtures");
    await fixtures().waitFor();
    assert.equal(
      await page
        .getByText("Fictional customs origin evidence check", { exact: true })
        .count(),
      0,
    );
    await fixtures().focus();
    await page.keyboard.press("Enter");
    await button("Official sources").click();
    assert.equal(
      await page.locator('[data-update="news-discovery"]').count(),
      0,
    );
    await button("Matched to company").click();
    assert.equal(await page.locator('[data-update="autos"]').count(), 0);
    await button("All updates").click();

    await openFixture("origin-review");
    await assertPriority("Review now");
    assert.equal(
      await detail().locator('[data-claim="origin/HW-M10-BOLT"]').count(),
      0,
    );
    const before = await detail().locator(".trade-impact li").count();
    await detail().locator('[data-claim="buyerRequest"]').click();
    await page.locator("dialog[open] [data-source]").first().click();
    await page
      .getByRole("heading", { name: "Brennick_CUSMA_cert_request_Aug2026.eml" })
      .waitFor();
    await button("Close").click();
    await detail().locator('[data-record="shipment/SO-26-0391"]').click();
    await page.getByRole("dialog", { name: "Documented shipment" }).waitFor();
    await button("Close").click();
    await button("Back to updates").click();

    await openFixture("code-review");
    await assertPriority("Needs more data");
    await detail()
      .locator(".trade-impact")
      .getByText(/confirm HS code/)
      .waitFor();
    await detail().getByText("Cost impact unknown.", { exact: true }).waitFor();
    assert.equal(
      await detail().locator('[data-claim="tariffConflict"]').count(),
      1,
    );
    await button("Back to updates").click();
    await openFixture("consultation");
    await assertPriority("Watch");
    await button("Back to updates").click();
    await openFixture("autos");
    await assertPriority("No match in current records");
    assert.equal(await detail().locator(".trade-impact li").count(), 0);
    await button("Back to updates").click();
    await button("News").click();
    await openFixture("news-discovery");
    await assertPriority("Watch");
    await detail().getByText("GDELT discovery", { exact: true }).waitFor();
    await button("Acknowledge update").click();
    await button("Acknowledged").waitFor();
    await button("Back to updates").click();

    await page.getByRole("link", { name: "My dashboard", exact: true }).click();
    await button("Import more files").click();
    await heading("Import your files").waitFor();
    await page.locator("#setup-files").setInputFiles(declaration);
    await button("Import files").click();
    await heading("Product map").waitFor();
    await button("Import or review files").click();
    await page
      .getByText(/38 source files and captures · 9 BOM inputs/)
      .waitFor();
    await page.getByRole("link", { name: "Return to my dashboard" }).click();
    await page.getByRole("link", { name: "Open CUSMA Updates" }).click();
    await button("All updates").click();
    await openFixture("origin-review");
    await detail().locator('[data-claim="origin/HW-M10-BOLT"]').click();
    assert.equal(
      await detail().locator(".trade-impact li").count(),
      before + 1,
    );
    await page
      .getByRole("dialog")
      .getByText(/Supplier blanket/)
      .first()
      .waitFor();
    await button("Close").click();
    await button("Save review task").click();
    await button("Update saved review task").waitFor();
    await page.reload();
    await heading("Saved trade reviews").waitFor();
    await page
      .locator('[data-action="trade-open"][data-update="origin-review"]')
      .last()
      .click();
    await detail().locator('[data-claim="origin/HW-M10-BOLT"]').waitFor();
    assert.equal(await page.evaluate(() => state.publications.length), 0);
    assert.equal(await page.evaluate(() => state.reviews.length), 0);

    await button("Back to updates").click();
    await button("Refresh updates").click();
    await page
      .getByText(/Refresh complete|Shared refresh cooldown|Sources are waiting/)
      .waitFor({ timeout: 35000 });
    await button("Refresh updates").click();
    await page.getByText(/Shared refresh cooldown/).waitFor();

    await page.setViewportSize({ width: 390, height: 844 });
    if (await button("Show test fixtures").isVisible())
      await fixtures().click();
    await openFixture("origin-review");
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth === innerWidth,
      ),
    );
    assert.equal(
      await detail()
        .locator("#trade-detail-title")
        .evaluate((node) => node === document.activeElement),
      true,
    );

    const separate = await browser.newContext();
    const newcomer = await separate.newPage();
    await newcomer.goto(route("/login"));
    await newcomer.getByRole("button", { name: "Try Avonbrook demo" }).click();
    await newcomer.getByRole("link", { name: "CUSMA Updates" }).click();
    await newcomer
      .getByRole("heading", { name: "CUSMA Updates", exact: true })
      .waitFor();
    assert.equal(
      await newcomer
        .getByRole("heading", { name: "Saved trade reviews" })
        .count(),
      0,
    );
    assert(await newcomer.evaluate(() => state.sources.length === 0));
    assert.deepEqual(external, []);
    assert.deepEqual(dataSent, []);
    console.log(
      `Trade updates pass. Relevant fixture ${before} → ${before + 1} linked records after real declaration import, exact source and shipment links, missing HS/cost, watch, unrelated, refresh cooldown, persisted review, mobile and isolation.`,
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
