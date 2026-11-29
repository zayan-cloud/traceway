/* Shared format for the public buyer link and its approved JSON data. */
(() => {
  "use strict";
  const fields = Object.freeze({
    productName: "Product identity",
    materials: "Materials",
    assemblyCountry: "Assembly country",
    componentOrigins: "Component origin summaries",
    certifications: "Certifications",
  });
  const originBasis = "Received input. Finished-unit consumption unverified.";
  const referenceIds = (values) =>
    Array.isArray(values) &&
    values.length > 0 &&
    values.every(
      (value) => typeof value === "string" && /^EV-[a-f0-9-]{13}$/.test(value),
    );
  const text = (value) => typeof value === "string" && value.trim().length > 0;
  function project(data) {
    const payload = {},
      evidence = {};
    for (const key of Object.keys(fields)) {
      const value = data?.[key],
        refs = data?.evidence?.[key];
      if (!referenceIds(refs)) continue;
      if (key === "componentOrigins") {
        if (
          !Array.isArray(value) ||
          value.length !== refs.length ||
          !value.every((row) => text(row?.component) && text(row.country))
        )
          continue;
        payload[key] = value.map(({ component, country }) => ({
          component,
          country,
          basis: originBasis,
        }));
      } else if (
        text(value) ||
        (Array.isArray(value) && value.length && value.every(text))
      ) {
        payload[key] = value;
      } else continue;
      evidence[key] = refs;
    }
    if (data?.sample === true) payload.sample = true;
    return { ...payload, evidence };
  }
  function dateText(value) {
    if (typeof value !== "string" || !Number.isFinite(Date.parse(value)))
      return "";
    return new Intl.DateTimeFormat("en-CA", {
      dateStyle: "medium",
      timeZone: "America/Toronto",
    }).format(
      new Date(
        /^\d{4}-\d{2}-\d{2}$/.test(value) ? value + "T12:00:00Z" : value,
      ),
    );
  }
  function encode(snapshot) {
    const bytes = new TextEncoder().encode(JSON.stringify(snapshot));
    let binary = "";
    for (let cursor = 0; cursor < bytes.length; cursor += 4096)
      binary += String.fromCharCode(...bytes.subarray(cursor, cursor + 4096));
    return btoa(binary)
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/, "");
  }
  function decode(fragment) {
    if (!fragment || fragment.length > 80000)
      throw Error("Passport link is missing or too long.");
    const raw = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(
          atob(fragment.replaceAll("-", "+").replaceAll("_", "/")),
          (char) => char.charCodeAt(0),
        ),
      ),
    );
    const data = project(raw?.payload || raw);
    const total = raw?.originTotal;
    return {
      data,
      publishedAt: dateText(raw?.publishedAt) ? raw.publishedAt : null,
      version:
        Number.isSafeInteger(raw?.version) && raw.version > 0
          ? raw.version
          : null,
      originTotal:
        data.componentOrigins &&
        Number.isSafeInteger(total) &&
        total >= data.componentOrigins.length
          ? total
          : null,
    };
  }
  globalThis.PassportFormat = { fields, project, dateText, encode, decode };
})();
/* The public viewer renders only the supplied snapshot and never opens the workspace. */
(() => {
  "use strict";
  const target = document.querySelector(".buyer-shell #passport");
  if (!target) return;
  function append(tag, text, parent = target, className) {
    const node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    parent.append(node);
    return node;
  }
  function references(ids, parent) {
    append("small", ids.join(" · "), parent, "buyer-references");
  }
  function renderOrigins(data, originTotal) {
    const panel = append(
      "section",
      "",
      target,
      "card buyer-field buyer-origin",
    );
    append("h2", "Reviewed input origins", panel);
    const rows = data.componentOrigins;
    append(
      "p",
      originTotal == null
        ? `${rows.length} reviewed ${rows.length === 1 ? "input is" : "inputs are"} included in this snapshot.`
        : `${rows.length} of ${originTotal} component origins shared.`,
      panel,
      "buyer-coverage",
    );
    const table = append("table", "", panel);
    const headers = append("tr", "", append("thead", "", table));
    append("th", "Component", headers).scope = "col";
    append("th", "Origin", headers).scope = "col";
    const body = append("tbody", "", table);
    rows.forEach(({ component, country }, index) => {
      const row = append("tr", "", body);
      const cell = append("th", component, row);
      cell.scope = "row";
      references([data.evidence.componentOrigins[index]], cell);
      append("td", country, row);
    });
    if (originTotal != null && originTotal > rows.length) {
      const count = originTotal - rows.length;
      const row = append("tr", "", body, "buyer-unshared");
      append(
        "th",
        `${count} remaining ${count === 1 ? "input" : "inputs"}`,
        row,
      ).scope = "row";
      append("td", "Unknown or unreviewed", row);
    } else if (originTotal == null) {
      append(
        "p",
        "Other component origins are unknown or were not included in this version.",
        panel,
      );
    }
    append(
      "p",
      "These origins apply to received inputs. Their use in an individual finished unit has not been verified.",
      panel,
    );
  }
  function renderBuyer() {
    const metadata = document.getElementById("buyer-meta");
    metadata.replaceChildren();
    target.replaceChildren();
    try {
      const { data, publishedAt, version, originTotal } = PassportFormat.decode(
        location.hash.slice(1),
      );
      const keys = Object.keys(PassportFormat.fields).filter((key) =>
        Object.hasOwn(data, key),
      );
      if (!keys.length) throw Error("No shareable fields.");
      if (version) append("span", `Version ${version}`, metadata);
      if (publishedAt) {
        append(
          "time",
          PassportFormat.dateText(publishedAt),
          metadata,
        ).dateTime = publishedAt;
      }
      if (!version && !publishedAt)
        append("span", "Publication date unavailable", metadata);
      if (data.sample === true)
        append(
          "p",
          "Fictional sample passport. The product records and evidence are simulated.",
          target,
          "sample-buyer-label",
        );
      if (data.productName) {
        const identity = append(
          "section",
          "",
          target,
          "card buyer-field buyer-identity",
        );
        append("h2", "Product identity", identity);
        append(
          "p",
          Array.isArray(data.productName)
            ? data.productName.join(", ")
            : data.productName,
          identity,
        );
        references(data.evidence.productName, identity);
      }
      const specs = ["materials", "assemblyCountry", "certifications"].filter(
        (key) => Object.hasOwn(data, key),
      );
      if (specs.length) {
        const row = append("div", "", target, "buyer-specs");
        for (const key of specs) {
          const section = append("section", "", row, "card buyer-field");
          append("h2", PassportFormat.fields[key], section);
          const value = Array.isArray(data[key])
            ? data[key].join(", ")
            : data[key];
          const paragraph = append(
            "p",
            key === "certifications" ? "" : value,
            section,
          );
          if (key === "certifications") {
            for (const segment of value.split(/(\b\d{4}-\d{2}-\d{2}\b)/)) {
              const date =
                /^\d{4}-\d{2}-\d{2}$/.test(segment) &&
                PassportFormat.dateText(segment);
              if (date) append("time", date, paragraph).dateTime = segment;
              else paragraph.append(document.createTextNode(segment));
            }
          }
          references(data.evidence[key], section);
        }
      }
      if (data.componentOrigins) renderOrigins(data, originTotal);
      append(
        "p",
        "Reference IDs identify the supporting records in the publisher’s private evidence index.",
        target,
        "buyer-footnote",
      );
    } catch {
      target.replaceChildren();
      append(
        "p",
        "Open a buyer link generated from an approved publication.",
        target,
        "card pad",
      );
    }
  }
  window.addEventListener("hashchange", renderBuyer);
  renderBuyer();
})();
