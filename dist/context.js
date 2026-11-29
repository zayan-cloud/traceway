/* Evidence about the buyer request, site, certificates and dispatch. All private
 * values are parsed from records supplied to the current browser workspace. */
(() => {
  "use strict";
  const targetPart = "AMB-240";
  const countryNames = { CA: "Canada", US: "United States", MX: "Mexico" };
  const compact = (s) =>
    String(s || "")
      .replace(/\s+/g, " ")
      .trim();
  const cityCase = (s) =>
    s.toLowerCase().replace(/(^|[ -])\p{L}/gu, (c) => c.toUpperCase());
  const day = (s) =>
    /^\d{8}$/.test(s || "")
      ? s.slice(0, 4) + "-" + s.slice(4, 6) + "-" + s.slice(6)
      : null;
  const isoDate = /\d{4}-\d{2}-\d{2}/;
  const tariffCode = /\b\d{4}\.\d{2}\b/;
  const entire = (doc) => doc.pages.map((p) => p.text).join("\n");

  function ref(doc, page, quote, english) {
    return {
      sourceId: doc.id,
      locator: page.locator,
      excerpt: compact(quote),
      ...(english ? { english } : {}),
    };
  }

  function matchReference(doc, pattern) {
    for (const page of doc.pages) {
      const match = compact(page.text).match(pattern);
      if (match) return ref(doc, page, match[0]);
    }
    return null;
  }

  function sourcePage(doc, text) {
    return (
      doc.pages.find((page) => compact(page.text).includes(compact(text))) ||
      doc.pages[0]
    );
  }

  function evidenceRow(doc, match) {
    for (const page of doc.pages) {
      const line = page.text
        .split(/\r?\n/)
        .find((line) => match.test(line.trim()));
      if (line) return { text: line.trim(), ref: ref(doc, page, line) };
    }
    return null;
  }

  // Extract segments through the next segment separator. The document reader
  // may expose all EDI in one source, or split individual segments into pages.
  function readSegments(doc) {
    return entire(doc)
      .split(/[~\n]+/)
      .map((s) => s.trim())
      .filter((s) => s.includes("*"))
      .map((raw) => ({
        raw,
        cols: raw.split("*"),
        ref: ref(doc, sourcePage(doc, raw), raw),
      }));
  }

  function party(segments, qualifier) {
    const start = segments.findIndex(
      ({ cols }) => cols[0] === "N1" && cols[1] === qualifier,
    );
    if (start < 0) return null;
    for (const s of segments.slice(start + 1)) {
      if (!["N2", "N3", "N4"].includes(s.cols[0])) break;
      if (s.cols[0] !== "N4") continue;
      const [, rawCity, region, , code] = s.cols;
      if (!rawCity || !countryNames[code]) return null;
      const city = cityCase(rawCity);
      return {
        id: city.toLowerCase().replace(/\s+/g, "-") + "-" + code.toLowerCase(),
        city,
        region,
        country: countryNames[code],
        refs: [s.ref],
      };
    }
    return null;
  }

  function shipmentData(docs) {
    const destinations = new Map(),
      shipments = new Map();
    for (const doc of docs) {
      if (!/ST\*(850|856)\*/.test(entire(doc))) continue;
      const segments = readSegments(doc);
      const first = (tag) => segments.find(({ cols }) => cols[0] === tag);
      const lineIndex = segments.findIndex(
        ({ cols }) =>
          ["LIN", "PO1"].includes(cols[0]) &&
          cols.some((v, i) => v === "VP" && cols[i + 1] === targetPart),
      );
      const to = party(segments, "ST");
      if (!to || lineIndex < 0) continue;
      destinations.set(to.id, {
        ...to,
        refs: [...to.refs, segments[lineIndex].ref],
      });
      const bsn = first("BSN"),
        from = party(segments, "SF");
      if (first("ST").cols[1] !== "856" || !bsn || !from) continue;
      const carrier = first("TD5");
      const quantity = segments[lineIndex + 1];
      const allItems = segments.filter(({ cols }) => cols[0] === "LIN");
      const shipped = segments.find(
        ({ cols }) => cols[0] === "DTM" && cols[1] === "011",
      );
      const shipmentId = bsn.cols[2];
      const productQty =
        quantity?.cols[0] === "SN1" ? Number(quantity.cols[2]) : null;
      const shipmentDate = day(shipped?.cols[2] || bsn.cols[3]);
      if (!shipmentId || !shipmentDate) continue;
      shipments.set(shipmentId, {
        id: shipmentId,
        from: from.city,
        to: to.city,
        destinationId: to.id,
        carrier: carrier?.cols[5] || null,
        mode:
          carrier?.cols[4] === "M" ? "Motor freight" : carrier?.cols[4] || null,
        date: shipmentDate,
        base: null,
        fees: null,
        currency: null,
        status: "Unknown",
        quantity: productQty,
        inputIds: [targetPart],
        allocation:
          productQty == null
            ? "Allocation unknown"
            : productQty +
              " units of " +
              targetPart +
              " on a " +
              allItems.length +
              "-line dispatch; freight allocation unknown",
        refs: [
          bsn.ref,
          ...(shipped ? [shipped.ref] : []),
          ...from.refs,
          ...to.refs,
          segments[lineIndex].ref,
          ...(quantity?.cols[0] === "SN1" ? [quantity.ref] : []),
          ...(carrier ? [carrier.ref] : []),
        ],
      });
    }
    return {
      destinations: [...destinations.values()],
      shipments: [...shipments.values()],
    };
  }

  function websiteContext(docs, facts) {
    const web = docs.filter((d) => d.kind === "website");
    const section = (pattern) => {
      for (const doc of web) {
        const p = doc.pages.find((page) => pattern.test(page.locator));
        if (p) return ref(doc, p, p.text);
      }
      return null;
    };
    const product = section(/Variants.*AMB-240/i);
    if (product)
      facts.push({
        id: "webProduct",
        label: "Website product description",
        value: product.excerpt,
        refs: [product],
      });
    const headline = section(/manufacturing headline/),
      addr = section(/municipality and country/);
    const city = headline?.excerpt.match(/made in (.+?) since \d{4}/i)?.[1];
    const address = addr?.excerpt.split(",").map((s) => s.trim());
    const facility = { city: null, country: null, refs: [] };
    if (
      city &&
      address?.length >= 3 &&
      address[0] === city &&
      countryNames.CA === address.at(-1)
    ) {
      Object.assign(facility, {
        city,
        country: address.at(-1),
        refs: [headline, addr],
      });
      facts.push({
        id: "assemblyCountry",
        label: "Assembly country",
        value: facility.country,
        refs: facility.refs,
        publicKey: "assemblyCountry",
      });
    }
    const claim = section(/sourcing headline/);
    if (claim)
      facts.push({
        id: "sourceMarketing",
        label: "Website sourcing assertion",
        value: claim.excerpt,
        refs: [claim],
        issue:
          "The company-wide sourcing statement requires component and lot evidence. It cannot establish an input’s country of origin.",
      });
    return facility;
  }

  function buyerContext(docs, facts) {
    const requestDoc = docs.find((d) =>
      /requires a CUSMA\/USMCA certification of origin/i.test(
        compact(entire(d)),
      ),
    );
    if (requestDoc) {
      const buyerRequest = matchReference(
        requestDoc,
        /[^.!?<>]*?requires a CUSMA\/USMCA certification of origin[^.]+\./i,
      );
      const tariff = matchReference(
        requestDoc,
        /Please also confirm the HTS classification[^.]+\.\d{2}\)\./i,
      );
      if (buyerRequest)
        facts.push({
          id: "buyerRequest",
          label: "Buyer request",
          value: buyerRequest.excerpt.trim(),
          refs: [buyerRequest, ...(tariff ? [tariff] : [])],
        });
    }
    const po = docs.find(
      (d) =>
        /PURCHASE ORDER/i.test(entire(d)) &&
        /\bHTS\b.*?Qty/is.test(entire(d)) &&
        evidenceRow(d, /^AMB-240\b/),
    );
    const invoice = docs.find(
      (d) =>
        /Invoice Details/i.test(entire(d)) &&
        /HS Code/i.test(entire(d)) &&
        evidenceRow(d, /^AMB-240\b/),
    );
    const purchaseRow = po && evidenceRow(po, /^AMB-240\b/),
      salesRow = invoice && evidenceRow(invoice, /^AMB-240\b/);
    const purchaseCode = purchaseRow?.text.match(tariffCode)?.[0],
      salesCode = salesRow?.text.match(tariffCode)?.[0];
    const partNo = (r) => r?.text.match(/\b[A-Z]{2,}-[A-Z]+-\d+\b/)?.[0];
    const poNumber = po && compact(entire(po)).match(/po_number\s+(\d+)/i)?.[1];
    const sameOrder =
      !!poNumber && invoice && compact(entire(invoice)).includes(poNumber);
    const samePart =
      partNo(purchaseRow) && partNo(purchaseRow) === partNo(salesRow);
    if (
      sameOrder &&
      samePart &&
      purchaseCode &&
      salesCode &&
      purchaseCode !== salesCode
    ) {
      const notes = docs.find((d) => /Informal HS Code Notes/i.test(entire(d)));
      const note =
        notes && matchReference(notes, /AMB-220\/240:[^\n]+?ask [^\s]+/i);
      facts.push({
        id: "tariffConflict",
        label: "HS candidates · confirmation pending",
        value: `Buyer PO ${purchaseCode}; exporter invoice ${salesCode}`,
        refs: [purchaseRow.ref, salesRow.ref, ...(note ? [note] : [])],
        issue:
          "The purchase order and export invoice use different classifications for the same buyer part and order. Obtain the broker’s classification rationale before completing the blanket certificate.",
      });
    }
    for (const doc of docs) {
      const full = compact(entire(doc));
      if (
        !/Blanket certification of origin/i.test(full) ||
        !/origin criterion/i.test(full)
      )
        continue;
      const row = evidenceRow(doc, /^AMB-240\b/);
      const blanket = matchReference(
        doc,
        /Blanket period\s+From \d{4}-\d{2}-\d{2} to \d{4}-\d{2}-\d{2}/i,
      );
      if (
        !row ||
        !blanket ||
        !partNo(row) ||
        (purchaseRow && partNo(purchaseRow) !== partNo(row))
      )
        continue;
      if (poNumber && !full.includes(poNumber)) continue;
      // An incomplete parse cannot be used as proof of a missing cell. Require
      // the part, customer-part token and origin-criterion cell on a single row.
      if (!tariffCode.test(row.text) && /\s[A-D]$/.test(row.text)) {
        facts.push({
          id: "blanketGap",
          label: "Blanket certificate · incomplete product row",
          value:
            targetPart +
            " has no six-digit HS classification on the signed row.",
          refs: [row.ref, blanket],
          issue:
            "The signed blanket certificate lists the product and an origin criterion. The HS classification cell is empty. Verify the current product-specific rule and complete the evidence before use.",
        });
      }
    }
  }

  function qualityContext(docs, facts, asOf) {
    const qualityWeb = docs
      .filter((d) => d.kind === "website")
      .flatMap((d) =>
        d.pages
          .filter((p) => /Quality · ISO/.test(p.locator))
          .map((p) => ref(d, p, p.text)),
      );
    for (const doc of docs) {
      const text = compact(entire(doc));
      if (
        /Lettre|audit de renouvellement/i.test(text) &&
        /est échu depuis/i.test(text)
      ) {
        const statement = matchReference(
          doc,
          /notre audit de renouvellement a été reporté à[^()]+?\(\d{4}-\d{2}-\d{2}\)\./i,
        );
        const expiry = statement?.excerpt.match(isoDate)?.[0];
        if (expiry) {
          const expired = expiry < asOf;
          const next = statement.excerpt.match(/reporté à (.+?)\./i)?.[1];
          const translation =
            "Renewal audit postponed" +
            (next ? " to " + next.replace(/janvier/i, "January") : "") +
            ". The previous supplier quality certificate expired on " +
            expiry +
            ".";
          const refs = [{ ...statement, english: translation }];
          const certificateId = text.match(/\b[A-Z]{2}-[A-Z]{2}-\d{3,}\b/)?.[0];
          const supplier = doc.pages[0].text.split("\n")[0].trim();
          const original =
            certificateId &&
            docs.find(
              (other) =>
                other.id !== doc.id &&
                entire(other).includes(certificateId) &&
                entire(other).includes(expiry) &&
                entire(other).includes(supplier) &&
                /Date d.expiration/i.test(entire(other)),
            );
          if (original) {
            const row = evidenceRow(original, /Date d.expiration/i);
            if (row)
              refs.push({
                ...row.ref,
                english:
                  "The original certificate gives the same expiry date as the renewal letter.",
              });
          }
          facts.push({
            id: "supplierQualityExpiry",
            label: "Supplier ISO 9001 · French renewal notice",
            value: (expired ? "Expired " : "Valid through ") + expiry,
            refs,
            issue:
              "Request the replacement supplier certificate. A planned audit does not extend the certificate’s validity or change material origin.",
          });
        }
      }
      if (
        /ISO 9001:2015 Initial Certification Quote/i.test(text) &&
        /initial certification for Avonbrook/i.test(text)
      ) {
        const original =
          matchReference(
            doc,
            /quote for ISO 9001:2015 initial certification for [^.]+?\(~?\d+ employees, single site\)/i,
          ) ||
          matchReference(doc, /ISO 9001:2015 Initial Certification Quote/i);
        const timing = matchReference(
          doc,
          /Stage 1 audit:\s*\d+ auditor-day[s]? \(proposed [^)]+\)/i,
        );
        facts.push({
          id: "companyISO",
          label: "Company ISO 9001 certification",
          value: "Initial certification quoted; certification unverified",
          refs: [...qualityWeb, original, timing].filter(Boolean),
          issue:
            "The website describes a quality system. The registrar supplied a quote for initial certification. Request an issued company certificate before sharing certified status.",
        });
      }
      if (
        /Certificate of Company Certification/i.test(text) &&
        /This certification applies to steel only/i.test(text) &&
        /Company Avonbrook/i.test(text)
      ) {
        const from = text.match(/Valid From\s+(\d{4}-\d{2}-\d{2})/i)?.[1];
        const to = text.match(/Valid To\s+(\d{4}-\d{2}-\d{2})/i)?.[1];
        const standard = text.match(
          /Standard\s+(CSA W\d+\.\d+,? Division \d+)/i,
        )?.[1];
        const scope = matchReference(
          doc,
          /This certification applies to steel only[^.]*\./i,
        );
        const validity = matchReference(doc, /Valid To\s+\d{4}-\d{2}-\d{2}/i);
        const standardRef = matchReference(
          doc,
          /Standard\s+CSA W\d+\.\d+,? Division \d+/i,
        );
        if (from && to && standard && scope && validity && standardRef) {
          const current = asOf >= from && asOf <= to;
          facts.push({
            id: "weldingScope",
            label: "Company welding certificate · steel scope",
            value: `${standard}, company steel welding only, valid ${from} to ${to}`,
            refs: [standardRef, scope, validity],
            ...(current
              ? { publicKey: "certifications" }
              : { issue: "Certificate outside its validity period." }),
          });
        }
      }
    }
  }

  function deriveContext(documents, asOf = "2026-11-27") {
    const docs = documents.filter(
      (d) => Array.isArray(d.pages) && d.pages.length,
    );
    const facts = [];
    const assembly = websiteContext(docs, facts);
    buyerContext(docs, facts);
    qualityContext(docs, facts, asOf);
    return {
      facts,
      issues: facts.filter((f) => f.issue).map((f) => f.issue),
      assembly,
      productId: targetPart,
      ...shipmentData(docs),
    };
  }

  async function loadAvonbrookWebsite() {
    // Same-origin data consists only of cited passages of public pages. The
    // capture CLI restores this asset directly from the manufacturer's website.
    let rows,
      captureMode = "Captured public website · offline copy";
    if (["localhost", "127.0.0.1"].includes(location.hostname)) {
      try {
        const live = await fetch("live-website.json", {
          signal: AbortSignal.timeout(25000),
          cache: "no-store",
        });
        if (
          live.ok &&
          (live.headers.get("content-type") || "").includes("application/json")
        ) {
          rows = await live.json();
          captureMode = "Live public website capture";
        }
      } catch {
        /* The dated public capture remains available during an outage. */
      }
    }
    if (!rows) {
      const response = await fetch("assets/website-evidence.json", {
        credentials: "same-origin",
      });
      if (!response.ok)
        throw Error(
          "The live and cached public website sources are unavailable.",
        );
      rows = await response.json();
    }
    return Promise.all(
      rows.map(async (r) => {
        const bytes = new TextEncoder().encode(
          r.url + "\n" + JSON.stringify(r.pages),
        );
        const hash = await crypto.subtle.digest("SHA-256", bytes);
        const id = Array.from(new Uint8Array(hash), (x) =>
          x.toString(16).padStart(2, "0"),
        ).join("");
        return {
          id,
          name: new URL(r.url).hostname + new URL(r.url).pathname,
          path: r.url,
          kind: "website",
          url: r.url,
          capturedAt: r.capturedAt,
          captureMode,
          pages: r.pages,
          sheets: [],
          warnings: [],
        };
      }),
    );
  }

  globalThis.deriveContext = deriveContext;
  globalThis.loadAvonbrookWebsite = loadAvonbrookWebsite;
})();
