/* node tests/onboarding.cjs <Avonbrook.zip> <configured-loopback-url> */
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { completeLogin } = require("./workspace-login.cjs");
const zip = process.argv[2];
const origin = process.argv[3] || "http://127.0.0.1:4176/";
const route = (path) => new URL(path, origin).href;
const secondOwner = {
  email: process.env.TRACEWAY_TEST_SECOND_EMAIL,
  password: process.env.TRACEWAY_TEST_SECOND_PASSWORD,
};
assert(
  zip && secondOwner.email && secondOwner.password,
  "Provide the event ZIP and both configured test accounts.",
);
const readableTimeout = 180000;
const malformed = {
  name: "broken.zip",
  mimeType: "application/zip",
  buffer: Buffer.from(
    "This is long enough to inspect but is still a broken ZIP.",
  ),
};
const nameOfZip = require("node:path").basename(zip);

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1390, height: 920 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const button = (name) => page.getByRole("button", { name, exact: true });
    const heading = (name) => page.getByRole("heading", { name, exact: true });
    const result = (name) =>
      page
        .locator(".setup-files > li")
        .filter({ has: page.getByText(name, { exact: true }) });
    const setup = () => heading("Import your files").waitFor();
    const dashboard = () => heading("My dashboard").waitFor();
    const lead = () => page.locator("[data-widget]").first();
    const assertLead = async (kind) =>
      assert.equal(await lead().getAttribute("data-widget"), kind);
    const choose = (kind) =>
      page.locator(`[name="dashboard-layout"][value="${kind}"]`);
    const leave = async () => {
      await button("Sign out").click();
      await page.waitForURL(route("/"));
      await page.goto(route("/login"));
    };
    const approve = async (id) => {
      await page.locator(`[data-claim="${id}"]`).first().click();
      await button("Approve claim").click();
      await page.locator("dialog[open]").waitFor({ state: "hidden" });
    };

    await page.goto(route("/"));
    await page
      .getByRole("link", { name: "Sign in", exact: true })
      .last()
      .click();
    await completeLogin(page);
    await setup();
    assert(await button("Continue to layouts").isDisabled());

    await page.locator("#setup-drop").evaluate((zone) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([""], "empty.txt", { type: "text/plain" }));
      zone.dispatchEvent(
        new DragEvent("drop", { bubbles: true, dataTransfer: transfer }),
      );
    });
    await result("empty.txt")
      .getByText(/Could not import · This file is empty/)
      .waitFor();
    await button("Remove empty.txt").click();
    await result("empty.txt").waitFor({ state: "hidden" });

    await page.locator("#setup-files").setInputFiles(malformed);
    await result("broken.zip").getByText("Ready to import").waitFor();
    await page.reload();
    await result("broken.zip").getByText("Ready to import").waitFor();
    await button("Import files").click();
    await result("broken.zip")
      .getByText(/Could not import.+ZIP/i)
      .waitFor();
    assert(await button("Continue to layouts").isDisabled());

    const blockWebsite = (request) => request.abort();
    await page.route("**/live-website.json", blockWebsite);
    await page.route("**/assets/website-evidence.json", blockWebsite);
    await button("Add Avonbrook website").click();
    const website = result("Public Avonbrook website");
    await website.getByText("Ready to import").waitFor();
    await button("Import files").click();
    await website.getByText(/Could not import/).waitFor();
    await page.unroute("**/assets/website-evidence.json", blockWebsite);
    await button("Retry Public Avonbrook website").click();
    await heading("Product map").waitFor();
    await button("Import or review files").click();
    await website.getByText(/Imported · 3 added/).waitFor();

    await page.locator("#setup-files").setInputFiles(malformed);
    await result("broken.zip").last().getByText("Ready to import").waitFor();
    await page.locator("#setup-files").setInputFiles(zip);
    await result(nameOfZip).waitFor();
    await button("Import files").click();
    await page.locator('.setup-upload[aria-busy="true"]').waitFor();
    await heading("Product map").waitFor({ timeout: readableTimeout });
    assert.equal(
      await button("Evidenced shipments").getAttribute("aria-pressed"),
      "true",
    );
    await page.locator(".pm-stage.pm-ready").waitFor();
    await page
      .getByText(/Some files need attention in import results/)
      .waitFor();
    await button("Import or review files").click();
    await result(nameOfZip)
      .getByText(/Imported · 37 added/)
      .waitFor({ timeout: readableTimeout });
    await result(nameOfZip).getByText("Read results and limitations").click();
    assert(
      (await result(nameOfZip)
        .getByText(/OCR used/)
        .count()) >= 6,
    );
    await page
      .getByText("40 source files and captures · 9 BOM inputs", {
        exact: false,
      })
      .waitFor();
    console.log(
      "Import passed: corrupt ZIP, drag and drop, reload, public capture retry, six OCR files and 40 baseline sources.",
    );
    await button("Continue to layouts").click();
    await heading("Choose your dashboard").waitFor();
    assert(await choose("trade").isChecked());
    assert.match(
      await page.locator(".setup").innerText(),
      /buyer request asks for CUSMA evidence/,
    );
    await button("Back to import").click();
    await result(nameOfZip)
      .getByText(/Imported · 37 added/)
      .waitFor();
    await button("Continue to layouts").click();
    await leave();
    await completeLogin(page);
    await heading("Choose your dashboard").waitFor();
    assert(await choose("trade").isChecked());

    await button("Build dashboard").click();
    await dashboard();
    await assertLead("trade");
    await heading(/AMB-240 Rev B/).waitFor();
    const claim = lead().locator('[data-claim="buyerRequest"]');
    await claim.click();
    const source = page.locator("dialog[open] [data-source]").first();
    const sourceLabel = await source.innerText();
    assert.match(sourceLabel, /Brennick.*\.eml.*Message body/s);
    await source.click();
    await page.getByRole("link", { name: "Download original" }).waitFor();
    await button("Close").click();
    await lead().locator('[data-claim="supplierQualityExpiry"]').click();
    await page
      .locator("dialog[open]")
      .getByText(/expired|échu/i)
      .first()
      .waitFor();
    await button("Close").click();

    await button("Change layout").click();
    await heading("Choose your dashboard").waitFor();
    await page.keyboard.press("Tab");
    assert(
      await choose("trade").evaluate(
        (field) => document.activeElement === field,
      ),
    );
    assert.equal(
      await choose("trade").evaluate(
        (field) => getComputedStyle(field.closest("label")).outlineStyle,
      ),
      "solid",
    );
    await page.keyboard.press("ArrowRight");
    assert(await choose("map").isChecked());
    await button("Build dashboard").click();
    await assertLead("map");
    await lead().getByRole("region", { name: "Interactive globe" }).waitFor();
    assert.match(
      await lead().innerText(),
      /unknown origins|no evidenced material origin/i,
    );
    await button("Change layout").click();
    await choose("passport").check();
    await page.getByRole("link", { name: "Return to my dashboard" }).click();
    await assertLead("map");
    await button("Change layout").click();
    assert(await choose("passport").isChecked());
    await button("Build dashboard").click();
    await assertLead("passport");
    assert.match(await lead().innerText(), /0 of 5 buyer fields/);
    await lead()
      .getByRole("link", { name: "Open buyer field approval and publication" })
      .click();
    await heading("Buyer passport").first().waitFor();
    assert(await button("Publish passport").isDisabled());
    await page.getByRole("link", { name: "Evidence Workspace" }).click();
    await approve("productName");
    await page.getByRole("link", { name: "Buyer passport" }).click();
    await page.locator("[data-share=productName]").check();
    await button("Publish passport").click();
    const snapshot = page.getByTestId("snapshot");
    await snapshot.waitFor();
    const publishedIdentity = await snapshot.innerText();
    await page.getByRole("link", { name: "My dashboard" }).click();
    await assertLead("passport");
    assert.match(await lead().innerText(), /1 of 5 buyer fields/);

    await button("Change layout").click();
    await choose("trade").check();
    await button("Build dashboard").click();
    await assertLead("trade");
    const previewFastener = () =>
      lead()
        .locator(".dashboard-claims > li", {
          has: page.locator('[data-claim="origin/HW-M10-BOLT"]'),
        })
        .first();
    assert.match(await previewFastener().innerText(), /Unknown.*Unresolved/s);
    await button("Import supplier declaration").click();
    await previewFastener()
      .getByText("United States", { exact: true })
      .waitFor();
    await button("Import more files").click();
    await page.locator("#setup-files").setInputFiles(zip);
    await button("Import files").click();
    await result(nameOfZip)
      .last()
      .getByText(/Already imported · 0 added/)
      .waitFor({ timeout: readableTimeout });
    await page
      .getByText(/41 source files and captures · 9 BOM inputs/)
      .waitFor();
    await page.getByRole("link", { name: "Return to my dashboard" }).click();
    await assertLead("trade");
    await page.getByRole("link", { name: "Buyer passport" }).click();
    assert.equal(await snapshot.innerText(), publishedIdentity);
    await page.reload();
    assert.equal(await snapshot.innerText(), publishedIdentity);

    await leave();
    await completeLogin(page, secondOwner);
    await setup();
    assert(await button("Continue to layouts").isDisabled());
    const account2Key = await page.evaluate(
      async () => (await TracewaySession.get()).workspace,
    );
    await page.goto(route("/dashboard#evidence"));
    await heading("Evidence Workspace").waitFor();
    assert.equal(await page.getByTestId("coverage").innerText(), "0 of 0");
    assert.equal(await page.locator("[data-claim=buyerRequest]").count(), 0);
    await page.goto(route("/dashboard#passport"));
    await heading("Buyer passport").first().waitFor();
    assert.equal(await page.getByTestId("snapshot").count(), 0);

    await leave();
    await completeLogin(page);
    await dashboard();
    await assertLead("trade");
    assert.notEqual(
      await page.evaluate(async () => (await TracewaySession.get()).workspace),
      account2Key,
    );
    await page.reload();
    await dashboard();
    await assertLead("trade");
    assert.match(await previewFastener().innerText(), /United States/);
    assert.deepEqual(errors, []);
    console.log(
      "Owner flow passed: 40 initial sources, 9 BOM inputs, Brennick email locator, 3 layouts, expiry review, 41 after fastener update, deduplication, same-profile account isolation, and preserved snapshot.",
    );

    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    const demo = await phone.newPage();
    demo.setDefaultTimeout(20000);
    await demo.goto(route("/login"));
    await demo.getByRole("button", { name: "Try Avonbrook demo" }).tap();
    await demo.getByRole("heading", { name: "Import your files" }).waitFor();
    assert(
      await demo.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await demo.locator("#setup-files").setInputFiles(zip);
    await demo.getByRole("button", { name: "Import files", exact: true }).tap();
    await demo
      .getByRole("heading", { name: "Product map", exact: true, level: 1 })
      .waitFor({ timeout: readableTimeout });
    assert.match(demo.url(), /#map$/);
    assert.equal(await demo.getByText("Fictional sample workspace").count(), 0);
    assert.equal(
      await demo
        .getByRole("button", { name: "Evidenced shipments" })
        .getAttribute("aria-pressed"),
      "true",
    );
    const map = demo.getByRole("region", { name: "Interactive Product Map" });
    await map.locator(".pm-stage.pm-ready").waitFor();
    await map
      .getByText(/mapped locations/)
      .first()
      .waitFor();
    await map.locator('#pm-list-rows [data-record^="shipment/"]').first().tap();
    await map.getByRole("button", { name: "Open evidence", exact: true }).tap();
    await demo.getByRole("dialog", { name: "Documented shipment" }).waitFor();
    await demo.getByRole("button", { name: "Close", exact: true }).click();
    await demo.goBack();
    await demo.getByRole("heading", { name: "Import your files" }).waitFor();
    await demo
      .getByText(/37 source files and captures · 9 BOM inputs/)
      .waitFor();
    await demo.goForward();
    await demo
      .getByRole("heading", { name: "Product map", exact: true, level: 1 })
      .waitFor();
    await demo.reload();
    await map.getByRole("button", { name: "Evidenced shipments" }).waitFor();
    assert.equal(
      await map
        .getByRole("button", { name: "Evidenced shipments" })
        .getAttribute("aria-pressed"),
      "true",
    );
    await demo.getByRole("button", { name: "Choose dashboard layout" }).tap();
    await demo
      .getByRole("heading", { name: "Choose your dashboard" })
      .waitFor();
    const cards = await demo
      .locator(".layout-card")
      .evaluateAll((labels) =>
        labels.map((label) => label.getBoundingClientRect().y),
      );
    assert(cards[0] < cards[1] && cards[1] < cards[2]);
    await demo.getByRole("button", { name: "Build dashboard" }).tap();
    await demo.getByRole("heading", { name: "My dashboard" }).waitFor();
    const globe = demo.getByRole("region", { name: "Interactive globe" });
    await globe.waitFor();
    assert(
      await demo.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    const globeBox = await globe.boundingBox();
    assert(globeBox.width >= 300 && globeBox.height >= 200);
    await demo.locator('[data-claim="buyerRequest"]').first().tap();
    await demo.locator("dialog[open] [data-source]").first().tap();
    await demo.getByRole("link", { name: "Download original" }).waitFor();
    const firstDemoKey = await demo.evaluate(
      async () => (await TracewaySession.get()).workspace,
    );
    await demo.goto(route("/dashboard"));
    await demo.evaluate(() => TracewaySession.post("logout"));
    await demo.goto(route("/login"));
    await demo.getByRole("button", { name: "Try Avonbrook demo" }).tap();
    await demo.getByRole("heading", { name: "Import your files" }).waitFor();
    assert.notEqual(
      await demo.evaluate(async () => (await TracewaySession.get()).workspace),
      firstDemoKey,
    );
    assert(
      await demo
        .getByRole("button", { name: "Continue to layouts" })
        .isDisabled(),
    );
    console.log(
      "Judge flow passed: fresh phone session, actual event ZIP opened the shipment map directly, shipment evidence, back/forward/reload, optional layout, and independent second demo.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
