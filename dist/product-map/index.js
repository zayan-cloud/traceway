import {
  adapt,
  layerData,
  tradeGeography,
} from "./geography.js?v=journey-20261129";
import { controller } from "./controller.js?v=journey-20261129";
const persistent = { term: "", tradeTerm: "", paused: false };
await new Promise((resolve, reject) => {
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = new URL("map.css?v=journey-20261129", import.meta.url);
  css.addEventListener("load", resolve);
  css.addEventListener("error", () =>
    reject(Error("Map stylesheet unavailable.")),
  );
  // Keep the ledger theme as the last stylesheet so its tokens win.
  const theme = document.head.querySelector('link[href*="theme.css"]');
  if (theme) theme.before(css);
  else document.head.append(css);
});
const create = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
};
const btn = (text, label = text) => {
  const b = create("button", null, text);
  b.type = "button";
  b.setAttribute("aria-label", label);
  return b;
};
const precision = (r) =>
  r.point
    ? `Approximate ${r.precision}-level marker${r.subtitle ? " · " + r.subtitle : ""}`
    : "No usable coordinates";
export function mount(root, options) {
  const { model, mode, destinationId, icon } = options;
  const isTrade = mode === "trade";
  const searchKey = isTrade ? "tradeTerm" : "term";
  let dataset = isTrade
    ? tradeGeography(model, options.tradeCases)
    : adapt(model, mode, destinationId);
  const hasRecords = () => dataset.records.length > 0;
  const layers =
    options.showLayers || !isTrade
      ? `<div class="pm-modes"><button type="button" data-map-mode="origins" aria-pressed="${mode === "origins"}">Component origins</button><button type="button" data-map-mode="shipping" aria-pressed="${mode === "shipping"}">Evidenced shipments</button>${options.showLayers ? `<button type="button" data-map-mode="trade" aria-pressed="${isTrade}">Trade impacts</button>` : ""}</div>`
      : "";
  const controllerAbort = new AbortController(),
    { signal } = controllerAbort;
  root.innerHTML = `<section class="pm-shell ${isTrade ? "pm-trade" : ""}" aria-label="${isTrade ? "Interactive trade map" : "Interactive Product Map"}">
  <div class="pm-toolbar"><div class="pm-search"><label for="map-search">${icon("pin", 17)} <span class="sr-only">Search map locations</span></label><input id="map-search" type="search" placeholder="${isTrade ? "Search locations or notices" : "Search locations or components"}" autocomplete="off" role="combobox" aria-autocomplete="list" aria-controls="pm-suggestions" aria-expanded="false"><div id="pm-suggestions" role="listbox" hidden></div></div>
  <div class="pm-filters" aria-label="Map filters">${layers}${isTrade ? "" : '<label class="pm-destination">Buyer destination<select id="destination" aria-label="Buyer destination"></select></label>'}</div></div>
  <div class="pm-body"><div class="pm-stage" tabindex="0" role="region" aria-label="Interactive globe" aria-describedby="pm-instructions">
    <p class="sr-only" id="pm-instructions">Select a marker to fly to its location. Drag or use the arrow keys to rotate. Pinch or use plus and minus to zoom. Home resets the view. All locations can also be selected from the results list.</p>
    <div class="pm-stars" aria-hidden="true"></div>
    <canvas aria-hidden="true" class="pm-sphere"></canvas><canvas aria-hidden="true" class="pm-chart"></canvas><canvas aria-hidden="true" class="pm-ink"></canvas>
    <svg class="pm-paths" aria-hidden="true"></svg><div class="pm-markers"></div>
    <p class="pm-map-loading" role="status">Preparing the globe…</p>
    <nav class="pm-crumbs" aria-label="Globe breadcrumb"></nav>
    <div class="pm-overlay"><div class="pm-overview"><span class="pm-kicker">${icon("globe", 15)} ${isTrade ? "CUSMA updates" : "Avonbrook supply network"}</span><h2>${isTrade ? "Explore trade<br><em>impacts</em>" : mode === "origins" ? "Trace component<br><em>origins</em>" : "Explore evidenced<br><em>shipments</em>"}</h2><p>${isTrade ? "Select a pin or shipment route to open related updates." : mode === "origins" ? "Reviewed input locations and conceptual routes to the buyer." : "Documented endpoints and illustrative physical routes."}</p>${hasRecords() || isTrade ? "" : '<a href="#evidence">Import evidence to plot locations</a>'}</div>
    <div class="pm-controls" aria-label="Globe controls"><button type="button" data-control="north" aria-label="Reset north" title="Reset north">${icon("compass", 20)}</button><div><button type="button" data-control="in" aria-label="Zoom in" title="Zoom in">+</button><button type="button" data-control="out" aria-label="Zoom out" title="Zoom out">−</button></div><button type="button" data-control="reset" aria-label="Reset map" title="Reset map">${icon("focus", 20)}</button><button type="button" data-control="fullscreen" aria-label="Fullscreen map" title="Fullscreen map">${icon("external", 17)}</button><button type="button" class="pm-pause" data-control="pause" aria-label="Pause map motion" aria-pressed="false" title="Pause map motion">Ⅱ</button></div></div>
    <aside class="pm-detail" aria-label="Selected location" hidden></aside>
    <div class="pm-footer"><div class="pm-legend">${isTrade ? '<span><i class="pm-legend-record"></i> Linked company record</span><span><i class="pm-legend-scope"></i> Notice geography only</span>' : `<span><i></i> ${mode === "origins" ? "Reviewed origin" : "Shipment endpoint"}</span><span><i></i> Assembly</span><span><i></i> Buyer</span>`}</div><div class="pm-credit"><a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer">Natural Earth</a><span> · </span><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap</a></div></div>
  </div></div>
  ${isTrade ? "" : '<div class="pm-map-tools"><p id="pm-coverage"></p><button type="button" class="button white" data-map-fit>Fit locations</button></div>'}
  <div class="pm-list"><div class="pm-list-title"><h2>${isTrade ? "Mapped locations" : mode === "origins" ? "Input origins" : "Physical shipments"}</h2><span id="pm-count" role="status"></span></div><div id="pm-list-rows"></div></div>
  <p class="sr-only" role="status" id="pm-status"></p>
 </section>`;
  const get = (selector) => root.querySelector(selector);
  const stage = get(".pm-stage"),
    shell = get(".pm-shell"),
    search = get("#map-search"),
    dest = get("#destination");
  const details = get(".pm-detail"),
    status = get("#pm-status"),
    matches = get("#pm-suggestions"),
    crumbs = get(".pm-crumbs");
  let selection = null,
    filtered,
    choice = -1,
    suggestionRows = [],
    preview = false,
    lastAnchor = null,
    trailState = null;
  for (const point of dataset.destinations)
    dest.add(
      new Option(
        `${point.city}, ${point.country}`,
        point.id,
        false,
        point.id === destinationId,
      ),
    );
  if (dest && !dest.options.length) {
    dest.add(new Option("Unknown", ""));
    dest.disabled = true;
  }
  dest?.addEventListener(
    "change",
    (e) => options.changeDestination(e.target.value),
    { signal },
  );
  get(".pm-modes")?.addEventListener(
    "click",
    (e) => {
      const mode = e.target.closest("[data-map-mode]")?.dataset.mapMode;
      if (mode) options.changeMode(mode);
    },
    { signal },
  );
  get(".pm-overlay").append(create("span", "pm-message"));
  const announce = (text) => {
    status.textContent = text;
    const message = get(".pm-message");
    if (message)
      message.textContent = /loading|unavailable/i.test(text) ? text : "";
  };
  const map = controller(stage, {
    status: announce,
    trail: breadcrumbs,
    select,
    cluster,
    reset,
    ready: () => {
      get(".pm-map-loading").hidden = true;
      stage.classList.add("pm-ready");
    },
    arrived: (level, name) =>
      announce(name ? `${level} view of ${name}.` : "World view."),
  });
  function breadcrumbs(trail, index, current) {
    const previous = trailState;
    trailState = { trail, index, current };
    const signature = (t, i) => t.map((s) => s.key).join("/") + ":" + i;
    if (
      previous &&
      signature(previous.trail, previous.index) === signature(trail, index)
    ) {
      markLevel();
      return;
    }
    const focused = crumbs.contains(document.activeElement)
      ? document.activeElement.dataset.index
      : null;
    crumbs.replaceChildren();
    if (index > 0) {
      const back = btn("‹", "Back one map level");
      back.dataset.index = "back";
      back.className = "pm-back";
      back.onclick = () => go(index - 1);
      crumbs.append(back);
    }
    trail.slice(0, index + 1).forEach(({ name }, i) => {
      const marker = trail[i].level === "Location";
      const b = btn(
        i === 0
          ? "World"
          : marker && trail[i - 1]?.name === name
            ? "Marker"
            : name,
        i === 0 ? "World view" : name + (marker ? " location" : ""),
      );
      b.dataset.index = i;

      b.onclick = () => go(i);
      crumbs.append(b);
    });
    markLevel();
    if (focused !== null)
      (
        crumbs.querySelector(`[data-index="${focused}"]`) ||
        crumbs.lastElementChild
      )?.focus({ preventScroll: true });
  }
  function markLevel() {
    const { trail, current, index } = trailState;
    const at = Math.min(
      index,
      Math.max(
        0,
        trail.findIndex((s) => s.key === current),
      ),
    );
    for (const b of crumbs.querySelectorAll("button[data-index]")) {
      if (Number(b.dataset.index) === at)
        b.setAttribute("aria-current", "location");
      else b.removeAttribute("aria-current");
    }
  }
  function go(index) {
    hideDetails(false);
    map.clear();
    if (index === 0) {
      selection = null;
      options.select(null);
      updateRows();
    }
    map.go(index);
  }
  function hideDetails(restore) {
    details.hidden = true;
    stage.classList.remove("has-detail");
    map.refresh();
    if (restore)
      (lastAnchor?.isConnected && !lastAnchor.hidden
        ? lastAnchor
        : get(`[data-record="${CSS.escape(selection?.id || "")}"]`) || stage
      ).focus({ preventScroll: true });
  }
  function reset() {
    hideDetails(false);
    selection = null;
    options.select(null);
    map.reset();
    updateRows();
    announce("World view.");
  }
  function showCard(label, item, rows) {
    details.hidden = false;
    details.replaceChildren();
    stage.classList.add("has-detail");
    const cap = create("div", "pm-detail-top");
    cap.append(create("span", "pm-kicker", label));
    const close = btn("×", "Dismiss location details");
    close.onclick = () => hideDetails(true);
    cap.append(close);
    details.append(cap);
    if (item) {
      details.append(create("h3", null, item.name));
      const linkedUpdate = item.notices?.length;
      if (!linkedUpdate && item.place && item.place !== item.name)
        details.append(create("p", "pm-place", item.place));
      if (!linkedUpdate)
        details.append(create("p", "pm-precision", precision(item)));
      if (!linkedUpdate && item.description && item.description !== item.place)
        details.append(create("p", null, item.description));
      if (item.freight)
        details.append(create("p", "pm-freight-cost", item.freight));
      if (item.freightGoodId && options.openFreight) {
        const chargeLink = btn("View shipping costs");
        chargeLink.className = "pm-freight-link";
        chargeLink.onclick = () => options.openFreight(item.freightGoodId);
        details.append(chargeLink);
      }
      if (linkedUpdate) {
        const notices = create("div", "pm-trade-notices");
        notices.append(create("h4", null, "Related updates"));
        for (const notice of item.notices) {
          const link = btn(notice.title, "Open update: " + notice.title);
          link.className = "pm-cluster-item";
          link.append(create("small", null, notice.priority));
          link.onclick = () => options.openNotice(notice.id);
          notices.append(link);
        }
        details.append(notices);
      }
      if (item.kind !== "trade-scope") {
        const b = btn("Open evidence");
        b.className = "pm-evidence";
        b.onclick = () => options.openEvidence(item.id);
        details.append(b);
      } else {
        details.append(create("p", null, item.description));
      }
    } else {
      details.append(create("h3", null, `${rows.length} nearby locations`));
      for (const record of rows) {
        const b = btn(record.name);
        b.className = "pm-cluster-item";
        b.append(
          create(
            "small",
            null,
            [record.place, precision(record)].filter(Boolean).join(" · "),
          ),
        );
        b.onclick = () => select(record.id, record);
        details.append(b);
      }
    }
    map.refresh();
  }
  function select(id, item, anchor, overview = false) {
    const record = item || filtered.records.find((r) => r.id === id);
    if (!record) return false;
    lastAnchor = anchor || document.activeElement;
    if (lastAnchor.closest?.(".pm-list,.map-item"))
      stage.scrollIntoView({ block: "nearest", behavior: "instant" });
    selection = record;
    options.select(id);
    map.select(record, overview);
    showCard("Location details", record);
    updateRows();
    announce(`${record.name} selected. ${precision(record)}.`);
    return true;
  }
  function cluster(items, anchor) {
    lastAnchor = anchor;
    selection = null;
    options.select(null);
    updateRows();
    map.focusCluster(items);
    showCard("Location group", null, items);
    announce(`${items.length} locations. Choose a location from the group.`);
  }
  function entry(record, activate) {
    const b = btn(
      record.name,
      [record.name, record.description, precision(record), record.freight]
        .filter(Boolean)
        .join(" · "),
    );
    if (record.freight)
      b.append(create("small", "pm-freight-cost", record.freight));
    b.append(
      create(
        "small",
        null,
        [
          record.description,
          precision(record),
          record.notices?.length
            ? `${record.notices.length} linked ${record.notices.length === 1 ? "update" : "updates"}`
            : "",
        ]
          .filter(Boolean)
          .join(" · "),
      ),
    );
    b.onclick = () => activate(record, b);
    return b;
  }
  function updateRows() {
    for (const b of get("#pm-list-rows").querySelectorAll(
      "button[data-record]",
    ))
      b.setAttribute(
        "aria-pressed",
        String(b.dataset.record === selection?.id),
      );
  }
  function suggestions() {
    suggestionRows =
      preview && search.value.trim() ? filtered.records.slice(0, 8) : [];
    if (!suggestionRows.length) choice = -1;
    matches.hidden = !suggestionRows.length;
    matches.replaceChildren();
    search.setAttribute("aria-expanded", String(!!suggestionRows.length));
    search.removeAttribute("aria-activedescendant");
    suggestionRows.forEach((r, i) => {
      const b = entry(r, (record) => {
        preview = false;
        suggestions();
        select(record.id, record, search);
      });
      b.id = `pm-match-${i}`;
      b.tabIndex = -1;
      b.setAttribute("role", "option");
      b.setAttribute("aria-selected", String(i === choice));
      if (i === choice) search.setAttribute("aria-activedescendant", b.id);
      b.addEventListener("mousedown", (e) => e.preventDefault(), { signal });
      matches.append(b);
    });
  }
  function update() {
    filtered = layerData(dataset, mode, search.value);
    if (selection && !filtered.records.some((r) => r.id === selection.id)) {
      hideDetails(false);
      selection = null;
      options.select(null);
      map.clear();
      const nearest =
        trailState?.trail.findLastIndex(
          (s, i) =>
            i <= trailState.index &&
            s.name &&
            filtered.records.some((r) =>
              [r.place, r.region, r.country].includes(s.name),
            ),
        ) ?? -1;
      if (nearest > 0) map.go(nearest);
      else map.reset();
    } else if (selection && isTrade) {
      selection = filtered.records.find((record) => record.id === selection.id);
      if (!details.hidden && !details.contains(document.activeElement))
        showCard("Location details", selection);
    }
    map.data(filtered);
    const list = get("#pm-list-rows");
    list.replaceChildren();
    const show = hasRecords();
    const rows = show ? filtered.records : [];
    get("#pm-count").textContent =
      `${rows.length} ${rows.length === 1 ? "result" : "results"}`;
    if (rows.length)
      for (const r of rows) {
        const b = entry(r, (record, anchor) =>
          select(record.id, record, anchor),
        );
        b.className = "map-item";
        b.dataset.record = r.id;
        b.addEventListener("click", (e) => e.stopPropagation(), { signal });
        list.append(b);
      }
    else
      list.append(
        create(
          "p",
          null,
          isTrade && !show
            ? "These updates have no mapped location. Open their details in CUSMA Updates."
            : show
              ? "No matching locations. Try a different search."
              : "Import source records to populate the location list.",
        ),
      );
    get(".pm-overview").classList.toggle("pm-overview-empty", !hasRecords());
    const fit = get("[data-map-fit]");
    if (fit) {
      const count = new Set(
        filtered.markers.map(({ point }) => point.join(",")),
      ).size;
      fit.disabled = !count || stage.classList.contains("pm-fallback");
      get("#pm-coverage").textContent = count
        ? `${count} mapped ${count === 1 ? "location" : "locations"}. The globe shows approximate locations from supported records.`
        : show
          ? "No locations can be plotted in this view. Check the list and review the source evidence."
          : "Import product or shipment records to plot locations.";
    }
    updateRows();
    suggestions();
  }
  search.value = persistent[searchKey];
  search.addEventListener(
    "input",
    () => {
      persistent[searchKey] = search.value;
      choice = -1;
      preview = true;
      update();
    },
    { signal },
  );
  search.addEventListener(
    "focus",
    () => {
      preview = true;
      suggestions();
    },
    { signal },
  );
  search.addEventListener(
    "blur",
    () => {
      preview = false;
      suggestions();
    },
    { signal },
  );
  search.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape") {
        preview = false;
        suggestions();
        e.preventDefault();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        preview = true;
        suggestions();
        if (!suggestionRows.length) return;
        choice =
          (choice + (e.key === "ArrowDown" ? 1 : suggestionRows.length - 1)) %
          suggestionRows.length;
        suggestions();
        e.preventDefault();
      }
      if (e.key === "Enter" && suggestionRows.length) {
        const record = suggestionRows[Math.max(0, choice)];
        preview = false;
        suggestions();
        select(record.id, record, search);
        e.preventDefault();
      }
    },
    { signal },
  );
  stage.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Escape" && !details.hidden) {
        e.stopPropagation();
        hideDetails(true);
      }
    },
    { signal },
  );
  stage.addEventListener(
    "pointerdown",
    () => {
      preview = false;
      suggestions();
    },
    { signal },
  );
  const actions = {
    in: () => map.zoom(1.5),
    out: () => map.zoom(1 / 1.5),
    north: () => map.north(),
    reset,
    fullscreen: async () => {
      try {
        if (document.fullscreenElement === shell)
          await document.exitFullscreen();
        else if (shell.requestFullscreen) await shell.requestFullscreen();
        else announce("Fullscreen is unavailable on this browser.");
      } catch {
        announce("Fullscreen is unavailable on this browser.");
      }
    },
    pause: () => {
      persistent.paused = !persistent.paused;
      syncPause();
    },
  };
  function syncPause() {
    const b = get("[data-control=pause]");
    b.setAttribute("aria-pressed", String(persistent.paused));
    b.setAttribute(
      "aria-label",
      persistent.paused ? "Resume map motion" : "Pause map motion",
    );
    b.title = persistent.paused
      ? "Resume ambient motion"
      : "Pause ambient motion";
    b.textContent = persistent.paused ? "▶" : "Ⅱ";
    map.pause(persistent.paused);
  }
  get(".pm-controls").addEventListener(
    "click",
    (e) => actions[e.target.closest("[data-control]")?.dataset.control]?.(),
    { signal },
  );
  document.addEventListener(
    "fullscreenchange",
    () => {
      const b = get("[data-control=fullscreen]");
      b.setAttribute(
        "aria-label",
        document.fullscreenElement === shell
          ? "Exit fullscreen"
          : "Fullscreen map",
      );
      map.refresh();
    },
    { signal },
  );

  breadcrumbs([{ key: "world" }], 0, "world");
  syncPause();
  update();
  const fitLocations = (animate) => {
    const points = new Map(
      filtered.markers.map(({ point }) => [point.join(","), point]),
    );
    if (points.size) map.fit([...points.values()], animate);
  };
  get("[data-map-fit]")?.addEventListener(
    "click",
    () => {
      hideDetails(false);
      selection = null;
      options.select(null);
      updateRows();
      fitLocations(true);
    },
    { signal },
  );
  if (options.fitOnMount && !options.selection) fitLocations(false);
  if (options.selection) {
    const row = filtered.records.find((r) => r.id === options.selection);
    if (row) select(row.id, row);
    else options.select(null);
  }
  return {
    select(id) {
      return select(id);
    },
    setTradeCases(entries) {
      dataset = tradeGeography(model, entries);
      update();
      return {
        mapped: dataset.mapped,
        unmapped: dataset.unmapped,
        locations: dataset.records.length,
      };
    },
    focusTradeCase() {
      if (search.value) {
        persistent[searchKey] = search.value = "";
        update();
      }
      const record =
        dataset.records.find((record) => record.from?.point) ||
        dataset.records[0];
      if (record) select(record.id, record, null, true);
    },
    destroy() {
      controllerAbort.abort();
      map.destroy();
    },
  };
}
