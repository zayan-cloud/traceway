/* Run against the same Traceway server as the sample workspace. */
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = process.argv[2] || "http://127.0.0.1:4203/";
const route = (path) => new URL(path, base).href;
const lot = "U.S. entry guidance asks for lot-level origin evidence";
const tariff = "Illustrative tariff scenario references HS 8431.39";

async function expectGlobeAtTop(page) {
  const globe = page.getByRole("region", { name: "Interactive globe" });
  await globe.waitFor();
  await page.locator(".pm-pin:visible").first().waitFor();
  assert(
    await globe.evaluate((stage) => {
      const rect = stage.getBoundingClientRect();
      return (
        scrollY === 0 && Math.min(innerHeight, rect.bottom) - rect.top >= 200
      );
    }),
    "The globe should be visible without scrolling",
  );
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 940 },
      reducedMotion: "reduce",
    });
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const button = (name) => page.getByRole("button", { name, exact: true });
    const notice = () => page.getByLabel("Map by notice");
    const status = () => page.locator("#trade-map-status");
    const location = (id) =>
      page.locator(`#pm-list-rows [data-record="${id}"]`);
    const detail = () => page.locator(".pm-detail");
    const shipment = "shipment/MOCK-OUT-018";

    await page.goto(route("/sample"));
    await page
      .getByRole("heading", { name: "CUSMA Updates", exact: true })
      .waitFor();
    await expectGlobeAtTop(page);
    await status()
      .getByText(/4 of 5 updates on the map/)
      .waitFor();
    await button("Matched to company").click();
    await status()
      .getByText(/3 of 4 updates on the map/)
      .waitFor();
    assert.equal(await notice().locator("option").count(), 5);

    await button("Show on map: " + lot).focus();
    await page.keyboard.press("Enter");
    assert.equal(await notice().inputValue(), "mock-update-origin-guidance");
    await status()
      .getByText(/1 of 1 updates on the map · \d+ mapped locations/)
      .waitFor();
    await detail()
      .getByRole("button", { name: "Open update: " + lot })
      .waitFor();
    assert.equal(await location(shipment).getAttribute("aria-pressed"), "true");
    await page.waitForFunction(
      (id) =>
        !!document
          .querySelector(`.map-route[data-map-select="${id}"] .route-hit`)
          ?.getAttribute("d"),
      shipment,
    );
    assert.equal(await location("origin/RM-STL-TB50").count(), 1);
    assert.equal(await location("shipment/MOCK-OUT-022").count(), 0);
    await detail()
      .getByRole("button", { name: "Dismiss location details" })
      .click();
    // Closing the detail panel changes the globe's layout on the next paint.
    await page.evaluate(() => new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    }));
    const routeHit = page.locator(
      `.map-route[data-map-select="${shipment}"] .route-hit`,
    );
    const point = await routeHit.evaluate((path) => {
      const length = path.getTotalLength();
      for (let fraction = 0.2; fraction <= 0.8; fraction += 0.05) {
        const point = path
          .getPointAtLength(length * fraction)
          .matrixTransform(path.getScreenCTM());
        if (document.elementFromPoint(point.x, point.y) === path)
          return { x: point.x, y: point.y };
      }
      return null;
    });
    const pin = page.locator(`.pm-pin[data-map-select="${shipment}"]:visible`);
    if (point) await page.mouse.click(point.x, point.y);
    else await pin.click();
    const openUpdate = detail().getByRole("button", { name: "Open update: " + lot });
    // City-level origin pins can sit on top of the route, so fall back to the shipment pin.
    if (!(await openUpdate.waitFor({ timeout: 4000 }).then(() => true, () => false))) {
      await pin.first().click();
      // Nearby city-level pins can group into a cluster; pick the Toledo shipment from it.
      const item = detail().locator(".pm-cluster-item", { hasText: /Toledo/ });
      if (await item.first().waitFor({ timeout: 3000 }).then(() => true, () => false))
        await item.first().click();
    }
    await openUpdate.waitFor();

    // Clear the notice filter, use the searchable results, then open the related update from the route.
    await notice().selectOption("");
    const search = page.getByRole("combobox", {
      name: "Search map locations",
      exact: true,
    });
    await search.fill("Toledo");
    assert.equal(await location(shipment).count(), 1);
    await search.press("ArrowDown");
    await search.press("Enter");
    await detail()
      .getByRole("button", { name: "Open update: " + tariff })
      .waitFor();
    await detail().getByRole("button", { name: "Open evidence" }).click();
    const shipmentEvidence = page.getByRole("dialog", {
      name: "Documented shipment",
    });
    await shipmentEvidence
      .getByText(/Stratford.*Toledo/)
      .first()
      .waitFor();
    await shipmentEvidence
      .getByRole("button", { name: "Close", exact: true })
      .click();
    await detail()
      .getByRole("button", { name: "Open update: " + tariff })
      .click();
    await page
      .getByRole("heading", { name: "Hypothetical duty calculation" })
      .waitFor();
    await button("Show on map").click();
    assert.equal(await notice().inputValue(), "mock-update-duty-example");

    await button("Open in Product Map").click();
    await page
      .getByRole("heading", { name: "Product map", exact: true })
      .waitFor();
    assert.equal(
      await button("Trade impacts").getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(await notice().inputValue(), "mock-update-duty-example");
    await detail()
      .getByRole("button", { name: "Open update: " + tariff })
      .waitFor();
    await button("Evidenced shipments").click();
    await page.getByRole("combobox", { name: "Buyer destination" }).waitFor();
    assert.equal(
      await page
        .getByRole("combobox", { name: "Buyer destination" })
        .locator("option")
        .count(),
      5, // Toledo, Toronto, Detroit, Monterrey and Montreal sample buyers
    );
    await button("Trade impacts").click();
    await status()
      .getByText(/1 of 1 updates on the map/)
      .waitFor();
    await page
      .getByRole("link", { name: "CUSMA Updates", exact: true })
      .first()
      .click();
    await button("Back to updates").click();
    await button("All updates").click();
    await notice().selectOption("mock-update-no-match");
    await detail()
      .getByText("United States · notice market", { exact: true })
      .waitFor();
    assert.equal(
      await detail().getByRole("button", { name: "Open evidence" }).count(),
      0,
    );
    await notice().selectOption("mock-update-news");
    await status()
      .getByText(/0 of 1 updates on the map/)
      .waitFor();
    await page.getByText(/These updates have no mapped location/).waitFor();
    assert.deepEqual(errors, []);

    const phone = await browser.newPage({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    await phone.goto(route("/sample"));
    await expectGlobeAtTop(phone);
    const phoneNotice = phone.getByLabel("Map by notice");
    await phoneNotice.selectOption("mock-update-origin-guidance");
    await phone
      .locator(".pm-detail")
      .getByRole("button", { name: "Open update: " + lot })
      .waitFor();
    assert(
      await phone.evaluate(
        () => document.documentElement.scrollWidth === innerWidth,
      ),
    );
    await phone
      .locator(".pm-detail")
      .getByRole("button", { name: "Open update: " + lot })
      .tap();
    await phone.getByRole("heading", { name: lot }).waitFor();
    console.log(
      "Trade map passed: filters, keyboard navigation, shipment and origin routes, evidence, notice round trip, jurisdiction-only and unmapped states, Product Map layers, and mobile.",
    );
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error.stack);
  process.exitCode = 1;
});
