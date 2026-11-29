"use strict";

let tradeMap;
let tradeMapNotice = "";
let tradeMapSignature;
let focusTradeNotice = false;
let tradeMapRevision = 0;

function tradeMapPanel(standalone = false) {
  return `<section class="card trade-map-panel" aria-labelledby="trade-map-heading">
    <div class="trade-map-header">
      <div><h2 id="trade-map-heading">Trade impact map</h2>
      <p>Follow linked shipments and origins, or select a notice to see where it reaches.</p></div>
      ${standalone ? '<a class="button white" href="#updates">Open CUSMA Updates</a>' : button("Open in Product Map", 'data-action="trade-map-full"')}
    </div>
    <div class="trade-map-controls">
      <label for="trade-map-notice">Map by notice</label>
      <select id="trade-map-notice"><option value="">All updates in this view</option></select>
      <p id="trade-map-status" role="status"></p>
    </div>
    <div id="trade-globe"><p role="status">Loading trade impact map…</p></div>
  </section>`;
}

function selectedTradeMapEntries() {
  const all = tradeItems(
    tradeFixtures ? tradeFeed?.fixtures || [] : tradeFeed?.updates || [],
  );
  const visible = view === "map" ? all : filterTradeItems(all);
  const selected = tradeMapNotice && findTradeUpdate(tradeMapNotice);
  // A saved review can be opened even if that notice has left the current feed.
  const choices =
    selected && !visible.some(({ item }) => item.id === selected.id)
      ? [...visible, ...tradeItems([selected])]
      : visible;
  return {
    choices,
    shown: selected
      ? choices.filter(({ item }) => item.id === selected.id)
      : visible,
  };
}

function destroyTradeMap() {
  tradeMapRevision++;
  tradeMap?.destroy();
  tradeMap = null;
  tradeMapSignature = null;
}

function mountTradeMap(restoreControl) {
  const root = el("trade-globe");
  if (!root) return;
  const revision = tradeMapRevision;
  const filter = el("trade-map-notice");
  filter.addEventListener("change", () => {
    tradeMapNotice = filter.value;
    focusTradeNotice = !!tradeMapNotice;
    updateTradeMap();
  });

  import("./product-map/index.js?v=journey-20261129")
    .then(({ mount }) => {
      if (revision !== tradeMapRevision || !root.isConnected) return;
      tradeMap = mount(root, {
        model,
        mode: "trade",
        tradeCases: [],
        showLayers: view === "map",
        icon,
        select() {},
        openEvidence(id) {
          if (id.startsWith("destination/"))
            return tradeAction({
              action: "trade-destination",
              destination: id.slice("destination/".length),
            });
          openMapEvidence(id);
        },
        openNotice: openTradeNotice,
        changeMode: changeProductMapMode,
      });
      updateTradeMap();
      if (restoreControl)
        root.querySelector(restoreControl)?.focus({ preventScroll: true });
    })
    .catch(() => {
      if (revision !== tradeMapRevision || !root.isConnected) return;
      root.innerHTML = `<p class="trade-map-fallback" role="status">The globe is unavailable. Open the notice list to review locations and evidence.</p>
        ${view === "map" ? button("Return to component origins", 'data-action="trade-map-exit"') : ""}`;
    });
}

function updateTradeMap() {
  const filter = el("trade-map-notice");
  if (!filter || !tradeMap) return;
  const { choices, shown } = selectedTradeMapEntries();
  const options = choices.map(({ item }) => [item.id, item.title]);
  const current = [...filter.options]
    .slice(1)
    .map((option) => [option.value, option.text]);
  if (JSON.stringify(current) !== JSON.stringify(options)) {
    filter.replaceChildren(
      new Option("All updates in this view", ""),
      ...options.map(([id, title]) => new Option(title, id)),
    );
  }
  filter.value = tradeMapNotice;
  filter.disabled = choices.length === 0;

  const signature = JSON.stringify(
    shown.map(({ item, impact }) => [
      item.id,
      impact.priority,
      impact.records,
      item.scope,
      item.jurisdiction,
      item.title,
    ]),
  );
  if (signature !== tradeMapSignature) {
    const counts = tradeMap.setTradeCases(shown);
    const regions = `${counts.locations} mapped ${counts.locations === 1 ? "location" : "locations"}`;
    const missing = counts.unmapped
      ? ` · ${counts.unmapped} ${counts.unmapped === 1 ? "update has" : "updates have"} no mapped location`
      : "";
    el("trade-map-status").textContent = shown.length
      ? `${counts.mapped} of ${shown.length} updates on the map · ${regions}${missing}`
      : tradeFeed
        ? "No updates in this view. Choose another filter."
        : "Waiting for trade updates.";
    tradeMapSignature = signature;
  }
  if (focusTradeNotice) {
    tradeMap.focusTradeCase();
    focusTradeNotice = false;
  }
}

function viewTradeNoticeOnMap(id) {
  if (!findTradeUpdate(id)) return;
  tradeMapNotice = id;
  focusTradeNotice = true;
  updateTradeMap();
  el("trade-map-heading")?.scrollIntoView({
    block: "start",
    behavior: "instant",
  });
  el("trade-map-notice")?.focus({ preventScroll: true });
}

function openTradeNotice(id) {
  tradeSelection = id;
  if (view !== "updates") goToWorkspace("updates");
  else paintTrade(true);
  el("trade-detail-title")?.focus();
}
