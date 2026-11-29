/* Works with the existing loopback server and no private event data. */
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const url = process.argv[2] || "http://127.0.0.1:4203";
const route = (path) => new URL(path, url).href;

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
  });
  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 940 },
    });
    const page = await context.newPage();
    const heading = (name) => page.getByRole("heading", { name, exact: true });
    const button = (name) => page.getByRole("button", { name, exact: true });
    const modal = () =>
      page.getByRole("dialog", { name: "Preview buyer view" });
    const row = (name) => page.getByRole("checkbox", { name, exact: true });

    await page.goto(route("/login"));
    await button("Try Avonbrook demo").click();
    await page
      .getByRole("link", { name: "Buyer passport", exact: true })
      .click();
    await heading("Choose what to share").waitFor();
    assert(await page.getByText("No passport published yet").isVisible());
    assert.equal(await page.getByRole("checkbox").count(), 5);
    assert.equal(await page.locator("input[data-share]:enabled").count(), 0);
    assert(await button("Publish passport").isDisabled());
    assert.equal(await button("Preview buyer view").count(), 0);

    await page.goto(route("/sample"));
    await page
      .getByRole("link", { name: "Buyer passport", exact: true })
      .click();
    await heading("Choose what to share").waitFor();
    assert(
      await page
        .getByText("5 of 7 component origins reviewed", { exact: true })
        .isVisible(),
    );
    assert(
      await page
        .getByText("5 of 5 fields selected", { exact: true })
        .isVisible(),
    );
    assert(await button("Update passport").isDisabled());
    assert(
      await page
        .getByText("The selected fields match the published version.", {
          exact: true,
        })
        .isVisible(),
    );
    assert.match(
      await page.evaluate(async () => {
        try {
          await Vault.change(Vault.publish);
        } catch (error) {
          return error.message;
        }
        return "";
      }),
      /already matches the published passport/,
    );
    assert.equal(await page.getByText("true", { exact: true }).count(), 0);
    assert.equal(await button("Export approved JSON").isVisible(), false);
    assert.equal(
      await page.locator('[data-testid="snapshot"] time').count(),
      1,
    );
    assert.equal(await page.getByText("5 fields", { exact: true }).count(), 1);

    await page.getByText("View eligible origins", { exact: true }).click();
    await row("Materials").focus();
    await page.keyboard.press("Space");
    await page.getByText("4 of 5 fields selected", { exact: true }).waitFor();
    assert.equal(
      await page
        .locator('[data-passport-detail="componentOrigins"]')
        .getAttribute("open"),
      "",
    );
    assert(
      await row("Materials").evaluate(
        (input) => input === document.activeElement,
      ),
    );
    assert(await button("Update passport").isEnabled());
    await button("Preview buyer view").click();
    const frame = page.frameLocator('iframe[title="Published buyer passport"]');
    await frame.getByText("Version 1", { exact: true }).waitFor();
    await frame
      .getByRole("heading", { name: "Materials", exact: true })
      .waitFor();
    await frame.getByText("2 remaining inputs", { exact: true }).waitFor();
    assert.equal(
      await frame.locator('time[datetime="2026-03-01"]').innerText(),
      "Mar 1, 2026",
    );
    const oldLink = await modal()
      .getByRole("link", { name: "Open standalone buyer view" })
      .getAttribute("href");
    assert(
      await frame.getByRole("columnheader", { name: "Origin" }).isVisible(),
    );
    assert.equal(await frame.getByText("true", { exact: true }).count(), 0);
    await page.keyboard.press("Escape");
    await modal().waitFor({ state: "hidden" });
    assert(
      await button("Preview buyer view").evaluate(
        (control) => control === document.activeElement,
      ),
    );

    // A failed write leaves the draft and the last published snapshot intact.
    await page.evaluate(() => {
      const original = Vault.publish;
      Vault.publish = (...args) => {
        Vault.publish = original;
        throw Error("Temporary sample write failure");
      };
    });
    await button("Update passport").click();
    await page
      .getByRole("status")
      .getByText("Temporary sample write failure", { exact: true })
      .waitFor();
    assert(await page.getByText("Version 1", { exact: true }).isVisible());
    assert(await button("Update passport").isEnabled());

    await button("Update passport").click();
    await page
      .getByRole("status")
      .getByText("Passport version 2 published.", { exact: true })
      .waitFor();
    assert(await button("Update passport").isDisabled());
    assert(await page.getByText("4 fields", { exact: true }).isVisible());
    await button("Preview buyer view").click();
    await frame.getByText("Version 2", { exact: true }).waitFor();
    assert.equal(
      await frame
        .getByRole("heading", { name: "Materials", exact: true })
        .count(),
      0,
    );
    const newLink = await modal()
      .getByRole("link", { name: "Open standalone buyer view" })
      .getAttribute("href");
    assert.notEqual(newLink, oldLink);
    await page.getByRole("button", { name: "Close", exact: true }).click();

    await page.getByText("More options", { exact: true }).click();
    await page.getByText("Internal evidence index", { exact: true }).click();
    await page.locator(".passport-index [data-source]").first().waitFor();
    const downloadReady = page.waitForEvent("download");
    await button("Export approved JSON").click();
    const exported = JSON.parse(
      await fs.readFile(await (await downloadReady).path(), "utf8"),
    );
    assert.equal(exported.sample, true);
    assert(!Object.hasOwn(exported, "materials"));
    assert.equal(exported.componentOrigins.length, 5);
    assert(
      !/Sample-.*\.(?:txt|csv)|sourceId|citations|locator|excerpt/.test(
        JSON.stringify(exported),
      ),
    );
    await page.reload();
    await page.getByText("Version 2", { exact: true }).waitFor();
    assert(!(await row("Materials").isChecked()));

    const buyer = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await buyer.goto(oldLink);
    await buyer.getByText("Version 1", { exact: true }).waitFor();
    assert(
      await buyer
        .getByRole("heading", { name: "Materials", exact: true })
        .isVisible(),
    );
    assert(
      await buyer
        .getByText("Unknown or unreviewed", { exact: true })
        .isVisible(),
    );
    assert.deepEqual(await buyer.evaluate(() => indexedDB.databases()), []);
    assert.equal((await buyer.request.get(route("/data.js"))).status(), 401);
    await buyer.goto(newLink);
    await buyer.getByText("Version 2", { exact: true }).waitFor();
    assert.equal(
      await buyer
        .getByRole("heading", { name: "Materials", exact: true })
        .count(),
      0,
    );
    assert(
      await buyer.evaluate(
        () => document.documentElement.scrollWidth === innerWidth,
      ),
    );
    assert.equal(await buyer.getByText("true", { exact: true }).count(), 0);

    const malicious = await page.evaluate(
      (approved) =>
        PassportFormat.encode({
          ...approved,
          raw: "PRIVATE SECRET ON PURPOSE",
          citations: { test: "PRIVATE SECRET ON PURPOSE" },
        }),
      exported,
    );
    await buyer.goto(route("/buyer.html#" + malicious));
    await buyer
      .getByText("Publication date unavailable", { exact: true })
      .waitFor();
    assert.equal(await buyer.getByText(/PRIVATE SECRET ON PURPOSE/).count(), 0);
    await buyer.goto(route("/buyer.html#corrupt"));
    await buyer
      .getByText("Open a buyer link generated from an approved publication.", {
        exact: true,
      })
      .waitFor();

    for (const width of [768, 390]) {
      await page.setViewportSize({ width, height: 844 });
      assert(
        await page.evaluate(
          () => document.documentElement.scrollWidth === innerWidth,
        ),
      );
      await button("Preview buyer view").click();
      await frame.getByText("Version 2", { exact: true }).waitFor();
      await page.getByRole("button", { name: "Close", exact: true }).click();
    }
    console.log(
      "Buyer passport passed: empty/disabled states, unchanged draft protection, snapshot preview, error and retry, version history, clean export, legacy view, keyboard and responsive layouts.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
