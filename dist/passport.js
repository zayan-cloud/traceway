"use strict";

let passportSaving = false;
let passportMessage = "";
let passportError = false;

const passportDate = (value) =>
  `<time datetime="${esc(value)}">${esc(PassportFormat.dateText(value) || "Date unavailable")}</time>`;

function passportPage() {
  return `<div id="passport-editor">${passportContent()}</div>`;
}

function passportContent() {
  const { available, selected, changed } = Vault.publicationDraft(state, model);
  const published = latest();
  const originCount = reviewedParts().length;
  const total = model.parts.length;
  const identity = model.byId.productName;
  const product =
    identity?.effective || identity?.value || "Product identity pending";
  const count = Object.keys(selected).length;
  const publishLabel = passportSaving
    ? published
      ? "Updating passport…"
      : "Publishing passport…"
    : published
      ? "Update passport"
      : "Publish passport";
  const publishHint = !Object.keys(available).length
    ? "Review the supporting evidence to make fields available."
    : !count
      ? "Select at least one approved field."
      : published && !changed
        ? "The selected fields match the published version."
        : published
          ? "The current buyer link keeps its original snapshot. Updating creates a new link."
          : "Publishing creates a dated snapshot and a buyer link.";

  return `<section class="card passport-product" aria-label="Current product">
    <div><h2>${esc(product)}</h2>
      <details data-passport-detail="review"><summary>Review details</summary>
        <p>${state.sources.length} private ${state.sources.length === 1 ? "source" : "sources"} · Assessment ${passportDate(Vault.asOf + "T12:00:00Z")}</p>
      </details></div>
    <div class="passport-progress">
      <strong>${originCount} of ${total} component origins reviewed</strong>
      ${total ? `<progress aria-label="Component origins reviewed" value="${originCount}" max="${total}"></progress>` : ""}
    </div>
  </section>
  <div class="passport-layout">
    <section class="card passport-choices" aria-labelledby="passport-fields-title">
      <div class="passport-card-head"><h2 id="passport-fields-title">Choose what to share</h2>
        <p>Select the details to include in the next buyer snapshot.</p></div>
      <fieldset ${passportSaving ? "disabled" : ""}>
        <legend class="sr-only">Approved product details</legend>
        ${Object.entries(Vault.fields)
          .map(([key, label]) =>
            passportField(
              key,
              key === "componentOrigins" ? "Component origins" : label,
              available[key],
              Boolean(selected[key]),
            ),
          )
          .join("")}
      </fieldset>
      <div class="passport-publish">
        <div class="passport-publish-line"><strong>${count} of ${Object.keys(Vault.fields).length} fields selected</strong>
          ${button(publishLabel, `id="passport-publish" data-action="publish" aria-describedby="passport-publish-hint" ${passportSaving || !count || !changed ? "disabled" : ""}`, "primary")}</div>
        <p id="passport-publish-hint">${esc(publishHint)}</p>
        <p class="passport-privacy">${icon("lock", 16)}<span>Anyone with the buyer link can see the selected fields, reference IDs, and snapshot details. Source files, reviewer notes, and the internal evidence index stay in this browser workspace.</span></p>
        <p id="passport-status" tabindex="-1" role="status" class="passport-status ${passportError ? "passport-error" : ""}">${esc(passportMessage)}</p>
      </div>
    </section>
    ${passportSummary(published)}
  </div>`;
}

function passportField(key, label, field, checked) {
  const claims = model.claims.filter((claim) => claim.publicKey === key);
  const originField = key === "componentOrigins";
  const hasSources = claims.some((claim) => claim.refs.length);
  const canReview = claims.some(
    (claim) => claim.value && claim.refs.length && !claim.issue,
  );
  const status = field
    ? "Approved"
    : canReview
      ? "Pending review"
      : "Unavailable";
  const summary = field
    ? originField
      ? `${field.value.length} of ${model.parts.length} inputs eligible to share`
      : key === "certifications"
        ? display(field.value).replace(
            /\b\d{4}-\d{2}-\d{2}\b/g,
            (date) => PassportFormat.dateText(date) || date,
          )
        : display(field.value)
    : canReview
      ? "Approve the supporting claim to select this field."
      : hasSources
        ? "Resolve the supporting evidence before sharing this field."
        : "Import records that support this field.";
  const action =
    originField && model.parts.length
      ? '<a href="#tracker">Review component origins</a>'
      : hasSources
        ? '<a href="#evidence">Review supporting evidence</a>'
        : '<a href="#evidence">Import supporting records</a>';
  const expanded = field && (originField || summary.length > 92);
  const short =
    !originField && expanded
      ? summary.slice(0, 89).replace(/\s+\S*$/, "") + "…"
      : summary;
  const detail =
    originField && field
      ? `<ul>${field.value.map(({ component, country }) => `<li>${esc(component)} · ${esc(country)}</li>`).join("")}</ul>
       <p>Eligible origins describe received inputs. Other input origins remain unresolved or unreviewed.</p>`
      : `<p>${esc(summary)}</p>`;
  return `<div class="passport-field">
    <input type="checkbox" id="passport-field-${key}" data-share="${key}" aria-describedby="passport-summary-${key} passport-state-${key}" ${checked ? "checked" : ""} ${field ? "" : "disabled"}>
    <div class="passport-field-copy"><label for="passport-field-${key}">${esc(label)}</label>
      <p id="passport-summary-${key}">${esc(short)}</p>
      ${expanded ? `<details data-passport-detail="${key}"><summary>${originField ? "View eligible origins" : "Show full value"}</summary>${detail}</details>` : ""}
      ${field ? "" : action}
    </div>
    <span class="badge ${status === "Approved" ? "good" : status === "Pending review" ? "warn" : "neutral"}" id="passport-state-${key}">${status}</span>
  </div>`;
}

function passportSummary(published) {
  if (!published)
    return `<section class="card passport-publication">
      <h2>Published passport</h2>
      <p class="passport-empty">No passport published yet</p>
      <p>Select approved fields and publish to create a buyer view and JSON export.</p>
    </section>`;
  const payload = PassportFormat.project(published.payload);
  const count = Object.keys(Vault.fields).filter((key) =>
    Object.hasOwn(payload, key),
  ).length;
  return `<section class="card passport-publication">
    <h2>Published passport</h2>
    <div data-testid="snapshot">
      <span class="badge good">Published</span>${payload.sample ? ' <span class="badge warn">Fictional sample</span>' : ""}
      <p class="passport-version">Version ${state.publications.length}</p>
      <dl><div><dt>Publication date</dt><dd>${passportDate(published.at)}</dd></div>
      <div><dt>Published fields</dt><dd>${count} ${count === 1 ? "field" : "fields"}</dd></div></dl>
    </div>
    ${button("Preview buyer view", 'id="passport-preview" data-action="buyer"', "white")}
    <details class="passport-more" data-passport-detail="options">
      <summary>More options</summary>
      ${button("Export approved JSON", 'data-action="export"')}
      <details class="passport-index" data-passport-detail="index">
        <summary>Internal evidence index</summary>
        <p>Visible only in this workspace. Buyer links and exports include reference IDs without this index.</p>
        ${Object.entries(published.citations || {})
          .map(
            ([id, citation]) =>
              `<div class="ref"><b>${esc(id)}</b>${refsMarkup(citation.refs)}</div>`,
          )
          .join("")}
      </details>
    </details>
  </section>`;
}

function paintPassport(focusId) {
  const root = el("passport-editor");
  if (!root) return;
  const previous =
    root.contains(document.activeElement) && document.activeElement.id;
  const expanded = new Set(
    [...root.querySelectorAll("details[open]")].map(
      (item) => item.dataset.passportDetail,
    ),
  );
  root.innerHTML = passportContent();
  for (const item of root.querySelectorAll("details")) {
    if (expanded.has(item.dataset.passportDetail)) item.open = true;
  }
  const control = el(focusId || previous);
  if (control && !control.disabled) control.focus({ preventScroll: true });
}

async function changePassportField(control) {
  const id = control.dataset.share;
  const selected = control.checked;
  const signature = Vault.shareable(model)[id]?.signature;
  if (!signature || passportSaving) {
    paintPassport(control.id);
    return;
  }
  passportSaving = true;
  passportMessage = "";
  passportError = false;
  paintPassport();
  try {
    if (!(await verifyAccess())) throw Error("Sign in again to save changes.");
    adopt(
      await Vault.change((s) => {
        if (Vault.shareable(Vault.graph(s))[id]?.signature !== signature)
          throw Error(
            "The supporting evidence changed. Review the field before selecting it.",
          );
        if (selected) s.sharing[id] = signature;
        else delete s.sharing[id];
      }),
    );
  } catch (error) {
    passportError = true;
    passportMessage = error.message;
  } finally {
    passportSaving = false;
    paintPassport(control.id);
  }
}

async function publishPassport() {
  if (passportSaving) return;
  passportSaving = true;
  passportError = false;
  passportMessage = "Saving the approved snapshot…";
  paintPassport("passport-status");
  try {
    if (!(await verifyAccess())) throw Error("Sign in again to publish.");
    adopt(await Vault.change(Vault.publish));
    passportMessage = `Passport version ${state.publications.length} published.`;
  } catch (error) {
    passportError = true;
    passportMessage = error.message;
  } finally {
    passportSaving = false;
    if (view === "passport") paintPassport("passport-status");
  }
}

function buyerUrl(publication) {
  const url = new URL("/buyer.html", location.origin);
  url.hash = PassportFormat.encode({
    payload: PassportFormat.project(publication.payload),
    version: state.publications.indexOf(publication) + 1,
    publishedAt: publication.at,
    originTotal: publication.originTotal,
  });
  return url.href;
}

function previewPassport() {
  const publish = latest();
  if (!publish) return;
  const url = esc(buyerUrl(publish));
  dialog(
    "Preview buyer view",
    `<div class="passport-preview-bar"><p>Version ${state.publications.length} · ${passportDate(publish.at)}</p>
      <a href="${url}" target="_blank" rel="noopener noreferrer" class="button white">Open standalone buyer view</a></div>
      <iframe class="passport-preview" title="Published buyer passport" src="${url}" sandbox="allow-scripts"></iframe>`,
  );
}
