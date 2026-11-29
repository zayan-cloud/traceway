"use strict";
const el = (id) => document.getElementById(id);
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const display = (v) =>
  Array.isArray(v) ? v.join(", ") : String(v ?? "Unknown");
const mockWorkspace = location.pathname === "/sample";
const titles = {
  dashboard: "My dashboard",
  setup: "Dashboard setup",
  evidence: "Evidence Workspace",
  tracker: "CUSMA tracker",
  updates: "CUSMA Updates",
  map: "Product map",
  passport: "Buyer passport",
};
let state = Vault.empty(),
  model = Vault.graph(state),
  workspaceKey,
  view = TracewaySession.knownView(location.hash.slice(1));
let busy = false,
  progress = "",
  mapMode = "origins",
  mapModeChosen = false,
  mapSelection = null,
  destinationId = "",
  active = null,
  modalUrl = null,
  navOpen = false,
  sourceIndex = new Map(),
  lastTrigger = null,
  timer = null;
const reviewedParts = () =>
  model.parts.filter((p) => model.byId["origin/" + p.id]?.accepted);
const latest = () => state.publications.at(-1);
const readableDate = (date) =>
  new Date(date).toLocaleString("en-CA", { timeZone: "America/Toronto" });
function notify(message) {
  el("toast").textContent = message;
  el("toast").classList.add("show");
  clearTimeout(timer);
  timer = setTimeout(() => el("toast").classList.remove("show"), 4200);
}
function adopt(s) {
  state = s;
  model = Vault.graph(s);
  sourceIndex = new Map(s.sources.map((item) => [item.document.id, item]));
  if (!model.context.destinations.some((d) => d.id === destinationId))
    destinationId = model.context.destinations[0]?.id || "";
}
async function mutate(fn) {
  if (!(await verifyAccess()))
    throw Error("Sign in again to open this workspace.");
  adopt(await Vault.change(fn));
  render();
}
function button(label, attr, kind = "white") {
  return `<button class="button ${kind}" ${attr}>${esc(label)}</button>`;
}
function badge(label) {
  return `<span class="badge ${["Approved", "Reviewed"].includes(label) ? "good" : ["Deferred", "Unresolved", "Flagged for review"].includes(label) ? "warn" : "neutral"}">${esc(label)}</span>`;
}
function refsMarkup(refs) {
  return (refs || [])
    .map((r) => {
      const item = sourceIndex.get(r.sourceId);
      if (!item) return "";
      return `<article class="ref"><button class="text-button" data-source="${esc(r.sourceId)}" data-locator="${esc(r.locator)}">${icon("file", 15)}${esc(item.document.name)} · ${esc(r.locator)}</button><blockquote>${esc(r.excerpt)}</blockquote>${r.english ? `<p lang="en"><b>English interpretation</b> ${esc(r.english)}</p>` : (window.TracewayTranslate?.block(r.excerpt) || "")}</article>`;
    })
    .join("");
}
function sidebar() {
  return `<aside id="workspace-sidebar" class="sidebar ${navOpen ? "expanded" : ""}"><div class="brand"><img src="assets/brand.svg" alt=""><strong>Traceway</strong></div><nav aria-label="Workspace"><span class="nav-label">Manufacturer workspace</span>${Object.entries(
    titles,
  )
    .map(([id, t]) =>
      (id === "setup" && state.setup.complete) ||
      (id === "dashboard" && !state.setup.complete)
        ? ""
        : `<a href="#${id}" ${view === id ? 'aria-current="page"' : ""}>${icon({ dashboard: "list", setup: "list", evidence: "evidence", tracker: "list", updates: "globe", map: "map", passport: "passport" }[id])}${t}</a>`,
    )
    .join(
      "",
    )}</nav><div class="side-bottom"><button type="button" id="tracey-restore" class="workspace-sign-out tracey-restore" data-action="tracey-show" ${traceyHidden ? "" : "hidden"}>${traceyAvatar()}Show Tracey</button><button class="workspace-sign-out" data-action="sign-out">${icon("lock")}Sign out</button><div class="org"><span class="monogram">AP</span><div><b>Avonbrook</b><small>Private browser vault</small></div></div></div></aside>`;
}
function summary() {
  const identity = model.byId.productName;
  const identityLabel = (identity?.effective || identity?.value)?.split(
    " · ",
  )[0];
  const identifier =
    identityLabel || model.context.productId || "Product pending";
  return `<section class="card metrics"><div><span class="field-label">Product line</span><b>${esc(identifier)}</b>${!identityLabel && model.context.productId ? '<small class="cell-note">Revision unverified</small>' : ""}</div><div><span class="field-label">Reviewed input origins</span><b data-testid="coverage">${reviewedParts().length} of ${model.parts.length}</b></div><div><span class="field-label">Private sources</span><b>${state.sources.length}</b></div><div><span class="field-label">Assessment date</span><b>27 Nov 2026</b></div></section>`;
}
function emptyPrompt() {
  return `<section class="card pad"><h2>Import the product records</h2><p>Choose the organizer’s event ZIP in the evidence workspace to populate this view.</p><a class="button white" href="#evidence">Open evidence workspace</a></section>`;
}
function impact() {
  const change = state.changes[0];
  if (!change) return "";
  return `<section class="card pad" data-testid="impact"><h2>Evidence change impact</h2><p>${esc(readableDate(change.at))} · The previous decisions remain in the review history.</p>${change.items.map((i) => `<div class="impact"><b>${esc(i.label)}</b><p>${esc(display(i.before))} → ${esc(display(i.after))}</p>${i.id.startsWith("origin/") ? "<p>Review this input to update its map entry and the reviewed-origin count.</p>" : ""}${i.field ? `<p>Buyer field: ${esc(Vault.fields[i.field])}. ${i.wasPublished ? "The published version is frozen until you approve and republish." : "Select and publish the field to share the change."}</p>` : ""}${button("Review change", `data-claim="${esc(i.id)}"`)}</div>`).join("")}</section>`;
}
function stagePanel() {
  return state.staged.length
    ? `<section class="notice"><div>${icon("file", 18)}<span><b>Additional supplier evidence ready.</b> Inspect the effect of importing the reserved document.</span></div>${state.staged.map((s) => button("Import supplier declaration", `data-stage="${s.document.id}" ${busy ? "disabled" : ""}`)).join("")}</section>`
    : "";
}
function trackPage() {
  if (!model.parts.length) return emptyPrompt();
  const total = model.parts.reduce((s, p) => s + (p.amount ?? 0), 0);
  const hasMissing = model.parts.some((p) => p.amount == null);
  const sums = new Map();
  for (const p of reviewedParts())
    if (p.amount != null) {
      const c = model.byId["origin/" + p.id].effective;
      sums.set(c, (sums.get(c) || 0) + p.amount);
    }
  return `<div class="flow">${impact()}<section class="card"><div class="table-head"><div><h2>Released bill of materials</h2><p>Reviewed coverage applies to evidence for received inputs. A finished unit still needs a job-to-lot link.</p></div></div><div class="table-scroll"><table><thead><tr><th>Input / identifier</th><th>Qty</th><th>Supplier</th><th>Material origin</th><th>Standard input value</th><th>Certificate / review</th></tr></thead><tbody>${model.parts
    .map((p) => {
      const c = model.byId["origin/" + p.id];
      return `<tr><td><button class="table-link" data-claim="${esc(c.id)}">${esc(p.name)}</button><small class="cell-note">${esc(p.id)}</small></td><td>${esc(p.quantity ?? "Unknown")} ${esc(p.unit)}</td><td>${esc(p.supplier || "Unknown")}</td><td>${esc(c.effective || p.origin || "Unknown")}${p.origin && !c.accepted ? '<small class="cell-note">Proposed</small>' : ""}</td><td>${p.amount == null ? "Unknown" : esc(p.currency) + " " + p.amount.toFixed(2)}</td><td>${badge(c.status)}<small class="cell-note">${esc(p.certificateStatus)}</small></td></tr>`;
    })
    .join(
      "",
    )}</tbody></table></div></section><section class="card pad"><h2>Standard material value by reviewed origin</h2><p>Extended BOM values per finished mount total <b>CAD ${total.toFixed(2)}</b>${hasMissing ? " (partial)" : ""}. ${reviewedParts().length} of ${model.parts.length} inputs have a reviewed material origin.</p>${[...sums].map(([c, n]) => `<p>${esc(c)} · CAD ${n.toFixed(2)}</p>`).join("")}<p>Unassigned or unreviewed value · CAD ${(total - [...sums.values()].reduce((a, b) => a + b, 0)).toFixed(2)}. The drawing, standard costs and receipt evidence do not establish shipment-specific RVC, Canadian content or eligibility. Confirm the HS classification, applicable rule, valuation basis and consumed lots.</p></section></div>`;
}
let productMap,
  productMapRevision = 0,
  navigationVersion = 0,
  fitNextMap = false;
const mapGeography = () =>
  import("./product-map/geography.js?v=journey-20261129");
const mapLoading = () =>
  '<div class="card map-loading" role="status"><span class="loading-orbit" aria-hidden="true"></span>Preparing the Product Map…</div>';
function openImportedMap(overview) {
  mapMode = overview.mode;
  mapModeChosen = true;
  mapSelection = null;
  fitNextMap = overview.locations > 0;
  goToWorkspace("map");
}
function mapPage() {
  const { context, parts } = model;
  const hasFreight =
    parts.length ||
    context.shipments.length ||
    context.freight?.byGood.get(context.productId)?.lines.length;
  const map =
    view === "map" && mapMode === "trade"
      ? tradeMapPanel(true)
      : `<div id="product-map">${mapLoading()}</div>`;
  const reviewCount = parts.length - reviewedParts().length;
  const importIssues = setupImportIssues();
  const next =
    view === "map"
      ? `<section class="card map-journey" aria-label="Map next steps">
    <p>${fitNextMap ? "Imported records saved. " : ""}${reviewCount ? `${reviewCount} inputs still need an origin review. ` : ""}${importIssues ? "Some files need attention in import results." : "Select a map location or list entry to inspect its evidence."}</p>
    <div>
      <a class="button primary" href="${reviewCount ? "#tracker" : "#evidence"}">${reviewCount ? "Review input origins" : "Review evidence"}</a>
      ${button(mockWorkspace ? "View sample records" : "Import or review files", `data-action="setup-back" ${busy ? "disabled" : ""}`)}
      ${!state.setup.complete && usableEvidence(model) ? button("Choose dashboard layout", `data-action="setup-next" ${busy ? "disabled" : ""}`) : ""}
    </div>
  </section>`
      : "";
  return next + map + (hasFreight ? freightPanel(context) : "");
}
function changeProductMapMode(mode) {
  mapModeChosen = true;
  if (mapMode === mode) return;
  mapMode = mode;
  mapSelection = null;
  render(`[data-map-mode="${mode}"]`);
}
function bindProductMap(restoreControl) {
  const revision = productMapRevision;
  const root = el("product-map");
  Promise.all([
    import("./product-map/index.js?v=journey-20261129"),
    mapGeography(),
  ])
    .then(([{ mount }, { workspaceMapOverview }]) => {
      if (revision !== productMapRevision || !root.isConnected) return;
      if (view === "map" && !mapModeChosen) {
        mapMode = workspaceMapOverview(model, destinationId).mode;
        mapModeChosen = true;
      }
      productMap = mount(root, {
        model,
        mode: mapMode === "trade" ? "origins" : mapMode,
        destinationId,
        selection: mapSelection,
        fitOnMount: view === "map" && fitNextMap,
        showLayers: view === "map",
        icon,
        select: (id) => {
          mapSelection = id;
        },
        openEvidence: openMapEvidence,
        openFreight: focusFreightGood,
        changeMode: changeProductMapMode,
        changeDestination: (id) => {
          destinationId = id;
          render("#destination");
        },
      });
      fitNextMap = false;
      if (restoreControl)
        root.querySelector(restoreControl)?.focus({ preventScroll: true });
    })
    .catch(() => {
      if (!root.isConnected) return;
      renderMapListFallback(root);
    });
}
function renderMapListFallback(root) {
  const context = model.context;
  const activeMode =
    !mapModeChosen && !reviewedParts().length && context.shipments.length
      ? "shipping"
      : mapMode === "trade"
        ? "origins"
        : mapMode;
  const dispatches = context.shipments.filter(
    (s) => !destinationId || s.destinationId === destinationId,
  );
  const records =
    activeMode === "origins"
      ? model.parts.map((p) => ({
          id: `origin/${p.id}`,
          name: `${p.name} · ${model.byId["origin/" + p.id]?.effective || "Origin unresolved"}`,
        }))
      : [...dispatches, ...context.purchases].map((s) => ({
          id: `shipment/${s.id}`,
          name: `${s.from || "Dispatch point unknown"} to ${s.to || "Destination unknown"}`,
        }));
  if (context.assembly?.city || context.assembly?.refs?.length)
    records.push({ id: "assembly", name: "Assembly evidence" });
  if (context.destinations.some((d) => d.id === destinationId))
    records.push({ id: "buyer", name: "Buyer location" });
  root.innerHTML = `<section class="card pad"><h2>Product Map locations</h2><p role="status">The globe could not load. Use the record list or retry the map.</p><div class="import-actions">${button("Component origins", 'data-fallback-mode="origins"')}${button("Evidenced shipments", 'data-fallback-mode="shipping"')}${button("Retry map", 'data-action="retry-map"')}<label>Buyer destination <select id="fallback-destination"></select></label></div><label>Search locations <input type="search"></label><div class="map-fallback-rows">${records.length ? records.map((r) => button(r.name, `data-record="${esc(r.id)}"`)).join("") : '<p>No records in this view. <a href="#evidence">Review evidence</a>.</p>'}</div></section>`;
  const select = root.querySelector("select");
  for (const d of context.destinations)
    select.add(
      new Option(
        `${d.city}, ${d.country}`,
        d.id,
        false,
        d.id === destinationId,
      ),
    );
  if (!select.options.length) select.add(new Option("Unknown", ""));
  select.onchange = () => {
    destinationId = select.value;
    renderMapListFallback(root);
    root.querySelector("select").focus();
  };
  for (const control of root.querySelectorAll("[data-fallback-mode]")) {
    const mode = control.dataset.fallbackMode;
    control.setAttribute("aria-pressed", String(mode === activeMode));
    control.onclick = () => {
      mapModeChosen = true;
      mapMode = mode;
      mapSelection = null;
      renderMapListFallback(root);
      root.querySelector(`[data-fallback-mode="${mode}"]`).focus();
    };
  }
  root.querySelector("input").oninput = (event) => {
    const query = event.target.value.trim().toLowerCase();
    for (const row of root.querySelectorAll("[data-record]"))
      row.style.display = row.textContent.toLowerCase().includes(query)
        ? ""
        : "none";
  };
}
function render(restoreMapControl) {
  productMapRevision++;
  productMap?.destroy();
  productMap = null;
  destroyTradeMap();
  const descriptions = {
    dashboard: "Review your imported product evidence in the layout you chose.",
    setup: "Import product records and choose a layout for your workspace.",
    tracker:
      "Trace each released input to a supplier, standard value and origin record.",
    updates:
      "Check public trade updates against your private product and shipment evidence.",
    map: "Follow reviewed material origins and documented shipments to the buyer.",
    passport: "Choose which approved product details to share with buyers.",
  };
  const pages = {
    setup: setupPage,
    dashboard: dashboardPage,
    evidence: evidencePage,
    tracker: trackPage,
    updates: tradePage,
    map: mapPage,
    passport: passportPage,
  };
  const openEvidenceSections =
    view === "evidence"
      ? [...document.querySelectorAll(".evidence-secondary[open]")].map(
          (section) => section.id,
        )
      : [];
  document.title = `${titles[view]} · Traceway`;
  el("shell").innerHTML =
    `${sidebar()}<div class="app-body"><header class="topbar"><button class="mobile-menu square" aria-label="Toggle navigation" aria-controls="workspace-sidebar" aria-expanded="${navOpen}" data-action="menu">${icon("menu")}</button><div class="crumbs">Workspace ${icon("chev", 12)} ${titles[view]}</div><span class="private-status">${icon("lock", 14)}Private on this device</span><button type="button" class="theme-toggle" data-theme-toggle aria-label="Switch between light and dark mode"></button></header><main id="main" tabindex="-1">${mockWorkspace && view !== "evidence" ? '<aside class="sample-notice" aria-label="Fictional sample"><div><strong>Fictional sample workspace</strong><span>Example company records and simulated trade measures.</span></div><a href="/dashboard">Open real workspace</a></aside>' : ""}${view === "evidence" ? evidenceHeading() : `<div class="page-heading"><div><h1 tabindex="-1">${titles[view]}</h1><p>${descriptions[view]}</p></div></div>`}${["setup", "dashboard", "updates", "passport", "evidence"].includes(view) ? "" : summary()}${pages[view]()}</main></div>`;
  for (const id of openEvidenceSections) el(id).open = true;
  if (el("product-map")) bindProductMap(restoreMapControl);
  if (el("trade-globe")) mountTradeMap(restoreMapControl);
  if (view === "setup") setupDropArea();
  connectTrade();
}
function dialog(
  title,
  content,
  sidePanel = false,
  trigger = document.activeElement,
) {
  const d = el("modal");
  const opening = !d.open;
  if (opening) {
    lastTrigger = trigger;
    if (sidePanel)
      evidenceRestore = {
        claim: lastTrigger?.dataset.claim,
        scroll: window.scrollY,
      };
  }
  d.toggleAttribute("data-evidence-panel", sidePanel);
  d.innerHTML = `<div class="modal-cap"><b>${esc(title)}</b>${button("Close", 'data-action="close"')}</div><div class="modal-body">${content}</div>`;
  d.setAttribute("aria-label", title);
  if (opening) d.showModal();
  else if (sidePanel)
    d.querySelector('[data-action="close"]').focus({ preventScroll: true });
  d.scrollTop = 0;
}
function releaseUrl() {
  if (modalUrl) {
    URL.revokeObjectURL(modalUrl);
    modalUrl = null;
  }
}
el("modal").addEventListener("close", () => {
  active = null;
  releaseUrl();
  const restore = evidenceRestore;
  evidenceRestore = null;
  if (restore && view === "evidence") {
    const control = lastTrigger?.isConnected
      ? lastTrigger
      : (restore.claim &&
          document.querySelector(
            `.evidence-table [data-claim="${CSS.escape(restore.claim)}"]`,
          )) ||
        document.querySelector('.evidence-filters [aria-pressed="true"]') ||
        el("evidence-queue-title");
    control?.focus({ preventScroll: true });
    window.scrollTo({ top: restore.scroll, behavior: "instant" });
    if (
      control &&
      (control.getBoundingClientRect().bottom < 0 ||
        control.getBoundingClientRect().top > innerHeight)
    )
      control.scrollIntoView({ block: "nearest" });
  } else if (lastTrigger?.isConnected) lastTrigger.focus();
  lastTrigger = null;
});
el("modal").addEventListener("keydown", (event) => {
  const panel = event.currentTarget;
  if (event.key !== "Tab" || !panel.hasAttribute("data-evidence-panel")) return;
  const controls = [
    ...panel.querySelectorAll(
      "button:enabled, a[href], input:enabled, summary",
    ),
  ].filter((control) => control.getClientRects().length);
  const edge = event.shiftKey ? controls[0] : controls.at(-1);
  if (document.activeElement !== edge) return;
  event.preventDefault();
  (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
});
function showClaim(id, trigger) {
  const c = model.byId[id];
  if (!c) return;
  active = { id, signature: c.signature };
  const part = model.parts.find((p) => p.id === c.component);
  const refs = part ? part.refs : c.refs;
  const missing =
    c.value == null ||
    !c.refs.length ||
    (view === "evidence" &&
      !c.refs.some((ref) => sourceIndex.has(ref.sourceId)));
  const history = c.history.length
    ? `<details><summary>Review history · ${c.history.length}</summary>${c.history.map((d) => `<p>${esc(readableDate(d.at))} · ${esc(d.status)} · ${esc(display(d.value))}${d.reason ? " · " + esc(d.reason) : ""}</p>`).join("")}</details>`
    : "";
  const form = `<form id="decision" aria-label="Review decision"><label>Reviewed value<input id="review-value" value="${esc(display(c.effective ?? c.value))}" ${missing ? "disabled" : ""}></label><label>Reviewer note<input id="reason" aria-describedby="review-guidance"></label><p id="review-guidance">Add a note when correcting a value.</p><div class="import-actions">${button("Leave unresolved", 'type="button" data-action="defer"')}${button("Approve claim", 'type="submit" ' + (missing ? "disabled" : ""), "primary")}</div><p role="alert" id="review-error"></p><p role="status" id="review-pending"></p></form>`;
  if (view === "evidence") {
    releaseUrl();
    dialog(
      evidenceFact(c).title,
      evidenceFinding(c, part, history, form),
      true,
      trigger,
    );
    return;
  }
  dialog(
    c.label,
    `<div class="dialog-title">${badge(c.status)}<span>Private claim review</span></div><h2>${esc(c.label)}</h2><p><b>Proposed value</b> ${esc(display(c.value))}</p>${part ? `<p>${esc(part.id)} · ${esc(part.quantity)} ${esc(part.unit)} per mount · ${esc(part.supplier || "Supplier unresolved")}</p><p>${esc(part.certificateStatus)}. ${esc(part.scope)}</p>${part.issues.map((x) => `<p class="issue">${esc(x)}</p>`).join("")}` : ""}${c.issue ? `<p class="issue">${esc(c.issue)}</p>` : ""}<h3>Supporting evidence</h3>${refsMarkup(refs)}${history}${form}`,
  );
}
function sourceView(id, locator, trigger) {
  const s = sourceIndex.get(id);
  if (!s) return;
  releaseUrl();
  const d = s.document;
  const sidePanel = view === "evidence";
  const locatedPage = d.pages.find((p) => p.locator === locator);
  const page = locatedPage || (!sidePanel || !locator ? d.pages[0] : null);
  let hasLocatedRow = false;
  let sheetRows = "",
    sheetText = "";
  if (d.sheets?.length) {
    const rowNum = Number((locator || "").match(/row (\d+)/i)?.[1]);
    const sheet =
      d.sheets.find((sh) => locator?.startsWith(sh.name + " ·")) || d.sheets[0];
    const selected = rowNum
      ? sheet.rows.filter((r) => r.row === rowNum)
      : sheet.rows.slice(0, 15);
    hasLocatedRow = !!(
      rowNum &&
      selected.length &&
      locator?.startsWith(sheet.name + " ·")
    );
    sheetText = selected.map((r) => `Row ${r.row}: ${r.cells.join(" | ")}`).join("\n");
    sheetRows = `<h3>${esc(sheet.name)}</h3><div class="table-scroll"><table>${selected.map((r) => `<tr><th>Row ${r.row}</th>${r.cells.map((v) => `<td>${esc(v)}</td>`).join("")}</tr>`).join("")}</table></div>`;
  }
  if (s.blob)
    modalUrl = URL.createObjectURL(
      new Blob([s.blob], {
        type: d.kind === "pdf" ? "application/pdf" : "application/octet-stream",
      }),
    );
  const fileLink = s.blob
    ? d.kind === "pdf"
      ? `<a class="button white" href="${modalUrl}#page=${Number((locator || "").match(/\d+/)?.[0] || 1)}" target="_blank" rel="noopener">Open original PDF</a>`
      : `<a class="button white" href="${modalUrl}" download="${esc(d.name)}">Download original</a>`
    : "";
  const web =
    d.kind === "website" &&
    /^https:\/\/avonbrook\.fabieworks\.com\//.test(d.url);
  const availability = sidePanel
    ? `${!fileLink && !web ? "<p>An original file or website link is unavailable in this workspace.</p>" : ""}${locator && !locatedPage && !hasLocatedRow ? "<p>The captured excerpt for this location is unavailable.</p>" : ""}`
    : "";
  dialog(
    "Source record",
    `<h2>${esc(d.name)}</h2><p>${esc(locator || page?.locator || "Workbook")} · ${mockWorkspace ? "sample source" : "private source"}</p><div class="import-actions">${fileLink}${web ? `<a class="button white" href="${esc(d.url)}" rel="noopener" target="_blank">Open source website</a>` : ""}${active ? button("Back to claim", `data-claim="${esc(active.id)}"`) : ""}</div>${web ? `<p>${esc(d.captureMode)} · ${esc(readableDate(d.capturedAt))}</p>` : ""}${(d.warnings || []).map((w) => `<p class="issue">${esc(w)}</p>`).join("")}${availability}${sheetRows}${sheetRows && sheetText ? (window.TracewayTranslate?.block(sheetText, { preformatted: true }) || "") : ""}${page ? `<h3>${esc(page.locator)}</h3><pre class="raw">${esc(page.text)}</pre>${(window.TracewayTranslate?.block(page.text, { preformatted: true }) || "")}` : ""}`,
    sidePanel,
    trigger,
  );
}
function openMapEvidence(id) {
  if (model.byId[id]) {
    showClaim(id);
    return;
  }
  const ctx = model.context;
  if (id === "assembly" || id === "buyer") {
    const point =
      id === "assembly"
        ? ctx.assembly
        : ctx.destinations.find((d) => d.id === destinationId);
    dialog(
      id === "assembly" ? "Assembly evidence" : "Buyer destination",
      `<h2>${esc(point?.city || "Unknown")}, ${esc(point?.country || "Unknown")}</h2>${refsMarkup(point?.refs)}`,
    );
    return;
  }
  const s = [...ctx.shipments, ...ctx.purchases].find(
    (x) => "shipment/" + x.id === id,
  );
  if (s) {
    const itemized = ctx.freight?.byShipment.get(s.id);
    const scope =
      itemized && s.quantity != null
        ? `${s.quantity} units of ${ctx.productId} on this dispatch.`
        : s.allocation;
    dialog(
      "Documented shipment",
      `<h2>${esc(s.from || "Dispatch point unknown")} → ${esc(s.to || "Destination unknown")}</h2><p>${esc(s.date)} · ${esc(s.carrier || "Carrier unknown")} · ${esc(s.mode)}</p><p>${esc(scope)}</p><p>${s.base == null ? "Shipment-wide freight total and fees are unknown." : esc(freightAmount(s.currency, s.base)) + " invoiced transport charge. Additional fees unknown."} Transit and quote date are unknown.</p>${itemized ? `<h3>Itemized freight</h3><ul class="freight-records">${itemized.lines.map((line) => freightLineMarkup(line)).join("")}</ul>` : ""}${refsMarkup(s.refs)}`,
    );
  }
}
let savingReview = false;
async function saveReview(status) {
  const form = el("decision");
  if (!active || !form || savingReview) return;
  const { id, signature } = active;
  const c = model.byId[id];
  const input = el("review-value");
  if (status === "Approved" && input.disabled) return;
  const value = status === "Approved" ? input.value.trim() : c.value;
  const note = el("reason").value;
  const controls = [...form.querySelectorAll("button:not(:disabled)")];
  const submitter = document.activeElement;
  const error = el("review-error");
  const pending = el("review-pending");
  savingReview = true;
  controls.forEach((control) => (control.disabled = true));
  error.textContent = "";
  pending.textContent = "Saving review…";
  try {
    if (status === "Approved" && !value) throw Error("Enter a reviewed value.");
    await mutate((s) => Vault.review(s, id, signature, status, value, note));
    if (form.isConnected && el("modal").open) el("modal").close();
    notify(
      status === "Approved" ? "Claim approved." : "Claim left unresolved.",
    );
  } catch (e) {
    if (form.isConnected)
      error.textContent = `Review could not be saved. ${e.message || "Try again."}`;
  } finally {
    savingReview = false;
    controls.forEach((control) => (control.disabled = false));
    pending.textContent = "";
    if (
      form.isConnected &&
      el("modal").open &&
      error.textContent &&
      submitter?.isConnected
    )
      submitter.focus({ preventScroll: true });
  }
}
function progressText(s) {
  progress = s;
  if (el("import-progress")) el("import-progress").textContent = s;
}
async function importWorkflow(files, websiteOnly = false) {
  if (busy || (!websiteOnly && !files.length)) return;
  busy = true;
  evidenceImportError = "";
  progress = "Opening private sources…";
  render();
  try {
    const result = websiteOnly
      ? { received: [], staged: [], rejected: [], skipped: 0 }
      : await Imports.readFiles(files, progressText);
    if (websiteOnly || result.archiveSources) {
      try {
        const docs = await loadAvonbrookWebsite();
        result.received.push(
          ...docs.map((document) => ({ document, blob: null })),
        );
      } catch (e) {
        result.rejected.push({
          name: "Public Avonbrook website",
          reason: e.message,
        });
      }
    }
    await mutate((s) => {
      Vault.recordImport(s, result.received, result.staged);
      Object.assign(s.imports[0], {
        rejected: result.rejected,
        skipped: result.skipped,
      });
    });
    progress =
      result.received.length || result.staged.length
        ? "Import complete. Inspect the source-linked findings and the Product Map."
        : "No records were imported. Review the file results in Import history.";
    if (view !== "evidence") notify("Private import complete.");
  } catch (e) {
    progress = "Import interrupted · " + e.message;
    evidenceImportError = `Import could not finish. ${e.message || "Choose a file and try again."}`;
  } finally {
    busy = false;
    render();
    if (view === "evidence")
      el("import-progress")?.focus({ preventScroll: true });
  }
}
async function importStaged(id) {
  if (busy) return;
  busy = true;
  evidenceImportError = "";
  progress = "Importing supplier declaration…";
  render();
  try {
    await mutate((s) => {
      const item = s.staged.find((entry) => entry.document.id === id);
      if (!item) throw Error("This declaration was already imported.");
      Vault.recordImport(s, [item]);
    });
    progress = "Import complete. Review the affected findings.";
    if (view !== "evidence") notify("Supplier evidence imported.");
  } catch (e) {
    evidenceImportError = `Supplier declaration could not be imported. ${e.message || "Try again."}`;
    if (view !== "evidence") notify(evidenceImportError);
  } finally {
    busy = false;
    render();
    if (view === "evidence")
      el("import-progress")?.focus({ preventScroll: true });
  }
}
function exportFile(payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2) + "\n"], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob),
    a = document.createElement("a");
  a.href = url;
  a.download = payload.sample
    ? "traceway-fictional-passport.json"
    : "avonbrook-approved-passport.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
async function action(b) {
  const d = b.dataset;
  if (d.action?.startsWith("setup-")) return setupAction(d.action, d.fileId);
  if (d.action?.startsWith("trade-")) return tradeAction(d);
  if (d.claim) return showClaim(d.claim, b);
  if (d.source) return sourceView(d.source, d.locator, b);
  if (d.freightShipment)
    return openMapEvidence("shipment/" + d.freightShipment);
  if (d.record)
    return productMap?.select(d.record) || openMapEvidence(d.record);
  if (d.stage) return importStaged(d.stage);
  if (Object.hasOwn(evidenceFilters, d.evidenceFilter) && view === "evidence") {
    evidenceFilter = d.evidenceFilter;
    evidenceAffected = null;
    render();
    document.querySelector('.evidence-filters [aria-pressed="true"]').focus();
    return;
  }
  switch (d.action) {
    case "tracey-open":
      return openTracey(b);
    case "tracey-show":
      setTraceyHidden(false);
      if (navOpen) document.querySelector('[data-action="menu"]').click();
      el("tracey-companion").querySelector(".tracey-launch").focus({ preventScroll: true });
      break;
    case "sign-out": {
      b.disabled = true;
      try {
        const result = await TracewaySession.post("logout");
        if (!result.ok) throw Error("Could not sign out. Try again.");
        location.replace("/");
      } catch (error) {
        b.disabled = false;
        throw error;
      }
      break;
    }
    case "web":
      return importWorkflow([], true);
    case "evidence-library": {
      const library = el("evidence-library");
      library.open = true;
      library.querySelector("summary").focus();
      library.scrollIntoView({ block: "start" });
      break;
    }
    case "evidence-affected": {
      const history = state.imports[Number(d.importIndex ?? 0)];
      const ids = evidenceAffectedIds(history);
      if (!ids.length) break;
      const items =
        state.changes.find((change) => change.at === history.at)?.items || [];
      evidenceAffected = { ids, items };
      render();
      el("evidence-queue-title").focus();
      el("evidence-queue-title").scrollIntoView({ block: "nearest" });
      break;
    }
    case "choose":
      el("raw-files").click();
      break;
    case "retry-map":
      location.reload();
      break;
    case "close":
      el("modal").close();
      break;
    case "menu": {
      navOpen = !navOpen;
      const sidebar = el("workspace-sidebar");
      sidebar.classList.toggle("expanded", navOpen);
      b.setAttribute("aria-expanded", String(navOpen));
      if (navOpen) sidebar.querySelector("nav a")?.focus();
      break;
    }
    case "defer":
      return saveReview("Deferred");
    case "publish":
      return publishPassport();
    case "buyer":
      return previewPassport();
    case "export":
      exportFile(PassportFormat.project(latest().payload));
      notify("Approved snapshot exported.");
      break;
  }
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (b && !b.disabled) action(b).catch((err) => notify(err.message));
});
document.addEventListener("keydown", (e) => {
  if (
    e.key !== "Escape" ||
    !navOpen ||
    !e.target.closest?.('#workspace-sidebar,[data-action="menu"]')
  )
    return;
  const menu = document.querySelector('[data-action="menu"]');
  if (!menu?.getClientRects().length) return;
  menu.click();
  menu.focus();
});
document.addEventListener("submit", (e) => {
  if (e.target.id === "decision") {
    e.preventDefault();
    saveReview("Approved");
  }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.id === "setup-files")
    queueSetupFiles([...t.files]).catch((err) => notify(err.message));
  if (t.name === "dashboard-layout" && knownLayout(t.value))
    saveLayoutChoice(t.value);
  if (t.id === "raw-files") importWorkflow([...t.files]);
  if (t.dataset.share) changePassportField(t);
});
function resolveView() {
  const requested = TracewaySession.knownView(location.hash.slice(1));
  const saved = state.setup.complete && knownLayout(state.setup.layout);
  if (!requested && mockWorkspace) return "updates";
  if (!requested || requested === "dashboard")
    return saved ? "dashboard" : "setup";
  return requested;
}
function changeView() {
  navigationVersion++;
  view = resolveView();
  navOpen = false;
  if (el("modal").open) el("modal").close();
  render();
  el("main")?.querySelector("h1")?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function goToWorkspace(destination) {
  if (location.hash !== "#" + destination)
    history.pushState(null, "", "#" + destination);
  changeView();
}
window.addEventListener("hashchange", () => {
  if (workspaceKey) changeView();
});
document.querySelector(".skip").addEventListener("click", (e) => {
  e.preventDefault();
  el("main").focus();
});
async function verifyAccess() {
  try {
    const session = await TracewaySession.get();
    if (session.authenticated && session.workspace) {
      if (!workspaceKey || workspaceKey === session.workspace) return session;
      el("shell").textContent = "Opening current workspace…";
      if (el("modal").open) el("modal").close();
      location.replace(mockWorkspace ? "/sample" : "/dashboard");
      return null;
    }
  } catch {
    // A previously authenticated view must revalidate before reading the vault.
  }
  location.replace(
    mockWorkspace
      ? "/login?sample=1" +
          (TracewaySession.knownView(location.hash.slice(1))
            ? location.hash
            : "")
      : TracewaySession.loginPath(view, location.pathname === "/"),
  );
  return null;
}
window.addEventListener("focus", async () => {
  if (!workspaceKey || !(await verifyAccess())) return;
  if (!busy && !el("modal").open) {
    const fresh = await Vault.read();
    if (fresh.sequence !== state.sequence) {
      adopt(fresh);
      render();
    }
  }
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) verifyAccess();
});
async function startWorkspace() {
  const session = await verifyAccess();
  if (!session) return;
  try {
    const key = mockWorkspace
      ? session.workspace + ":sample-v1"
      : session.workspace;
    await Vault.openWorkspace(key, session.migrateLegacy && !mockWorkspace);
    const stored = await Vault.read();
    adopt(
      mockWorkspace && MockWorkspace.needsSeed(stored)
        ? await Vault.change(MockWorkspace.seed)
        : stored,
    );
    if (mockWorkspace) tradeFeed = MockWorkspace.feed();
    workspaceKey = session.workspace;
    readTraceyVisibility();
    view = resolveView();
    if (
      !mockWorkspace &&
      new URLSearchParams(location.search).get("legacy") === "1"
    ) {
      history.replaceState(null, "", `/#${view}`);
    }
    render();
    mountTraceyCompanion();
  } catch {
    el("shell").textContent =
      "Private browser storage is unavailable. Use a browser profile with IndexedDB enabled.";
  }
}
startWorkspace();
function focusFreightGood(id) {
  const row = document.querySelector(`[data-freight-good="${CSS.escape(id)}"]`);
  row?.focus({ preventScroll: true });
  row?.scrollIntoView({ block: "nearest" });
}
function freightLineMarkup(line, showAmount = true) {
  const quantity =
    line.quantity > 0 ? line.quantity.toLocaleString("en-CA") : "";
  const pluralUnits = {
    mount: "mounts",
    pad: "pads",
    kit: "kits",
    set: "sets",
  };
  const unit =
    line.quantity !== 1 && Object.hasOwn(pluralUnits, line.unit)
      ? pluralUnits[line.unit]
      : line.unit || "units";
  const perUnit =
    quantity && line.unit
      ? ` · ${freightAmount(line.currency, line.amount / line.quantity)} per ${line.unit}`
      : "";
  return `<li><div>${showAmount ? `<b>${esc(freightAmount(line.currency, line.amount))}</b>` : ""}${quantity ? `<small>${esc(quantity)} ${esc(unit)}${esc(perUnit)}</small>` : ""}${line.route ? `<small>${esc(line.route)}</small>` : ""}</div>${button("Source " + line.id, `data-source="${esc(line.ref.sourceId)}" data-locator="${esc(line.ref.locator)}"`, "freight-link")}</li>`;
}
function freightRecordMarkup(s, ctx) {
  const itemized = ctx.freight?.byShipment.get(s.id);
  const amount =
    s.base != null
      ? freightAmount(s.currency, s.base) + " · shared purchase invoice"
      : itemized?.summary || "Freight amount unknown";
  return `<li><div><b>${esc(s.from || "Dispatch point unknown")} → ${esc(s.to || "Destination unknown")}</b><small>${esc([s.date, amount].filter(Boolean).join(" · "))}</small></div>${button("Shipment " + s.id, `data-freight-shipment="${esc(s.id)}"`, "freight-link")}</li>`;
}
function freightPanel(ctx) {
  const records = [...ctx.shipments, ...ctx.purchases];
  const sharedTotal = freightTotals(
    records
      .filter((s) => s.base != null)
      .map((s) => ({ currency: s.currency, amount: s.base })),
  );
  const goods = [...(ctx.freight?.byGood.values() || [])];
  return `<section class="card pad freight-panel" aria-labelledby="product-freight">
    <h2 id="product-freight">Shipping costs by good</h2>
    <p>${mockWorkspace ? "Fictional sample rates. " : ""}Per-unit rates use the quantity on the same charge. Shared invoice amounts are listed with their shipments.</p>
    <div class="freight-goods">${goods
      .map(
        (
          good,
        ) => `<article class="freight-good" data-freight-good="${esc(good.id)}" tabindex="-1">
      <header><h3>${esc(good.name)}</h3><small>${esc(good.id)}</small></header>
      <strong class="freight-total">${esc(good.summary)}</strong>
      ${good.conflicting ? "<p>Records disagree on one or more charges. Check the supplied freight statement.</p>" : ""}
      ${
        good.lines.length || good.shipments.length
          ? `<ul class="freight-records">${good.lines.map((line) => freightLineMarkup(line, good.lines.length > 1)).join("")}${good.shipments
              .filter(
                (s) =>
                  !good.lines.some((line) => line.shipmentId === s.id) ||
                  s.base != null,
              )
              .map((s) => freightRecordMarkup(s, ctx))
              .join("")}</ul>`
          : ""
      }
    </article>`,
      )
      .join("")}</div>
    ${records.length ? `<details><summary>All shipment records</summary><ul class="freight-records">${records.map((s) => freightRecordMarkup(s, ctx)).join("")}</ul></details>` : ""}
    <p data-testid="freight">${sharedTotal ? `Shared purchase freight on file · ${esc(sharedTotal)} before tax. Each shared invoice is counted once.` : "No shared purchase freight on file."}</p>
  </section>`;
}
