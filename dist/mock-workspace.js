/* Fictional demo records. They use the same extractor, reviewer and snapshot format. */
(() => {
  "use strict";
  const label = "FICTIONAL TRACEWAY SAMPLE · Training example only";
  const checkedAt = "2026-11-27T16:00:00-05:00";
  const inputs = [
    [
      "RM-STL-PL12",
      "Steel base plate 12 mm",
      3.1,
      "kg",
      "Granite Bay Steel",
      19.4,
      "Canada",
    ],
    [
      "RM-STL-TB50",
      "Steel square tube 50 × 50 mm",
      1.8,
      "kg",
      "Lakecross Tube",
      16.8,
      "United States",
    ],
    [
      "RM-AL-PL6061",
      "Aluminium 6061-T651 cover",
      0.62,
      "kg",
      "Métaux du Pin",
      9.15,
      "Canada",
    ],
    [
      "PC-ISO-PAD",
      "Rubber-metal isolator pad",
      4,
      "ea",
      "Eastern Arc Elastomers",
      10.6,
      "Taiwan",
    ],
    [
      "PC-CLV-KIT",
      "Stainless clevis pin kit",
      2,
      "kit",
      "Sierra Trial Components",
      7.8,
      "Mexico",
    ],
    [
      "HW-M10-BOLT",
      "Hex bolts and nuts M10 x 30 cl 8.8 zinc",
      8,
      "ea",
      "Lakepoint Fasteners",
      4.2,
      "",
    ],
    [
      "CN-PWD-BLK",
      "Black polyester powder coat",
      0.16,
      "kg",
      "Maple Trial Finishes",
      2.9,
      "",
    ],
  ];
  const sourceId = (id) => "mock-" + id;
  const page = (locator, text) => ({ locator, text });
  const doc = (id, name, text, options = {}) => {
    const filename = "Sample-" + name;
    const body = label + "\n\n" + text;
    return {
      document: {
        id: sourceId(id),
        name: filename,
        path: filename,
        kind: "txt",
        pages: [page("Document body", body)],
        sheets: [],
        warnings: [],
        ...options,
      },
      blob: new Blob([body], { type: "text/plain" }),
    };
  };
  const sheet = (id, name, tab, rows) => {
    rows = [[label], ...rows];
    const csv = rows
      .map((row) =>
        row
          .map((value) => '"' + String(value).replaceAll('"', '""') + '"')
          .join(","),
      )
      .join("\n");
    return {
      document: {
        id: sourceId(id),
        name: "Sample-" + name + ".csv",
        path: "Sample-" + name + ".csv",
        kind: "csv",
        pages: [],
        sheets: [
          {
            name: tab,
            rows: rows.map((cells, index) => ({ row: index + 1, cells })),
          },
        ],
        warnings: [],
      },
      blob: new Blob([csv], { type: "text/csv" }),
    };
  };

  function dispatch(id, date, customer, city, region, code, quantity) {
    return doc(
      id,
      id + "-dispatch.edi",
      [
        "ST*856*0040",
        ["BSN", "00", id.toUpperCase(), date, "1030"].join("*"),
        "N1*SF*MOCK AVONBROOK",
        "N4*STRATFORD*ON*N5A0A0*CA",
        "N1*ST*" + customer,
        ["N4", city, region, "00000", code].join("*"),
        "TD5*B*2*MOCK*M*Trialline Freight",
        "DTM*011*" + date,
        "LIN*1*VP*AMB-240",
        "SN1**" + quantity + "*EA",
      ].join("~\n"),
      { kind: "edi" },
    );
  }

  const definitions = [
    {
      id: "origin-guidance",
      title: "U.S. entry guidance asks for lot-level origin evidence",
      publisher: "Simulated U.S. Border Desk",
      type: "official",
      status: "Official guidance",
      jurisdiction: "United States",
      topics: ["Origin", "Certification"],
      scope: { market: "United States", materialOrigins: ["United States"] },
      published: "2026-11-26",
      effective: "2026-11-26",
      noticeId: "MOCK-US-17",
      summary:
        "In this example, an evidence request asks reviewers to match a U.S.-origin input to a supplier document and its receiving lot.",
    },
    {
      id: "duty-example",
      title: "Illustrative tariff scenario references HS 8431.39",
      publisher: "Simulated U.S. Tariff Office",
      type: "official",
      status: "Final · future date",
      jurisdiction: "United States",
      topics: ["Classification", "Duties"],
      scope: {
        market: "United States",
        codes: ["8431.39"],
        completeCodes: true,
      },
      published: "2026-11-25",
      effective: "2026-12-15",
      noticeId: "MOCK-US-23",
      summary:
        "A fictional measure uses a 5% rate on goods declared under HS 8431.39. The buyer order and the exporter invoice show different codes.",
      illustration: {
        value: 3200,
        currency: "CAD",
        rate: 0.05,
        shipmentId: "MOCK-OUT-018",
        sourceId: sourceId("sales-invoice"),
        date: "2026-11-18",
      },
    },
    {
      id: "consultation",
      title: "Draft consultation on digital certificates of origin",
      publisher: "Simulated Joint Review Secretariat",
      type: "official",
      status: "Consultation",
      jurisdiction: "Canada",
      topics: ["Joint review", "Certification"],
      published: "2026-11-25",
      deadline: "2026-12-18",
      noticeId: "MOCK-CA-08",
      summary:
        "The fictional joint review invites comments on an optional electronic certificate and asks how importers could verify it.",
    },
    {
      id: "news",
      title: "Manufacturers discuss digital evidence for the joint review",
      publisher: "Crossing Ledger · fictional news",
      type: "news",
      status: "Media coverage",
      jurisdiction: "Unverified",
      topics: ["Joint review"],
      published: "2026-11-24",
      discoveredAt: "2026-11-25T12:15:00-05:00",
      summary:
        "The sample article describes industry interest in digital certificates. It reports a discussion ahead of a fictional consultation.",
    },
    {
      id: "no-match",
      title: "Proposed quarterly reporting for passenger automobiles",
      publisher: "Simulated U.S. Transport Desk",
      type: "official",
      status: "Proposed",
      jurisdiction: "United States",
      topics: ["Origin"],
      scope: { market: "United States", excludedSectors: ["Automotive"] },
      published: "2026-11-22",
      deadline: "2026-12-20",
      noticeId: "MOCK-US-09",
      summary:
        "The fictional measure addresses passenger-vehicle manufacturers. The sample company’s equipment mount is outside the cited sector.",
    },
  ];
  const updates = definitions.map((update) => ({
    kind: update.type === "news" ? "Sample news article" : "Simulated notice",
    firstSeen: checkedAt,
    fetchedAt: checkedAt,
    fictional: true,
    ...update,
    id: sourceId("update-" + update.id),
    sourceRecord: sourceId("notice-" + update.id),
  }));
  const feed = () => ({
    updates,
    fixtures: [],
    running: false,
    lastFinished: checkedAt,
    sources: definitions.map(({ id, publisher, type }) => ({
      id: sourceId("source-" + id),
      label: publisher,
      state: "ready",
      lastSuccess: checkedAt,
      processed: 1,
      matched: 1,
      cached: 1,
      sourceRecord: sourceId("notice-" + id),
      type,
    })),
  });

  const freightFixtureId = sourceId("freight-schedule");
  function freightFixture() {
    const examples = [
      [114, 250, "kg"],
      [168, 320, "kg"],
      [96, 60, "kg"],
      [210, 400, "pad"],
      [125, 200, "kit"],
      [48, 500, "set"],
      [35, 50, "kg"],
    ];
    return sheet("freight-schedule", "Itemized-freight", "Itemized freight", [
      [
        "Charge reference",
        "Part number",
        "Currency",
        "Freight amount",
        "Quantity",
        "Unit",
        "Shipment reference",
      ],
      ...inputs.map(([id], index) => {
        const [amount, quantity, unit] = examples[index];
        return [
          "MOCK-FRT-" + (101 + index),
          id,
          "CAD",
          amount.toFixed(2),
          quantity,
          unit,
          "",
        ];
      }),
      ["MOCK-FRT-201", "AMB-240", "USD", "320.00", 16, "mount", "MOCK-OUT-018"],
      ["MOCK-FRT-202", "AMB-240", "CAD", "144.00", 8, "mount", "MOCK-OUT-022"],
    ]);
  }
  const needsSeed = (state) =>
    !state.sample ||
    !state.sources.some(({ document }) => document.id === freightFixtureId);

  function records() {
    const materials =
      "Steel base plate, square steel tube, aluminium 6061 cover";
    const buyerText =
      "Harborline Motion requires a CUSMA/USMCA certification of origin for AMB-240 Rev B. Please also confirm the HTS classification for the mount (8431.39).";
    const sitePages = [
      page(
        "Variants · AMB-240",
        "Hybrid vibration-isolated equipment mount, released revision B.",
      ),
      page("manufacturing headline", "Made in Stratford since 1998"),
      page("municipality and country", "Stratford, Ontario, Canada"),
      page(
        "sourcing headline",
        "Sample marketing statement: North American sourcing across every input.",
      ),
    ];
    const received = [
      doc(
        "drawing",
        "AMB-240-Rev-B-drawing.txt",
        [
          "DWG NO: AMB-240-D01 REV B",
          "Hybrid vibration-isolated equipment mount",
          "MATERIAL: " + materials,
          "BILL OF MATERIALS",
          ...inputs.map(([id, name, qty, unit], i) =>
            [10 * (i + 1), id, name, qty, unit].join(" "),
          ),
        ].join("\n"),
      ),
      sheet("bom", "released-BOM", "AMB-240", [
        ["AMB-240 Hybrid vibration-isolated equipment mount - Engineering BOM"],
        ["AMB-240-D01 Rev B", "Status: Released"],
        ["Input P/N", "Description", "Qty", "UOM", "Supplier", "Ext Cost CAD"],
        ...inputs.map((input) => input.slice(0, 6)),
      ]),
      sheet("receipts", "material-receipts", "Receiving", [
        [
          "RCV No.",
          "Date",
          "Supplier",
          "Supplier Doc",
          "Item",
          "Heat / Lot",
          "PO",
          "Origin",
        ],
        ...inputs.map(([id, name, qty, unit, supplier, cost, origin], i) => [
          "MOCK-RCV-" + (110 + i),
          i === 5 ? "2026-11-24" : "2026-11-12",
          supplier,
          "MOCK-INV-" + (110 + i),
          id,
          "MOCK-LOT-" + (310 + i),
          "MOCK-PO-" + (510 + i),
          origin,
        ]),
      ]),
      doc("buyer-email", "Harborline-buyer-request.txt", buyerText, {
        pages: [page("Message body", label + "\n\n" + buyerText)],
      }),
      doc(
        "buyer-po",
        "Harborline-purchase-order.txt",
        "PURCHASE ORDER · Harborline Motion\npo_number 91047\nHTS Qty\nAMB-240 HL-MNT-240 8431.39 16",
      ),
      doc(
        "sales-invoice",
        "US-shipment-invoice.txt",
        "Invoice Details\nPO 91047 · shipment MOCK-OUT-018\nHS Code\nAMB-240 HL-MNT-240 7326.90 16\nMock customs-value basis for the same shipment: CAD 3,200.00, 2026-11-18. This example amount excludes separate freight.",
      ),
      doc(
        "blanket",
        "incomplete-buyer-blanket.txt",
        "Blanket certification of origin · Case 91047\nBlanket period From 2026-01-01 to 2026-12-31\nProduct / Customer Part / HS / Origin Criterion\nAMB-240 HL-MNT-240 B",
      ),
      doc(
        "site",
        "company-site-capture.txt",
        sitePages
          .map(({ locator, text }) => locator + "\n" + text)
          .join("\n\n"),
        { kind: "website", pages: sitePages },
      ),
      dispatch(
        "mock-out-018",
        "20261118",
        "HARBORLINE MOTION",
        "TOLEDO",
        "OH",
        "US",
        16,
      ),
      dispatch(
        "mock-out-022",
        "20261120",
        "JUNCTION DEMO SUPPLY",
        "TORONTO",
        "ON",
        "CA",
        8,
      ),
      dispatch(
        "mock-out-024",
        "20261121",
        "RIVERBEND ASSEMBLY",
        "DETROIT",
        "MI",
        "US",
        12,
      ),
      dispatch(
        "mock-out-026",
        "20261123",
        "NORTE TRIAL FABRICACION",
        "MONTERREY",
        "NL",
        "MX",
        10,
      ),
      dispatch(
        "mock-out-027",
        "20261124",
        "SAINT-LAURENT DEMO SYSTEMES",
        "MONTREAL",
        "QC",
        "CA",
        6,
      ),
      doc(
        "company-cert",
        "steel-welding-certificate.txt",
        "Certificate of Company Certification\nCompany Avonbrook (fictional training record)\nStandard CSA W47.1 Division 2\nThis certification applies to steel only.\nValid From 2026-03-01\nValid To 2027-03-01",
      ),
      doc(
        "french-letter",
        "supplier-renewal-FR.txt",
        "Métaux du Pin\nLettre de renouvellement\nNotre audit de renouvellement a été reporté à janvier 2027, notre certificat est échu depuis (2026-06-30).",
      ),
      doc(
        "powder-note",
        "powder-supplier-statement.txt",
        "Supplier declaration from Maple Trial Finishes\nCN-PWD-BLK various lots; manufacturing origin unknown.",
      ),
    ];
    for (const [
      i,
      [id, name, qty, unit, supplier, cost, origin],
    ] of inputs.entries()) {
      if (!origin) continue;
      const ref = "MOCK-INV-" + (110 + i);
      const port =
        origin === "Taiwan"
          ? "\nPort of Loading Taichung, Taiwan\nDestination Toronto, Canada\nShipping Method Ocean"
          : "";
      const transport =
        id === "RM-AL-PL6061"
          ? "\nFACTURE N° MF-26-0110\nDate de 2026-11-12\nDevise CAD\nExpédié à, Stratford, ON\nTRANSPORT 265,00 $"
          : "";
      received.push(
        doc(
          "invoice-" + i,
          ref + ".txt",
          [
            "Commercial Invoice " + ref,
            supplier,
            "PO: MOCK-PO-" + (510 + i),
            "Invoice Date 2026-11-10",
            id + " " + name,
            "Country of Origin: " + origin + port + transport,
          ].join("\n"),
        ),
      );
    }
    for (const notice of definitions) {
      received.push(
        doc(
          "notice-" + notice.id,
          "notice-" + notice.id + ".txt",
          [
            notice.title,
            notice.publisher,
            "Posted " + notice.published,
            notice.summary,
            notice.effective && "Simulated effective date " + notice.effective,
            notice.deadline &&
              "Simulated consultation closes " + notice.deadline,
          ]
            .filter(Boolean)
            .join("\n"),
        ),
      );
    }
    const staged = [
      doc(
        "fastener-blanket",
        "incoming-fastener-declaration.txt",
        "Lakepoint Fasteners\nBlanket Period Covered From 2026-01-01 to 2026-12-31\nCovered Originating Goods\nHex bolt and nut sets M10 x 30 class 8.8 zinc — United States",
      ),
    ];
    received.push(freightFixture());
    return { received, staged };
  }

  function seed(state) {
    if (state.sample) {
      if (needsSeed(state)) state.sources.push(freightFixture());
      return;
    }
    state.sample = true;
    const { received, staged } = records();
    Vault.recordImport(state, received, staged);
    const graph = Vault.graph(state);
    for (const claim of graph.claims) {
      if (!claim.publicKey || !claim.value || !claim.refs.length || claim.issue)
        continue;
      Vault.review(
        state,
        claim.id,
        claim.signature,
        "Approved",
        claim.value,
        "Example approval against the fictional source.",
      );
    }
    Object.assign(state.setup, {
      step: "layout",
      layout: "trade",
      draftLayout: "trade",
      complete: true,
    });
    for (const [key, field] of Object.entries(
      Vault.shareable(Vault.graph(state)),
    ))
      state.sharing[key] = field.signature;
    Vault.publish(state);
    const watch = updates.find((item) => item.status === "Consultation");
    state.tradeReviews[watch.id] = {
      update: watch,
      records: TradeImpact.companyImpact(watch, graph).records,
      state: "Acknowledged",
      at: checkedAt,
    };
  }

  globalThis.MockWorkspace = { seed, feed, needsSeed };
})();
