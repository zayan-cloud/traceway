function credentials() {
  const email = process.env.TRACEWAY_TEST_EMAIL;
  const password = process.env.TRACEWAY_TEST_PASSWORD;
  if (!email || !password)
    throw Error(
      "Set TRACEWAY_TEST_EMAIL and TRACEWAY_TEST_PASSWORD for an isolated configured owner.",
    );
  return { email, password };
}
async function completeLogin(page, details = credentials()) {
  await page.getByLabel("Email address").fill(details.email);
  await page.getByLabel("Password", { exact: true }).fill(details.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}
async function openWorkspace(page, url) {
  await page.goto(new URL("/dashboard#evidence", url).href);
  if (new URL(page.url()).pathname === "/login") await completeLogin(page);
  await page
    .getByRole("heading", { name: "Evidence Workspace", exact: true })
    .waitFor();
}
module.exports = { credentials, completeLogin, openWorkspace };
