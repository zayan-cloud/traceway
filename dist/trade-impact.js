/* Match public notice scope to the existing private evidence graph on this device. */
(() => {
  const classificationCodes = (text) => [
    ...new Set(
      (
        String(text ?? "").match(
          /(?<![\d.])\d{4}(?:\.\d{2}(?:\.\d{2,4})?|\d{2,6})(?![\d.])/g,
        ) || []
      )
        .map((item) => item.replaceAll(".", ""))
        .filter((item) => [6, 8, 10].includes(item.length)),
    ),
  ];
  const matchesCode = (a, b) => a.startsWith(b) || b.startsWith(a);
  const formatCode = (code) =>
    code.length > 6
      ? `${code.slice(0, 4)}.${code.slice(4, 6)}.${code.slice(6)}`
      : `${code.slice(0, 4)}.${code.slice(4)}`;
  const noMatch = (reason) => ({
    priority: "No match in current records",
    reason,
    records: [],
    next: "Revisit this update if you add a matching product, classification, or shipment.",
  });
  function companyImpact(update, graph) {
    const { byId, parts, context } = graph;
    const identity = byId.productName;
    const buyer = byId.buyerRequest;
    const classification = byId.tariffConflict;
    const scope = update.scope || {};
    const topics = update.topics || [];
    if (!identity?.refs.length)
      return noMatch(
        "Import the released product drawing and buyer or shipment evidence to check company impact.",
      );
    if (scope.excludedSectors?.length)
      return noMatch(
        "The source names a separate sector. Current records do not establish that this equipment mount is in that scope.",
      );
    const destinations = context.destinations || [];
    const markets = destinations.filter(
      (destination) => destination.country === scope.market,
    );
    const inbound = (context.purchases || []).filter(
      (shipment) =>
        scope.market &&
        shipment.toCountry === scope.market &&
        shipment.fromCountry &&
        shipment.fromCountry !== shipment.toCountry &&
        shipment.refs.length,
    );
    if (
      scope.market &&
      destinations.length &&
      !markets.length &&
      !inbound.length
    )
      return noMatch(
        `The notice concerns entry into ${scope.market}. The imported product records identify ${destinations.map((d) => d.country).join(", ")} as destination market.`,
      );

    const candidates = classificationCodes(
      [classification?.value, ...(buyer?.refs || []).map((ref) => ref.excerpt)]
        .filter(Boolean)
        .join(" "),
    );
    const reviewed = classification?.accepted
      ? classificationCodes(classification.effective)
      : [];
    const sourceCodes = (scope.codes || []).flatMap(classificationCodes);
    const overlaps = candidates.filter((code) =>
      sourceCodes.some((source) => matchesCode(code, source)),
    );
    const exactReviewed =
      reviewed.length === 1 && sourceCodes.includes(reviewed[0]);
    if (
      scope.completeCodes === true &&
      sourceCodes.length &&
      candidates.length &&
      !overlaps.length &&
      !exactReviewed
    )
      return noMatch(
        "The classifications cited in this update do not overlap the product’s recorded HS candidates.",
      );

    const componentMatches = parts.flatMap((part) => {
      const claim = byId["origin/" + part.id];
      const origin = claim?.effective || claim?.value;
      if (
        !origin ||
        !claim.refs.length ||
        !scope.materialOrigins?.includes(origin)
      )
        return [];
      return [
        {
          kind: "claim",
          id: claim.id,
          label: `${part.id} · ${part.name}`,
          evidence: `${claim.accepted ? "Reviewed" : "Proposed"} material origin ${origin}. Supplier ${part.supplier || "unknown"}. A supplier location is not used as origin evidence.`,
        },
      ];
    });

    const relatedOrigin = topics.some((topic) =>
      ["Origin", "Certification", "Border procedures"].includes(topic),
    );
    const relatedMarket =
      (markets.length > 0 || inbound.length > 0) &&
      (relatedOrigin || topics.includes("Duties") || sourceCodes.length);
    const jointReview = topics.includes("Joint review") && buyer?.refs.length;
    const watch = [
      "Media coverage",
      "Consultation",
      "Proposed",
      "Needs verification",
    ].includes(update.status);
    const related =
      overlaps.length ||
      exactReviewed ||
      componentMatches.length ||
      (relatedMarket && (update.type === "official" || sourceCodes.length)) ||
      (jointReview && watch);
    if (!related) {
      if (
        scope.market &&
        !destinations.length &&
        (relatedOrigin || sourceCodes.length) &&
        buyer?.refs.length
      ) {
        return {
          ...noMatch(
            "The buyer request identifies a trade issue, but the destination country is missing from the imported shipment evidence.",
          ),
          priority: "Needs more data",
          records: [
            {
              kind: "claim",
              id: identity.id,
              label: identity.value,
              evidence: "Released product identity.",
            },
            {
              kind: "claim",
              id: buyer.id,
              label: buyer.label,
              evidence: "Origin certification requested.",
            },
          ],
          next: "Import the buyer shipment or order record and verify the destination country.",
        };
      }
      return noMatch(
        "No supported combination of product classification, documented destination, material origin, or buyer request matches this update.",
      );
    }

    const records = [
      {
        kind: "claim",
        id: identity.id,
        label: identity.value,
        evidence: "Released product identity and revision.",
      },
    ];
    if (
      buyer?.refs.length &&
      (relatedOrigin || jointReview || sourceCodes.length)
    )
      records.push({
        kind: "claim",
        id: buyer.id,
        label: buyer.label,
        evidence: "The imported buyer email requests CUSMA evidence.",
      });
    if (
      classification &&
      (sourceCodes.length ||
        topics.includes("Classification") ||
        topics.includes("Duties"))
    )
      records.push({
        kind: "claim",
        id: classification.id,
        label: classification.label,
        evidence: `Source-linked candidates ${candidates.map(formatCode).join(", ") || "unknown"}.`,
      });
    for (const destination of markets) {
      const shipments = context.shipments.filter(
        (shipment) => shipment.destinationId === destination.id,
      );
      for (const shipment of shipments) {
        records.push({
          kind: "shipment",
          id: shipment.id,
          label: `${shipment.id} · ${shipment.from || "Dispatch unknown"} → ${destination.city}, ${destination.country}`,
          evidence: `Documented dispatch ${shipment.date}.${
            update.effective && shipment.date < update.effective
              ? " This dispatch predates the stated effective date."
              : ""
          }`,
        });
      }
      if (!shipments.length)
        records.push({
          kind: "destination",
          id: destination.id,
          label: `${destination.city}, ${destination.country}`,
          evidence:
            "Destination evidenced by the order or shipping record. Dispatch date unverified.",
        });
    }
    for (const purchase of inbound) {
      records.push({
        kind: "shipment",
        id: purchase.id,
        label: `${purchase.id} · ${purchase.from} → ${purchase.to}`,
        evidence: `Historical purchase${purchase.date ? " dated " + purchase.date : ""}. The source identifies ${purchase.fromCountry} as port country and ${purchase.toCountry} as destination. Port location does not establish material origin.`,
      });
    }
    records.push(...componentMatches);
    const known = [
      markets.length
        ? `Buyer destination ${scope.market} appears in the shipping records.`
        : "",
      inbound.length
        ? `Historical inbound purchase evidence identifies ${scope.market} as destination.`
        : "",
      overlaps.length
        ? `The notice overlaps the candidate classification ${overlaps.map(formatCode).join(", ")}.`
        : "",
      componentMatches.length
        ? `${componentMatches.length} input(s) have cited material origin in the named scope.`
        : "",
      jointReview
        ? "The joint review is relevant to the existing buyer certification request."
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    const missing = [];
    if (
      (sourceCodes.length ||
        topics.includes("Duties") ||
        topics.includes("Classification")) &&
      !exactReviewed
    )
      missing.push("confirm HS code");
    if (scope.market && !markets.length && !inbound.length)
      missing.push("verify destination");
    if (scope.materialOrigins?.length && !componentMatches.length)
      missing.push("verify input material origin");
    if (topics.includes("Duties") && !sourceCodes.length)
      missing.push("check the measure’s product scope");
    const priority = watch
      ? "Watch"
      : missing.length
        ? "Needs more data"
        : "Review now";
    const next = watch
      ? "Track the issuing authority’s next publication. Check for a final decision and effective date before changing any process."
      : missing.includes("confirm HS code")
        ? "Ask the customs broker to reconcile the recorded classifications and confirm the code actually declared for this product and shipment."
        : missing.length
          ? `Review the linked evidence to ${missing.join(" and ")}.`
          : "Compare the cited notice with the linked product revision, certificate scope, and shipment date before changing any filing or buyer response.";
    return {
      priority,
      reason: known || "The update overlaps the imported product evidence.",
      missing,
      records,
      next,
      effect:
        topics.includes("Duties") || sourceCodes.length
          ? "Check whether the scope affects classification or duty exposure on future entries."
          : "Check whether future origin documentation, certification, or filing instructions need to change.",
    };
  }

  globalThis.TradeImpact = { companyImpact };
})();
