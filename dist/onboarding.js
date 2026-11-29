"use strict";
const dashboardLayouts = {
  trade: {
    label: "Trade Compliance",
    stages: ["trade", "map", "passport"],
    description:
      "Put CUSMA coverage, open review tasks, and the bill of materials first.",
    preview: "Coverage, review, bill of materials",
  },
  map: {
    label: "Supply Chain Map",
    stages: ["map", "trade", "passport"],
    description:
      "Put material origins, assembly, and documented shipments first.",
    preview: "Globe, origins, shipments",
  },
  passport: {
    label: "Product Passport",
    stages: ["passport", "trade", "map"],
    description:
      "Put product facts, evidence, and the internal buyer field preview first.",
    preview: "Product identity, materials, approvals",
  },
};
const knownLayout = (key) => Object.hasOwn(dashboardLayouts, key);
const materialClaim = (graph, part) => graph.byId["origin/" + part.id];
const usableEvidence = (graph) =>
  graph.parts.length > 0 ||
  graph.claims.some((claim) => claim.refs.length && claim.value != null);

function openTradeClaims(graph) {
  return graph.claims.filter(
    (claim) =>
      !claim.accepted &&
      (claim.component ||
        [
          "buyerRequest",
          "tariffConflict",
          "blanketGap",
          "supplierQualityExpiry",
          "companyISO",
          "weldingScope",
        ].includes(claim.id)),
  );
}
function dashboardRecommendation(graph) {
  if (graph.byId.buyerRequest?.refs.length) {
    return {
      key: "trade",
      reason: "The imported buyer request asks for CUSMA evidence.",
    };
  }
  const pending = openTradeClaims(graph).filter(
    (claim) =>
      !claim.component || !claim.value || !claim.refs.length || claim.issue,
  );
  if (pending.length) {
    return {
      key: "trade",
      reason: `${pending.length} origin or trade claims need review.`,
    };
  }
  const countries = new Set(
    graph.parts
      .map((p) => {
        const claim = materialClaim(graph, p);
        return claim.refs.length ? claim.effective || claim.value : null;
      })
      .filter(Boolean),
  );
  if (countries.size > 1) {
    return {
      key: "map",
      reason: `Source records identify ${countries.size} distinct material origins.`,
    };
  }
  if (
    graph.byId.productName?.refs.length &&
    graph.claims.some(
      (c) => c.publicKey && c.publicKey !== "productName" && c.refs.length,
    )
  ) {
    return {
      key: "passport",
      reason: "The records support product identity and other passport fields.",
    };
  }
  return {
    key: "trade",
    reason: "The batch has limited signals for a specialized view.",
  };
}

let setupMessage = "";
let setupError = "";
let setupPhase = "";
let setupMapResult = null;
let savingLayout = Promise.resolve();
const setupImportIssues = () =>
  state.setup.files.some(
    (entry) =>
      ["invalid", "failed"].includes(entry.status) || entry.failedEntries,
  );
function saveLayoutChoice(layout) {
  savingLayout = savingLayout
    .then(async () => {
      if (!(await verifyAccess())) return;
      adopt(
        await Vault.change((s) => {
          s.setup.draftLayout = layout;
        }),
      );
    })
    .catch((error) => notify(error.message));
}
function updateSetupProgress(message, phase = setupPhase) {
  setupMessage = message;
  if (phase !== setupPhase) el("setup-live").textContent = phase;
  setupPhase = phase;
  if (el("setup-progress")) el("setup-progress").textContent = message;
  if (el("setup-phase")) el("setup-phase").textContent = phase;
}
function setupPage() {
  const choosing = state.setup.step === "layout" && usableEvidence(model);
  const hasResult = state.setup.files.some(
    (entry) => entry.status !== "waiting",
  );
  const stepNav = `<ol class="setup-steps" aria-label="Setup progress">
    <li ${choosing ? "" : 'aria-current="step"'}><button data-action="setup-back" ${!choosing || busy ? "disabled" : ""}>1. Import your files</button></li>
    <li ${choosing ? 'aria-current="step"' : ""}><button data-action="setup-next" ${choosing || !usableEvidence(model) || busy ? "disabled" : ""}>2. Choose your dashboard</button></li>
  </ol>`;
  return `<div class="setup flow">${stepNav}
    ${!busy && setupMessage ? `<p id="setup-progress" class="setup-message">${esc(setupMessage)}</p>` : ""}
    <p id="setup-error" role="alert" class="setup-error" ${setupError ? "" : "hidden"}>${esc(setupError)}</p>
    ${choosing ? layoutChooser() : setupImport(hasResult)}
    ${state.setup.complete ? '<a class="setup-return" href="#dashboard">Return to my dashboard</a>' : ""}
  </div>`;
}
function setupImport(hasResult) {
  if (mockWorkspace)
    return `<section class="card pad"><h2 id="setup-import-heading" tabindex="-1">Sample evidence available</h2><p>${state.sources.length} fictional source records and ${model.parts.length} BOM inputs are loaded.</p><div class="import-actions"><a class="button white" href="#evidence">Open sample evidence</a>${button("Continue to layouts", 'data-action="setup-next"', "primary")}</div></section>`;
  const hasQueued = state.setup.files.some((entry) =>
    ["waiting", "reading"].includes(entry.status),
  );
  const canOpenMap =
    usableEvidence(model) || model.context.shipments.length > 0;
  const types = TraceReader.extensions
    .map((type) => type.toUpperCase())
    .join(", ");
  const limits = TraceReader.limits;
  return `<section class="card pad setup-upload ${busy ? "setup-processing" : ""}" id="setup-drop" aria-labelledby="setup-import-heading" ${busy ? 'aria-busy="true"' : ""}>
    <h2 id="setup-import-heading" tabindex="-1">Import your files</h2>
    ${
      busy
        ? `<div class="setup-processing-status"><span class="loading-orbit" aria-hidden="true"></span><div><strong id="setup-phase">${esc(setupPhase)}</strong><p id="setup-progress">${esc(setupMessage)}</p></div></div>`
        : `
    <p>Build a supply-chain map from your records. For the event demo, select your copy of <b>Avonbrook.zip</b>.</p>
    <div class="import-actions">
      ${button("Choose files", 'data-action="setup-choose"', hasQueued ? "white" : "primary")}
      ${button("Add Avonbrook website", `data-action="setup-website" ${busy || state.setup.files.some((entry) => entry.kind === "website") ? "disabled" : ""}`)}
    </div>
    <input id="setup-files" type="file" multiple hidden accept="${TraceReader.extensions.map((type) => "." + type).join(",")}">
    <p>Drop files here or choose them from your device. Files are read in this browser.</p>
    <details class="setup-limits"><summary>Supported files and limits</summary>
      <p>${types}. Up to ${limits.member / 1024 ** 2} MiB per document, ${limits.archive / 1024 ** 2} MiB and ${limits.entries.toLocaleString("en-CA")} entries per ZIP, and ${limits.pages} pages per PDF. ZIP imports select records relevant to the event product.</p>
    </details>`
    }
  </section>
  ${
    busy
      ? ""
      : `<section class="card pad setup-footer" aria-labelledby="setup-sample-heading">
    <div><h2 id="setup-sample-heading">Explore with sample data</h2>
    <p>Open a separate fictional workspace with reviewed origins, shipments, freight costs, trade updates and a buyer passport.</p></div>
    <a class="button white" href="/sample#dashboard">Use sample data</a>
  </section>`
  }
  ${
    state.setup.files.length
      ? `<section class="card pad"><h2>Import results</h2>
    <ul class="setup-files">${state.setup.files.map(setupFileRow).join("")}</ul>
    ${
      hasQueued
        ? button(
            "Import files",
            `data-action="setup-import" ${busy ? "disabled" : ""}`,
            "primary",
          )
        : ""
    }
    </section>`
      : ""
  }
  <section class="card pad setup-footer"><div><h2>Evidence available</h2>
    <p>${state.sources.length} source files and captures · ${model.parts.length} BOM inputs · ${model.claims.filter((c) => c.refs.length).length} source-linked claims</p>
    ${hasResult && !usableEvidence(model) ? "<p>Setup needs a supported BOM or source-linked claim. Try the Avonbrook engineering BOM, buyer request, or matching product records.</p>" : ""}
    ${setupMapResult?.locations === 0 && canOpenMap ? "<p>The records do not contain locations the map can plot. Inspect the list, import a dispatch or assembly record, or review input origins.</p>" : ""}
    ${setupImportIssues() && !busy ? "<p>Some files or archive entries need attention. See the results above.</p>" : ""}
    ${state.sources.length ? '<a href="#evidence">Open the source library and evidence review</a>' : ""}</div>
    <div class="import-actions">
      ${canOpenMap ? button("Open Product Map", `data-action="setup-map" ${busy ? "disabled" : ""}`, hasQueued ? "white" : "primary") : ""}
      ${button("Continue to layouts", `data-action="setup-next" ${!usableEvidence(model) || busy ? "disabled" : ""}`)}
    </div>
  </section>`;
}
function setupFileRow(entry) {
  const status = {
    waiting: "Ready to import",
    reading: busy ? "Reading…" : "Interrupted · retry available",
    imported: "Imported",
    duplicate: "Already imported",
    failed: "Could not import",
    invalid: "Could not import",
  }[entry.status];
  return `<li><div><b>${esc(entry.name)}</b><small>${status}${entry.detail ? " · " + esc(entry.detail) : ""}</small>
    ${entry.notes?.length ? `<details><summary>Read results and limitations</summary><ul>${entry.notes.map((note) => `<li>${esc(note)}</li>`).join("")}</ul></details>` : ""}
    </div><div class="setup-file-actions">
    ${["failed", "reading"].includes(entry.status) && !busy ? button("Retry", `data-action="setup-retry" data-file-id="${entry.id}" aria-label="Retry ${esc(entry.name)}"`) : ""}
    ${["waiting", "failed", "reading", "invalid"].includes(entry.status) && !busy ? button("Remove", `data-action="setup-remove" data-file-id="${entry.id}" aria-label="Remove ${esc(entry.name)}"`) : ""}
    </div></li>`;
}
function layoutChooser() {
  const recommendation = dashboardRecommendation(model);
  const preferred = state.setup.draftLayout || state.setup.layout;
  const selection = knownLayout(preferred) ? preferred : recommendation.key;
  return `<section class="card pad"><h2 id="setup-layout-heading" tabindex="-1">Choose your dashboard</h2>
    <p><b>Recommended · ${dashboardLayouts[recommendation.key].label}</b> — ${esc(recommendation.reason)}</p>
    <fieldset class="layout-cards"><legend class="field-label">Dashboard layout</legend>
      ${Object.entries(dashboardLayouts)
        .map(
          ([key, layout]) => `<label class="layout-card">
        <input type="radio" name="dashboard-layout" value="${key}" ${key === selection ? "checked" : ""} ${busy ? "disabled" : ""}>
        <span class="layout-preview preview-${key}" aria-hidden="true"><i></i><i></i><i></i></span>
        <strong>${layout.label}</strong><span>${esc(layout.description)}</span><small>${esc(layout.preview)}</small>
      </label>`,
        )
        .join("")}
    </fieldset>
    <div class="import-actions">
      ${button("Back to import", `data-action="setup-back" ${busy ? "disabled" : ""}`)}
      ${button(busy ? "Building dashboard…" : "Build dashboard", `data-action="setup-build" ${busy ? "disabled" : ""}`, "primary")}
    </div></section>`;
}
async function queueSetupFiles(files, website = false) {
  if (busy || (!website && !files.length)) return;
  setupError = "";
  setupMapResult = null;
  updateSetupProgress("", "");
  await mutate((s) => {
    if (website && s.setup.files.some((entry) => entry.kind === "website"))
      return;
    s.setup.files.push(
      ...(website
        ? [
            {
              id: crypto.randomUUID(),
              kind: "website",
              name: "Public Avonbrook website",
              status: "waiting",
            },
          ]
        : files.map((file) => {
            const issue = TraceReader.fileIssue(file);
            return {
              id: crypto.randomUUID(),
              name: file.name,
              ...(issue
                ? { status: "invalid", detail: issue }
                : { status: "waiting", file }),
            };
          })),
    );
  });
  if (view === "setup")
    el("main")
      .querySelector('[data-action="setup-import"], .setup-file-actions button')
      ?.focus();
}
async function persistSetupFile(fn) {
  if (!(await verifyAccess()))
    throw Error("Sign in again to save your import.");
  adopt(await Vault.change(fn));
  if (view === "setup") render();
  return state;
}
async function processSetupFiles(id) {
  if (busy) return;
  busy = true;
  setupError = "";
  const startedOn = navigationVersion;
  let added = 0;
  let arrival = null;
  let checked = 0;
  updateSetupProgress("Opening selected files…", "Opening files");
  render();
  try {
    const run = async () => {
      const queue = (await Vault.read()).setup.files.filter((entry) =>
        id
          ? entry.id === id && ["failed", "reading"].includes(entry.status)
          : ["waiting", "reading"].includes(entry.status),
      );
      for (const entry of queue) {
        const update = (s, values) => {
          const record = s.setup.files.find((item) => item.id === entry.id);
          if (!record) return;
          Object.assign(record, values);
          if (record.status === "imported" || record.status === "duplicate")
            delete record.file;
        };
        updateSetupProgress(
          `File ${++checked} of ${queue.length} · ${entry.name}`,
          "Reading documents",
        );
        await persistSetupFile((s) =>
          update(s, { status: "reading", detail: "" }),
        );
        try {
          const result =
            entry.kind === "website"
              ? {
                  received: (await loadAvonbrookWebsite()).map((document) => ({
                    document,
                    blob: null,
                  })),
                  staged: [],
                  rejected: [],
                  skipped: 0,
                }
              : await Imports.readFiles([entry.file], (message) =>
                  updateSetupProgress(`${entry.name} · ${message}`),
                );
          const notes = result.rejected.map(
            (item) => `${item.name} · ${item.reason}`,
          );
          const received = result.received.filter(({ document: doc }) => {
            if (doc.ocr)
              notes.push(
                `${doc.name} · OCR used. Confirm the extracted text against the original.`,
              );
            for (const warning of doc.warnings || [])
              notes.push(`${doc.name} · ${warning}`);
            return (
              doc.pages.some((page) => page.text?.trim()) ||
              doc.sheets.some((sheet) =>
                sheet.rows.some((row) =>
                  (row.values || Object.values(row.cells || {})).some((value) =>
                    String(value ?? "").trim(),
                  ),
                ),
              )
            );
          });
          if (!received.length && !result.staged.length) {
            const detail =
              notes[0] ||
              (result.skipped
                ? "The archive had no supported Avonbrook records."
                : "No readable text or table rows were found.");
            await persistSetupFile((s) =>
              update(s, { status: "failed", detail, notes: notes.slice(1) }),
            );
            continue;
          }
          updateSetupProgress(
            "Linking readable records to the product and saving sources…",
            "Saving evidence",
          );
          const saved = await persistSetupFile((s) => {
            Vault.recordImport(s, received, result.staged);
            const receipt = s.imports[0];
            Object.assign(receipt, {
              rejected: result.rejected,
              skipped: result.skipped,
            });
            const detail =
              `${receipt.added} added · ${receipt.duplicate} already present` +
              (receipt.staged
                ? ` · ${receipt.staged} supplier update reserved`
                : "") +
              (result.skipped
                ? ` · ${result.skipped} entries outside Avonbrook import scope`
                : "");
            if (!usableEvidence(Vault.graph(s)))
              notes.push(
                "Readable content found. Setup could not link it to a supported product or trade claim.",
              );
            update(s, {
              status:
                receipt.added || receipt.staged ? "imported" : "duplicate",
              detail,
              notes,
              failedEntries: result.rejected.length,
            });
          });
          added += saved.imports[0].added;
        } catch (error) {
          await persistSetupFile((s) =>
            update(s, {
              status: "failed",
              detail: error.message || "Unable to read this file.",
              notes: [],
            }),
          );
        }
      }
    };
    if (navigator.locks) {
      await navigator.locks.request(
        `traceway-import-${workspaceKey}`,
        { ifAvailable: true },
        async (lock) => {
          if (!lock)
            throw Error(
              "An import is active in another tab. Wait for it to finish, then retry.",
            );
          await run();
        },
      );
    } else {
      await run();
    }
    if (
      added &&
      (usableEvidence(model) || model.context.shipments.length) &&
      view === "setup"
    ) {
      updateSetupProgress(
        "Checking which locations the imported evidence can plot…",
        "Preparing the map",
      );
      try {
        const { workspaceMapOverview } = await mapGeography();
        setupMapResult = workspaceMapOverview(model, destinationId);
        if (
          setupMapResult.locations &&
          navigationVersion === startedOn &&
          view === "setup"
        )
          arrival = setupMapResult;
      } catch {
        setupError =
          "Files were saved. The map module could not load. Open the Product Map to use the location list.";
      }
    }
    const message = added
      ? `${added} source ${added === 1 ? "record" : "records"} saved.${setupImportIssues() ? " Some files need attention." : ""}`
      : "No new records were added. Check the results beside each file.";
    updateSetupProgress(message, message);
  } catch (error) {
    setupError = error.message;
    updateSetupProgress("", "");
  } finally {
    busy = false;
    if (arrival) openImportedMap(arrival);
    else {
      render();
      if (view === "setup" && navigationVersion === startedOn)
        (
          el("main").querySelector('[data-action="setup-map"]:enabled') ||
          el("main").querySelector(".setup-file-actions button") ||
          el("setup-import-heading")
        )?.focus();
    }
  }
}
async function openSetup(step) {
  await savingLayout;
  await mutate((s) => {
    s.setup.step = step;
  });
  if (view !== "setup") goToWorkspace("setup");
  el(
    step === "layout" ? "setup-layout-heading" : "setup-import-heading",
  )?.focus();
}
async function buildDashboard() {
  if (busy) return;
  const layout = document.querySelector(
    '[name="dashboard-layout"]:checked',
  )?.value;
  if (!knownLayout(layout)) throw Error("Choose a dashboard layout.");
  setupError = "";
  busy = true;
  updateSetupProgress("Building your dashboard from the imported evidence…");
  render();
  try {
    await savingLayout;
    await mutate((s) => {
      if (!usableEvidence(Vault.graph(s)))
        throw Error("Import a readable product or trade record first.");
      s.setup.layout = layout;
      s.setup.draftLayout = layout;
      delete s.setup.customStages;
      s.setup.complete = true;
    });
    setupMessage = "";
    goToWorkspace("dashboard");
    el("main").focus();
  } catch (error) {
    setupError = error.message;
    setupMessage = "";
  } finally {
    busy = false;
    render();
    el("main").querySelector("h1")?.focus();
  }
}
async function setupAction(action, id) {
  switch (action) {
    case "setup-choose":
      el("setup-files").click();
      break;
    case "setup-website":
      await queueSetupFiles([], true);
      break;
    case "setup-import":
      await processSetupFiles();
      break;
    case "setup-retry":
      await processSetupFiles(id);
      break;
    case "setup-remove":
      await mutate((s) => {
        s.setup.files = s.setup.files.filter(
          (entry) =>
            entry.id !== id || ["imported", "duplicate"].includes(entry.status),
        );
      });
      el("main")
        .querySelector(".setup-file-actions button, [data-action=setup-choose]")
        ?.focus();
      break;
    case "setup-back":
      await openSetup("import");
      break;
    case "setup-map":
      try {
        const { workspaceMapOverview } = await mapGeography();
        if (view === "setup")
          openImportedMap(workspaceMapOverview(model, destinationId));
      } catch {
        if (view === "setup") goToWorkspace("map");
      }
      break;
    case "setup-next":
      if (usableEvidence(model)) await openSetup("layout");
      break;
    case "setup-build":
      await buildDashboard();
      break;
  }
}
function setupDropArea() {
  const area = el("setup-drop");
  if (!area) return;
  area.addEventListener("dragover", (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = busy ? "none" : "copy";
    if (!busy) area.classList.add("dragging");
  });
  area.addEventListener("dragleave", (event) => {
    if (!area.contains(event.relatedTarget)) area.classList.remove("dragging");
  });
  area.addEventListener("drop", (event) => {
    event.preventDefault();
    area.classList.remove("dragging");
    queueSetupFiles([...event.dataTransfer.files]).catch((error) =>
      notify(error.message),
    );
  });
}

function dashboardPage() {
  const layout = dashboardLayouts[state.setup.layout];
  const custom = validTraceyOrder(state.setup.customStages);
  const order = custom ? state.setup.customStages : layout.stages;
  const identity =
    model.byId.productName?.value || model.byId.webProduct?.value;
  const sections = {
    trade: dashboardTrade,
    map: dashboardMap,
    passport: dashboardPassport,
  };
  return `<div class="flow personal-dashboard">
    <section class="card pad setup-footer"><div>
      <span class="field-label">${custom ? "Tracey layout" : layout.label}</span>
      <h2>${esc(identity || "Product identity pending")}</h2>
      <p>${state.sources.length} ${mockWorkspace ? "fictional sources" : "private sources"} · ${reviewedParts().length} of ${model.parts.length} input origins reviewed</p>
    </div><div class="import-actions">
      <a class="button primary" href="#map">Open Product Map</a>
      ${mockWorkspace ? '<a class="button white" href="#evidence">Open sample evidence</a>' : button("Import more files", 'data-action="setup-back"')}
      ${usableEvidence(model) ? button("Change layout", 'data-action="setup-next"') : ""}
    </div>
    ${
      mockWorkspace
        ? `<nav class="sample-feature-links" aria-label="Explore sample features">
      <a href="#tracker">Review component origins</a>
      <a href="#updates">Explore trade impacts</a>
      <a href="#passport">Inspect the sample passport</a>
    </nav>`
        : ""
    }
    </section>${!custom && state.setup.layout === "trade" ? tradeDashboardCard() : ""}${stagePanel()}
    ${order.map((stage) => `<section class="flow dashboard-widget" aria-labelledby="widget-${stage}" data-widget="${stage}">${custom && stage === "trade" ? tradeDashboardCard() : ""}${sections[stage]()}</section>`).join("")}
  </div>`;
}
function dashboardTrade() {
  const claims = openTradeClaims(model);
  return `<section class="card pad"><h2 id="widget-trade">CUSMA evidence and review</h2>
    <p>${reviewedParts().length} of ${model.parts.length} BOM inputs have a reviewed material origin. ${claims.length} origin or trade claims need review.</p>
    <p>The manufacturer must confirm classification, the applicable origin rule, and shipment eligibility.</p>
    ${
      claims.length
        ? `<ul class="dashboard-claims">${claims.map(dashboardClaim).join("")}</ul>`
        : "<p>Import matching buyer, supplier, or certificate records to fill any gaps.</p>"
    }
    <a href="#tracker">Open CUSMA tracker</a>
    </section>${model.parts.length ? trackPage() : ""}`;
}
function dashboardMap() {
  const unknown = model.parts
    .map((p) => materialClaim(model, p))
    .filter((c) => !c.value);
  const assembly = model.byId.assemblyCountry;
  return `<div class="dashboard-widget-title"><h2 id="widget-map">Component origins and shipments</h2></div>
    ${mapPage()}
    <section class="card pad"><h3>Assembly and unknown origins</h3>
    ${assembly?.refs.length ? `<ul class="dashboard-claims">${dashboardClaim(assembly)}</ul>` : "<p>Assembly location is unknown. Import a record that identifies where the product is assembled.</p>"}
    ${
      unknown.length
        ? `<p>${unknown.length} BOM inputs have no evidenced material origin.</p><ul class="dashboard-claims">${unknown.map(dashboardClaim).join("")}</ul>`
        : `<p>${model.parts.length ? "Every BOM input has a proposed or reviewed material origin." : "Import the released bill of materials to check input origins."}</p>`
    }
    ${!model.context.shipments.length ? "<p>No buyer dispatch was identified. Import a shipment record to add it.</p>" : ""}</section>`;
}
function dashboardClaim(claim) {
  return `<li><button class="table-link" data-claim="${esc(claim.id)}">${esc(claim.label)}</button>
    <span>${esc(display(claim.effective ?? claim.value))}</span>${badge(claim.status)}${claim.issue ? `<small>${esc(claim.issue)}</small>` : ""}</li>`;
}
function dashboardPassport() {
  const available = Vault.shareable(model);
  return `<section class="card pad"><h2 id="widget-passport">Internal passport preview</h2>
    <p>${Object.keys(available).length} of ${Object.keys(Vault.fields).length} buyer fields have approved evidence and can be selected for publication.</p>
    <ul class="dashboard-claims">${Object.entries(Vault.fields)
      .map(([key, label]) => {
        const claims = model.claims.filter((claim) => claim.publicKey === key);
        return `<li><strong>${esc(label)}</strong>${badge(available[key] ? "Approved" : claims.length ? "Needs review" : "Unresolved")}
        ${
          claims.length
            ? `<ul class="dashboard-claims">${claims.map(dashboardClaim).join("")}</ul>`
            : "<small>Import a matching source to review this field.</small>"
        }</li>`;
      })
      .join(
        "",
      )}</ul><a href="#passport">Open buyer field approval and publication</a></section>`;
}
