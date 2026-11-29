# Product Map verification

## Baseline and implementation

`#map` used an equirectangular SVG with separate North American and world basemaps. Its coordinates were fixed longitude/latitude pairs at country or city precision. Reviewed component evidence drove origin pins. Documented shipments drove shipment paths. The origin list kept unresolved parts available, and the buyer selector filtered dispatch rows. Pins, paths and rows opened the existing evidence dialogs. The page had route modes, zoom and reset. It had no map search or separate location URLs.

The new route keeps all 11 coordinate keys and pairs, existing record IDs, the origin and shipment filter semantics, the buyer selector and the evidence dialogs. Search works within the current mode and destination. Initial empty records stay empty. A shared adapter feeds the WebGL globe, the flat fallback and the result list. Product identities and coordinates stay local. Geographic assets load from the same origin and contain public cartography only.

The renderer uses WebGL and browser APIs with no package dependency. Its first world texture is 136 KiB. Country and regional selection load the 198 KiB detail texture and 158 KiB boundary data. City street assets range from 73 to 131 KiB and load per reached city. The map acknowledges approximate country and city coordinates. It shows roads and footprints where the bundled geographic excerpts cover them.

## Reproduction

```sh
python3 serve.py --port 4176
node tests/product-map.cjs http://127.0.0.1:4176/
node tests/acceptance.cjs /path/to/Avonbrook.zip http://127.0.0.1:4176/
git diff --check
```

The scripts use the repository's Playwright setup. Set `PLAYWRIGHT_MODULE` and `CHROME_PATH` to use an existing Playwright and Chrome installation.

The focused suite passed country, province, city and location arrival, reverse breadcrumbs, reset with the search retained, pointer drag, two-contact pinch, keyboard autocomplete, rapid reselection, filtering away a selection, unknown origins, clustered points, destination switching, mobile resize, reduced motion and a WebGL-disabled fallback with a blocked boundary asset. It also checked projection across the antimeridian and route-only lazy loading. A separate smoke test blocked the entire route module and verified that the independent fallback could still filter, search, and open evidence. The full Avonbrook suite passed through real import, review, pin, route and list selection, shipment values and passport export. A separate static comparison matched all 11 coordinate keys and coordinate pairs to the prior map.

## Performance and limits

Headless Chrome 158 on the Apple Silicon development Mac measured the following animation frame timings during the Stratford flight.

| Browser viewport | Inputs | Mean animation FPS | 95th-percentile frame interval |
| --- | ---: | ---: | ---: |
| Desktop 1450 × 960 | 9 | 60 | 17 ms |
| Desktop 1450 × 960 | 90 | 59 | 17 ms |
| Phone emulation 390 × 844 | 9 | 56 | 17 ms |

These measurements are browser animation callbacks under local conditions. A physical phone, a standalone screen-reader session, and a hosted deployment were outside the verified run. The app's accessibility tree was inspected in Chrome. Street and footprint coverage is limited to the bundled excerpts around existing city markers. The preview link is local. The existing private Sites project returned `404 project_not_found` on lookup.
