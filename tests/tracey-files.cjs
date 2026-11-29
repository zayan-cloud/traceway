/* node tests/tracey-files.cjs <local URL> [authorized Avonbrook ZIP] */
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const base = new URL(process.argv[2] || "http://127.0.0.1:4176/");
const archive = process.argv[3];
const route = (path) => new URL(path, base).href;
const button = (page, name) => page.getByRole("button", { name, exact: true });
const heading = (page, name, level = 1) => page.getByRole("heading", { name, exact: true, level });
const tracey = (page) => page.getByRole("dialog", { name: "Tracey", exact: true });

async function open(page) {
  await button(page, "Ask Tracey").click();
  await tracey(page).waitFor();
}

async function ask(page, question) {
  await page.getByLabel("Ask a question about your files").fill(question);
  await button(page, "Ask about files").click();
  return page.locator(".tracey-file-answer").filter({ has: heading(page, question, 3) }).last();
}

async function startDemo(page) {
  await page.goto(route("/login"));
  await button(page, "Try Avonbrook demo").click();
  await heading(page, "Dashboard setup").waitFor();
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.goto(route("/sample#dashboard"));
    await heading(page, "My dashboard").waitFor();
    await open(page);
    const sent = [];
    page.on("request", (request) => { if (request.method() === "POST") sent.push(new URL(request.url()).pathname); });
    assert(await page.getByText("Fictional sample files", { exact: true }).isVisible());
    const freight = await ask(page, "What are the shipping costs for each good?");
    await freight.getByText(/USD 320.00/).waitFor();
    const row = freight.getByRole("button", { name: /Sample-Itemized-freight\.csv · Itemized freight · row/ }).first();
    await row.click();
    const source = page.getByRole("dialog", { name: "Source record" });
    await source.getByRole("heading", { name: "Sample-Itemized-freight.csv" }).waitFor();
    await source.getByRole("link", { name: "Download original" }).waitFor();
    await source.getByRole("rowheader", { name: /Row \d+/ }).waitFor();
    await source.getByRole("button", { name: "Close", exact: true }).click();
    assert(await row.evaluate((element) => element === document.activeElement));

    const origin = await ask(page, "Where did RM-STL-TB50 come from?");
    await origin.getByText(/United States.*Approved/).waitFor();
    const originSourceCount = await origin.locator("[data-source]").count();
    assert(originSourceCount > 0);
    assert.equal(await freight.count(), 0);
    assert.equal(await button(page, "Dance").count(), 0);
    const dance = await ask(page, "Tracey, can you dance for me?");
    await dance.getByText("Beep boop.", { exact: true }).waitFor();
    assert.equal(await dance.locator(".tracey-robot").evaluate((robot) => getComputedStyle(robot).animationName), "tracey-shuffle");
    await ask(page, "Tracey, can you dance for me?");
    assert.equal(await page.locator(".tracey-file-answer").count(), 1);
    assert.equal(await origin.count(), 0);
    const followed = await ask(page, "Which file says that?");
    assert.equal(await followed.locator("[data-source]").count(), originSourceCount);
    assert.equal(await dance.count(), 0);
    const conflict = await ask(page, "Which HS codes conflict?");
    await conflict.getByText(/8431\.39.*7326\.90/).waitFor();
    const expiration = await ask(page, "When did the supplier ISO certificate expire?");
    await expiration.getByText(/Expired.*2026-06-30/).first().waitFor();
    await expiration.getByText("English interpretation", { exact: true }).waitFor();
    const unknown = await ask(page, "What is the orbital speed of Neptune?");
    await unknown.getByText(/couldn’t find a passage/).waitFor();
    assert.equal(await unknown.locator("[data-source]").count(), 0);
    assert.deepEqual(sent, []);
    assert(await tracey(page).evaluate((element) => element.scrollWidth === element.clientWidth));
    console.log("Sample file Q&A passed: one reply at a time, repeated dance, source follow-up, freight, origins, conflicting HS codes, bilingual expiry evidence, unknown question, and zero POSTs.");

    const privatePage = await browser.newPage();
    await startDemo(privatePage);
    await open(privatePage);
    await tracey(privatePage).getByText(/Import files into this workspace/).waitFor();
    await privatePage.emulateMedia({ reducedMotion: "reduce" });
    const stillDance = await ask(privatePage, "Please dance!");
    assert.equal(await stillDance.locator(".tracey-robot").evaluate((robot) => getComputedStyle(robot).animationName), "none");
    await button(privatePage, "Customize dashboard").click();
    await privatePage.getByLabel("What do you want to see first?").fill("Do a little dance");
    await button(privatePage, "Draft layout").click();
    await privatePage.locator("#tracey-feedback").getByText("Beep boop.", { exact: true }).waitFor();
    await button(privatePage, "Files Q&A").click();
    await tracey(privatePage).getByRole("link", { name: "Go to file import" }).click();
    await tracey(privatePage).waitFor({ state: "hidden" });
    await privatePage.waitForFunction(() => location.hash === "#setup" && document.activeElement?.matches("#main h1"));
    const file = { name: "Valve-inspection.txt", mimeType: "text/plain", buffer: Buffer.from("The inspection record for the azure valve lists a torque target of 47 Nm.") };
    await privatePage.locator("#setup-files").setInputFiles(file);
    await button(privatePage, "Import files").click();
    await privatePage.getByText(/Imported · 1 added/).waitFor();
    await open(privatePage);
    const imported = await ask(privatePage, "What is the torque target for the azure valve?");
    await imported.getByText(/torque target of 47 Nm/).waitFor();
    await imported.getByRole("button", { name: /Valve-inspection\.txt · Text body/ }).waitFor();
    const isolated = await ask(privatePage, "Which HS codes does Harborline use?");
    await isolated.getByText(/couldn’t find a passage/).waitFor();
    console.log("Private file Q&A passed: empty state, newly imported text, exact source, and sample separation.");

    if (archive) {
      await tracey(privatePage).getByRole("button", { name: "Close Tracey" }).click();
      await privatePage.locator("#setup-files").setInputFiles(archive);
      await button(privatePage, "Import files").click();
      await heading(privatePage, "Product map").waitFor({ timeout: 180000 });
      await open(privatePage);
      const buyer = await ask(privatePage, "What did the buyer request?");
      await buyer.getByText(/requires a CUSMA\/USMCA certification of origin/).first().waitFor();
      await buyer.getByRole("button", { name: /Brennick.*\.eml · Message body/ }).click();
      const original = privatePage.getByRole("dialog", { name: "Source record" });
      await original.getByRole("link", { name: "Download original" }).waitFor();
      await original.getByRole("button", { name: "Close", exact: true }).click();
      const input = await ask(privatePage, "Which supplier is listed for RM-STL-PL12?");
      await input.getByText(/Supplier listed:/).waitFor();
      await input.getByRole("button", { name: /Engineering_BOMs.*\.xlsx · .*row/ }).first().waitFor();
      console.log("Authorized Avonbrook file Q&A passed: buyer email opened with original download and BOM supplier linked to its spreadsheet row.");
    }
  } finally {
    await browser.close();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
