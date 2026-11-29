/* Browser-only extraction of a released assembly BOM and its supporting input evidence.
 * Identifiers, amounts, document text and receipt references are read from imported bytes.
 * A received component's supporting evidence does not identify the lot in a finished unit. */
(() => {
  "use strict";
  const model = "AMB-240";
  const rev = "B";
  const release = /AMB-240-D01\s+Rev(?:ision)?\s*:?\s*B\b/i;
  const drawingNumber = /DWG\s*NO\.?\s*:?\s*AMB-240-D01\s+REV\s*:?\s*B\b/i;
  const isoDate = /\b\d{4}-\d{2}-\d{2}\b/;
  const idPattern = /^[A-Z]{2,3}(?:-[A-Z0-9]+){2,}$/;
  const clean = (value) =>
    String(value ?? "")
      .replace(/\s+/g, " ")
      .trim();
  const norm = (value) =>
    clean(value)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const literal = (value) =>
    String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const hasId = (text, id) =>
    !!id &&
    new RegExp(`(^|[^a-z0-9-])${literal(id)}(?=$|[^a-z0-9-])`, "i").test(text);
  const textLines = (page) =>
    page.text
      .split(/[\r\n]+/)
      .map(clean)
      .filter(Boolean);
  const firstLine = (page, test) =>
    textLines(page).find((l) => test.test(l)) || "";
  const dateOf = (value) => String(value || "").match(isoDate)?.[0] || "";
  const ref = (page, excerpt, english) => ({
    sourceId: page.doc.id,
    locator: page.locator,
    excerpt: clean(excerpt),
    ...(english ? { english } : {}),
  });
  const rowRef = (row) => ({
    sourceId: row.doc.id,
    locator: `${row.sheet.name} · row ${row.number}`,
    excerpt: row.cells.filter(Boolean).join(" | "),
  });
  const num = (v) =>
    v === "" || v == null || !Number.isFinite(Number(v)) ? null : Number(v);
  function tables(documents) {
    return documents.flatMap((doc) =>
      (doc.sheets || []).map((sheet) => ({
        doc,
        sheet,
        rows: (sheet.rows || []).map((r) => ({
          doc,
          sheet,
          number: r.row,
          cells: r.cells.map(clean),
        })),
      })),
    );
  }
  function tableRows(tabs, required) {
    const result = [];
    for (const t of tabs) {
      const hi = t.rows.findIndex((r) =>
        required.every((name) => r.cells.some((v) => norm(v) === name)),
      );
      if (hi < 0) continue;
      const headers = t.rows[hi].cells.map(norm);
      for (const row of t.rows.slice(hi + 1)) {
        result.push({
          ...row,
          get: (label) => row.cells[headers.indexOf(label)] || "",
        });
      }
    }
    return result;
  }
  function readItemFreight(documents, goodIds) {
    // Require an explicit freight column and a reference tied to a known good.
    const required = [
      "charge reference",
      "part number",
      "currency",
      "freight amount",
    ];
    const charges = new Map();
    const conflicts = new Map();
    for (const row of tableRows(tables(documents), required)) {
      const id = row.get("charge reference");
      const goodId = row.get("part number").toUpperCase();
      const currency = row.get("currency").toUpperCase();
      const rawAmount = row.get("freight amount");
      const rawQuantity = row.get("quantity");
      const amount = Number(rawAmount);
      if (
        !id ||
        !goodIds.has(goodId) ||
        !/^[A-Z]{3}$/.test(currency) ||
        !/^\d+(?:\.\d{1,2})?$/.test(rawAmount) ||
        !Number.isSafeInteger(Math.round(amount * 100))
      )
        continue;
      const quantity =
        /^\d+(?:\.\d+)?$/.test(rawQuantity) &&
        Number.isFinite(Number(rawQuantity))
          ? Number(rawQuantity)
          : null;
      const unit = row.get("unit");
      const shipmentId = row.get("shipment reference");
      const key = JSON.stringify([id, goodId]);
      const signature = JSON.stringify([
        currency,
        amount,
        quantity,
        unit,
        shipmentId,
      ]);
      if (conflicts.has(key)) continue;
      if (charges.has(key)) {
        if (charges.get(key).signature !== signature) {
          charges.delete(key);
          conflicts.set(key, goodId);
        }
        continue;
      }
      charges.set(key, {
        id,
        goodId,
        currency,
        amount,
        quantity,
        unit,
        shipmentId,
        ref: rowRef(row),
        signature,
      });
    }
    return { lines: [...charges.values()], conflicts: [...conflicts.values()] };
  }
  function country(value) {
    const v = norm(value);
    if (/\b(united states(?: of america)?|u\.?s\.?a\.?)\b/.test(v))
      return "United States";
    if (/\bcanada\b/.test(v)) return "Canada";
    if (/\btaiwan\b/.test(v)) return "Taiwan";
    if (/\bmexi[qc][ou]\b/.test(v)) return "Mexico";
    if (/\b(united arab emirates|emirats arabes unis)\b/.test(v))
      return "United Arab Emirates";
    return null;
  }
  const sourcedBy = (p, supplier) =>
    !!supplier && norm(p.text).includes(norm(supplier));
  function knownSupplierDates(source, receipt) {
    const when = dateOf(receipt.get("date"));
    const issued = dateOf(
      firstLine(source, /\b(?:invoice date|date)\b.*?\d{4}-\d{2}-\d{2}/i),
    );
    return !!issued && !!when && issued <= when;
  }
  function extractBill(tabs, pages) {
    const bom = tabs.find(
      (t) =>
        t.sheet.name === model &&
        t.rows.some((r) => /Engineering BOM/i.test(r.cells[0])) &&
        t.rows.some(
          (r) =>
            release.test(r.cells.join(" ")) &&
            /Status:\s*Released/i.test(r.cells.join(" ")),
        ),
    );
    const drawing = pages.find(
      (p) =>
        drawingNumber.test(clean(p.text)) && /BILL OF MATERIALS/i.test(p.text),
    );
    const parts = [],
      facts = [],
      issues = [];
    const drawingRows = new Map();
    if (drawing) {
      for (const line of textLines(drawing)) {
        const m = line.match(
          /\b\d+\s+([A-Z]{2,3}(?:-[A-Z0-9]+){2,})\s+(.+?)\s+(\d+(?:\.\d+)?)\s+(kg|ea|kit|set)\b/i,
        );
        if (m)
          drawingRows.set(m[1], {
            id: m[1],
            name: m[2],
            quantity: +m[3],
            unit: m[4],
            refs: [ref(drawing, line)],
          });
      }
    }
    const billRows = bom
      ? tableRows(
          [bom],
          ["input p/n", "qty", "ext cost cad", "supplier"],
        ).filter((r) => idPattern.test(r.get("input p/n")))
      : [];
    const summary = tableRows(tabs, [
      "part no.",
      "name",
      "drawing / rev",
      "rev date",
    ]).find(
      (r) =>
        r.get("part no.") === model && release.test(r.get("drawing / rev")),
    );
    const billTitle = bom?.rows.find((r) =>
      /Engineering BOM/i.test(r.cells[0]),
    );
    const titleFromDrawing =
      drawing &&
      textLines(drawing).find(
        (l) =>
          /hybrid\b.+equipment mount/i.test(l) &&
          !/DWG NO|description/i.test(l),
      );
    const title =
      summary?.get("name") ||
      billTitle?.cells[0].replace(
        /^\S+\s+|\s*[-–—]\s*Engineering BOM\s*$/gi,
        "",
      ) ||
      titleFromDrawing;
    if (title && (drawing || billRows.length)) {
      const refs = [];
      if (summary) refs.push(rowRef(summary));
      if (billTitle) refs.push(rowRef(billTitle));
      if (titleFromDrawing) refs.push(ref(drawing, titleFromDrawing));
      facts.push({
        id: "productName",
        publicKey: "productName",
        label: "Product identity",
        value: `${model} Rev ${rev} · ${clean(title)}`,
        refs,
      });
    }
    if (drawing) {
      const mat = firstLine(drawing, /\bMATERIAL:\s*\S/i);
      if (mat)
        facts.push({
          id: "materials",
          publicKey: "materials",
          label: "Drawing material specification",
          value: clean(mat.split(/\bMATERIAL:\s*/i)[1]),
          refs: [ref(drawing, mat)],
        });
    }
    const costRows = tableRows(tabs, [
      "part no.",
      "input / line",
      "qty",
      "uom",
      "ext cad",
    ]).filter((row) => row.get("part no.") === model);
    for (const row of billRows) {
      const id = row.get("input p/n");
      const drawingRow = drawingRows.get(id);
      const part = {
        id,
        name: row.get("description"),
        material: row.get("description"),
        quantity: num(row.get("qty")),
        unit: row.get("uom"),
        supplier: row.get("supplier"),
        amount: num(row.get("ext cost cad")),
        currency: "CAD",
        scope: "",
        origin: null,
        originRefs: [],
        refs: [rowRef(row)],
        issues: [],
        certificateStatus: "No applicable certificate verified",
      };
      if (drawingRow) {
        part.refs.push(...drawingRow.refs);
        if (
          drawingRow.quantity !== part.quantity ||
          norm(drawingRow.unit) !== norm(part.unit)
        )
          part.issues.push(
            "Quantity or unit conflicts with the released drawing. Verify the revision before relying on the line.",
          );
      } else if (drawing)
        part.issues.push(
          "Released drawing line could not be independently matched to this workbook row.",
        );
      const cost = costRows.find((r) => r.get("input / line") === id);
      if (cost) {
        part.refs.push(rowRef(cost));
        if (
          num(cost.get("qty")) !== part.quantity ||
          num(cost.get("ext cad")) !== part.amount ||
          norm(cost.get("uom")) !== norm(part.unit)
        ) {
          part.amount = null;
          part.issues.push(
            "Standard costing and engineering BOM differ. Input value needs reconciliation.",
          );
        }
      }
      parts.push(part);
    }
    if (!parts.length && drawing)
      for (const row of drawingRows.values())
        parts.push({
          ...row,
          material: row.name,
          supplier: null,
          amount: null,
          currency: null,
          origin: null,
          originRefs: [],
          scope: "",
          issues: [
            "Engineering workbook required to match approved supplier and standard cost.",
          ],
          certificateStatus: "Unknown",
        });
    if (parts.length && !drawing)
      issues.push("Released engineering drawing has not been cross-checked.");
    if (!parts.length)
      issues.push(
        "Awaiting a readable released assembly drawing or its Rev B engineering workbook.",
      );
    return { parts, facts, issues };
  }
  function receivedRows(tabs, asOf) {
    return tableRows(tabs, [
      "rcv no.",
      "date",
      "supplier",
      "supplier doc",
      "item",
      "heat / lot",
    ]).filter(
      (row) =>
        row.get("rcv no.") &&
        dateOf(row.get("date")) &&
        dateOf(row.get("date")) <= asOf,
    );
  }
  function addOrigin(candidates, origin, scope, refs, certificateStatus) {
    if (origin && refs.every((r) => r?.sourceId && r.excerpt))
      candidates.push({ origin, scope, refs, certificateStatus });
  }
  function blanketDates(p) {
    const m = clean(p.text).match(
      /Blanket Period Covered From (\d{4}-\d{2}-\d{2}) to (\d{4}-\d{2}-\d{2})/i,
    );
    return m ? { from: m[1], to: m[2], text: m[0] } : null;
  }
  function isOriginUpdateDocument(doc) {
    return (doc.pages || []).some(
      (p) =>
        !!blanketDates(p) &&
        /covered originating goods/i.test(p.text) &&
        /hex bolt and nut sets\s+M10\s*[x×]\s*30/i.test(p.text),
    );
  }
  function matchBlanket(part, p, receipts, asOf, candidates) {
    const dimensions = part.name.match(/\bM\d+\s*[x×]\s*\d+\b/i)?.[0];
    const grade = part.name.match(/\bcl(?:ass)?\.?\s*(\d+\.\d+)/i)?.[1];
    if (
      !dimensions ||
      !grade ||
      !/bolt/i.test(part.name) ||
      !/nut/i.test(part.name) ||
      !sourcedBy(p, part.supplier)
    )
      return;
    const validity = blanketDates(p);
    if (!validity || !/Covered Originating Goods/i.test(p.text)) return;
    const rows = textLines(p);
    const compactDims = dimensions
      .replace(/\s/g, "")
      .replace("×", "x")
      .toLowerCase();
    const at = rows.findIndex(
      (l) =>
        /bolt and nut sets/i.test(l) &&
        l
          .replace(/\s/g, "")
          .replace("×", "x")
          .toLowerCase()
          .includes(compactDims),
    );
    if (at < 0) return;
    const description = rows.slice(at, at + 2).join(" ");
    if (
      !description.includes(grade) ||
      (/zinc/i.test(part.name) && !/zinc/i.test(description))
    )
      return;
    if (asOf < validity.from || asOf > validity.to) {
      part.refs.push(ref(p, validity.text));
      part.issues.push(
        `Supplier blanket is outside its coverage period ${validity.from} through ${validity.to}.`,
      );
      return;
    }
    const receipt =
      receipts.find(
        (r) =>
          r.get("heat / lot") &&
          dateOf(r.get("date")) >= validity.from &&
          dateOf(r.get("date")) <= validity.to,
      ) ||
      receipts.find(
        (r) =>
          dateOf(r.get("date")) >= validity.from &&
          dateOf(r.get("date")) <= validity.to,
      );
    if (!receipt) return;
    const dest = country(rows[at]);
    if (!dest) return;
    addOrigin(
      candidates,
      dest,
      `Supplier blanket ${validity.from} to ${validity.to}; receipt ${receipt.get("rcv no.")} dated ${dateOf(receipt.get("date"))}${receipt.get("heat / lot") ? `, lot ${receipt.get("heat / lot")}` : ""}. Matches fastener size, class, finish and supplier.`,
      [ref(p, description), ref(p, validity.text), rowRef(receipt)],
      `Supplier blanket valid through ${validity.to}`,
    );
  }
  function matchInvoice(part, p, receipts, candidates) {
    if (
      !/invoice/i.test(p.text) ||
      !hasId(p.text, part.id) ||
      !sourcedBy(p, part.supplier)
    )
      return;
    const receipt = receipts.find(
      (r) =>
        hasId(p.text, r.get("supplier doc")) &&
        hasId(p.text, r.get("po")) &&
        knownSupplierDates(p, r),
    );
    if (!receipt) return;
    const item = firstLine(
      p,
      new RegExp(`(?:^|\\s)${literal(part.id)}(?:\\s|$)`),
    );
    const summary =
      p.text.match(/Country of Origin\s*:\s*([\w .]+)(?=\n|$)/i) ||
      p.text.match(
        /Country of Origin[ \t]+(Taiwan|Canada|United States|USA|Mexico)\b/i,
      );
    const header = textLines(p).some((l, i, a) =>
      /Country of\s*Origin/i.test(l + " " + (a[i + 1] || "")),
    );
    const lineCountry =
      header && country(item.split(/\s+/).slice(-2).join(" "));
    const declared = country(summary?.[1]) || lineCountry;
    const originLine = summary ? summary[0] : item;
    if (declared)
      addOrigin(
        candidates,
        declared,
        `Invoice ${receipt.get("supplier doc")}; receipt ${receipt.get("rcv no.")} dated ${dateOf(receipt.get("date"))}. ${receipt.get("heat / lot") ? `Recorded lot ${receipt.get("heat / lot")}.` : "Lot unrecorded."}`,
        [ref(p, originLine), ref(p, item), rowRef(receipt)],
        null,
      );
  }
  function matchMill(part, p, receipts, candidates) {
    if (
      !/mill test report|certificate of inspection/i.test(p.text) ||
      !sourcedBy(p, part.supplier)
    )
      return;
    const plain = clean(p.text).replace(/[|]/g, " ");
    const record = receipts.find(
      (r) =>
        r.get("heat / lot") &&
        hasId(plain, r.get("heat / lot")) &&
        dateOf(plain) &&
        dateOf(plain) <= dateOf(r.get("date")),
    );
    if (!record) return;
    const form = /\b(plate|tube)\b/i.exec(part.name)?.[1];
    if (!form || !new RegExp(`\\b${form}\\b`, "i").test(plain)) return;
    const orig = plain.match(
      /manufactured\s+in\s+(Canada|USA|United States)\b/i,
    );
    if (!orig) return;
    const heatLine = firstLine(
      p,
      new RegExp(literal(record.get("heat / lot"))),
    );
    addOrigin(
      candidates,
      country(orig[1]),
      `Mill certificate for ${form} heat ${record.get("heat / lot")}; receipt ${record.get("rcv no.")} dated ${dateOf(record.get("date"))}. Other heats need their own certificate.`,
      [ref(p, orig[0]), ref(p, heatLine), rowRef(record)],
      `Mill certificate matched to heat ${record.get("heat / lot")}`,
    );
  }
  function distributorConflict(part, p, receipts) {
    if (
      !/supplier declaration/i.test(p.text) ||
      !hasId(p.text, part.id) ||
      !sourcedBy(p, part.supplier)
    )
      return false;
    const line = firstLine(p, new RegExp(literal(part.id)));
    if (!/various|unknown/i.test(line)) return false;
    part.refs.push(ref(p, line));
    const past = receipts.find(
      (r) => r.get("origin") && /per slip/i.test(r.get("origin")),
    );
    if (past) part.refs.push(rowRef(past));
    part.issues.push(
      `Distributor declares multiple or unknown sources.${past ? ` Earlier receiving entry says “${past.get("origin")}”.` : ""} Request the producer declaration for the supplied lot.`,
    );
    part.certificateStatus = "Distributor declines to certify origin";
    return true;
  }
  function frenchLots(parts, pages, receipts, facts, asOf) {
    for (const p of pages) {
      if (!/certificat d['’]usine/i.test(p.text)) continue;
      const plain = clean(p.text);
      const lot = plain.match(/Numéro de lot\s*:?\s*([\w-]+)/i)?.[1];
      const bill = plain.match(
        /Facture associée\s*:?\s*([A-Z]{2}-\d+-\d+)/i,
      )?.[1];
      const when = plain.match(
        /Date d['’]émission\s*:?\s*(\d{4}-\d{2}-\d{2})/i,
      )?.[1];
      if (!lot || !bill || !when || when > asOf) continue;
      for (const part of parts.filter(
        (x) => sourcedBy(p, x.supplier) && hasId(plain, x.id),
      )) {
        const invoice = pages.find(
          (x) =>
            /articles facturés/i.test(x.text) &&
            hasId(x.text, bill) &&
            hasId(x.text, part.id) &&
            hasId(x.text, lot) &&
            sourcedBy(x, part.supplier),
        );
        if (!invoice) continue;
        const line = firstLine(invoice, new RegExp(literal(part.id)));
        if (!hasId(line, lot)) continue;
        const billDate = dateOf(
          firstLine(invoice, /Date de.*?\d{4}-\d{2}-\d{2}/i),
        );
        if (!billDate || billDate < when || billDate > asOf) continue;
        const cast = plain.match(
          /Pays de coulée\s*:?\s*([A-Za-zÀ-ÿ]+(?:\s*\([^)]+\))?)/i,
        );
        if (!cast || !country(cast[1])) continue;
        const evidence = [
          ref(
            p,
            firstLine(p, /Pays de coulée/i),
            `Lot ${lot}; country of casting: ${cast[1]}.`,
          ),
          ref(
            p,
            firstLine(p, /Facture associée/i),
            `Associated invoice: ${bill}.`,
          ),
          ref(
            invoice,
            line,
            `Invoice line matches component ${part.id} and lot ${lot}.`,
          ),
        ];
        const current = receipts
          .filter((r) => r.get("item") === part.id && r.get("heat / lot"))
          .sort((a, b) =>
            dateOf(b.get("date")).localeCompare(dateOf(a.get("date"))),
          )[0];
        const mismatch = current && current.get("heat / lot") !== lot;
        const issue = mismatch
          ? `Receipt ${current.get("rcv no.")} lists lot ${current.get("heat / lot")}. A certificate for that lot is required.`
          : "No finished-job material issue record links this lot to the buyer shipment.";
        if (current) evidence.push(rowRef(current));
        part.refs.push(...evidence);
        part.issues.push(issue);
        facts.push({
          id: `historical-cast-${part.id}-${lot}`,
          label: `Historical casting evidence · ${part.name}`,
          value: `${cast[1]} · lot ${lot} · ${when}`,
          issue,
          refs: evidence,
        });
      }
    }
  }
  function supersededPurchase(part, pages, receipts) {
    const statement = pages.find(
      (p) =>
        /statement of account/i.test(p.text) &&
        sourcedBy(p, part.supplier) &&
        /VOID\s*[–—-]?\s*replaced/i.test(p.text),
    );
    if (!statement) return;
    const lines = textLines(statement);
    const i = lines.findIndex((l) => /VOID\s*[–—-]?\s*replaced/i.test(l));
    const notice = lines.slice(i, i + 2).join(" ");
    const receipt = receipts.find((r) => hasId(notice, r.get("supplier doc")));
    if (!receipt) return;
    const original = pages.find(
      (p) =>
        p !== statement &&
        /invoice details/i.test(p.text) &&
        hasId(p.text, receipt.get("supplier doc")) &&
        hasId(p.text, part.id),
    );
    if (!original) return;
    part.refs.push(
      ref(statement, notice),
      ref(
        original,
        firstLine(original, new RegExp(literal(receipt.get("supplier doc")))),
      ),
    );
    part.issues.push(
      `Purchase invoice ${receipt.get("supplier doc")} was voided and replaced. The input value shown comes from standard costing.`,
    );
  }
  function deriveEvidence(documents, asOf = "2026-11-27") {
    const ordered = Array.from(
      new Map(documents.map((d) => [d.id, d])).values(),
    ).sort((a, b) => String(a.id).localeCompare(String(b.id)));
    const tabs = tables(ordered);
    const pages = ordered.flatMap((doc) =>
      (doc.pages || []).map((p) => ({ ...p, doc, text: String(p.text || "") })),
    );
    const { parts, facts, issues } = extractBill(tabs, pages);
    const allReceipts = receivedRows(tabs, asOf);
    for (const part of parts) {
      const receipts = allReceipts.filter(
        (r) =>
          r.get("item") === part.id &&
          norm(r.get("supplier")) === norm(part.supplier),
      );
      const candidates = [];
      let supplierDispute = false;
      for (const p of pages) {
        matchBlanket(part, p, receipts, asOf, candidates);
        matchInvoice(part, p, receipts, candidates);
        matchMill(part, p, receipts, candidates);
        supplierDispute =
          distributorConflict(part, p, receipts) || supplierDispute;
      }
      supersededPurchase(part, pages, receipts);
      const countries = new Set(candidates.map((c) => c.origin));
      if (countries.size === 1 && !supplierDispute) {
        // Prefer dated supplier certification for its explicit scope; preserve other supporting receipts.
        const chosen =
          candidates.find((c) => c.certificateStatus) || candidates[0];
        part.origin = chosen.origin;
        part.scope = chosen.scope;
        part.originRefs = uniqueRefs(candidates.flatMap((c) => c.refs));
        if (chosen.certificateStatus)
          part.certificateStatus = chosen.certificateStatus;
        part.refs.push(...part.originRefs);
      } else {
        part.scope =
          "Awaiting supplier evidence applicable to this input and purchase.";
        if (countries.size > 1) {
          part.issues.push(
            "Different origin countries appear in the matched purchase records. Select a production lot and resolve the discrepancy.",
          );
          part.refs.push(...candidates.flatMap((c) => c.refs));
        }
        if (!supplierDispute && !countries.size)
          part.issues.push(
            "A BOM entry, supplier address or receiving entry alone does not verify material origin.",
          );
        const latest = receipts
          .slice()
          .sort((a, b) =>
            dateOf(b.get("date")).localeCompare(dateOf(a.get("date"))),
          )[0];
        if (latest) part.refs.push(rowRef(latest));
      }
    }
    frenchLots(parts, pages, allReceipts, facts, asOf);
    for (const part of parts) part.refs = uniqueRefs(part.refs);
    return { parts, facts, issues };
  }
  function uniqueRefs(refs) {
    return [
      ...new Map(
        refs.map((r) => [`${r.sourceId}|${r.locator}|${r.excerpt}`, r]),
      ).values(),
    ];
  }
  globalThis.deriveEvidence = deriveEvidence;
  globalThis.readItemFreight = readItemFreight;
  globalThis.isOriginUpdateDocument = isOriginUpdateDocument;
})();
