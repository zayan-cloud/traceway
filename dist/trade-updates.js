"use strict";

let tradeFeed;
let tradeError = "";
let tradePending = false;
let tradeMessage = "";
let tradeTimer;
let tradeFilter = "all";
let tradeSelection = null;
let tradeFixtures = false;

function dateLabel(value) {
  if (!value) return "Unverified";
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = Date.parse(value);
  return Number.isFinite(date) ? readableDate(value) : "Unverified";
}
function safeTradeLink(url, text) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password)
      return `<a href="${esc(parsed.href)}" target="_blank" rel="noopener noreferrer">${esc(text)} ${icon("external", 13)}</a>`;
  } catch {
    // Invalid publisher metadata is displayed as plain text.
  }
  return esc(text);
}
function tradeBadge(value, tone = "neutral") {
  return `<span class="badge ${tone}">${esc(value)}</span>`;
}
function tradeActionNeeded(impact) {
  return (
    ["Review now", "Needs more data"].includes(impact.priority) &&
    impact.records.length > 0
  );
}
function tradeSourceSummary() {
  const sources = tradeFeed?.sources || [];
  if (mockWorkspace) return `${sources.length} simulated sources`;
  const checked = sources.filter((source) => source.lastSuccess).length;
  const issues = sources.filter((source) =>
    ["stale", "unavailable", "partial"].includes(source.state),
  ).length;
  if (!sources.length) return "";
  return `${checked} of ${sources.length} sources checked${issues ? ` · ${issues} with warnings` : ""}`;
}
function tradeItems(items) {
  return items.map((item) => ({
    item,
    impact: TradeImpact.companyImpact(item, model),
    review: state.tradeReviews[item.id],
  }));
}
function findTradeUpdate(id) {
  return (
    [...(tradeFeed?.updates || []), ...(tradeFeed?.fixtures || [])].find(
      (item) => item.id === id,
    ) || state.tradeReviews[id]?.update
  );
}
function filterTradeItems(items) {
  return items.filter(
    ({ item, impact }) =>
      tradeFilter === "all" ||
      item.type === tradeFilter ||
      (tradeFilter === "matched" && impact.records.length > 0),
  );
}
function tradeDashboardCard() {
  const count = tradeItems(tradeFeed?.updates || []).filter(
    ({ impact, review }) => tradeActionNeeded(impact) && !review,
  ).length;
  const when = tradeFeed?.lastFinished;
  const checked = tradeFeed?.sources.some((source) => source.lastSuccess);
  return `<section id="trade-dashboard-card" class="card pad trade-dashboard-card">
    <div><h3>Trade updates needing review</h3>
    <p>${!checked ? "Source checks are pending or unavailable." : `${count} ${count === 1 ? "update needs" : "updates need"} review`}${when ? " · Last refresh " + esc(dateLabel(when)) : ""}</p></div>
    <a class="button white" href="#updates">Open CUSMA Updates</a>
    </section>`;
}
function tradePage() {
  const { header, results } = tradeContent();
  return `<div id="trade-updates-root" class="flow">${tradeMapPanel()}<div id="trade-feed-content" class="flow">${header}</div><div id="trade-feed-results" class="flow">${results}</div></div>`;
}
function tradeContent() {
  const reviews = Object.values(state.tradeReviews);
  if (tradeSelection) {
    const found = findTradeUpdate(tradeSelection);
    const saved = state.tradeReviews[tradeSelection];
    if (found || saved)
      return { header: tradeDetail(found || saved.update, saved), results: "" };
    tradeSelection = null;
  }
  const all = tradeItems(
    tradeFixtures ? tradeFeed?.fixtures || [] : tradeFeed?.updates || [],
  );
  const filtered = filterTradeItems(all);
  const review = filtered.filter(
    ({ impact, review }) => tradeActionNeeded(impact) && !review,
  );
  const reviewIds = new Set(review.map(({ item }) => item.id));
  const rest = filtered.filter(({ item }) => !reviewIds.has(item.id));
  const refreshing = tradePending || tradeFeed?.running;
  const header = `<section class="card pad trade-toolbar">
    <div><h2>Trade update sources</h2><p>${
      tradeFeed?.lastFinished
        ? `${mockWorkspace ? "Sample records dated" : "Last refresh finished"} ${esc(dateLabel(tradeFeed.lastFinished))}`
        : "Waiting for the first source check."
    }${tradeSourceSummary() ? " · " + esc(tradeSourceSummary()) : ""}</p>
    <p id="trade-feedback" role="status">${esc(tradeMessage || tradeError || (refreshing ? "Checking public sources…" : ""))}</p></div>
    <div class="trade-toolbar-actions">
      ${button(mockWorkspace ? "Reload sample feed" : refreshing ? "Checking sources…" : "Refresh updates", `data-action="trade-refresh" ${refreshing ? "disabled" : ""}`, "primary")}
      ${mockWorkspace ? "" : '<a class="button white" href="/sample">Open mock workspace</a>'}
    </div>
    ${tradeSourcesMarkup()}
    </section>
    ${
      tradeFeed?.fixtures.length
        ? `<section class="notice"><div><b>${tradeFixtures ? "Test fixtures" : "Isolated test fixtures available"}</b><span> Fictional inputs for testing. Separate from source results.</span></div>
      ${button(tradeFixtures ? "Return to live updates" : "Show test fixtures", 'data-action="trade-fixtures"')}</section>`
        : ""
    }
    <section class="card pad trade-filters" aria-label="Filter updates">
      <div class="trade-filter-set">${[
        ["all", "All updates"],
        ["official", "Official sources"],
        ["news", "News"],
        ["matched", "Matched to company"],
      ]
        .map(([key, title]) =>
          button(
            title,
            `data-action="trade-filter" data-filter="${key}" aria-pressed="${tradeFilter === key}"`,
          ),
        )
        .join("")}</div>
    </section>`;
  const results = `<section class="card pad"><h2>Needs review <span class="trade-count">${review.length}</span></h2>
      ${review.length ? tradeList(review) : `<p>${refreshing && !all.length ? "Checking for updates…" : "No updates in this view currently need review."}</p>`}</section>
    <section class="card pad"><h2>${tradeFixtures ? "Other test fixtures" : "Other updates"}</h2>
      ${rest.length ? tradeList(rest) : `<p>${!tradeFeed ? "Waiting for public source results." : "No updates match this view. Try another filter or check each provider’s status."}</p>`}</section>
    ${
      reviews.length
        ? `<section class="card pad"><h2>Saved trade reviews</h2><ul class="trade-list">${reviews
            .map(
              (record) =>
                `<li><h3>${esc(record.update.title)}</h3><p>${esc(record.state)} · ${esc(dateLabel(record.at))}${record.update.fixture ? " · Test fixture" : ""}</p>
        ${button("Open saved review", `data-action="trade-open" data-update="${esc(record.update.id)}"`)}</li>`,
            )
            .join("")}</ul></section>`
        : ""
    }`;
  return { header, results };
}
function tradeSourcesMarkup() {
  if (!tradeFeed?.sources.length) return "";
  const statuses = {
    ready: "Checked",
    partial: "Some documents need verification",
    stale: "Stale · cached results",
    unavailable: "Unavailable",
    waiting: "Awaiting first check",
  };
  return `<details class="trade-sources">
    <summary>Source checks and cache</summary>
    ${tradeFeed.cacheMessage ? `<p>${esc(tradeFeed.cacheMessage)}</p>` : ""}
    <ul class="trade-list">${tradeFeed.sources
      .map(
        (source) => `<li data-trade-source="${esc(source.id)}">
      <b>${source.sourceRecord && mockWorkspace ? button(source.label, `data-source="${esc(source.sourceRecord)}"`) : safeTradeLink(source.url, source.label)}</b> ${tradeBadge(mockWorkspace ? "Sample source" : statuses[source.state] || "Unverified", ["unavailable", "stale"].includes(source.state) ? "warn" : "neutral")}
      <p>${source.lastSuccess ? (mockWorkspace ? "Sample date " : "Last successful check ") + esc(dateLabel(source.lastSuccess)) : "No successful check yet."}
      ${source.processed != null ? ` · ${esc(source.processed)} received · ${esc(source.matched)} matched · ${esc(source.cached)} cached` : ""}</p>
      ${source.error ? `<p>${esc(source.error)}${source.retryAt ? " Next retry " + esc(dateLabel(source.retryAt)) + "." : ""}</p>` : ""}
    </li>`,
      )
      .join("")}</ul></details>`;
}
function tradeList(rows) {
  return `<ul class="trade-list">${rows
    .map(
      ({ item, impact, review }) => `<li>
    <div class="trade-badges">${tradeBadge(item.status)} ${tradeBadge(impact.priority, tradeActionNeeded(impact) ? "warn" : "neutral")}
      ${item.stale ? tradeBadge("Stale source", "warn") : ""}${item.fixture ? tradeBadge("Test fixture", "warn") : ""}${item.fictional ? tradeBadge("Fictional example", "warn") : ""}
      ${review ? tradeBadge(review.state, "good") : ""}</div>
    <h3>${esc(item.title)}</h3>
    <p>${esc(item.publisher)} · ${
      item.published
        ? "Published " + esc(dateLabel(item.published))
        : item.discoveredAt
          ? "Discovered " + esc(dateLabel(item.discoveredAt))
          : "First seen " + esc(dateLabel(item.firstSeen))
    } · ${impact.records.length} linked records</p>
    <p>${esc(item.summary)}</p>
    <div class="trade-toolbar-actions">${button("View company impact", `data-action="trade-open" data-update="${esc(item.id)}" aria-label="View company impact: ${esc(item.title)}"`)}
    ${button("Show on map", `data-action="trade-map-show" data-update="${esc(item.id)}" aria-label="Show on map: ${esc(item.title)}"`)}</div>
  </li>`,
    )
    .join("")}</ul>`;
}
function tradeRecord(row) {
  const claim = row.kind === "claim" && model.byId[row.id];
  const shipment =
    row.kind === "shipment" &&
    [...model.context.shipments, ...model.context.purchases].some(
      (s) => s.id === row.id,
    );
  const destination =
    row.kind === "destination" &&
    model.context.destinations.some((d) => d.id === row.id);
  const control = claim
    ? `data-claim="${esc(row.id)}"`
    : shipment
      ? `data-record="shipment/${esc(row.id)}"`
      : destination
        ? `data-action="trade-destination" data-destination="${esc(row.id)}"`
        : "";
  return `<li>${control ? `<button class="table-link" ${control}>${esc(row.label)}</button>` : `<b>${esc(row.label)}</b>`}
    <p>${esc(row.evidence)}${!control ? " Linked record is unavailable in the current workspace." : ""}</p></li>`;
}
function tradeDetail(update, saved) {
  const impact = TradeImpact.companyImpact(update, model);
  const rows = impact.records;
  const recorded = saved?.records.filter(
    (row) => !rows.some((current) => current.id === row.id),
  );
  return `<div class="trade-detail flow">
    <div class="trade-toolbar-actions">${button("Back to updates", 'data-action="trade-back"')}
    ${button("Show on map", `data-action="trade-map-show" data-update="${esc(update.id)}"`)}</div>
    <section class="card pad">
      <div class="trade-badges">${tradeBadge(update.status)} ${update.fixture ? tradeBadge("Test fixture · fictional", "warn") : ""}${update.fictional ? tradeBadge("Fictional example", "warn") : ""}
        ${update.stale ? tradeBadge("Stale source", "warn") : ""} ${saved ? tradeBadge(saved.state, "good") : ""}</div>
      <h2 id="trade-detail-title" tabindex="-1">${esc(update.title)}</h2>
      <h3>What changed</h3><p>${esc(update.summary)}</p>
      <dl class="trade-metadata">
        <div><dt>Jurisdiction</dt><dd>${esc(update.jurisdiction)}</dd></div>
        <div><dt>Topic</dt><dd>${esc(update.topics?.join(", ") || "Unclassified")}</dd></div>
        <div><dt>Source type</dt><dd>${esc(update.kind)}</dd></div>
        <div><dt>Published</dt><dd>${esc(dateLabel(update.published))}</dd></div>
        ${update.discoveredAt ? `<div><dt>${update.fictional ? "Sample discovery" : "GDELT discovery"}</dt><dd>${esc(dateLabel(update.discoveredAt))}</dd></div>` : ""}
        ${update.publisherCountry ? `<div><dt>Publisher country</dt><dd>${esc(update.publisherCountry)}</dd></div>` : ""}
        ${update.language ? `<div><dt>Article language</dt><dd>${esc(update.language)}</dd></div>` : ""}
        <div><dt>Effective date</dt><dd>${esc(dateLabel(update.effective))}</dd></div>
        ${update.deadline ? `<div><dt>Deadline</dt><dd>${esc(dateLabel(update.deadline))}</dd></div>` : ""}
        <div><dt>First seen</dt><dd>${esc(dateLabel(update.firstSeen))}</dd></div>
        <div><dt>Fetched</dt><dd>${esc(dateLabel(update.fetchedAt))}</dd></div>
        ${update.noticeId ? `<div><dt>Official reference</dt><dd>${esc(update.noticeId)}</dd></div>` : ""}
        ${update.legalBasis ? `<div><dt>Legal basis stated</dt><dd>${esc(update.legalBasis)}</dd></div>` : ""}
        ${update.revision ? `<div><dt>Official revision</dt><dd>${esc(dateLabel(update.revision))}</dd></div>` : ""}
      </dl>
      <p>${update.sourceRecord && mockWorkspace ? button("Open sample source", `data-source="${esc(update.sourceRecord)}"`) : safeTradeLink(update.url, (update.type === "news" ? "Open publisher · " : "Open underlying source · ") + update.publisher)}</p>
      ${
        update.related?.length
          ? `<details><summary>Related authority documents</summary><ul>${update.related
              .map((item) => `<li>${safeTradeLink(item.url, item.title)}</li>`)
              .join("")}</ul></details>`
          : ""
      }
    </section>
    <section class="card pad trade-impact">
      <h2>How this could affect Avonbrook</h2>
      ${tradeBadge(impact.priority, tradeActionNeeded(impact) ? "warn" : "neutral")}
      <p>${esc(impact.reason)}</p>
      ${impact.effect ? `<p>${esc(impact.effect)}</p>` : ""}
      ${impact.missing?.length ? `<p><b>Evidence to confirm</b> · ${esc(impact.missing.join(", "))}</p>` : ""}
      ${rows.length ? `<ul class="trade-list">${rows.map(tradeRecord).join("")}</ul>` : ""}
      ${recorded?.length ? `<details><summary>Records attached when this task was saved</summary><ul class="trade-list">${recorded.map(tradeRecord).join("")}</ul></details>` : ""}
      ${tradeCostMarkup(update, rows)}
    </section>
    <section class="card pad"><h2>Next action</h2><p>${esc(impact.next)}</p>
      <div class="import-actions">
        ${rows.length || saved?.records.length ? button(saved?.state === "Review task saved" ? "Update saved review task" : "Save review task", 'data-action="trade-save"', "primary") : ""}
        ${button(saved?.state === "Acknowledged" ? "Acknowledged" : "Acknowledge update", `data-action="trade-ack" ${saved?.state === "Acknowledged" ? "disabled" : ""}`)}
        ${!rows.length ? '<a href="#evidence">Open evidence workspace</a>' : ""}
      </div></section>
  </div>`;
}
function tradeCostMarkup(update, rows) {
  const example = mockWorkspace && update.illustration;
  if (
    example &&
    rows.some((row) => row.kind === "shipment" && row.id === example.shipmentId)
  ) {
    const money = (amount) =>
      example.currency +
      " " +
      amount.toLocaleString("en-CA", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    return `<section class="trade-cost"><h3>Hypothetical duty calculation</h3>
      <p><b>${esc(money(example.value))} × ${example.rate * 100}% = ${esc(money(example.value * example.rate))}</b> in additional duty in this fictional scenario.</p>
      <p>Uses the mock customs value recorded on ${esc(example.date)} as the baseline for a similar future entry. Assumes the simulated rate applies to the full value. The classification still needs review.</p>
      ${button("Open sample valuation source", `data-source="${esc(example.sourceId)}"`)}</section>`;
  }
  return rows.length &&
    update.topics?.some((topic) => ["Duties", "Classification"].includes(topic))
    ? "<p><b>Cost impact unknown.</b> The linked shipment records do not provide a verified applicable customs value, currency, and declared classification. BOM values and historical freight are separate.</p>"
    : "";
}

function paintTrade(keepFocus = false) {
  const root = el("trade-updates-root");
  if (root) {
    const header = el("trade-feed-content");
    const results = el("trade-feed-results");
    const active = root.contains(document.activeElement)
      ? document.activeElement
      : null;
    const action = active?.dataset.action,
      filter = active?.dataset.filter,
      id = active?.dataset.update;
    // A background poll must not close a reader's detail view or move keyboard focus.
    if (
      keepFocus ||
      (!tradeSelection &&
        (!active ||
          (!header.contains(active) && !results.contains(active)) ||
          action))
    ) {
      const open = root.querySelector(".trade-sources")?.open;
      const content = tradeContent();
      header.innerHTML = content.header;
      results.innerHTML = content.results;
      const sources = root.querySelector(".trade-sources");
      if (sources && open != null) sources.open = open;
      if (active && action && !active.isConnected) {
        const replacement = [
          ...header.querySelectorAll("[data-action]"),
          ...results.querySelectorAll("[data-action]"),
        ].find(
          (target) =>
            target.dataset.action === action &&
            target.dataset.filter === filter &&
            target.dataset.update === id,
        );
        (replacement?.disabled ? null : replacement)?.focus({
          preventScroll: true,
        });
      }
    }
  }
  const card = el("trade-dashboard-card");
  if (card)
    card.querySelector("p").textContent = (() => {
      const count = tradeItems(tradeFeed?.updates || []).filter(
        ({ impact, review }) => tradeActionNeeded(impact) && !review,
      ).length;
      const checked = tradeFeed?.sources.some((source) => source.lastSuccess);
      return (
        (checked
          ? `${count} ${count === 1 ? "update needs" : "updates need"} review`
          : "Source checks are pending or unavailable.") +
        (tradeFeed?.lastFinished
          ? " · Last refresh " + dateLabel(tradeFeed.lastFinished)
          : "")
      );
    })();
  updateTradeMap();
}
async function loadTrade(manual = false) {
  if (mockWorkspace) {
    tradeFeed = MockWorkspace.feed();
    tradeMessage = "Fictional sample feed reloaded.";
    paintTrade();
    return;
  }
  if (tradePending) return;
  tradePending = true;
  if (manual) tradeMessage = "Refreshing public trade sources…";
  const refresh = document.querySelector('[data-action="trade-refresh"]');
  if (refresh) {
    refresh.setAttribute("aria-disabled", "true");
    refresh.textContent = "Checking sources…";
    el("trade-feedback").textContent = manual ? tradeMessage : "Checking public sources…";
  }
  try {
    const response = await fetch("/api/cusma" + (manual ? "/refresh" : ""), {
      method: manual ? "POST" : "GET",
      cache: "no-store",
    });
    if (!response.ok)
      throw Error("Trade source status is temporarily unavailable.");
    tradeFeed = await response.json();
    tradeError = "";
    if (manual)
      tradeMessage = {
        started: "Refresh started. Existing results stay visible.",
        running: "A source refresh is already running.",
        cooldown: `Shared refresh cooldown · available ${dateLabel(tradeFeed.manualAvailableAt)}.`,
        backoff: "Sources are waiting for their retry windows.",
      }[tradeFeed.result];
    else if (
      !tradeFeed.running &&
      /^Refresh started|^A source refresh/.test(tradeMessage)
    ) {
      tradeMessage =
        "Refresh complete. See source checks for individual results.";
    }
  } catch (error) {
    tradeError = error.message;
    tradeMessage = "";
  } finally {
    tradePending = false;
    paintTrade();
    if (refresh?.isConnected) {
      refresh.removeAttribute("aria-disabled");
      refresh.disabled = Boolean(tradeFeed?.running);
      refresh.textContent = refresh.disabled ? "Checking sources…" : "Refresh updates";
      el("trade-feedback").textContent = tradeMessage || tradeError || (refresh.disabled ? "Checking public sources…" : "");
    }
    connectTrade();
  }
}
function connectTrade() {
  clearTimeout(tradeTimer);
  if (mockWorkspace) return;
  if (
    !el("trade-updates-root") &&
    !el("trade-dashboard-card") &&
    !el("trade-globe")
  )
    return;
  tradeTimer = setTimeout(
    loadTrade,
    tradeFeed?.running ? 1800 : tradeFeed ? 45000 : 0,
  );
}
async function tradeAction(dataset) {
  switch (dataset.action) {
    case "trade-refresh":
      return loadTrade(true);
    case "trade-filter":
      tradeFilter = dataset.filter;
      tradeMapNotice = "";
      paintTrade(true);
      return;
    case "trade-fixtures":
      tradeFixtures = !tradeFixtures;
      tradeFilter = "all";
      tradeMapNotice = "";
      paintTrade(true);
      el("trade-updates-root")
        .querySelector('[data-action="trade-fixtures"]')
        ?.focus();
      return;
    case "trade-open":
      return openTradeNotice(dataset.update);
    case "trade-map-show":
      return viewTradeNoticeOnMap(dataset.update);
    case "trade-map-full":
      mapMode = "trade";
      focusTradeNotice = Boolean(tradeMapNotice);
      goToWorkspace("map");
      el("trade-map-notice")?.focus();
      return;
    case "trade-map-exit":
      return changeProductMapMode("origins");
    case "trade-back": {
      const previous = tradeSelection;
      tradeSelection = null;
      paintTrade(true);
      [
        ...el("trade-updates-root").querySelectorAll(
          '[data-action="trade-open"]',
        ),
      ]
        .find((b) => b.dataset.update === previous)
        ?.focus();
      return;
    }
    case "trade-destination": {
      const destination = model.context.destinations.find(
        ({ id }) => id === dataset.destination,
      );
      if (destination)
        dialog(
          "Buyer destination",
          `<h2>${esc(destination.city)}, ${esc(destination.country)}</h2>${refsMarkup(destination.refs)}`,
        );
      return;
    }
    case "trade-save":
    case "trade-ack": {
      const old = state.tradeReviews[tradeSelection];
      const update =
        [...(tradeFeed?.updates || []), ...(tradeFeed?.fixtures || [])].find(
          (item) => item.id === tradeSelection,
        ) || old?.update;
      if (!update) return;
      const rows = TradeImpact.companyImpact(update, model).records;
      await mutate((s) => {
        s.tradeReviews[update.id] = {
          update,
          records: rows.length ? rows : old?.records || [],
          at: new Date().toISOString(),
          state:
            dataset.action === "trade-save"
              ? "Review task saved"
              : "Acknowledged",
        };
      });
      el("trade-detail-title")?.focus();
      notify(state.tradeReviews[update.id].state);
    }
  }
}
