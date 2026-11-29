/* Evidence Workspace uses the same private graph, imports and review dialog as the rest of Traceway. */
let evidenceFilter = "review";
let evidenceImportError = "";
let evidenceRestore = null;
let evidenceAffected = null;

const evidenceFilters = {
  review: "To review",
  approved: "Approved",
  all: "All",
};
const evidenceDate = (value) =>
  new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(value));
const evidenceCount = (n, label) => `${n} ${label}${n === 1 ? "" : "s"}`;

function evidenceStatus(claim) {
  if (claim.accepted) return "Approved";
  if (
    claim.issue ||
    ["Unresolved", "Changed · review required"].includes(claim.status)
  )
    return "Flagged";
  return "Awaiting review";
}

function evidenceBadge(claim) {
  const status = evidenceStatus(claim);
  const [mark, style] = {
    Flagged: ["!", "flagged"],
    "Awaiting review": ["◷", "awaiting"],
    Approved: ["✓", "approved"],
  }[status];
  return `<span class="evidence-badge ${style}"><span aria-hidden="true">${mark}</span>${status}</span>`;
}

function evidenceFact(claim) {
  const fallback = {
    title: claim.label,
    why: claim.issue || "Check the proposed value against its source.",
    action: "Review finding",
  };
  if (!claim.refs.some((ref) => sourceIndex.has(ref.sourceId)))
    fallback.why =
      "Supporting evidence is unavailable. Check the missing records.";
  if (claim.status === "Changed · review required" && !claim.issue)
    fallback.why =
      "New evidence changed this finding. Review the updated value.";

  const [po, invoice] = evidenceTariffCodes(claim);
  switch (claim.id) {
    case "tariffConflict":
      return {
        title: "Conflicting HS codes",
        why:
          po && invoice
            ? `The buyer purchase order shows ${po} and the export invoice shows ${invoice}.`
            : fallback.why,
        action: "Compare documents",
      };
    case "blanketGap": {
      const part = String(claim.value).match(/^\S+/)?.[0];
      return {
        title: "Incomplete blanket certificate",
        why: part
          ? `The signed ${part} row is missing its HS code.`
          : fallback.why,
        action: "View certificate",
      };
    }
    case "sourceMarketing":
      return {
        title: claim.issue?.includes("offshore")
          ? "Sourcing claim disputed"
          : "Company sourcing statement",
        why: claim.issue?.includes("offshore")
          ? "A purchase record identifies an input sourced outside North America."
          : "The company statement needs supporting component and lot records.",
        action: claim.refs.length > 1 ? "Compare evidence" : fallback.action,
      };
    case "supplierQualityExpiry": {
      const expiry = String(claim.value).match(/\d{4}-\d{2}-\d{2}/)?.[0];
      const expired = String(claim.value).startsWith("Expired");
      return {
        title: expired
          ? "Expired supplier ISO certificate"
          : "Supplier ISO certificate renewal",
        why: expiry
          ? `The certificate ${expired ? "expired on" : "is valid through"} ${evidenceDate(expiry)}.`
          : fallback.why,
        action: "View renewal notice",
      };
    }
    case "companyISO":
      return {
        ...fallback,
        title: "Company ISO certification unverified",
        why: "The registrar supplied an initial certification quote. An issued certificate is needed.",
      };
    case "weldingScope":
      return {
        ...fallback,
        title: "Steel welding certificate",
        why:
          claim.issue || "The company certificate covers steel welding only.",
        action: "View certificate",
      };
    case "buyerRequest":
      return {
        ...fallback,
        why: "Confirm the buyer’s certification and classification requirements.",
      };
    case "productName":
      return {
        ...fallback,
        why: "Confirm the product name and revision against the released records.",
      };
    case "materials":
      return {
        ...fallback,
        why: "Check which materials the released drawing specifies.",
      };
    case "webProduct":
      return {
        ...fallback,
        why: "Check how the company describes this product on its website.",
      };
    case "assemblyCountry":
      return {
        ...fallback,
        why: "Check where the company assembles the product.",
      };
    default:
      if (claim.id.startsWith("historical-cast-"))
        return {
          ...fallback,
          why: "The historical casting certificate needs a match to the received lot.",
          action: "View certificate",
        };
      return fallback;
  }
}

function evidenceTariffCodes(claim) {
  if (claim.id !== "tariffConflict") return [];
  return String(claim.value).match(/\b\d{4}\.\d{2}\b/g) || [];
}

function evidenceImportButton() {
  const staged = state.staged[0];
  const label = mockWorkspace
    ? "Import sample supplier declaration"
    : "Import records";
  const available = !mockWorkspace || staged;
  return button(
    label,
    `${mockWorkspace && staged ? `data-stage="${esc(staged.document.id)}"` : 'data-action="choose"'} ${busy || !available ? "disabled" : ""}`,
    "primary",
  );
}

function evidenceAffectedIds(history) {
  if (!history) return [];
  return (
    history.affected ??
    state.changes
      .find((change) => change.at === history.at)
      ?.items.map((item) => item.id) ??
    []
  ).filter((id) => model.byId[id]);
}

function evidenceImportResult(history) {
  if (!history.added && !history.staged) {
    if (history.duplicate)
      return `No new records added. ${evidenceCount(history.duplicate, "duplicate")} skipped.`;
    if (history.rejected?.length)
      return "No records could be imported. Check Import history for details and try another file.";
    return "No records were added. Choose another file to try again.";
  }
  const created = history.created || 0;
  const updated = history.affected
    ? history.affected.length - created
    : history.changes;
  return [
    `${evidenceCount(history.added, "record")} added`,
    created ? `${evidenceCount(created, "finding")} added` : "",
    updated ? `${evidenceCount(updated, "finding")} updated` : "",
    history.staged ? `${history.staged} reserved for later review` : "",
    history.rejected?.length
      ? `${evidenceCount(history.rejected.length, "record")} could not be read`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

function evidenceHeading() {
  const latestImport =
    mockWorkspace && state.imports.length === 1 ? null : state.imports[0];
  const identity = String(model.byId.productName?.value || "").match(
    /^(.*?)\s+Rev\s+([^·]+?)(?:\s*·|$)/i,
  );
  const subtitle = identity
    ? `${identity[1]} · Rev ${identity[2]}`
    : model.byId.productName?.value ||
      "Import records to identify the product and revision.";
  const message = busy
    ? progress
    : evidenceImportError ||
      (latestImport ? evidenceImportResult(latestImport) : "");
  const affected =
    !busy && !evidenceImportError && evidenceAffectedIds(latestImport).length;
  const fileInput =
    '<input id="raw-files" type="file" multiple hidden accept=".zip,.pdf,.xlsx,.csv,.docx,.eml,.edi,.jpg,.png,.html,.txt">';
  return `<header class="evidence-heading">
    <div>
      ${mockWorkspace ? '<div class="evidence-sample"><span class="badge neutral">Sample workspace</span><a href="/dashboard">Open real workspace</a></div>' : ""}
      <h1 tabindex="-1">Evidence Workspace</h1>
      <p>${esc(subtitle)}</p>
    </div>
    <div class="evidence-import">${evidenceImportButton()}${mockWorkspace ? "" : fileInput}</div>
    <div class="evidence-feedback">
      <span id="import-progress" role="status" tabindex="-1" ${evidenceImportError ? 'class="import-error"' : ""}>${esc(message)}</span>
      ${affected ? button("View affected findings", 'data-action="evidence-affected"', "quiet") : ""}
    </div>
  </header>`;
}

function evidencePage() {
  const claims = model.claims.filter((claim) => !claim.component);
  const flagged = claims.filter((claim) => evidenceStatus(claim) === "Flagged");
  const pending = claims.filter(
    (claim) => evidenceStatus(claim) === "Awaiting review",
  );
  const approved = claims.filter((claim) => claim.accepted);
  const review = [...flagged, ...pending];
  const views = { review, approved, all: claims };
  const changed = evidenceAffected?.items || [];
  const visible = evidenceAffected
    ? evidenceAffected.ids.map((id) => model.byId[id]).filter(Boolean)
    : views[evidenceFilter];
  function row(claim) {
    const fact = evidenceFact(claim);
    const change = changed.find((item) => item.id === claim.id);
    return `<tr role="row" data-finding="${esc(claim.id)}">
      <th role="rowheader" scope="row">${esc(fact.title)}</th>
      <td role="cell" class="evidence-why">${esc(fact.why)}${change && display(change.before) !== display(change.after) ? `<small>${esc(display(change.before))} → ${esc(display(change.after))}</small>` : ""}</td>
      <td role="cell" class="evidence-state">${evidenceBadge(claim)}</td>
      <td role="cell" class="evidence-action">${button(fact.action, `data-claim="${esc(claim.id)}" aria-label="${esc(fact.action + " — " + fact.title)}"`)}</td>
    </tr>`;
  }
  let empty;
  if (!state.sources.length)
    empty = `<h3>No records yet</h3><p>Import the event ZIP or individual records to populate the review queue.</p><div class="import-actions">${evidenceImportButton()}${!mockWorkspace && !busy ? '<a class="button white" href="/sample#dashboard">Use sample data</a>' : ""}</div>`;
  else if (!claims.length && !evidenceAffected)
    empty = `<h3>No findings yet</h3><p>The imported records do not contain findings for this product. Add the buyer or product records to continue.</p>${evidenceImportButton()}`;
  else if (evidenceFilter === "review" && !evidenceAffected)
    empty = `<h3>You’re caught up</h3><p>There are no findings waiting for review.</p>${button("View all findings", 'data-evidence-filter="all"')}`;
  else if (evidenceFilter === "approved" && !evidenceAffected)
    empty = `<h3>No approved findings yet</h3><p>Approved findings will appear here after you review them.</p>${button("Open review queue", 'data-evidence-filter="review"')}`;
  else
    empty =
      "<h3>No findings available</h3><p>The findings linked to this import are unavailable.</p>";

  return `<div class="evidence-workspace flow">
    <section class="card evidence-summary" aria-label="Review progress">
      <div><b>${evidenceCount(review.length, "finding")} to review</b><span>${flagged.length} flagged · ${pending.length} awaiting review</span></div>
      <div><b><span data-testid="coverage">${reviewedParts().length} of ${model.parts.length}</span> input origins reviewed</b><span><a href="#tracker">Open CUSMA tracker</a></span></div>
    </section>
    <p class="evidence-meta">Assessment ${evidenceDate(Vault.asOf)} · ${evidenceCount(state.sources.length, mockWorkspace ? "sample source" : "source")}</p>
    <section class="card evidence-queue" aria-labelledby="evidence-queue-title" ${evidenceAffected ? 'data-testid="impact"' : ""}>
      <div class="evidence-queue-header">
        <h2 id="evidence-queue-title" tabindex="-1">${evidenceAffected ? "Affected findings" : "Review queue"}</h2>
        ${button("Source library", 'data-action="evidence-library"', "quiet")}
      </div>
      <div class="evidence-filters" role="group" aria-label="Filter findings">
        ${Object.entries(evidenceFilters)
          .map(([key, label]) =>
            button(
              `${label} ${views[key].length}`,
              `data-evidence-filter="${key}" aria-pressed="${!evidenceAffected && evidenceFilter === key}"`,
            ),
          )
          .join("")}
      </div>
      ${visible.length ? `<table class="evidence-table" role="table" aria-labelledby="evidence-queue-title"><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Finding</th><th scope="col" role="columnheader">Why it matters</th><th scope="col" role="columnheader">Status</th><th scope="col" role="columnheader">Action</th></tr></thead><tbody role="rowgroup">${visible.map(row).join("")}</tbody></table>` : `<div class="evidence-empty">${empty}</div>`}
    </section>
    ${evidenceLibrary()}
    ${evidenceHistory()}
  </div>`;
}

function evidenceLibrary() {
  return `<details class="card pad evidence-secondary" id="evidence-library">
    <summary>Source library <span>${state.sources.length}</span></summary>
    ${
      mockWorkspace
        ? "<p>These fictional records and review decisions belong to the sample workspace.</p>"
        : `<p>Originals and cited excerpts are available in the workspace that imported them.</p><div class="import-actions">${button("Import public website", `data-action="web" ${busy ? "disabled" : ""}`)}${state.staged.map((item) => button("Import supplier declaration", `data-stage="${esc(item.document.id)}" ${busy ? "disabled" : ""}`)).join("")}</div>
    ${state.staged.length ? "<p>The scoped archive import reserved supplier evidence for a separate review.</p>" : ""}`
    }
    ${
      state.sources.length
        ? `<ul class="source-list">${state.sources
            .map(
              ({ document: doc }) =>
                `<li><button class="text-button" data-source="${esc(doc.id)}">${esc(doc.name)}</button><span>${doc.ocr ? "OCR · " : ""}${esc(doc.kind)}</span>${doc.warnings?.length ? `<small>${esc(doc.warnings.join(" "))}</small>` : ""}</li>`,
            )
            .join("")}</ul>`
        : "<p>No sources imported yet.</p>"
    }
  </details>`;
}

function evidenceHistory() {
  return `<details class="card pad evidence-secondary" id="evidence-history">
    <summary>Import history</summary>
    ${
      state.imports.length
        ? `<ol class="evidence-history-list">${state.imports
            .map(
              (history, index) => `<li>
      <b>${esc(readableDate(history.at))}</b>
      <p>${history.added} added · ${evidenceCount(history.duplicate, "duplicate")} · ${history.staged} reserved · ${evidenceCount(history.changes, "finding")} updated${history.created ? ` · ${evidenceCount(history.created, "finding")} added` : ""} · ${history.skipped || 0} archive entries outside scope</p>
      ${history.rejected?.length ? `<h3>Unreadable or unsupported records</h3><ul>${history.rejected.map((item) => `<li>${esc(item.name)} · ${esc(item.reason)}</li>`).join("")}</ul>` : ""}
      ${evidenceAffectedIds(history).length ? button("View affected findings", `data-action="evidence-affected" data-import-index="${index}"`, "quiet") : ""}
    </li>`,
            )
            .join("")}</ol>`
        : "<p>No import attempts yet.</p>"
    }
  </details>`;
}

function evidenceSourceCard(ref, value, role) {
  const item = sourceIndex.get(ref.sourceId);
  const title = item?.document.name || ref.sourceName || role || "Cited source";
  return `<article class="ref evidence-source">
    <h4>${esc(title)}</h4>
    ${value ? `<strong class="evidence-code">${esc(value)}</strong>` : ""}
    ${ref.locator ? `<p class="source-locator">${esc(ref.locator)}</p>` : ""}
    ${ref.excerpt ? `<blockquote>${esc(ref.excerpt)}</blockquote>` : "<p>The cited excerpt is unavailable.</p>"}
    ${ref.english ? `<p lang="en"><b>English interpretation</b> ${esc(ref.english)}</p>` : (window.TracewayTranslate?.block(ref.excerpt) || "")}
    ${
      item
        ? button(
            "Open source record",
            `data-source="${esc(ref.sourceId)}" data-locator="${esc(ref.locator)}" aria-label="${esc("Open source record — " + title + (ref.locator ? " · " + ref.locator : ""))}"`,
          )
        : "<p>The original record is unavailable in this workspace.</p>"
    }
  </article>`;
}

function evidenceFinding(claim, part, history, form) {
  const fact = evidenceFact(claim);
  const [po, invoice] = evidenceTariffCodes(claim);
  const refs = claim.refs;
  const related =
    part?.refs.filter(
      (ref) =>
        !refs.some(
          (originRef) =>
            originRef.sourceId === ref.sourceId &&
            originRef.locator === ref.locator &&
            originRef.excerpt === ref.excerpt,
        ),
    ) || [];
  return `<div class="evidence-finding">
    <div class="evidence-detail-status">${evidenceBadge(claim)}${claim.status === "Deferred" ? "<span>Left unresolved</span>" : ""}</div>
    <h2>${esc(fact.title)}</h2>
    <dl class="evidence-original">
      <div><dt>Original claim</dt><dd>${esc(claim.label)}</dd></div>
      <div><dt>Proposed value</dt><dd>${esc(display(claim.value))}</dd></div>
      ${claim.accepted ? `<div><dt>Approved value</dt><dd>${esc(display(claim.effective))}</dd></div>` : ""}
    </dl>
    <p>${esc(claim.issue || fact.why)}</p>
    ${part ? `<p>${esc(part.id)} · ${esc(part.quantity)} ${esc(part.unit)} per mount · ${esc(part.supplier || "Supplier unresolved")}</p><p>${esc(part.certificateStatus)}. ${esc(part.scope)}</p>${part.issues.map((item) => `<p class="issue">${esc(item)}</p>`).join("")}` : ""}
    <h3>${po && invoice ? "Compare source documents" : "Supporting evidence"}</h3>
    ${
      po && invoice
        ? `<div class="evidence-comparison">${evidenceSourceCard(refs[0] || {}, po, "Buyer purchase order")}${evidenceSourceCard(refs[1] || {}, invoice, "Export invoice")}</div>${refs
            .slice(2)
            .map((ref) => evidenceSourceCard(ref))
            .join("")}`
        : refs.map((ref) => evidenceSourceCard(ref)).join("")
    }
    ${!refs.length ? "<p>No supporting records are linked to this finding. Import the missing evidence before approving it.</p>" : ""}
    ${related.length ? `<h3>Related component records</h3>${related.map((ref) => evidenceSourceCard(ref)).join("")}` : ""}
    ${history}
    ${form}
  </div>`;
}
