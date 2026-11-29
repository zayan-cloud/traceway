/* Attach only purchasing records with an actual component or lot match. */
function purchaseEvidence(docs, parts) {
  const items = new Map();
  for (const d of docs)
    for (const page of d.pages || []) {
      const text = page.text || "",
        lines = text.split("\n");
      const linked = parts.filter(
        (p) =>
          p.refs.some((r) => r.sourceId === d.id) ||
          p.originRefs.some((r) => r.sourceId === d.id),
      );
      if (!linked.length) continue;
      const ref = (line, english) => ({
        sourceId: d.id,
        locator: page.locator,
        excerpt: line.trim(),
        ...(english ? { english } : {}),
      });
      const country =
        "(Canada|Taiwan|United States|USA|Mexico|China|United Arab Emirates)";
      const place = (label) =>
        text.match(
          new RegExp(
            label + "\\s+([^,\\n]+),(?:[ \\t]*" + country + "\\b)?",
            "i",
          ),
        );
      const market = (name) =>
        [
          "Canada",
          "Taiwan",
          "United States",
          "Mexico",
          "China",
          "United Arab Emirates",
        ].find(
          (candidate) => candidate.toLowerCase() === name?.toLowerCase(),
        ) || (name?.toUpperCase() === "USA" ? "United States" : null);
      const invoice = text.match(/Commercial Invoice\s+(\S+)/i),
        port = place("Port of Loading"),
        dest = place("Destination");
      if (invoice && port && dest) {
        const date = text.match(/Invoice Date\s+(\d{4}-\d{2}-\d{2})/)?.[1];
        const mode = lines.find((l) => /Shipping Method/.test(l));
        items.set(invoice[1], {
          id: invoice[1],
          from: port[1].trim(),
          to: dest[1].trim(),
          fromCountry: market(port[2]),
          toCountry: market(dest[2]),
          date,
          mode: mode?.replace(/^.*Shipping Method\s*/, "") || "Unknown",
          status: "Unpriced",
          base: null,
          fees: null,
          currency: null,
          allocation:
            "Shared purchase invoice. Per-mount freight and onward transport are unknown.",
          refs: [ref(port[0]), ref(dest[0]), ...(mode ? [ref(mode)] : [])],
          inputIds: linked.map((p) => p.id),
        });
      }
      const fr = text.match(/FACTURE N[°º]\s*(\S+)/i),
        amountLine = lines.find((l) => /^TRANSPORT\s/i.test(l));
      if (fr && amountLine) {
        const amounts = [...amountLine.matchAll(/([\d ]+,\d{2})\s*\$/g)];
        const date = text.match(/Date de\s+(\d{4}-\d{2}-\d{2})/)?.[1],
          currency = text.match(/Devise\s+([A-Z]{3})/)?.[1];
        const destination = text.match(
          /Expédié à[\s\S]{1,240}?,\s*([A-Za-z-]+),\s*ON\b/,
        )?.[1];
        if (!amounts.length || !date || !currency) continue;
        items.set(fr[1], {
          id: fr[1],
          from: null,
          to: destination || null,
          date,
          currency,
          mode: "Unknown",
          status: "Invoiced",
          base: Number(amounts.at(-1)[1].replace(/ /g, "").replace(",", ".")),
          fees: null,
          allocation:
            "Historical mixed purchase. The transport line covers the entire invoice before tax. Finished-unit allocation and dispatch point are unknown.",
          refs: [
            ref(amountLine, "Fixed transport charge for the whole purchase."),
            ref(text.match(/Date de[^\n]*/)[0]),
            ...linked
              .flatMap((p) => p.refs.filter((r) => r.sourceId === d.id))
              .slice(0, 1),
          ],
          inputIds: linked.map((p) => p.id),
        });
      }
    }
  return [...items.values()];
}

function freightTotals(entries) {
  const totals = new Map();
  for (const { currency, amount } of entries) {
    totals.set(
      currency,
      (totals.get(currency) || 0) + Math.round(amount * 100),
    );
  }
  return [...totals.entries()]
    .map(([currency, cents]) => freightAmount(currency, cents / 100))
    .join(" · ");
}

const freightAmount = (currency, amount) =>
  `${currency} ${amount.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function freightEvidence(documents, parts, context) {
  const goods = [
    { id: context.productId, name: "Finished equipment mount" },
    ...parts.map(({ id, name }) => ({ id, name })),
  ];
  const byGood = new Map(
    goods.map((good) => [
      good.id,
      { ...good, lines: [], shipments: [], conflicting: 0 },
    ]),
  );
  const byShipment = new Map();
  const { lines, conflicts } = readItemFreight(
    documents,
    new Set(byGood.keys()),
  );
  for (const line of lines) byGood.get(line.goodId).lines.push(line);
  for (const id of conflicts) byGood.get(id).conflicting++;
  for (const shipment of [...context.shipments, ...context.purchases]) {
    for (const id of shipment.inputIds || [])
      byGood.get(id)?.shipments.push(shipment);
    const entries = lines.filter(
      (line) =>
        line.shipmentId === shipment.id &&
        shipment.inputIds?.includes(line.goodId),
    );
    for (const line of entries) {
      line.route = [shipment.from, shipment.to].filter(Boolean).join(" → ");
    }
    if (entries.length)
      byShipment.set(shipment.id, {
        lines: entries,
        summary: freightTotals(entries) + " · itemized freight",
      });
  }
  for (const good of byGood.values()) {
    const shared = good.shipments.find((shipment) => shipment.base != null);
    good.summary = good.lines.length
      ? freightTotals(good.lines) + " · itemized freight"
      : good.conflicting
        ? "Conflicting freight records"
        : shared
          ? "Shared freight · item’s share unknown"
          : good.shipments.length
            ? "Freight amount unknown"
            : "No freight record";
  }
  return { byGood, byShipment };
}
