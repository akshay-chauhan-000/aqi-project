# Same air, different numbers

Side-by-side air-quality maps for India from several sources, with a point inspector that shows
one location on every scale (India NAQI, US EPA AQI, European AQI, Google Universal AQI).

Started from an observation: Google Maps' AQI for an Indian city looked different when viewed
from India than from Taiwan or Germany. Likely cause: the indexes use different scales, and
Google's Universal AQI is inverted (0–100, higher = cleaner), while NAQI and US AQI run 0–500
with higher = worse. Google does not document which index the Maps app picks for which viewer.

## Sources
| Source | What | Key | Where it runs |
|---|---|---|---|
| Open-Meteo (CAMS model) | PM2.5, PM10, US AQI, European AQI on a 1.5° grid | none | hourly GitHub Action → `data/grid.json`; point lookups live in the browser |
| WAQI / aqicn.org | ground-station AQI (US EPA scale) | free token | browser (tiles work with the demo token) |
| Google Air Quality API | heatmap tiles, UAQI + local index lookups | paid key | browser |

Keys are typed into the page ("Keys" button) and stay in the visitor's localStorage.
They are never in the repo.

## Layout
`aqi-compare/` is self-contained and is copied unchanged into the Hugo site as
`static/sims/aqi-compare/` (mounted with `{{< sim "aqi-compare" >}}`).
- `aqi-compare.js`: loader; mounts the UI into `[data-sim="aqi-compare"]`, loads Leaflet and the scripts below
- `scales.js`: concentration ↔ index conversions, both directions (pure; tested by `tools/test_scales.js` and `tools/test_stats.js`)
- `stats.js`: Bland–Altman (linear and log), Deming/orthogonal regression, Spearman, RMSE (pure; tested by `tools/test_stats.js`)
- `sources.js`: data fetching
- `app.js`: maps, legends, inspector, URL-hash permalinks (`#lat/lon/zoom/left/right/plat,plon`)
- `tools/fetch_grid.py`: snapshot fetcher used by the Action (stdlib only)

The hourly snapshot is published at `https://akshay-chauhan-000.github.io/aqi-project/data/grid.json`;
the Hugo page reads it from there (override with `window.AQI_DATA_URL`).

## Run locally
    python tools/fetch_grid.py data/grid.json   # optional; the page falls back to the live API
    python -m http.server 8000                   # then open http://localhost:8000

## Common unit and agreement
Every index is piecewise-linear in concentration, so it is inverted back to PM2.5 µg/m³ and the
sources are compared there, never by rescaling indices. WAQI's US table (2024 vs pre-2024) is not
documented, so the page lets you pick. The agreement panel compares each WAQI station in view with
CAMS at the same coordinates and hour. Method and references: the simulations page.

## Tests
    node tools/test_scales.js && node tools/test_stats.js
    # no Node? use VS Code's Electron: ELECTRON_RUN_AS_NODE=1 "<VS Code>/Code.exe" tools/test_stats.js
