/* Usage: node tests/evidence-workspace.cjs <local server URL> */
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const { openWorkspace } = require("./workspace-login.cjs");
const origin = new URL(process.argv[2] || "http://127.0.0.1:4176/");

async function matches(page, selector, text) {
  await page.locator(selector).getByText(text).first().waitFor();
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1366, height: 768 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const openSample = async (tab) => {
      await tab.goto(new URL("/sample", origin).href);
      await tab
        .getByRole("link", { name: "Evidence Workspace", exact: true })
        .click();
    };
    const select = (name) =>
      page
        .locator(".evidence-filters")
        .getByRole("button", { name, exact: true });
    const finding = (id) =>
      page.locator(`[data-finding="${id}"] button[data-claim]`);
    const panel = page.getByRole("dialog");
    const review = page.getByRole("button", {
      name: "Approve claim",
      exact: true,
    });

    await openSample(page);
    assert.equal(await page.getByTestId("coverage").innerText(), "5 of 7");
    await matches(page, ".evidence-heading", "AMB-240 · Rev B");
    await matches(page, ".evidence-heading", "Sample workspace");
    assert(
      await page.getByRole("link", { name: "Open real workspace" }).isVisible(),
    );
    await matches(page, ".evidence-summary", "4 flagged · 2 awaiting review");
    assert.equal(
      await select("To review 6").getAttribute("aria-pressed"),
      "true",
    );
    await select("Approved 4").waitFor();
    await select("All 10").waitFor();
    assert.deepEqual(
      await page
        .locator(".evidence-table tbody .evidence-badge")
        .allTextContents(),
      [
        "!Flagged",
        "!Flagged",
        "!Flagged",
        "!Flagged",
        "◷Awaiting review",
        "◷Awaiting review",
      ],
    );
    const queueBounds = await page
      .locator("#evidence-queue-title")
      .boundingBox();
    const firstRow = await page
      .locator(".evidence-table tbody tr")
      .first()
      .boundingBox();
    assert(queueBounds.y < 340 && firstRow.y + firstRow.height < 768);
    console.log(
      `PASS sample counts and desktop layout · queue heading at ${Math.round(queueBounds.y)}px`,
    );

    await select("All 10").click();
    const tariff = finding("tariffConflict");
    await tariff.focus();
    const scroll = await page.evaluate(() => window.scrollY);
    await page.keyboard.press("Enter");
    const panelBounds = await panel.boundingBox();
    assert(panelBounds.x > 0 && panelBounds.x + panelBounds.width === 1366);
    await matches(page, "dialog .evidence-comparison", "8431.39");
    await matches(page, "dialog .evidence-comparison", "7326.90");
    const po = panel.getByRole("button", {
      name: /Open source record.*Harborline-purchase-order/,
    });
    const invoice = panel.getByRole("button", {
      name: /Open source record.*US-shipment-invoice/,
    });
    for (const source of [po, invoice]) {
      await source.click();
      assert(
        await panel
          .getByRole("link", { name: "Download original" })
          .isVisible(),
      );
      await panel.getByRole("button", { name: "Back to claim" }).click();
    }
    await panel.getByRole("button", { name: "Close", exact: true }).focus();
    await page.keyboard.press("Shift+Tab");
    assert(await review.evaluate((node) => document.activeElement === node));
    assert.notEqual(
      await page.evaluate(
        () => getComputedStyle(document.activeElement).outlineStyle,
      ),
      "none",
    );
    await page.keyboard.press("Tab");
    assert(
      await panel
        .getByRole("button", { name: "Close", exact: true })
        .evaluate((node) => document.activeElement === node),
    );
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await page.waitForFunction(
      () => document.activeElement.dataset.claim === "tariffConflict",
    );
    assert.equal(await page.evaluate(() => window.scrollY), scroll);
    assert.equal(await select("All 10").getAttribute("aria-pressed"), "true");

    // Simulate losing a cited original and its excerpt independently of the remaining invoice.
    await page.evaluate(() => {
      const purchase = model.byId.tariffConflict.refs[0];
      sourceIndex.delete(purchase.sourceId);
      purchase.excerpt = "";
    });
    await tariff.click();
    await matches(
      page,
      "dialog",
      "The original record is unavailable in this workspace.",
    );
    await matches(page, "dialog", "The cited excerpt is unavailable.");
    assert(await invoice.isEnabled());
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    console.log(
      "PASS source comparison and missing evidence · both originals reachable in the normal fixture, one stayed usable when the other was missing",
    );

    await select("To review 6").click();
    await finding("buyerRequest").click();
    const value = panel.getByLabel("Reviewed value");
    const proposed = await value.inputValue();
    await value.fill(proposed + " Revised.");
    await review.click();
    await matches(
      page,
      "#decision",
      "Review could not be saved. Enter a reason for the correction.",
    );
    await value.fill(proposed);
    await review.click();
    await panel.waitFor({ state: "hidden" });
    await select("To review 5").waitFor();
    await page.waitForFunction(
      () => document.activeElement.dataset.evidenceFilter === "review",
    );
    await page.reload();
    await select("Approved 5").click();
    assert(await finding("buyerRequest").isVisible());

    let release;
    let signalImportStart;
    const importStarted = new Promise((resolve) => {
      signalImportStart = resolve;
    });
    await page.exposeFunction(
      "waitForEvidenceImport",
      () =>
        new Promise((resolve) => {
          release = resolve;
          signalImportStart();
        }),
    );
    await page.evaluate(() => {
      const original = Vault.change;
      Vault.change = async (callback) => {
        await waitForEvidenceImport();
        return original(callback);
      };
    });
    const importSample = page.getByRole("button", {
      name: "Import sample supplier declaration",
      exact: true,
    });
    await importSample.click();
    await matches(
      page,
      ".evidence-feedback",
      "Importing supplier declaration…",
    );
    assert(await importSample.isDisabled());
    await importStarted;
    release();
    await matches(
      page,
      ".evidence-feedback",
      "1 record added · 1 finding updated",
    );
    assert(await importSample.isDisabled());
    assert.equal(
      await select("Approved 5").getAttribute("aria-pressed"),
      "true",
    );
    await page
      .locator(".evidence-feedback")
      .getByRole("button", { name: "View affected findings" })
      .click();
    await page.getByRole("heading", { name: "Affected findings" }).waitFor();
    assert.equal(await page.locator("tr[data-finding]").count(), 1);
    await matches(page, "[data-testid=impact]", "Unknown → United States");
    const affectedId = await page
      .locator("tr[data-finding]")
      .getAttribute("data-finding");
    assert(affectedId.startsWith("origin/"));
    await finding(affectedId).click();
    await matches(page, "dialog", "United States");
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await page
      .getByRole("button", { name: "Source library", exact: true })
      .click();
    assert(
      await page
        .locator("#evidence-library")
        .evaluate((details) => details.open),
    );
    assert.equal(
      await page.locator("#evidence-library [data-source]").count(),
      25,
    );
    await page.getByText("Import history", { exact: true }).click();
    await matches(
      page,
      "#evidence-history",
      "1 added · 0 duplicates · 0 reserved · 1 finding updated",
    );
    console.log(
      "PASS review correction, retry, persistence, import pending and affected origin, source library, import history",
    );

    const phone = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await phone.goto(new URL("/sample", origin).href);
    await phone
      .getByRole("heading", { name: "CUSMA Updates", exact: true })
      .waitFor();
    await phone.goto(new URL("/sample#evidence", origin).href);
    await phone
      .getByRole("heading", { name: "Evidence Workspace", exact: true })
      .waitFor();
    assert(
      await phone.evaluate(
        () => document.documentElement.scrollWidth === innerWidth,
      ),
    );
    await phone.getByRole("button", { name: /Compare documents/ }).tap();
    assert.equal((await phone.getByRole("dialog").boundingBox()).width, 390);
    const sourceBoxes = await phone
      .locator(".evidence-comparison .evidence-source")
      .evaluateAll((cards) =>
        cards.map((card) => [card.offsetLeft, card.offsetTop]),
      );
    assert.equal(sourceBoxes[0][0], sourceBoxes[1][0]);
    assert(sourceBoxes[0][1] < sourceBoxes[1][1]);
    assert(
      await phone
        .locator("dialog#modal")
        .evaluate((dialog) => dialog.scrollWidth === dialog.clientWidth),
    );
    console.log(
      "PASS mobile layout · stacked findings and full-width comparison, no horizontal overflow",
    );

    const real = await browser.newPage();
    await openWorkspace(real, origin.href);
    await matches(real, ".evidence-empty", "No records yet");
    assert.equal(
      await real.locator("#evidence-library [data-source]").count(),
      0,
    );
    const upload = real.locator("#raw-files");
    const unsupported = {
      name: "test.invalid",
      mimeType: "application/octet-stream",
      buffer: Buffer.from("test"),
    };
    const [chooser] = await Promise.all([
      real.waitForEvent("filechooser"),
      real.locator(".evidence-import .primary").click(),
    ]);
    await chooser.setFiles(unsupported);
    await matches(real, ".evidence-feedback", /No records could be imported/);
    await real.getByText("Import history", { exact: true }).click();
    await matches(real, "#evidence-history", /test.invalid/);
    const record = {
      name: "test-record.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("A standalone test record."),
    };
    await upload.setInputFiles([
      {
        name: "corrupt.zip",
        mimeType: "application/zip",
        buffer: Buffer.from(
          "This is long enough to inspect but is not an archive.",
        ),
      },
      record,
    ]);
    await matches(
      real,
      ".evidence-feedback",
      /1 record added.*1 record could not be read/,
    );
    await matches(real, "#evidence-history", /corrupt.zip/);
    await matches(real, ".evidence-empty", "No findings yet");
    await upload.setInputFiles(record);
    await matches(
      real,
      ".evidence-feedback",
      "No new records added. 1 duplicate skipped.",
    );
    assert.equal(
      await real
        .locator(".evidence-feedback")
        .getByRole("button", { name: "View affected findings" })
        .count(),
      0,
    );
    assert.equal(
      await real.locator("#evidence-library [data-source]").count(),
      1,
    );
    await real.evaluate(() => {
      Imports.readFiles = () =>
        Promise.reject(new Error("Try uploading again."));
    });
    await upload.setInputFiles(record);
    await matches(
      real,
      ".evidence-feedback",
      "Import could not finish. Try uploading again.",
    );
    assert(await real.locator(".evidence-import .primary").isEnabled());

    const caughtUp = await browser.newPage();
    await openSample(caughtUp);
    // Set up the caught-up case using valid decisions through the same review transaction.
    await caughtUp.evaluate(() =>
      mutate((s) => {
        for (const claim of Vault.graph(s).claims.filter(
          (item) => !item.component && !item.accepted,
        ))
          Vault.review(
            s,
            claim.id,
            claim.signature,
            "Approved",
            claim.value,
            "",
          );
      }),
    );
    await matches(caughtUp, ".evidence-empty", "You’re caught up");
    await caughtUp.getByRole("button", { name: "View all findings" }).click();
    assert.equal(await caughtUp.locator("tr[data-finding]").count(), 10);
    assert.deepEqual(errors, []);
    console.log(
      "PASS empty, caught-up, unsupported, duplicate, and failed import states · private workspace isolated from sample",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
