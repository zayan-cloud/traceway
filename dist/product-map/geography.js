// The previous map's coordinate table, in longitude / latitude order.
export const coordinates = Object.freeze({
  Canada: [-104, 58],
  "United States": [-99, 38],
  USA: [-99, 38],
  Mexico: [-102, 24],
  Taiwan: [120.97, 23.7],
  "United Arab Emirates": [54.3, 24.4],
  China: [104, 35],
  Stratford: [-80.94, 43.37],
  Toledo: [-83.54, 41.65],
  Taichung: [120.67, 24.15],
  Toronto: [-79.38, 43.65],
  Hamilton: [-79.87, 43.26],
  Mississauga: [-79.64, 43.59],
  Kitchener: [-80.49, 43.45],
  Windsor: [-83.03, 42.31],
  Montreal: [-73.57, 45.5],
  Saguenay: [-71.07, 48.43],
  Vancouver: [-123.12, 49.28],
  Cleveland: [-81.69, 41.5],
  Detroit: [-83.05, 42.33],
  Chicago: [-87.63, 41.88],
  Pittsburgh: [-79.99, 40.44],
  Buffalo: [-78.88, 42.89],
  Monterrey: [-100.32, 25.69],
  Saltillo: [-101.0, 25.42],
  Kaohsiung: [120.3, 22.63],
});
const cityRegion = {
  Stratford: ["Canada", "Ontario"],
  Toronto: ["Canada", "Ontario"],
  Hamilton: ["Canada", "Ontario"],
  Mississauga: ["Canada", "Ontario"],
  Kitchener: ["Canada", "Ontario"],
  Windsor: ["Canada", "Ontario"],
  Montreal: ["Canada", "Quebec"],
  Saguenay: ["Canada", "Quebec"],
  Vancouver: ["Canada", "British Columbia"],
  Toledo: ["United States", "Ohio"],
  Cleveland: ["United States", "Ohio"],
  Detroit: ["United States", "Michigan"],
  Chicago: ["United States", "Illinois"],
  Pittsburgh: ["United States", "Pennsylvania"],
  Buffalo: ["United States", "New York"],
  Monterrey: ["Mexico", "Nuevo León"],
  Saltillo: ["Mexico", "Coahuila"],
  Taichung: ["Taiwan", null],
  Kaohsiung: ["Taiwan", null],
};
// Supplier sites named in supplier records. An origin claim stays a country-level
// legal fact; the marker sits at the supplier's city when that city is in the same
// country, so the map shows where the evidence actually comes from.
const supplierCity = {
  "Granite Bay Steel": "Hamilton",
  "Lakecross Tube": "Cleveland",
  "Métaux du Pin": "Saguenay",
  "Eastern Arc Elastomers": "Kaohsiung",
  "Sierra Trial Components": "Monterrey",
  "Lakepoint Fasteners": "Chicago",
  "Maple Trial Finishes": "Mississauga",
};
function originGeography(part, country) {
  const normalized = country === "USA" ? "United States" : country;
  const city = supplierCity[part?.supplier];
  if (city && normalized && cityRegion[city]?.[0] === normalized)
    return geography(city, "city");
  return geography(country, "country");
}
export const valid = (pair) =>
  Array.isArray(pair) &&
  pair.length === 2 &&
  pair.every(Number.isFinite) &&
  Math.abs(pair[0]) <= 180 &&
  Math.abs(pair[1]) <= 90;
const point = (name) =>
  Object.hasOwn(coordinates, name) && valid(coordinates[name])
    ? coordinates[name]
    : null;
function geography(name, precision) {
  const place =
    precision === "country" ? (name === "USA" ? "United States" : name) : name;
  const [country, region] =
    precision === "country" ? [place, null] : cityRegion[place] || [null, null];
  return {
    point: point(name),
    place,
    country,
    region,
    precision,
    subtitle: [region, country].filter(Boolean).join(", "),
  };
}
function shipmentCost(shipment, freight) {
  return (
    freight?.byShipment.get(shipment.id)?.summary ||
    (shipment.base == null
      ? "Freight amount unknown"
      : shipment.currency +
        " " +
        shipment.base.toFixed(2) +
        " · shared purchase invoice")
  );
}
function shipmentRecord(s, historical, freight) {
  return {
    id: "shipment/" + s.id,
    name: `${s.from || "Dispatch point unknown"} to ${s.to || "Destination unknown"}`,
    description: s.date || "Date unknown",
    freight: shipmentCost(s, freight),
    freightGoodId: s.inputIds?.length === 1 ? s.inputIds[0] : null,
    kind: "shipment",
    historical,
    from: geography(s.from, "city"),
    ...geography(s.to, "city"),
  };
}
export function adapt(model, mode, destinationId) {
  const ctx = model.context;
  const buyer = ctx.destinations.find((d) => d.id === destinationId);
  const dispatches = ctx.shipments.filter(
    (s) => !destinationId || s.destinationId === destinationId,
  );
  const assembly = {
    id: "assembly",
    name: "Assembly evidence",
    description: ctx.assembly?.city || "Location unknown",
    kind: "assembly",
    ...geography(ctx.assembly?.city, "city"),
  };
  const destination = {
    id: "buyer",
    name: "Buyer location",
    description: buyer?.city || "Location unknown",
    kind: "buyer",
    freight:
      dispatches.length === 1 ? shipmentCost(dispatches[0], ctx.freight) : "",
    freightGoodId: dispatches.length ? ctx.productId : null,
    ...geography(buyer?.city, "city"),
  };
  const origins = model.parts.map((part) => {
    const id = "origin/" + part.id,
      country = model.byId[id]?.effective;
    return {
      id,
      code: part.id,
      name: part.name,
      description:
        country || (part.origin ? "Pending review" : "Unknown origin"),
      kind: "origin",
      freight: ctx.freight?.byGood.get(part.id)?.summary,
      freightGoodId: ctx.freight ? part.id : null,
      ...originGeography(part, country),
    };
  });
  const shipments = [
    ...dispatches.map((s) => shipmentRecord(s, false, ctx.freight)),
    ...ctx.purchases.map((s) => shipmentRecord(s, true, ctx.freight)),
  ];
  return {
    records: [
      ...(mode === "origins" ? origins : shipments),
      ...(ctx.assembly?.city || ctx.assembly?.refs?.length ? [assembly] : []),
      ...(buyer ? [destination] : []),
    ],
    destinations: ctx.destinations,
    buyer: destination,
  };
}
export function workspaceMapOverview(model, destinationId) {
  const origins = layerData(
    adapt(model, "origins", destinationId),
    "origins",
    "",
  );
  const shipping = layerData(
    adapt(model, "shipping", destinationId),
    "shipping",
    "",
  );
  const approvedOrigins = origins.markers.filter(
    (r) => r.kind === "origin",
  ).length;
  const mode =
    !approvedOrigins && shipping.markers.some((r) => r.kind === "shipment")
      ? "shipping"
      : "origins";
  const active = mode === "shipping" ? shipping : origins;
  return {
    mode,
    locations: new Set(active.markers.map((r) => r.point.join(","))).size,
  };
}
export function tradeGeography(model, entries) {
  const { context } = model;
  const purchases = new Set(context.purchases.map((purchase) => purchase.id));
  const shipments = new Map(
    [...context.shipments, ...context.purchases].map((shipment) => [
      shipment.id,
      shipment,
    ]),
  );
  const destinations = new Map(
    context.destinations.map((destination) => [destination.id, destination]),
  );
  const records = new Map();
  const mapped = new Set();
  function add(record, item, priority) {
    if (!record?.point) return false;
    const place = records.get(record.id) || { ...record, notices: [] };
    if (!place.notices.some((notice) => notice.id === item.id))
      place.notices.push({ id: item.id, title: item.title, priority });
    records.set(place.id, place);
    mapped.add(item.id);
    return true;
  }
  for (const { item, impact } of entries) {
    let linked = false;
    for (const row of impact.records) {
      let location;
      if (row.kind === "shipment") {
        const shipment = shipments.get(row.id);
        if (shipment)
          location = {
            ...shipmentRecord(shipment, purchases.has(row.id), context.freight),
            kind: "trade-record",
            name: row.label,
            description: row.evidence,
          };
      } else if (row.kind === "destination") {
        const destination = destinations.get(row.id);
        if (destination)
          location = {
            id: "destination/" + row.id,
            kind: "trade-record",
            name: row.label,
            description: row.evidence,
            ...geography(destination.city, "city"),
          };
      } else if (row.kind === "claim") {
        const claim = model.byId[row.id];
        if (claim?.component && (claim.effective || claim.value))
          location = {
            id: row.id,
            kind: "trade-record",
            name: row.label,
            description: row.evidence,
            ...originGeography(
              model.parts?.find((p) => p.id === claim.component),
              claim.effective || claim.value,
            ),
          };
      }
      if (add(location, item, impact.priority)) linked = true;
    }
    if (!linked) {
      const country = item.scope?.market || item.jurisdiction;
      const marketScope = country === item.scope?.market;
      add(
        {
          id:
            "trade-scope/" +
            country +
            "/" +
            (marketScope ? "market" : "issuer"),
          kind: "trade-scope",
          name:
            country +
            (marketScope ? " · notice market" : " · issuing jurisdiction"),
          description:
            "Notice geography only. This location has no mapped company record.",
          ...geography(country, "country"),
        },
        item,
        impact.priority,
      );
    }
  }
  return {
    records: [...records.values()],
    destinations: [],
    mapped: mapped.size,
    unmapped: entries.length - mapped.size,
  };
}
export function layerData(data, mode, term) {
  const query = term.trim().toLocaleLowerCase();
  const records = data.records.filter(
    (r) =>
      !query ||
      [
        r.name,
        r.description,
        r.code,
        r.place,
        r.subtitle,
        ...(r.notices || []).map((notice) => notice.title),
      ].some((v) => v?.toLocaleLowerCase().includes(query)),
  );
  const markers = [],
    routes = [];
  for (const item of records) {
    if (item.point) markers.push({ ...item, key: item.id });
    if (
      (mode === "shipping" || mode === "trade") &&
      item.from?.point &&
      item.point
    ) {
      markers.push({
        ...item,
        ...item.from,
        key: item.id + "/from",
        name: item.from.place,
      });
      routes.push({
        id: item.id,
        from: item.from.point,
        to: item.point,
        name: item.name,
      });
    }
    if (
      mode === "origins" &&
      item.kind === "origin" &&
      item.point &&
      data.buyer.point
    ) {
      routes.push({
        id: item.id,
        from: item.point,
        to: data.buyer.point,
        name: item.name,
      });
    }
  }
  return { records, markers, routes };
}
export const wrap = (lon) => ((lon + 540) % 360) - 180;
const rd = Math.PI / 180;
export const vector = ([lon, lat]) => [
  Math.cos(lat * rd) * Math.cos(lon * rd),
  Math.cos(lat * rd) * Math.sin(lon * rd),
  Math.sin(lat * rd),
];
export function basis(lon, lat) {
  return {
    front: vector([lon, lat]),
    right: vector([lon + 90, 0]),
    up: vector([lon, lat + 90]),
  };
}
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function arcPoints(from, to) {
  const a = vector(from),
    b = vector(to),
    angle = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
  if (angle < 1e-5) return [];
  // A stable orthogonal axis also handles an exactly antipodal pair.
  const orthogonal = b.map((v, i) => v - a[i] * Math.cos(angle));
  const axis =
    Math.hypot(...orthogonal) < 1e-6
      ? vector([from[0] + 90, 0])
      : orthogonal.map((v) => v / Math.hypot(...orthogonal));
  return Array.from({ length: 100 }, (_, i) => {
    const t = i / 99,
      h = 1 + Math.sin(t * Math.PI) * Math.min(0.18, angle * 0.18);
    return a.map(
      (v, j) => (v * Math.cos(t * angle) + axis[j] * Math.sin(t * angle)) * h,
    );
  });
}
export const home = {
  level: "World",
  lon: -101,
  lat: 34,
  zoom: 1,
  bearing: 0,
  pitch: 0,
  key: "world",
};
export function stages(record, geo) {
  if (!record?.point) return [home];
  const result = [home];
  const frame = (level, name, shape, maxZoom) => {
    if (!name || !shape?.bounds) return;
    const [w, s, e, n] = shape.bounds;
    const zoom = Math.min(
      maxZoom,
      Math.max(
        1.24,
        2 /
          Math.max(
            (e - w) * rd * Math.cos(((s + n) * rd) / 2),
            (n - s) * rd,
            0.003,
          ),
      ),
    );
    result.push({
      key: level + "/" + name,
      level,
      name,
      shape,
      lon: (w + e) / 2,
      lat: (s + n) / 2,
      zoom,
      bearing: 0,
      pitch: level === "City" ? 30 : 0,
    });
  };
  frame("Country", record.country, geo?.countries?.[record.country], 11);
  const city = record.precision === "city";
  if (city) {
    frame("Region", record.region, geo?.regions?.[record.region], 25);
    frame("City", record.place, geo?.towns?.[record.place], 380);
  }
  const country = !city && result.length > 1 ? result.pop() : null;
  const level = city ? "Location" : "Country";
  result.push({
    key: level + "/" + record.place,
    level,
    name: record.place || record.name,
    shape: city ? geo?.towns?.[record.place] : geo?.countries?.[record.country],
    lon: record.point[0],
    lat: record.point[1],
    zoom: city ? 640 : country?.zoom || 3.4,
    bearing: 0,
    pitch: city ? 25 : 0,
  });
  return result;
}
