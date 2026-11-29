import { dot, vector } from "./geography.js?v=orbit-20261128";

const radians = Math.PI / 180;
const tileSize = 10;
const longitudeTiles = 360 / tileSize;
const coordinateScale = 10000;
const clamp01 = (value) => Math.min(1, Math.max(0, value));

function visibleTiles(angle, view, front) {
  const degrees = angle / radians;
  const south = Math.max(-90, view.lat - degrees);
  const north = Math.min(90, view.lat + degrees);
  const spansPole = south === -90 || north === 90;
  const span = spansPole
    ? 180
    : Math.asin(Math.min(1, Math.sin(angle) / Math.cos(view.lat * radians))) /
      radians;
  const firstColumn = spansPole
    ? 0
    : Math.floor((view.lon - span + 180) / tileSize);
  const lastColumn = spansPole
    ? longitudeTiles - 1
    : Math.floor((view.lon + span + 180) / tileSize);
  const firstRow = Math.floor((south + 90) / tileSize);
  const lastRow = Math.min(17, Math.floor((north + 90) / tileSize));
  const nearest = Math.cos(angle + tileSize * radians * Math.SQRT1_2);

  const keys = [];
  for (let row = firstRow; row <= lastRow; row++) {
    for (let col = firstColumn; col <= lastColumn; col++) {
      const center = vector([
        (col + 0.5) * tileSize - 180,
        (row + 0.5) * tileSize - 90,
      ]);
      if (dot(center, front) >= nearest) {
        const column =
          ((col % longitudeTiles) + longitudeTiles) % longitudeTiles;
        keys.push(row * longitudeTiles + column);
      }
    }
  }
  return keys;
}

function toVectors(path) {
  const points = new Float32Array((path.length / 2) * 3);
  for (let i = 0, offset = 0; i < path.length; i += 2, offset += 3)
    points.set(
      vector([path[i] / coordinateScale, path[i + 1] / coordinateScale]),
      offset,
    );
  return points;
}

export function regionalChart(canvas, invalidate, signal) {
  const ink = canvas.getContext("2d");
  let data;
  let requested = false;
  let opacity = 0;
  const decoded = new Map();

  function load() {
    if (requested || !ink) return;
    requested = true;
    fetch(new URL("regional-basemap.json", import.meta.url), { signal })
      .then((response) => {
        if (!response.ok) throw Error("Regional basemap unavailable.");
        return response.json();
      })
      .then((tiles) => {
        if (signal.aborted) return;
        data = tiles;
        invalidate();
      })
      .catch(() => {
        // The globe texture remains usable if the vector atlas cannot be loaded.
      });
  }

  function draw(frame, view) {
    if (view.zoom >= 2.7) load();
    const pitch = Math.cos(frame.pitch);
    const corner = Math.hypot(
      Math.max(frame.x, frame.w - frame.x) / frame.r,
      Math.max(frame.y, frame.h - frame.y) / (frame.r * pitch),
    );
    const alpha = data
      ? Math.min(
          clamp01((view.zoom - 3.2) / 1.4),
          clamp01((0.84 - corner) / 0.1),
        )
      : 0;
    if (alpha !== opacity) {
      opacity = alpha;
      canvas.style.opacity = String(alpha);
    }
    if (!alpha) return 0;

    const keys = visibleTiles(Math.asin(corner), view, frame.front);
    const tiles = keys
      .filter((key) => data[key])
      .map((key) => {
        if (!decoded.has(key))
          decoded.set(
            key,
            data[key].map((layer) => layer.map(toVectors)),
          );
        return decoded.get(key);
      });
    const cos = Math.cos(frame.bearing);
    const sin = Math.sin(frame.bearing);
    const right = frame.right.map(
      (axis, i) => (axis * cos + frame.up[i] * sin) * frame.r,
    );
    const down = frame.right.map(
      (axis, i) => (axis * sin - frame.up[i] * cos) * frame.r * pitch,
    );
    ink.setTransform(frame.dpr, 0, 0, frame.dpr, 0, 0);
    ink.fillStyle = "#16223a";
    ink.fillRect(0, 0, frame.w, frame.h);
    const layers = [
      { fill: "#2e3f5a" },
      { fill: "#16223a" },
      { stroke: "#7384a5", width: 1.15 },
      { stroke: "#526483", width: 0.85 },
    ];
    for (const [layer, style] of layers.entries()) {
      ink.beginPath();
      for (const tile of tiles)
        for (const path of tile[layer]) {
          for (let i = 0; i < path.length; i += 3) {
            const x =
              frame.x +
              path[i] * right[0] +
              path[i + 1] * right[1] +
              path[i + 2] * right[2];
            const y =
              frame.y +
              path[i] * down[0] +
              path[i + 1] * down[1] +
              path[i + 2] * down[2];
            if (i === 0) ink.moveTo(x, y);
            else ink.lineTo(x, y);
          }
          if (style.fill) ink.closePath();
        }
      if (style.fill) {
        ink.fillStyle = style.fill;
        ink.fill();
      } else {
        ink.strokeStyle = style.stroke;
        ink.lineWidth = style.width;
        ink.lineJoin = "round";
        ink.stroke();
      }
    }
    return alpha;
  }
  return { draw, load };
}
