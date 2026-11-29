/* Run the configured workspace server, then: node tests/product-map.cjs http://127.0.0.1:4176/ */
const assert = require("node:assert/strict");
const { openWorkspace } = require("./workspace-login.cjs");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const url = process.argv[2] || "http://127.0.0.1:4176/";
async function scenario(page, count) {
  await page.addInitScript(() => {
    window.mapFrames = [];
    const original = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (fn) =>
      original((time) => {
        if (fn.name === "frame") window.mapFrames.push(time);
        fn(time);
      });
  });
  await openWorkspace(page, url);
  const requests = [];
  page.on("request", (r) => requests.push(new URL(r.url()).pathname));
  const toggle = page.getByRole("button", { name: "Toggle navigation" });
  if (await toggle.isVisible()) await toggle.click();
  await page.getByRole("link", { name: "CUSMA tracker", exact: true }).click();
  await page
    .getByRole("heading", { name: "CUSMA tracker", exact: true })
    .waitFor();
  assert(!requests.some((r) => r.includes("product-map")));
  await page.evaluate((n) => {
    model.parts = Array.from({ length: n }, (_, i) => ({
      id: `part-${i}`,
      name: `Example component ${i}`,
      origin: i % 4 === 3 ? null : ["United States", "Canada", "Taiwan"][i % 4],
    }));
    model.byId = Object.fromEntries(
      model.parts.map((p) => ["origin/" + p.id, { effective: p.origin }]),
    );
    model.context = {
      assembly: { city: "Stratford", country: "Canada", refs: [] },
      destinations: [
        { id: "toledo", city: "Toledo", country: "United States", refs: [] },
        { id: "toronto", city: "Toronto", country: "Canada", refs: [] },
      ],
      shipments: [
        {
          id: "outbound",
          from: "Stratford",
          to: "Toledo",
          destinationId: "toledo",
          date: "2026-01-01",
          refs: [],
        },
      ],
      purchases: [],
    };
    destinationId = "toledo";
  }, count);
  if (await toggle.isVisible()) await toggle.click();
  await page.getByRole("link", { name: "Product map", exact: true }).click();
  await page.locator(".pm-stage").waitFor();
  await page.locator(".pm-pin:visible").first().waitFor();
  assert.equal(await page.locator("#pm-list-rows button").count(), count + 2);
  assert(!requests.includes("/product-map/detail.json"));
  assert(!requests.includes("/product-map/regional-basemap.json"));
  return requests;
}
async function waitLevel(page, level) {
  await page.waitForFunction(
    (level) => document.querySelector(".pm-stage")?.dataset.level === level,
    level,
  );
}
async function measure(page) {
  await page.evaluate(() => {
    window.mapFrames = [];
  });
  await page.locator("#pm-list-rows [data-record=assembly]").click();
  await waitLevel(page, "Location");
  return page.evaluate(() => {
    const times = window.mapFrames,
      delta = times
        .slice(1)
        .map((t, i) => t - times[i])
        .sort((a, b) => a - b);
    return {
      frames: times.length,
      avgFps: Math.round(
        (1000 * (times.length - 1)) / (times.at(-1) - times[0]),
      ),
      p95Ms: Math.round(delta[Math.floor(delta.length * 0.95)]),
    };
  });
}
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
  });
  try {
    const desktop = await browser.newPage({
      viewport: { width: 1450, height: 960 },
    });
    const requests = await scenario(desktop, 9);
    const search = desktop.getByRole("combobox", {
      name: "Search map locations",
    });
    let releaseDetail;
    const holdDetail = new Promise((resolve) => {
      releaseDetail = resolve;
    });
    await desktop.route("**/detail.json", async (route) => {
      await holdDetail;
      await route.continue();
    });
    await search.fill("Stratford");
    await search.press("Escape");
    const assemblyPin = desktop.locator('.pm-pin[data-map-select="assembly"]');
    try {
      await assemblyPin.click();
      await desktop.waitForFunction(() => {
        const stage = document.querySelector(".pm-stage");
        return (
          stage.classList.contains("pm-flying") &&
          Number(stage.dataset.zoom) > 1.15 &&
          Number(stage.dataset.zoom) < 640
        );
      });
    } finally {
      releaseDetail();
    }
    await waitLevel(desktop, "Location");
    await desktop.waitForFunction(
      () => document.querySelector(".pm-chart")?.style.opacity === "1",
    );
    assert(requests.includes("/product-map/regional-basemap.json"));
    assert.equal(
      await assemblyPin.locator(".pm-pin-label").textContent(),
      "Stratford",
    );
    await desktop.getByRole("button", { name: "Pause map motion" }).click();
    assert.equal(
      await assemblyPin
        .locator(".pm-pin-label")
        .evaluate((label) => getComputedStyle(label).animationPlayState),
      "paused",
    );
    await desktop.getByRole("button", { name: "Resume map motion" }).click();
    assert.equal(
      await assemblyPin
        .locator(".pm-pin-label")
        .evaluate((label) => getComputedStyle(label).animationName),
      "pm-float",
    );
    if (process.env.MAP_QA_DIR)
      await desktop.screenshot({
        path: process.env.MAP_QA_DIR + "/focused.png",
      });
    await desktop
      .getByRole("button", { name: "Reset map", exact: true })
      .click();
    await waitLevel(desktop, "World");
    await desktop.waitForFunction(
      () => document.querySelector(".pm-chart")?.style.opacity === "0",
    );
    await search.fill("Taiwan");
    await search.press("ArrowDown");
    await search.press("Enter");
    await waitLevel(desktop, "Country");
    assert.match(
      await desktop.locator(".pm-detail").innerText(),
      /Approximate country-level marker/,
    );
    await desktop
      .getByRole("button", { name: "Reset map", exact: true })
      .click();
    assert.equal(await search.inputValue(), "Taiwan");
    await search.fill("");
    await search.press("Escape");
    await waitLevel(desktop, "World");
    const box = await desktop.locator(".pm-stage").boundingBox();
    await desktop.mouse.move(
      box.x + box.width * 0.55,
      box.y + box.height * 0.73,
    );
    await desktop.mouse.down();
    await desktop.mouse.move(
      box.x + box.width * 0.67,
      box.y + box.height * 0.7,
      { steps: 8 },
    );
    await desktop.mouse.up();
    assert.equal(await desktop.locator(".pm-detail").isVisible(), false);
    await desktop
      .getByRole("button", { name: "Reset map", exact: true })
      .click();
    const fps = await measure(desktop);
    assert(
      !(await desktop
        .locator(".pm-stage")
        .evaluate((el) => el.classList.contains("pm-fallback"))),
    );
    await desktop.getByRole("button", { name: "Back one map level" }).click();
    await waitLevel(desktop, "City");
    await desktop
      .getByRole("navigation", { name: "Globe breadcrumb" })
      .getByRole("button", { name: "Ontario", exact: true })
      .click();
    await waitLevel(desktop, "Region");
    await desktop
      .getByRole("button", { name: "Reset map", exact: true })
      .click();
    await waitLevel(desktop, "World");
    if (process.env.MAP_QA_DIR)
      await desktop.screenshot({
        path: process.env.MAP_QA_DIR + "/desktop.png",
      });
    const cluster = desktop.locator(".pm-pin.cluster:visible").first();
    await cluster.click();
    assert((await desktop.locator(".pm-cluster-item").count()) > 1);
    await waitLevel(desktop, "Area");
    assert(
      Number(await desktop.locator(".pm-stage").getAttribute("data-zoom")) > 1,
    );
    await desktop
      .getByRole("button", { name: "Dismiss location details" })
      .click();
    await desktop.locator("#pm-list-rows [data-record=assembly]").click();
    assert(await desktop.locator(".pm-flying").isVisible());
    await desktop.locator(".pm-stage").press("ArrowRight");
    assert.equal(await desktop.locator(".pm-flying").count(), 0);
    await desktop.locator("#pm-list-rows [data-record=buyer]").click();
    await waitLevel(desktop, "Location");
    assert.match(await desktop.locator(".pm-detail").innerText(), /Toledo/);
    await search.fill("nothing-matches");
    assert.equal(await desktop.locator("#pm-count").innerText(), "0 results");
    assert.equal(await desktop.locator(".pm-detail").isVisible(), false);
    await search.fill("");
    await desktop.getByRole("button", { name: "Evidenced shipments" }).click();
    await desktop
      .locator('#pm-list-rows [data-record="shipment/outbound"]')
      .waitFor();
    await desktop
      .getByRole("combobox", { name: "Buyer destination" })
      .selectOption("toronto");
    await desktop.waitForFunction(
      () =>
        !document.querySelector(
          '#pm-list-rows [data-record="shipment/outbound"]',
        ) && document.querySelector("#destination")?.value === "toronto",
    );
    for (let i = 0; i < 3; i++) {
      await desktop
        .getByRole("link", { name: "Buyer passport", exact: true })
        .click();
      await desktop
        .getByRole("heading", { name: "Buyer passport", exact: true })
        .waitFor();
      await desktop
        .getByRole("link", { name: "Product map", exact: true })
        .click();
      await desktop.locator(".pm-stage").waitFor();
    }
    assert(requests.includes("/product-map/detail.json"));
    const dense = await browser.newPage({
      viewport: { width: 1450, height: 960 },
    });
    await scenario(dense, 90);
    const denseFps = await measure(dense);
    assert.equal(await dense.locator(".pm-paths .map-route").count(), 12);
    const phone = await browser.newPage({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    await scenario(phone, 9);
    const cdp = await phone.context().newCDPSession(phone);
    await phone.locator(".pm-stage").scrollIntoViewIfNeeded();
    const touch = await phone.locator(".pm-stage").boundingBox();
    const x = touch.x + touch.width * 0.62,
      y = touch.y + touch.height * 0.66;
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [
        { x: x - 15, y, id: 0 },
        { x: x + 15, y, id: 1 },
      ],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        { x: x - 44, y, id: 0 },
        { x: x + 44, y, id: 1 },
      ],
    });
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await phone.waitForFunction(
      () => Number(document.querySelector(".pm-stage").dataset.zoom) > 1.1,
    );
    await phone.getByRole("button", { name: "Reset map", exact: true }).tap();
    await phone.waitForFunction(
      () => document.querySelector(".pm-stage")?.dataset.zoom === "1.00",
    );
    const mobileFps = await measure(phone);
    assert(
      await phone
        .getByRole("heading", { name: "Assembly evidence", exact: true })
        .isVisible(),
    );
    assert(
      await phone.getByRole("link", { name: "© OpenStreetMap" }).isVisible(),
    );
    const phoneDetails = await phone.locator(".pm-detail").boundingBox();
    const phoneFooter = await phone.locator(".pm-footer").boundingBox();
    assert(phoneFooter.y >= phoneDetails.y + phoneDetails.height);
    assert(
      await phone.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await phone.waitForFunction(() =>
      performance
        .getEntriesByType("resource")
        .some((r) => r.name.endsWith("/stratford-streets.json")),
    );
    if (process.env.MAP_QA_DIR)
      await phone.screenshot({
        path: process.env.MAP_QA_DIR + "/phone.png",
        fullPage: true,
      });
    await phone.emulateMedia({ reducedMotion: "reduce" });
    await phone.getByRole("button", { name: "Reset map", exact: true }).click();
    await waitLevel(phone, "World");
    await phone.locator("#pm-list-rows [data-record=buyer]").tap();
    await waitLevel(phone, "Location");
    assert.equal(await phone.locator(".pm-flying").count(), 0);
    assert.equal(
      await phone
        .locator(".pm-pin.selected .pm-pin-label")
        .evaluate((label) => getComputedStyle(label).animationName),
      "none",
    );
    await phone.setViewportSize({ width: 844, height: 390 });
    assert.match(await phone.locator(".pm-detail").innerText(), /Toledo/);
    const blocked = await browser.newPage({
      viewport: { width: 1280, height: 850 },
    });
    await blocked.addInitScript(() => {
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (kind, ...args) {
        return kind === "webgl" ? null : get.call(this, kind, ...args);
      };
    });
    await blocked.route("**/detail.json", (r) => r.abort());
    await scenario(blocked, 9);
    assert.equal(await blocked.locator(".pm-stage.pm-fallback").count(), 1);
    await blocked.locator("#pm-list-rows [data-record=assembly]").click();
    assert.match(await blocked.locator(".pm-detail").innerText(), /Stratford/);
    const math = await desktop.evaluate(async () => {
      const { coordinates, valid, arcPoints, wrap, stages } = await import(
        "/product-map/geography.js"
      );
      return {
        coordinates,
        valid: valid([0, 0]) && !valid([NaN, 90]) && !valid([181, 0]),
        wrap: wrap(-358),
        arc: arcPoints([170, 70], [-170, 70]).flat().every(Number.isFinite),
        unknown: stages({ point: null }, {}).length,
      };
    });
    assert.deepEqual(math.coordinates.Stratford, [-80.94, 43.37]);
    assert.equal(math.wrap, 2);
    assert(math.valid && math.arc && math.unknown === 1);
    console.log(
      "Product Map checks passed. Desktop 1450×960 / 9 inputs",
      fps,
      "/ 90 inputs",
      denseFps,
      "| phone emulation 390×844 / 9 inputs",
      mobileFps,
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
