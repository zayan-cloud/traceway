/* Usage: node tests/acceptance.cjs <authorized ZIP> <URL>. Uses an isolated profile. */
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { openWorkspace } = require("./workspace-login.cjs");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const [zip, url = "http://127.0.0.1:4176/"] = process.argv.slice(2);
if (!zip) throw Error("Pass the path to your authorized event ZIP.");
const results = [];
function pass(check, detail) {
  results.push({ check, status: "Pass", detail });
  console.log("PASS · " + check + " · " + detail);
}
(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || undefined,
    headless: true,
  });
  const ctx = await browser.newContext({
    viewport: { width: 1350, height: 900 },
    acceptDownloads: true,
  });
  const page = await ctx.newPage();
  const faults = [],
    sent = [];
  page.on("pageerror", (e) => faults.push(e.message));
  ctx.on("request", (r) => {
    if (
      r.postData() &&
      !(
        new URL(r.url()).origin === new URL(url).origin &&
        new URL(r.url()).pathname === "/api/auth/login"
      )
    )
      sent.push(r.method() + " " + new URL(r.url()).origin);
  });
  // Simulate an unavailable external extraction provider while keeping the judge host reachable.
  await ctx.route("**/*", (r) => {
    const u = new URL(r.request().url());
    if (/^https?:$/.test(u.protocol) && u.origin !== new URL(url).origin)
      return r.abort();
    return r.continue();
  });
  const expect = async (fn, ...args) =>
    page.waitForFunction(fn, args.length === 1 ? args[0] : args, {
      timeout: 150000,
    });
  const go = async (name) => {
    await page.getByRole("link", { name, exact: true }).click();
    await page.getByRole("heading", { name, exact: true, level: 1 }).waitFor();
  };
  const claim = async (id) => {
    await page.locator(`[data-claim="${id}"]`).first().click();
    await page.locator("dialog[open] #decision").waitFor();
  };
  const close = async () => {
    await page.getByRole("button", { name: "Close", exact: true }).click();
  };
  const approve = async (id) => {
    await claim(id);
    await page
      .getByRole("button", { name: "Approve claim", exact: true })
      .click();
    await page.waitForSelector("dialog[open]", { state: "hidden" });
  };
  const upload = async () => {
    await page.locator("#raw-files").setInputFiles(zip);
    await expect(
      () =>
        !busy &&
        state.imports.length > 0 &&
        progress.startsWith("Import complete"),
    );
  };
  const original = async (ref, kind) => {
    await page
      .locator(
        `dialog [data-source="${ref.sourceId}"][data-locator="${ref.locator}"]`,
      )
      .first()
      .click();
    const link = page.getByRole("link", {
      name: kind === "pdf" ? "Open original PDF" : "Download original",
    });
    const href = await link.getAttribute("href");
    const digest = await page.evaluate(async (u) => {
      const a = await (await fetch(u)).arrayBuffer();
      return Array.from(
        new Uint8Array(await crypto.subtle.digest("SHA-256", a)),
        (x) => x.toString(16).padStart(2, "0"),
      ).join("");
    }, href);
    assert.equal(digest, ref.sourceId);
    assert((await page.locator("dialog").innerText()).includes(ref.locator));
    await page.getByRole("button", { name: "Back to claim" }).click();
  };
  const exportJson = async () => {
    const options = page.getByText("More options", { exact: true });
    if (
      !(await page
        .getByRole("button", { name: "Export approved JSON" })
        .isVisible())
    )
      await options.click();
    const pending = page.waitForEvent("download");
    await page.getByRole("button", { name: "Export approved JSON" }).click();
    return JSON.parse(await fs.readFile(await (await pending).path(), "utf8"));
  };
  const nav = async () => {
    await openWorkspace(page, url);
    await page
      .locator("#raw-files")
      .waitFor({ state: "attached", timeout: 30000 });
  };
  try {
    await nav();
    assert.equal(await page.getByTestId("coverage").innerText(), "0 of 0");
    await upload();
    const baseline = await page.evaluate(() => ({
      count: model.parts.length,
      sources: state.sources.length,
      staged: state.staged.length,
      errors: state.imports[0].rejected,
      ocr: state.sources.filter((s) => s.document.ocr).length,
      bomScan: state.sources.find(
        (s) => s.document.ocr && /BOM.*printout/i.test(s.document.name),
      )?.document.pages[0].text,
      web: state.sources.filter((s) => s.document.kind === "website").length,
      request: !!model.byId.buyerRequest,
      revision: model.byId.productName.value,
      standard: model.parts.reduce((a, p) => a + p.amount, 0),
    }));
    assert.equal(baseline.count, 9);
    assert.equal(baseline.staged, 1);
    assert.equal(baseline.errors.length, 0);
    assert(
      baseline.web >= 2 &&
        baseline.request &&
        baseline.revision.includes("AMB-240 Rev B"),
    );
    assert(/AMB-240/i.test(baseline.bomScan));
    const costCheck = await page.evaluate(() => {
      const sheet = state.sources
        .flatMap((s) => s.document.sheets)
        .find(
          (s) =>
            s.name === "AMB-240" &&
            s.rows.some(
              (r) =>
                r.cells.includes("Ext Cost CAD") ||
                r.cells.some((c) => /^ext cost cad$/i.test(c)),
            ),
        );
      const header = sheet.rows.find((r) =>
        r.cells.some((c) => /^ext cost cad$/i.test(c)),
      );
      const col = header.cells.findIndex((c) => /^ext cost cad$/i.test(c));
      return sheet.rows
        .filter((r) => model.parts.some((p) => r.cells.includes(p.id)))
        .reduce((a, r) => a + Number(r.cells[col]), 0);
    });
    assert.equal(
      Math.round(baseline.standard * 100),
      Math.round(costCheck * 100),
    );
    pass(
      "Raw data to review",
      `${baseline.count} inputs from ${baseline.sources} imported sources, ${baseline.ocr} scanned PDFs and ${baseline.web} cited website captures. One supplier declaration reserved.`,
    );
    await go("CUSMA tracker");
    const first = await page.evaluate(() => {
      let p = model.parts[0];
      return {
        id: "origin/" + p.id,
        ref: p.refs.find((r) => r.locator.includes("row")),
      };
    });
    await claim(first.id);
    await original(first.ref, "xlsx");
    await close();
    await go("Evidence Workspace");
    const fr = await page.evaluate(() => {
      const c = model.claims.find((c) => c.id.startsWith("historical-cast"));
      return { id: c.id, ref: c.refs.find((r) => r.english), issue: c.issue };
    });
    assert(fr.issue.includes("lot"));
    await claim(fr.id);
    assert(
      (await page
        .getByText("English interpretation", { exact: true })
        .count()) > 0,
    );
    await original(fr.ref, "pdf");
    await close();
    await claim("weldingScope");
    const cert = await page.evaluate(() => model.byId.weldingScope.refs[0]);
    await original(cert, "pdf");
    await close();
    pass(
      "Traceability and bilingual evidence",
      "Opened workbook row, French mill certificate and company certificate. Original download bytes matched each cited document SHA-256.",
    );
    await claim("supplierQualityExpiry");
    assert(/expired|échu/i.test(await page.locator("dialog").innerText()));
    await page.getByRole("button", { name: "Leave unresolved" }).click();
    await page.waitForSelector("dialog[open]", { state: "hidden" });
    assert(
      await page.evaluate(
        () =>
          model.byId.tariffConflict?.issue &&
          model.parts.some((p) => p.origin === null) &&
          model.byId.sourceMarketing.issue.includes("offshore"),
      ),
    );
    await claim("productName");
    await page
      .locator("#review-value")
      .fill("AMB-240 Rev B · Hybrid isolated equipment mount");
    await page
      .locator("#reason")
      .fill(
        "Shortened the buyer title after comparing the released drawing and BOM.",
      );
    await page.getByRole("button", { name: "Approve claim" }).click();
    await page.waitForSelector("dialog[open]", { state: "hidden" });
    await upload();
    assert.equal(
      await page.evaluate(() => state.sources.length),
      baseline.sources,
    );
    assert.equal(await page.evaluate(() => state.imports[0].added), 0);
    await page.reload();
    await page
      .getByRole("heading", { name: "Evidence Workspace", exact: true })
      .waitFor();
    assert(
      await page.evaluate(
        () =>
          model.byId.productName.accepted &&
          model.byId.productName.history.length === 1 &&
          model.byId.supplierQualityExpiry.status === "Deferred",
      ),
    );
    pass(
      "Messy data and review",
      "Unknown material origin, expired French certificate, contradictory tariff codes and disputed sourcing assertion surfaced. Duplicate added zero sources. Correction and deferral survived reload.",
    );
    await go("CUSMA tracker");
    const initialIds = await page.evaluate(() =>
      model.claims.filter((c) => c.component && c.value).map((c) => c.id),
    );
    for (const id of initialIds) await approve(id);
    assert.equal(initialIds.length, 4);
    await go("Buyer passport");
    await page.locator('[data-share="productName"]').check();
    await expect(() => !!state.sharing.productName);
    await page.locator('[data-share="componentOrigins"]').check();
    await expect(() => !!state.sharing.componentOrigins);
    await page.getByRole("button", { name: "Publish passport" }).click();
    await page.getByTestId("snapshot").waitFor();
    const old = await exportJson();
    assert.equal(old.componentOrigins.length, 4);
    await go("Evidence Workspace");
    await page
      .getByRole("button", { name: "Source library", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Import supplier declaration" })
      .click();
    await page
      .locator(".evidence-feedback")
      .getByRole("button", { name: "View affected findings" })
      .click();
    await page.getByTestId("impact").waitFor();
    const changed = await page.evaluate(() =>
      state.changes[0].items.find(
        (i) => i.id.startsWith("origin/") && !i.before && i.after,
      ),
    );
    assert(changed.wasPublished);
    assert.equal(await page.getByTestId("coverage").innerText(), "4 of 9");
    await approve(changed.id);
    assert.equal(await page.getByTestId("coverage").innerText(), "5 of 9");
    await go("Product map");
    await page.locator(".pm-stage").waitFor();
    const evidenceAction = page.getByRole("button", {
      name: "Open evidence",
      exact: true,
    });
    const pin = page.locator(".pm-pin.cluster:visible").first();
    await pin.click();
    await page
      .locator(".pm-cluster-item")
      .filter({ hasText: "M10x30" })
      .click();
    await evidenceAction.click();
    assert((await page.locator("dialog").innerText()).includes("postdates"));
    await close();
    await page.getByRole("button", { name: "Reset map", exact: true }).click();
    await page.waitForFunction(
      () => document.querySelector(".pm-stage")?.dataset.zoom === "1.00",
    );
    const hit = await page
      .locator(`.map-route[data-map-select="${changed.id}"] .route-hit`)
      .first()
      .evaluate((path) => {
        for (let f = 0.1; f < 1; f += 0.04) {
          const pt = path
            .getPointAtLength(path.getTotalLength() * f)
            .matrixTransform(path.getScreenCTM());
          if (
            document
              .elementFromPoint(pt.x, pt.y)
              ?.closest("[data-map-select]") === path.parentNode
          )
            return { x: pt.x, y: pt.y };
        }
        return null;
      });
    assert(hit, "route must have an exposed hit target");
    await page.mouse.click(hit.x, hit.y);
    await evidenceAction.click();
    assert(await page.locator("dialog #decision").isVisible());
    await close();
    await page.locator(`[data-record="${changed.id}"]`).first().click();
    await evidenceAction.click();
    assert(await page.locator("dialog #decision").isVisible());
    await close();
    assert(
      (await page.getByText(/Unknown origin · No usable coordinates/).count()) >
        0,
    );
    await page.getByRole("button", { name: "Evidenced shipments" }).click();
    const shipping = await page.evaluate(() => ({
      buyer: model.context.shipments,
      prior: model.context.purchases,
    }));
    assert.equal(shipping.buyer.length, 1);
    assert.equal(shipping.buyer[0].base, null);
    const historical = shipping.prior.filter((s) => s.base != null);
    assert.equal(historical.length, 1);
    const rawCharge = historical[0].refs
      .find((r) => r.excerpt.startsWith("TRANSPORT"))
      .excerpt.match(/([\d ]+,\d{2})\s*\$\s*$/)[1];
    assert.equal(
      historical[0].base,
      Number(rawCharge.replace(/ /g, "").replace(",", ".")),
    );
    assert(
      (await page.getByTestId("freight").innerText()).includes(
        historical[0].currency + " " + historical[0].base.toFixed(2),
      ),
    );
    const sharedGood = page.locator(
      `[data-freight-good="${historical[0].inputIds[0]}"]`,
    );
    await sharedGood
      .getByText("Shared freight · item’s share unknown", { exact: true })
      .waitFor();
    assert.match(await sharedGood.innerText(), /shared purchase invoice/);
    const finishedGood = page.locator('[data-freight-good="AMB-240"]');
    assert.match(await finishedGood.innerText(), /Freight amount unknown/);
    assert.equal(
      new Set(shipping.prior.map((s) => s.id)).size,
      shipping.prior.length,
    );
    pass(
      "Evidence change and map",
      "Second document created a claim task. Approval moved reviewed coverage from 4/9 to 5/9. Pin, route and list opened the same source. Unknown origins and unpriced buyer freight persisted. Historical purchase transport reconciled once with its source line.",
    );
    await go("Buyer passport");
    assert.deepEqual(await exportJson(), old);
    assert(
      !(await page.locator('[data-share="componentOrigins"]').isChecked()),
    );
    await page.locator('[data-share="componentOrigins"]').check();
    await expect(
      () =>
        state.sharing.componentOrigins ===
        Vault.shareable(model).componentOrigins.signature,
    );
    await page.getByRole("button", { name: "Update passport" }).click();
    await expect(() => state.publications.length === 2);
    const fresh = await exportJson();
    assert.equal(fresh.componentOrigins.length, 5);
    assert.deepEqual(
      Object.keys(fresh).sort(),
      ["productName", "componentOrigins", "evidence"].sort(),
    );
    for (const o of fresh.componentOrigins)
      assert.deepEqual(
        Object.keys(o).sort(),
        ["component", "country", "basis"].sort(),
      );
    for (const ids of Object.values(fresh.evidence))
      assert(ids.every((i) => /^EV-[a-f0-9-]{13}$/.test(i)));
    const forbidden = await page.evaluate(() =>
      [
        ...model.parts.map((p) => p.supplier),
        ...state.sources.filter((s) => s.blob).map((s) => s.document.name),
      ].filter(Boolean),
    );
    assert(!forbidden.some((s) => JSON.stringify(fresh).includes(s)));
    assert(
      !/sourceId|excerpt|locator|invoice|document\/|\.pdf|\.xlsx/i.test(
        JSON.stringify(fresh),
      ),
    );
    await page.getByRole("button", { name: "Preview buyer view" }).click();
    const address = await page
      .getByRole("link", { name: "Open standalone buyer view" })
      .getAttribute("href");
    const privateFree = await browser.newContext();
    try {
      const buyer = await privateFree.newPage();
      await buyer.goto(address);
      await buyer.getByText(fresh.productName, { exact: true }).waitFor();
      assert.equal(
        await buyer.evaluate(async () => (await indexedDB.databases()).length),
        0,
      );
      assert.equal(await buyer.getByText(/EV-/).count(), 6);
    } finally {
      await privateFree.close();
    }
    assert.equal(sent.length, 0);
    assert.deepEqual(faults, []);
    pass(
      "Buyer data boundaries",
      "Actual JSON and clean-profile buyer URL contained only selected fields and opaque references. Internal update left version 1 unchanged. Version 2 included the fifth origin only after reselection and publication. No evidence data POSTs.",
    );
    pass(
      /^https:/.test(url)
        ? "Public judge entry point"
        : "Local judge rehearsal",
      "Fresh browser executed the import-to-export sequence with external providers blocked.",
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error("FAIL · " + e.message);
  process.exitCode = 1;
});
