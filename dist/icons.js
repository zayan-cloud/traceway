/* Local, stroke-based interface icon set. */
const symbols = {
  map: '<path d="m3 5 6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15m6-12v15"/>',
  evidence:
    '<path d="M4 6a2 2 0 0 1 2-2h4l2 3h7a2 2 0 0 1 2 2v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z"/><path d="m9 13 2 2 4-4"/>',
  passport:
    '<rect x="5" y="3" width="15" height="18" rx="2"/><circle cx="12.5" cy="10" r="3.5"/><path d="M9 17h7m-7-7h7m-3.5-3.5c-1.4 2-1.4 5 0 7 1.4-2 1.4-5 0-7Z"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  book: '<path d="M3 4c5-1 7 0 9 2 2-2 5-3 9-2v15c-4-1-7 0-9 2-3-2-5-3-9-2zM12 6v15"/>',
  globe:
    '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  chev: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 0 1 14 0Z"/><circle cx="12" cy="10" r="2.2"/>',
  factory: '<path d="M3 20V9l6 3V8l6 4 1-9h3l2 17zM7 16h1m3 0h1m4 0h1"/>',
  shield:
    '<path d="m12 3 8 3v6c0 4-3 7-8 9-5-2-8-5-8-9V6z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  checked: '<circle cx="12" cy="12" r="8.5"/><path d="m8 12 2.7 2.7 5.4-5.9"/>',
  alert:
    '<path d="m10.3 4-8 14a1.8 1.8 0 0 0 1.6 2.6h16.2a1.8 1.8 0 0 0 1.6-2.6l-8-14a2 2 0 0 0-3.4 0Z"/><path d="M12 8v5m0 3v.3"/>',
  origin:
    '<circle cx="6" cy="17" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 17h4a3.5 3.5 0 0 0 0-7h-1a3 3 0 0 1 0-6h4"/>',
  truck:
    '<path d="M3 5h12v12H3zm12 4h3l3 4v4h-6"/><circle cx="7" cy="18" r="2"/><circle cx="18" cy="18" r="2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  focus:
    '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/><circle cx="12" cy="12" r="2"/>',
  box: '<path d="m3 7 9-5 9 5v10l-9 5-9-5zM3 7l9 5 9-5m-9 5v10M7.5 4.5l9 5"/>',
  layers: '<path d="m12 3 10 6-10 6L2 9zM3 13l9 5 9-5M3 17l9 5 9-5"/>',
  frame:
    '<path d="m3 16 6-10 11 3-6 10zM7 15l3-6 6.6 1.7-3.3 5.5zM3 16v2l11 3 6-10V9m-6 10v2"/>',
  hitch:
    '<path d="m3 13 6-4 3 1.5V6l5-3 4 2v8l-6 4-3-1-5 4-4-2zM3 13l4 2 5-3m-5 3v5m5-14 4 2 5-3m-5 3v8"/>',
  bolt: '<path d="m3 10 4-6 6-1 4 4-3 6-6 1zM3 10l5 4 6-2m-4 2 7 7 4-4-7-7m1 4 3-2m-1 5 3-2"/>',
  pads: '<path d="m3 9 9-5 9 5-9 5zM3 9v3l9 5 9-5V9m-18 6 9 5 9-5m-14-6 5 2.5L17 9l-5-2.5z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.1M3 12h.1M3 18h.1"/>',
  file: '<path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h6"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 15v5h16v-5"/>',
  download: '<path d="M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  close: '<path d="m6 6 12 12m0-12L6 18"/>',
  link: '<path d="m10 14 4-4M8 15l-1 1a3.5 3.5 0 0 1-5-5l4-4a3.5 3.5 0 0 1 5 0m2 10a3.5 3.5 0 0 0 5 0l4-4a3.5 3.5 0 0 0-5-5l-1 1"/>',
  external: '<path d="M13 3h8v8m0-8L11 13m-1-8H4v15h15v-6"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>',
  coins:
    '<ellipse cx="10" cy="7" rx="7" ry="3.5"/><path d="M3 7v4c0 2 3 3.5 7 3.5M3 11v4c0 2 3 3.5 7 3.5m7-11v3"/><ellipse cx="16" cy="14" rx="5" ry="2.5"/><path d="M11 14v4c0 3.4 10 3.4 10 0v-4"/>',
  menu: '<path d="M3 6h18M3 12h18M3 18h18"/>',
  compass:
    '<circle cx="12" cy="12" r="9"/><path d="m16 8-2.5 5.5L8 16l2.5-5.5z"/>',
  reset: '<path d="M3 9a9 9 0 1 1 1 9M3 3v6h6"/>',
  inbox: '<path d="m6 4-4 10v6h20v-6L18 4zM2 14h6l2 3h4l2-3h6"/>',
  building:
    '<path d="M5 21V3h11v18m0-12h4v12M3 21h19M8 7h1m3 0h1m-5 4h1m3 0h1m-5 4h1m3 0h1"/>',
};
function icon(name, size = 18) {
  return `<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${symbols[name] || ""}</svg>`;
}
