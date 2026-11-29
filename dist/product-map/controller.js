import {
  arcPoints,
  basis,
  dot,
  home,
  stages,
  vector,
  wrap,
} from "./geography.js?v=orbit-20261128";
import { createSphere } from "./sphere.js?v=grid-20261128";
import { regionalChart } from "./regional-chart.js";

const rad = Math.PI / 180;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const smooth = (t) => t * t * (3 - 2 * t);
const SVG = "http://www.w3.org/2000/svg";
const base = new URL("./", import.meta.url);
function image(file) {
  const result = new Image();
  result.src = new URL(file, base);
  return result.decode().then(() => result);
}

export function controller(stage, actions) {
  const surface = stage.querySelector(".pm-sphere"),
    chartCanvas = stage.querySelector(".pm-chart"),
    ink = stage.querySelector(".pm-ink"),
    overlay = ink.getContext("2d");
  const marks = stage.querySelector(".pm-markers"),
    paths = stage.querySelector(".pm-paths");
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const compact = matchMedia("(max-width: 680px)");
  const abort = new AbortController(),
    { signal } = abort;
  let sphere,
    atlas,
    detail,
    detailRequested = false,
    streets = null,
    streetRequest = null,
    streetCache = new Map(),
    failed = false;
  let view = { ...home },
    trail = [home],
    trailRecord = null,
    target = 0,
    segment = null;
  let data = { markers: [], routes: [] },
    selected = null,
    nodes = [],
    lines = [];
  let enabled = true,
    shown = true,
    frameId = 0,
    lastTime = 0,
    lastAction = performance.now(),
    paused = false,
    idle = 0,
    arrival = 0;
  let lastView = "",
    reframe = true,
    ready = false,
    layoutWidth = 0,
    detailInset = 0;
  let gesture = null,
    suppressClick = false;
  const pointers = new Map();
  const chart = regionalChart(
    chartCanvas,
    () => {
      reframe = true;
      defer();
    },
    signal,
  );
  function defer() {
    if (!frameId && enabled && shown && !document.hidden)
      frameId = requestAnimationFrame(frame);
  }
  function interrupt() {
    segment = null;
    stage.classList.remove("pm-flying");
    idle = 0;
    lastAction = performance.now();
  }
  function fail() {
    failed = true;
    interrupt();
    stage.classList.add("pm-fallback");
    actions.status(
      "3D globe unavailable. You can use the map and location list.",
    );
    defer();
  }
  try {
    sphere = createSphere(surface, (e) => {
      e.preventDefault();
      fail();
    });
  } catch {
    fail();
  }
  image("earth-detail.webp?v=grid-20261128")
    .catch(() => {
      if (!signal.aborted) return image("earth.webp");
    })
    .then(
      (value) => {
        if (signal.aborted) return;
        atlas = value;
        defer();
      },
      () => {
        if (!signal.aborted) fail();
      },
    );
  function addDetail() {
    if (detailRequested) return;
    detailRequested = true;
    actions.status("Loading map detail…");
    fetch(new URL("detail.json", base), { signal })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then(
        (geometry) => {
          if (signal.aborted) return;
          detail = geometry;
          if (trailRecord) {
            const contextual = stages(trailRecord, detail);
            const destination = trail[target];
            const index = contextual.findIndex(
              (point) => point.key === destination.key,
            );
            if (index >= 0) {
              // Hydrate the breadcrumb and boundaries without restarting a flight in progress.
              contextual[index] = {
                ...destination,
                shape: contextual[index].shape,
              };
              trail = contextual;
              target = index;
              reframe = true;
              showTrail();
            }
          }
          actions.status("Map detail ready.");
          defer();
        },
        () => {
          if (!signal.aborted)
            actions.status("Some map detail is unavailable.");
        },
      );
  }
  function setTrail(next, record = null) {
    if (streetRequest && !next.some((s) => s.name === streetRequest.name)) {
      streetRequest.abort.abort();
      streetRequest = null;
    }
    trail = next;
    trailRecord = record;
    go(next.length - 1);
  }
  function flyTo(end) {
    if (failed || motion.matches) {
      view = { ...end };
      return;
    }
    const from = { ...view };
    const turn = wrap(end.lon - from.lon);
    const span = Math.hypot(
      turn * Math.cos(((end.lat + from.lat) * rad) / 2),
      end.lat - from.lat,
    );
    const startZoom = Math.log(from.zoom),
      endZoom = Math.log(end.zoom);
    if (
      span < 0.001 &&
      Math.abs(startZoom - endZoom) < 0.001 &&
      from.bearing === end.bearing &&
      from.pitch === end.pitch
    ) {
      view = { ...end };
      return;
    }
    const duration = clamp(
      660 + span * 2.8 + Math.abs(endZoom - startZoom) * 92,
      700,
      1500,
    );
    const pullback =
      Math.max(0, Math.min(startZoom, endZoom) - Math.log(1.8)) *
      clamp((span - 8) / 35, 0, 1);
    segment = {
      from,
      end,
      turn,
      startZoom,
      endZoom,
      pullback,
      duration,
      time: null,
    };
    stage.classList.add("pm-flying");
  }
  function showTrail() {
    stage.dataset.level = view.level;
    actions.trail(trail, target, view.key);
  }
  function loadStreets(name) {
    if (
      !["Stratford", "Toledo", "Toronto", "Taichung"].includes(name) ||
      streetRequest?.name === name
    )
      return;
    streetRequest?.abort.abort();
    streetRequest = null;
    if (streetCache.has(name)) {
      streets = streetCache.get(name);
      streetRequest = { name, abort: new AbortController() };
      reframe = true;
      return;
    }
    actions.status("Loading street detail…");
    const request = new AbortController();
    streetRequest = { name, abort: request };
    streets = null;
    fetch(new URL(`${name.toLowerCase()}-streets.json`, base), {
      signal: request.signal,
    })
      .then((r) => {
        if (!r.ok) throw Error();
        return r.json();
      })
      .then((value) => {
        if (signal.aborted || streetRequest?.name !== name) return;
        streets = { name, ...value };
        streetCache.set(name, streets);
        actions.status("Street detail ready.");
        reframe = true;
        defer();
      })
      .catch(() => {
        if (!request.signal.aborted)
          actions.status("Street detail is unavailable.");
      });
  }
  function navigateRecord(record) {
    if (!record?.point) return;
    addDetail();
    if (!failed) chart.load();
    setTrail(stages(record, detail), record);
  }
  function focusCluster(items) {
    const [lon, lat] = items[0].point;
    const offsets = items.map(({ point }) => wrap(point[0] - lon));
    const latitudes = items.map(({ point }) => point[1]);
    const viewLon = wrap(
      lon + (Math.min(...offsets) + Math.max(...offsets)) / 2,
    );
    const viewLat = (Math.min(...latitudes) + Math.max(...latitudes)) / 2;
    selected = null;
    setTrail([
      home,
      {
        ...home,
        key: "nearby",
        level: "Area",
        name: "Nearby locations",
        lon: viewLon,
        lat: viewLat,
        zoom: Math.max(view.zoom, Math.min(8, view.zoom * 3.4)),
      },
    ]);
  }
  function fit(points, animate = true) {
    if (!points.length || failed) return;
    const vectors = points.map(vector);
    const total = vectors.reduce(
      (sum, point) => point.map((value, index) => value + sum[index]),
      [0, 0, 0],
    );
    const length = Math.hypot(...total);
    const front =
      length > 0.001 ? total.map((value) => value / length) : vectors[0];
    const farthest = Math.min(...vectors.map((point) => dot(point, front)));
    const spread =
      farthest <= 0 ? 1 : Math.sqrt(Math.max(0, 1 - farthest ** 2));
    const fitted = {
      ...home,
      level: "Overview",
      key: "fitted-locations",
      name: "Mapped locations",
      lon: Math.atan2(front[1], front[0]) / rad,
      lat: Math.asin(clamp(front[2], -1, 1)) / rad,
      zoom: clamp(0.66 / Math.max(spread, 0.01), 0.92, 3),
    };
    selected = null;
    setTrail([home, fitted]);
    if (!animate) {
      interrupt();
      view = fitted;
      showTrail();
      defer();
    }
  }
  function go(index) {
    if (index < 0 || index >= trail.length) return;
    interrupt();
    target = index;
    flyTo(trail[index]);
    showTrail();
    defer();
  }
  function zoom(factor) {
    interrupt();
    view.zoom = clamp(view.zoom * factor, 0.86, 1200);
    if (view.zoom > 1.38) addDetail();
    defer();
  }
  function shift(dx, dy) {
    interrupt();
    const factor = 0.27 / view.zoom;
    view.lon = wrap(
      view.lon - (dx * factor) / Math.max(0.28, Math.cos(view.lat * rad)),
    );
    view.lat = clamp(view.lat + dy * factor, -89, 89);
    defer();
  }
  function update(time) {
    if (motion.matches && segment) {
      view = { ...trail[target] };
      interrupt();
      showTrail();
    }
    if (segment) {
      segment.time ??= time;
      const { from, end, turn, startZoom, endZoom, pullback, duration } =
        segment;
      const raw = Math.min(1, (time - segment.time) / duration);
      const t = smooth(raw);
      const zoomProgress =
        endZoom > startZoom ? t * (0.72 + 0.28 * t) : t * (1.28 - 0.28 * t);
      const interpolate = (a, b) => a + (b - a) * t;
      view = {
        ...view,
        lon: wrap(from.lon + turn * t),
        lat: interpolate(from.lat, end.lat),
        zoom: Math.exp(
          startZoom +
            (endZoom - startZoom) * zoomProgress -
            4 * t * (1 - t) * pullback,
        ),
        bearing: interpolate(from.bearing, end.bearing),
        pitch: interpolate(from.pitch, end.pitch),
      };
      if (raw === 1) {
        view = { ...end };
        interrupt();
        arrival = time;
        actions.arrived(end.level, end.name);
        showTrail();
      }
    }
    const dt = Math.min(0.05, (time - lastTime) / 1000);
    const rotate =
      !failed &&
      !selected &&
      target === 0 &&
      view.zoom <= 1.1 &&
      !motion.matches &&
      !paused &&
      time - lastAction >= 8000 &&
      !stage.closest(".pm-shell").matches(":focus-within");
    idle = rotate ? Math.min(1, idle + dt) : 0;
    if (idle) view.lon = wrap(view.lon + dt * idle * 0.92);
    lastTime = time;
  }
  function project(v, f, raised = false) {
    const h = dot(v, f.right),
      y = dot(v, f.up),
      z = dot(v, f.front);
    if (
      raised
        ? z < Math.sqrt(Math.max(0, 1 - h * h - y * y)) - 0.001 &&
          h * h + y * y < 1
        : z <= 0.015
    )
      return null;
    const cos = Math.cos(f.bearing),
      sin = Math.sin(f.bearing);
    return {
      x: f.x + (h * cos + y * sin) * f.r,
      y: f.y + (h * sin - y * cos) * f.r * Math.cos(f.pitch),
    };
  }
  function pathGeometry(path, f, closed = false) {
    let previous = null,
      connected = true;
    overlay.beginPath();
    for (const v of path) {
      const p = project(vector(v), f);
      if (!p) {
        previous = null;
        connected = false;
        continue;
      }
      if (previous && Math.abs(p.x - previous.x) < f.w * 4)
        overlay.lineTo(p.x, p.y);
      else overlay.moveTo(p.x, p.y);
      previous = p;
    }
    if (closed && connected) overlay.closePath();
    return connected;
  }
  function drawDetails(f) {
    overlay.setTransform(f.dpr, 0, 0, f.dpr, 0, 0);
    overlay.clearRect(0, 0, f.w, f.h);
    if (failed) return;
    const current = trail.find((p) => p.key === view.key);
    const shape = current?.shape;
    if (shape && view.zoom > 1.16) {
      overlay.fillStyle = current.level === "City" ? "#b6a4ce30" : "#ab9abd24";
      overlay.strokeStyle = "#bea9d990";
      overlay.lineWidth = 1;
      for (const ring of shape.shapes || []) {
        if (pathGeometry(ring, f, true)) overlay.fill();
        overlay.stroke();
      }
      if (view.zoom > 100) {
        loadStreets(current.name);
        const local = streets?.name === current.name ? streets : null;
        overlay.strokeStyle = "#b8afca72";
        overlay.lineWidth = 1.15;
        for (const path of [...(shape.roads || []), ...(local?.roads || [])]) {
          pathGeometry(path, f);
          overlay.stroke();
        }
        if (view.zoom > 380) {
          overlay.fillStyle = "#b9adcc4d";
          overlay.strokeStyle = "#c8c0d752";
          overlay.lineWidth = 0.55;
          for (const polygon of local?.buildings || []) {
            if (pathGeometry(polygon, f, true)) {
              overlay.fill();
              overlay.stroke();
            }
          }
        }
      }
    }
    if (shape && current.level !== "Location" && view.zoom > 1.24) {
      const p = project(vector([current.lon, current.lat]), f);
      if (p) {
        overlay.font = "600 13px system-ui";
        overlay.textAlign = "center";
        overlay.fillStyle = "#d5d0e0b3";
        overlay.fillText(current.name, p.x, p.y - 24);
      }
    }
  }
  function clipPoint(point, f) {
    return (
      point &&
      point.x > 14 &&
      point.x < f.w - 14 &&
      point.y > 64 &&
      point.y < f.h - 38
    );
  }
  function drawMarkers(f, time) {
    const clusters = [];
    const key = selected?.key || selected?.id;
    const first = nodes.find(({ item }) => item.key === key);
    const ordered = first
      ? [first, ...nodes.filter((node) => node !== first)]
      : nodes;
    for (const m of ordered) {
      const { item, button } = m;
      let p;
      if (failed) {
        p = {
          x: ((item.point[0] + 180) * f.w) / 360,
          y: ((90 - item.point[1]) * f.h) / 180,
        };
      } else p = project(m.vector, f);
      if (!clipPoint(p, f)) {
        button.hidden = true;
        continue;
      }
      const existing = clusters.find(
        (c) => Math.hypot(c.p.x - p.x, c.p.y - p.y) < 40,
      );
      if (existing) {
        existing.members.push(item);
        button.hidden = true;
        continue;
      }
      clusters.push({ p, m, members: [item] });
    }
    for (const { p, m, members } of clusters) {
      const { button, item } = m,
        clustered = members.length > 1,
        active = members.some((r) => r.key === key);
      button.hidden = false;
      const transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px)`;
      if (button.style.transform !== transform)
        button.style.transform = transform;
      const label = clustered
        ? `${members.length} locations at or near ${item.place}`
        : `${item.name} · ${item.place} · Approximate ${item.precision}-level location`;
      if (button.getAttribute("aria-label") !== label)
        button.setAttribute("aria-label", label);
      button.classList.toggle("cluster", clustered);
      button.classList.toggle("selected", active);
      button.classList.toggle(
        "arriving",
        !!arrival &&
          !motion.matches &&
          !paused &&
          active &&
          time - arrival < 1150,
      );
      const count = clustered ? String(members.length) : "";
      if (button.firstChild.textContent !== count)
        button.firstChild.textContent = count;
      m.group = members;
      const landmark = members.some(
        ({ kind }) => kind === "assembly" || kind === "buyer",
      );
      const text =
        clustered &&
        !active &&
        members.some((member) => member.place !== item.place)
          ? "Nearby locations"
          : item.place;
      if (button.lastChild.textContent !== text)
        button.lastChild.textContent = text;
      button.classList.toggle("label-landmark", landmark);
      button.classList.toggle(
        "label-left",
        p.x > f.w * (compact.matches ? 0.46 : 0.65),
      );
    }
  }
  function drawRoutes(f, time) {
    for (const { route, points, path, hit, particle } of lines) {
      let d = "",
        prev = null;
      for (const pos of points) {
        const p = failed ? null : project(pos, f, true);
        if (!p) {
          prev = null;
          continue;
        }
        d += `${prev ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
        prev = p;
      }
      if (path.getAttribute("d") !== d) {
        path.setAttribute("d", d);
        hit.setAttribute("d", d);
      }
      path.parentNode.classList.toggle("selected", selected?.id === route.id);
      if (!motion.matches && !paused && !failed) {
        const p = project(
          points[Math.floor((time / 26) % points.length)],
          f,
          true,
        );
        if (p) {
          particle.style.display = "";
          particle.setAttribute("cx", p.x);
          particle.setAttribute("cy", p.y);
          continue;
        }
      }
      particle.style.display = "none";
    }
  }
  function frame(time) {
    frameId = 0;
    if (!shown || !enabled || document.hidden) return;
    const dt = Math.min(50, time - lastTime);
    update(time);
    const box = surface.getBoundingClientRect(),
      w = box.width,
      h = box.height;
    if (w < 20 || h < 20) return;
    const dpr = Math.min(
      devicePixelRatio || 1,
      1.5,
      Math.sqrt(1350000 / (w * h)),
    );
    if (
      surface.width !== Math.round(w * dpr) ||
      surface.height !== Math.round(h * dpr)
    ) {
      for (const canvas of [surface, chartCanvas, ink]) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      paths.setAttribute("viewBox", `0 0 ${w} ${h}`);
      reframe = true;
    }
    // Desktop detail uses the right edge. On small screens the sheet flows below the viewport.
    const desiredInset =
      stage.classList.contains("has-detail") && !compact.matches && w > 440
        ? 1
        : 0;
    detailInset +=
      (desiredInset - detailInset) *
      (motion.matches ? 1 : 1 - Math.exp(-dt / 80));
    const framing = Math.abs(detailInset - desiredInset) > 0.005;
    if (!framing) detailInset = desiredInset;
    const x = w * (compact.matches ? 0.46 : 0.5) - 137 * detailInset,
      y = w > 680 ? h * 0.53 : h * 0.52;
    const widthRatio = compact.matches ? 0.415 : 0.44 - 0.07 * detailInset;
    const r = Math.min(w * widthRatio, h * 0.444) * view.zoom;
    const frame = {
      ...basis(view.lon, view.lat),
      w,
      h,
      x,
      y,
      r,
      dpr,
      bearing: view.bearing * rad,
      pitch: view.pitch * rad,
    };
    const signature = JSON.stringify([
      w,
      h,
      x,
      y,
      view.key,
      view.lon,
      view.lat,
      view.zoom,
      view.bearing,
      view.pitch,
      !!atlas,
      !!detail,
    ]);
    stage.dataset.zoom = view.zoom.toFixed(2);
    if (reframe || signature !== lastView) {
      if (!paused && !motion.matches && !failed) {
        stage.style.setProperty(
          "--pm-star-x",
          `${Math.sin((view.lon - home.lon) * rad) * -24}px`,
        );
        stage.style.setProperty(
          "--pm-star-y",
          `${(home.lat - view.lat) * 0.2}px`,
        );
      }
      if (!failed && chart.draw(frame, view) < 1)
        sphere.draw(frame, atlas, view.zoom);
      drawDetails(frame);
      lastView = signature;
      reframe = false;
    }
    drawRoutes(frame, time);
    drawMarkers(frame, time);
    if (!ready && (atlas || failed)) {
      ready = true;
      actions.ready();
    }
    if (
      !failed &&
      (segment ||
        framing ||
        (!motion.matches &&
          !paused &&
          (lines.length || target === 0 || time - arrival < 1150)))
    )
      defer();
  }
  function setData(next) {
    data = next;
    reframe = true;
    marks.replaceChildren();
    paths.replaceChildren();
    const keep = data.markers.slice(0, 80);
    nodes = keep.map((item) => {
      const b = document.createElement("button"),
        dot = document.createElement("span"),
        label = document.createElement("span");
      b.type = "button";
      b.className = "map-node pm-pin " + item.kind;
      b.dataset.mapSelect = item.id;
      b.hidden = true;
      label.className = "pm-pin-label";
      label.setAttribute("aria-hidden", "true");
      b.append(dot, label);
      const entry = {
        button: b,
        item,
        vector: vector(item.point),
        group: [item],
      };
      b.addEventListener("click", (event) => {
        if (suppressClick && event.detail) return;
        if (entry.group.length > 1) actions.cluster(entry.group, b);
        else actions.select(item.id, item, b);
      });
      marks.append(b);
      return entry;
    });
    const top = [...data.routes]
      .sort(
        (a, b) => Number(b.id === selected?.id) - Number(a.id === selected?.id),
      )
      .slice(0, 12);
    lines = top.flatMap((route) => {
      const points = arcPoints(route.from, route.to);
      if (!points.length) return [];
      const group = document.createElementNS(SVG, "g"),
        path = document.createElementNS(SVG, "path"),
        hit = document.createElementNS(SVG, "path"),
        particle = document.createElementNS(SVG, "circle");
      group.classList.add("map-route");
      group.dataset.mapSelect = route.id;
      hit.classList.add("route-hit");
      path.classList.add("pm-line");
      particle.setAttribute("r", "2.5");
      hit.addEventListener("click", () => {
        if (!suppressClick) actions.select(route.id);
      });
      group.append(path, hit, particle);
      paths.append(group);
      return [{ route, points, path, hit, particle }];
    });
    defer();
  }
  const focusMap = () => {
    lastAction = performance.now();
    idle = 0;
    defer();
  };
  stage.addEventListener("focusin", focusMap, { signal });
  stage.addEventListener(
    "pointerdown",
    (e) => {
      if (
        e.button !== 0 ||
        (!e.target.closest(".pm-pin") &&
          e.target.closest(
            "button,select,input,.pm-detail,.pm-crumbs,.pm-credit",
          ))
      )
        return;
      interrupt();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      suppressClick = false;
      if (pointers.size > 1) {
        const [p, q] = pointers.values();
        gesture = { distance: Math.hypot(p.x - q.x, p.y - q.y), moved: true };
        suppressClick = true;
      } else gesture = { x: e.clientX, y: e.clientY, moved: false };
    },
    { signal },
  );
  stage.addEventListener(
    "pointermove",
    (e) => {
      if (!pointers.has(e.pointerId) || !gesture) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size > 1) {
        const [p, q] = pointers.values(),
          distance = Math.hypot(p.x - q.x, p.y - q.y);
        if (distance > 0 && gesture.distance > 0)
          zoom(distance / gesture.distance);
        gesture.distance = distance;
        return;
      }
      const dx = e.clientX - gesture.x,
        dy = e.clientY - gesture.y;
      if (!gesture.moved && Math.hypot(dx, dy) < 5) return;
      if (!stage.hasPointerCapture(e.pointerId))
        stage.setPointerCapture(e.pointerId);
      gesture = { x: e.clientX, y: e.clientY, moved: true };
      suppressClick = true;
      shift(dx, dy);
    },
    { signal },
  );
  const release = (e) => {
    pointers.delete(e.pointerId);
    const p = pointers.values().next().value;
    gesture = p ? { ...p, moved: true } : null;
  };
  for (const name of [
    "pointerup",
    "pointercancel",
    "lostpointercapture",
    "pointerleave",
  ])
    stage.addEventListener(name, release, { signal });
  stage.addEventListener(
    "wheel",
    (e) => {
      if (!e.ctrlKey && !e.metaKey && document.activeElement !== stage) return;
      if (e.target.closest(".pm-detail")) return;
      e.preventDefault();
      zoom(Math.exp(clamp(-e.deltaY / 275, -0.35, 0.35)));
    },
    { signal, passive: false },
  );
  stage.addEventListener(
    "keydown",
    (e) => {
      if (e.target !== stage) return;
      if (e.key === "ArrowLeft") shift(55, 0);
      else if (e.key === "ArrowRight") shift(-55, 0);
      else if (e.key === "ArrowUp") shift(0, 55);
      else if (e.key === "ArrowDown") shift(0, -55);
      else if (e.key === "+" || e.key === "=") zoom(1.32);
      else if (e.key === "-") zoom(1 / 1.32);
      else if (e.key === "Home") actions.reset();
      else return;
      e.preventDefault();
    },
    { signal },
  );
  motion.addEventListener("change", defer, { signal });
  document.addEventListener("visibilitychange", defer, { signal });
  const resize = new ResizeObserver(() => {
    if (layoutWidth !== stage.clientWidth) {
      layoutWidth = stage.clientWidth;
      reframe = true;
    }
    defer();
  });
  resize.observe(stage);
  const visibility = new IntersectionObserver((entries) => {
    shown = entries[0].isIntersecting;
    if (shown) defer();
  });
  visibility.observe(stage);
  defer();
  return {
    data(next) {
      setData(next);
    },
    select(record, overview = false) {
      selected = record;
      if (overview && record?.point) {
        const from = record.from?.point;
        const [lon, lat] = record.point;
        const offset = from ? wrap(from[0] - lon) : 0;
        const midpoint = from && Math.abs(offset) <= 115;
        const nearby = from && Math.hypot(offset, lat - from[1]) < 10;
        setTrail([
          home,
          {
            ...home,
            level: "Overview",
            key: "notice/" + record.id,
            name: record.place,
            lon: midpoint ? wrap(lon + offset / 2) : lon,
            lat: midpoint ? (lat + from[1]) / 2 : lat,
            zoom: nearby ? 3.5 : 1.2,
          },
        ]);
      } else if (record?.point) navigateRecord(record);
      else {
        interrupt();
        defer();
      }
    },
    clear() {
      selected = null;
      interrupt();
      defer();
    },
    focusCluster,
    fit,
    go,
    zoom,
    north() {
      interrupt();
      view.bearing = 0;
      view.pitch = 0;
      defer();
    },
    pause(value) {
      paused = value;
      stage.classList.toggle("pm-motion-paused", paused);
      focusMap();
    },
    reset() {
      selected = null;
      setTrail([home]);
    },
    refresh() {
      reframe = true;
      defer();
    },
    destroy() {
      enabled = false;
      streetRequest?.abort.abort();
      abort.abort();
      cancelAnimationFrame(frameId);
      resize.disconnect();
      visibility.disconnect();
      sphere?.destroy();
    },
  };
}
