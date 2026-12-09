"""Fetch the Open-Meteo (CAMS) India grid once and write data/grid.json.

Run hourly from a GitHub Action so page visitors read one static file instead of
each spending ~460 API calls. The grid must match GRID in js/sources.js.
Stdlib only.
"""
import json, sys, time, urllib.request
from pathlib import Path

LAT0, LAT1, LON0, LON1, STEP = 6.0, 37.5, 67.5, 97.5, 1.5
OM = "https://air-quality-api.open-meteo.com/v1/air-quality"


def axis(a, b, s):
    n = int(round((b - a) / s)) + 1
    return [round(a + i * s, 3) for i in range(n)]


def main(out):
    lats, lons = axis(LAT0, LAT1, STEP), axis(LON0, LON1, STEP)
    pts = [(la, lo) for la in lats for lo in lons]
    rows = []
    for i in range(0, len(pts), 100):
        ch = pts[i:i + 100]
        url = (f"{OM}?latitude={','.join(str(p[0]) for p in ch)}&longitude={','.join(str(p[1]) for p in ch)}"
               "&current=pm2_5,pm10,us_aqi,european_aqi&timezone=GMT")
        req = urllib.request.Request(url, headers={"User-Agent": "aqi-compare-snapshot/1.0"})
        for attempt in range(4):
            try:
                with urllib.request.urlopen(req, timeout=60) as r:
                    j = json.load(r)
                break
            except Exception as e:  # rate limit or transient error
                if attempt == 3:
                    raise
                print("retry after", e, file=sys.stderr)
                time.sleep(30)
        rows.extend(j if isinstance(j, list) else [j])
        time.sleep(2)
    if len(rows) != len(pts):
        raise SystemExit(f"got {len(rows)} rows for {len(pts)} points")
    cur = [r.get("current", {}) for r in rows]
    snap = {
        "fetched": int(time.time() * 1000),
        "time": cur[0].get("time"),
        "grid": {"lat0": LAT0, "lat1": LAT1, "lon0": LON0, "lon1": LON1, "step": STEP},
        "source": "Open-Meteo Air Quality API (CAMS), CC BY 4.0",
        "pm25": [c.get("pm2_5") for c in cur],
        "pm10": [c.get("pm10") for c in cur],
        "omUs": [c.get("us_aqi") for c in cur],
        "eu": [c.get("european_aqi") for c in cur],
    }
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    Path(out).write_text(json.dumps(snap, separators=(",", ":")))
    print(f"wrote {out}: {len(pts)} points, model hour {snap['time']}")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "data/grid.json")
