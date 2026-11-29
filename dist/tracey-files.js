/* Answers and document excerpts are assembled entirely in the current browser workspace. */
const TraceyFiles = (() => {
  "use strict";

  const stop = new Set("a an about and are be can could did do does file files for from give had has have how i in imported is it its me my of on or our please say show tell than that the their them there these they this those to was were what when where which who why with would you your".split(" "));
  const aliases = { aluminum: "aluminium", expiry: "expire", expired: "expire", expiration: "expire", expires: "expire", shipped: "shipment", shipments: "shipment", dispatch: "shipment", dispatched: "shipment", shipping: "freight", hts: "hs", quantities: "quantity" };
  const index = new WeakMap();
  const normalized = (text) => String(text ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const compact = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
  const terms = (text) => new Set((normalized(text).match(/[\p{L}\p{N}]+/gu) || [])
    .map((word) => aliases[word] || (word.length > 4 && !word.endsWith("ss") ? word.replace(/s$/, "") : word))
    .filter((word) => !stop.has(word)));
  const overlap = (left, right) => [...left].filter((word) => right.has(word)).length;
  const concise = (text, limit = 330) => text.length > limit ? text.slice(0, limit).replace(/\s+\S*$/, "") + "…" : text;
  const topicWords = terms("buyer customer request requests asked asks require requirements certification certificate information purchasing purchase order exporter invoice hs code tariff classification conflicting conflict mismatch different difference compare blanket signed period missing incomplete gap expiry expire renewal valid date supplier iso status issues details list");

  function passages(document) {
    if (index.has(document)) return index.get(document);
    const rows = [];
    function add(locator, excerpt, context = "") {
      if (excerpt) rows.push({ sourceId: document.id, locator, excerpt, words: terms(excerpt), context: terms(context) });
    }
    for (const page of document.pages || []) {
      const words = compact(page.text).split(" ");
      for (let start = 0; start < words.length; start += 52)
        add(page.locator, words.slice(start, start + 68).join(" "), page.locator);
    }
    for (const sheet of document.sheets || [])
      for (const row of sheet.rows || [])
        add(`${sheet.name} · row ${row.row}`, (row.cells || row.values || []).map(compact).filter(Boolean).join(" · "), sheet.name);
    const entry = { name: terms(document.name), rows };
    index.set(document, entry);
    return entry;
  }

  function search(question, documents) {
    const wanted = terms(question);
    const required = Math.ceil(wanted.size * 0.6);
    if (!required) return [];
    const ranked = [];
    for (const document of documents) {
      const { name, rows } = passages(document);
      const byName = overlap(wanted, name);
      let best;
      for (const row of rows) {
        const content = overlap(wanted, row.words);
        const combined = [...wanted].filter((word) => row.words.has(word) || name.has(word) || row.context.has(word)).length;
        if (combined < required || (!content && byName < required)) continue;
        const score = combined * 5 + content * 3 + byName;
        if (!best || score > best.score) best = { row, score };
      }
      if (best) ranked.push(best);
    }
    return ranked.sort((a, b) => b.score - a.score).slice(0, 3)
      .map(({ row }) => ({ sourceId: row.sourceId, locator: row.locator, excerpt: concise(row.excerpt, 420) }));
  }

  function namedRecord(question, records, labels) {
    const phrase = ` ${normalized(question).replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
    const wanted = terms(question);
    let best, high = 0, tied = false;
    for (const record of records) {
      const score = Math.max(0, ...labels(record).filter(Boolean).map((label) => {
        const value = normalized(label).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        const words = terms(value);
        if (value.length >= 3 && phrase.includes(` ${value} `)) return 12 + words.size;
        const hits = overlap(wanted, words);
        return hits >= 2 && hits / words.size >= 0.45 ? hits + hits / words.size : 0;
      }));
      if (score > high) {
        best = record;
        high = score;
        tied = false;
      } else if (score && score === high) tied = true;
    }
    return tied ? undefined : best;
  }

  function claimAnswer(claim, title = claim?.label) {
    if (!claim?.refs.length || claim.value == null) return null;
    const value = claim.effective ?? claim.value;
    return {
      text: `${title}: ${Array.isArray(value) ? value.join(", ") : value}. Status: ${claim.status}.`.replace(/\.\./g, "."),
      lines: claim.issue ? [claim.issue] : [],
      refs: claim.refs,
    };
  }

  function matchesClaim(question, claim, documents, productId) {
    if (!claim) return false;
    const sourceIds = new Set(claim.refs.map((ref) => ref.sourceId));
    const wording = [claim.label, claim.value, claim.issue, productId,
      ...claim.refs.flatMap(({ excerpt, english }) => [excerpt, english]),
      ...documents.filter((doc) => sourceIds.has(doc.id)).map((doc) => doc.name),
    ];
    const evidenceWords = terms(wording.join(" "));
    return [...terms(question)].every((word) => topicWords.has(word) || evidenceWords.has(word));
  }

  function freightAnswer(freight, shipment, goods, perUnit) {
    const unitRate = (line) => line.quantity > 0 && line.unit ?
      ` · ${freightAmount(line.currency, line.amount / line.quantity)} per ${line.unit}` : "";
    if (shipment) {
      const entries = freight.byShipment.get(shipment.id)?.lines || [];
      const amount = shipment.base == null ? "The shipment-wide freight total is unknown." :
        `The invoice records a ${freightAmount(shipment.currency, shipment.base)} transport charge.`;
      return {
        text: `${shipment.id} (${[shipment.from, shipment.to].filter(Boolean).join(" → ")}). ${amount}`,
        lines: entries.map((line) => `${line.goodId}: ${freightAmount(line.currency, line.amount)} allocated freight${unitRate(line)}.`),
        refs: [...entries.map((line) => line.ref), ...shipment.refs],
      };
    }
    if (!goods.length) return null;
    return {
      text: goods.length === 1 ? `Shipping costs for ${goods[0].name}.` : "Shipping costs by good in the imported records. Totals are grouped by currency.",
      lines: goods.flatMap((good) => [
        `${good.name} (${good.id}): ${good.summary}.`,
        ...(perUnit ? good.lines.filter((line) => line.quantity > 0 && line.unit)
          .map((line) => `${line.id}: ${freightAmount(line.currency, line.amount / line.quantity)} per ${line.unit}.`) : []),
      ]),
      refs: [...goods.flatMap((good) => good.lines.map((line) => line.ref)),
        ...goods.flatMap((good) => good.shipments.map((record) => record.refs[0]))],
    };
  }

  function answer(question, documents, graph, previous) {
    if (!documents.length) return { text: "Import files into this workspace to ask Tracey about them." };
    const q = normalized(question);
    const { byId, parts, context } = graph;
    const { assembly, shipments, purchases, freight } = context;
    const part = namedRecord(question, parts, (item) => [item.id, item.name]);
    const shipment = namedRecord(question, [...shipments, ...purchases], (item) => [item.id, item.to]);
    const originQuestion = /\b(?:origin|origins|originating|sourced|come from|comes from|country of)\b/.test(q) || /\bwhere\b.*\bfrom\b/.test(q);
    if (previous?.refs.length && /^(?:what(?:'s| is) your source|(?:which|what) file (?:says|shows|supports) (?:that|this)|show (?:me )?(?:the )?sources?|cite (?:that|this|your answer))[?.!\s]*$/i.test(q))
      return { text: "These are the sources linked to my previous answer.", refs: previous.refs };

    if (/\b(?:freight|shipping costs?|transport (?:cost|charge))\b/.test(q) && freight) {
      const allGoods = [...freight.byGood.values()];
      const good = namedRecord(question, allGoods, (item) => [item.id, item.name]);
      const perUnit = /\b(?:per|unit rate)\b/.test(q);
      const general = /\b(?:each|all|(?:per|by) (?:good|item))\b/.test(q) ||
        [...terms(q)].every((word) => /^(?:freight|costs?|much|amount|total|spend|spent|paid|price|prices|charge|charges|transport|rate|rates)$/.test(word));
      if (shipment || good || general) {
        const result = freightAnswer(freight, shipment, good ? [good] : allGoods, perUnit);
        if (result) return result;
      }
    }

    if (part && originQuestion) {
      const claim = byId[`origin/${part.id}`];
      return claimAnswer(claim, `Material origin for ${part.name}`) || {
        text: `Material origin for ${part.name} (${part.id}) is unresolved in the current evidence.`, refs: part.refs,
      };
    }
    if (part && /\b(?:supplier|quantity|how many|bill of materials|bom|standard costs?)\b/.test(q)) {
      const lines = [part.supplier ? `Supplier listed: ${part.supplier}.` : "The supplier is unresolved."];
      if (part.quantity != null) lines.push(`BOM quantity: ${part.quantity} ${part.unit || "units"} per finished unit.`);
      if (/\b(?:standard costs?|standard value)\b/.test(q) && part.amount != null && part.currency)
        lines.push(`Standard extended input value: ${freightAmount(part.currency, part.amount)}.`);
      return { text: `The bill of materials lists ${part.name} (${part.id}).`, lines, refs: part.refs };
    }
    if (originQuestion && /\b(?:unknown|unresolved|missing)\b/.test(q)) {
      const unknown = parts.filter(({ id }) => !byId[`origin/${id}`]?.value);
      if (unknown.length) return { text: `${unknown.length} inputs have unresolved material origin.`, lines: unknown.map(({ name, id }) => `${name} (${id})`), refs: unknown.map(({ refs }) => refs[0]) };
    }

    if (/\b(?:cusma|usmca|origin)\b/.test(q) && /\b(?:eligible|eligibility|qualify|qualifies|coverage|reviewed)\b/.test(q) && parts.length) {
      const approved = parts.filter(({ id }) => byId[`origin/${id}`]?.accepted);
      const eligibility = /\b(?:eligible|eligibility|qualify|qualifies)\b/.test(q);
      return {
        text: `${approved.length} of ${parts.length} released inputs have approved material-origin evidence.${eligibility ? " Shipment-level eligibility remains unresolved and requires an applicable origin rule and a finished-unit record that links the inputs to the dispatch." : ""}`,
        refs: [...(byId.buyerRequest?.refs || []), ...(byId.tariffConflict?.refs || []), ...parts.slice(0, 3).map(({ refs }) => refs[0])],
      };
    }

    if (/\b(?:shipped|shipment|shipments|dispatch|dispatches|delivered|carrier)\b/.test(q) && shipments.length && (shipment || /\b(?:where|when|which|list|how many)\b/.test(q))) {
      const found = shipment ? [shipment] : shipments;
      return {
        text: found.length === 1 ? "The records show this shipment." : `The records show ${found.length} buyer dispatches.`,
        lines: found.map((row) => `${row.id}: ${[row.from, row.to].filter(Boolean).join(" → ")} · ${row.date}${row.quantity == null ? "" : ` · ${row.quantity} units`}${row.carrier ? ` · ${row.carrier}` : ""}`),
        refs: found.flatMap((row) => row.refs),
      };
    }

    if (/\b(?:assembly|assembled|manufactured|made)\b/.test(q) && /\b(?:where|site|location|country|city)\b/.test(q) && assembly.refs.length)
      return { text: `The assembly location in the available evidence is ${[assembly.city, assembly.country].filter(Boolean).join(", ")}.`, refs: assembly.refs };

    const topic = [
      [/\b(?:hs|hts|tariff|classification)\b.*\b(?:conflict|different|mismatch)\b|\b(?:hs|hts)\s+codes?\b/, "tariffConflict"],
      [/\bblanket\b.*\b(?:missing|incomplete|gap)\b|\b(?:missing|incomplete)\b.*\bblanket\b/, "blanketGap"],
      [/\b(?:expir\w*|renewal)\b.*\b(?:iso|supplier|certificate)\b|\b(?:iso|supplier)\b.*\b(?:expir\w*|renewal)\b/, "supplierQualityExpiry"],
      [/\bbuyer\b.*\b(?:request|ask|require)\w*\b/, "buyerRequest"],
    ].find(([pattern]) => pattern.test(q));
    const claim = topic && byId[topic[1]];
    const known = matchesClaim(question, claim, documents, context.productId) && claimAnswer(claim);
    if (known) return known;

    if (/\b(?:which|list|how many|what)\b.*\b(?:files?|documents?)\s+(?:(?:did|are|were|have)\s+)?(?:i\s+)?(?:import(?:ed)?|upload(?:ed)?|loaded)\b|\blist (?:my |the )?imported files\b/.test(q))
      return { text: `This workspace contains ${documents.length} ${documents.length === 1 ? "source file" : "source files"}.${documents.length > 6 ? " The source library contains the full list." : ""}`, refs: documents.slice(0, 6).map((doc) => ({ sourceId: doc.id })) };

    const matches = search(question, documents);
    if (matches.length)
      return { text: "The closest matching passage reads:", quote: matches[0].excerpt, refs: matches };
    return { text: "I couldn’t find a passage that answers that in these files. Try a part number, filename, shipment ID, or a phrase from the record." };
  }

  return { answer };
})();
