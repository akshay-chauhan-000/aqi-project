/* Data sources. Everything runs in the visitor's browser: GitHub Pages only serves the files.
 *  - Open-Meteo (CAMS model): free, no key, CORS open. Used for the gridded heatmap and point detail.
 *  - WAQI / aqicn.org: ground stations. Tiles + station markers. Free personal token (aqicn.org/data-platform/token).
 *  - Google Air Quality API: heatmap tiles + point lookups. Needs an API key with billing enabled;
 *    restrict it to your site's HTTP referrer in Google Cloud console.
 * Keys are kept in the visitor's localStorage, never in the repo.
 */
(function (root) {
  'use strict';
  var S = root.AQIScales;

  var Keys = {
    get: function () { try { return JSON.parse(localStorage.getItem('aqi.keys') || '{}'); } catch (e) { return {}; } },
    set: function (k) { localStorage.setItem('aqi.keys', JSON.stringify(k)); }
  };

  // ---------------- Open-Meteo grid ----------------
  var GRID = { lat0: 6, lat1: 37.5, lon0: 67.5, lon1: 97.5, step: 1.5 };
  GRID.lats = []; for (var a = GRID.lat0; a <= GRID.lat1 + 1e-9; a += GRID.step) GRID.lats.push(+a.toFixed(3));
  GRID.lons = []; for (var o = GRID.lon0; o <= GRID.lon1 + 1e-9; o += GRID.step) GRID.lons.push(+o.toFixed(3));

  var OM = 'https://air-quality-api.open-meteo.com/v1/air-quality';
  var gridPromise = null;

  // Raw grid -> fields used by the map. Indices are computed here from the same 1 h PM values (apples to apples).
  function buildGrid(raw) {
    var n = raw.pm25.length;
    var g = { fetched: raw.fetched, time: raw.time, origin: raw.origin, nLat: GRID.lats.length, nLon: GRID.lons.length,
      pm25: raw.pm25, pm10: raw.pm10, omUs: raw.omUs, eu: raw.eu, naqi: new Array(n), us: new Array(n) };
    for (var k = 0; k < n; k++) { g.naqi[k] = S.naqi(raw.pm25[k], raw.pm10[k]); g.us[k] = S.usAqi(raw.pm25[k], raw.pm10[k]); }
    return g;
  }

  // 1) data/grid.json, refreshed hourly by a GitHub Action (no API load per visitor);
  // 2) if that is missing or older than 3 h, the live Open-Meteo API (cached 30 min in this tab).
  function fetchGrid() {
    if (gridPromise) return gridPromise;
    var cacheKey = 'aqi.grid.v2';
    try {
      var c = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
      if (c && Date.now() - c.fetched < 30 * 60 * 1000) return (gridPromise = Promise.resolve(buildGrid(c)));
    } catch (e) { /* ignore */ }

    gridPromise = fetch(root.AQI_DATA_URL || 'data/grid.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error('no snapshot'); return r.json(); })
      .then(function (j) {
        if (!j.pm25 || j.pm25.length !== GRID.lats.length * GRID.lons.length) throw new Error('snapshot grid mismatch');
        if (Date.now() - j.fetched > 3 * 3600 * 1000) throw new Error('snapshot stale');
        j.origin = 'snapshot'; return j;
      })
      .catch(function () { return fetchGridLive(); })
      .then(function (raw) {
        try { sessionStorage.setItem(cacheKey, JSON.stringify(raw)); } catch (e) { /* quota */ }
        return buildGrid(raw);
      })
      .catch(function (e) { gridPromise = null; throw e; });
    return gridPromise;
  }

  function fetchGridLive() {
    var pts = [];
    GRID.lats.forEach(function (la) { GRID.lons.forEach(function (lo) { pts.push([la, lo]); }); });
    var chunks = [];
    for (var i = 0; i < pts.length; i += 100) chunks.push(pts.slice(i, i + 100));
    return Promise.all(chunks.map(function (ch) {
      var url = OM + '?latitude=' + ch.map(function (p) { return p[0]; }).join(',') +
        '&longitude=' + ch.map(function (p) { return p[1]; }).join(',') +
        '&current=pm2_5,pm10,us_aqi,european_aqi&timezone=GMT';
      return fetch(url).then(function (r) {
        if (r.status === 429) throw new Error('Open-Meteo rate limit hit, try again in a minute');
        if (!r.ok) throw new Error('Open-Meteo HTTP ' + r.status);
        return r.json();
      }).then(function (j) { return Array.isArray(j) ? j : [j]; });
    })).then(function (parts) {
      var rows = [].concat.apply([], parts);
      var raw = { fetched: Date.now(), time: null, origin: 'live', pm25: [], pm10: [], omUs: [], eu: [] };
      rows.forEach(function (r) {
        var cur = r.current || {};
        raw.time = raw.time || cur.time;
        raw.pm25.push(cur.pm2_5); raw.pm10.push(cur.pm10); raw.omUs.push(cur.us_aqi); raw.eu.push(cur.european_aqi);
      });
      return raw;
    });
  }

  // Bilinear sample of grid field at (lat, lon); null outside or if any corner missing.
  function sampleGrid(g, field, lat, lon) {
    var fy = (lat - GRID.lat0) / GRID.step, fx = (lon - GRID.lon0) / GRID.step;
    if (fy < 0 || fx < 0 || fy > g.nLat - 1 || fx > g.nLon - 1) return null;
    var y0 = Math.min(Math.floor(fy), g.nLat - 2), x0 = Math.min(Math.floor(fx), g.nLon - 2);
    var ty = fy - y0, tx = fx - x0, A = g[field];
    var v00 = A[y0 * g.nLon + x0], v01 = A[y0 * g.nLon + x0 + 1], v10 = A[(y0 + 1) * g.nLon + x0], v11 = A[(y0 + 1) * g.nLon + x0 + 1];
    if (v00 == null || v01 == null || v10 == null || v11 == null) return null;
    return (v00 * (1 - tx) + v01 * tx) * (1 - ty) + (v10 * (1 - tx) + v11 * tx) * ty;
  }

  // Point detail: current hour + 24 h means (CPCB and EPA both define the PM index on 24 h averages).
  function omPoint(lat, lon) {
    var url = OM + '?latitude=' + lat.toFixed(4) + '&longitude=' + lon.toFixed(4) +
      '&current=pm2_5,pm10,us_aqi,european_aqi&hourly=pm2_5,pm10&past_days=1&forecast_days=1&timezone=GMT';
    return fetch(url).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }).then(function (j) {
      var cur = j.current || {}, h = j.hourly || {}, now = cur.time, idx = (h.time || []).indexOf(now);
      function mean24(arr) {
        if (idx < 0) return null;
        var s = 0, n = 0;
        for (var i = Math.max(0, idx - 23); i <= idx; i++) if (arr[i] != null) { s += arr[i]; n++; }
        return n >= 18 ? s / n : null;
      }
      var p25d = mean24(h.pm2_5 || []), p10d = mean24(h.pm10 || []);
      return {
        time: now, pm25: cur.pm2_5, pm10: cur.pm10, pm25_24h: p25d, pm10_24h: p10d,
        omUs: cur.us_aqi, eu: cur.european_aqi,
        naqi1h: S.naqi(cur.pm2_5, cur.pm10), us1h: S.usAqi(cur.pm2_5, cur.pm10),
        naqi24: S.naqi(p25d, p10d), us24: S.usAqi(p25d, p10d)
      };
    });
  }

  // CAMS PM2.5 at many exact points, each at its own hour (UTC ms). Pulls the last day of hourly
  // values per point and picks the matching hour, so a station read 5 h ago is compared with the
  // model 5 h ago. Costs ~1 Open-Meteo call per point. Returns one value (or null) per point.
  function omPointsAt(pts, times) {
    var chunks = [];
    for (var i = 0; i < pts.length; i += 100) chunks.push(i);
    return Promise.all(chunks.map(function (i0) {
      var ch = pts.slice(i0, i0 + 100);
      var url = OM + '?latitude=' + ch.map(function (p) { return p[0].toFixed(3); }).join(',') +
        '&longitude=' + ch.map(function (p) { return p[1].toFixed(3); }).join(',') +
        '&hourly=pm2_5&past_days=1&forecast_days=1&timezone=GMT';
      return fetch(url).then(function (r) {
        if (r.status === 429) throw new Error('Open-Meteo rate limit hit, try again in a minute');
        if (!r.ok) throw new Error('Open-Meteo HTTP ' + r.status);
        return r.json();
      }).then(function (j) {
        return (Array.isArray(j) ? j : [j]).map(function (r, k) {
          var h = r.hourly || {}, key = new Date(times[i0 + k]).toISOString().slice(0, 13) + ':00';
          var idx = (h.time || []).indexOf(key);
          return idx < 0 ? null : h.pm2_5[idx];
        });
      });
    })).then(function (parts) { return [].concat.apply([], parts); });
  }

  // ---------------- WAQI ----------------
  function waqiToken() { return Keys.get().waqi || ''; }
  function waqiBase() { return root.AQI_WAQI_API || 'https://api.waqi.info'; }
  function waqiTileUrl() { return 'https://tiles.aqicn.org/tiles/usepa-aqi/{z}/{x}/{y}.png?token=' + (waqiToken() || 'demo'); }

  function waqiStations(b) {
    var t = waqiToken(); if (!t) return Promise.reject(new Error('needs a WAQI token'));
    var url = waqiBase() + '/v2/map/bounds?latlng=' + [b.getSouth(), b.getWest(), b.getNorth(), b.getEast()].map(function (x) { return x.toFixed(3); }).join(',') +
      '&networks=all&token=' + encodeURIComponent(t);
    return fetch(url).then(function (r) { return r.json(); }).then(function (j) {
      if (j.status !== 'ok') throw new Error('WAQI: ' + j.data);
      return j.data;
    });
  }

  function waqiPoint(lat, lon) {
    var t = waqiToken(); if (!t) return Promise.reject(new Error('needs a WAQI token'));
    return fetch(waqiBase() + '/feed/geo:' + lat.toFixed(4) + ';' + lon.toFixed(4) + '/?token=' + encodeURIComponent(t))
      .then(function (r) { return r.json(); }).then(function (j) {
        if (j.status !== 'ok') throw new Error('WAQI: ' + j.data);
        var d = j.data;
        return {
          aqi: d.aqi, station: d.city && d.city.name, geo: d.city && d.city.geo, time: d.time && d.time.s,
          tz: d.time && d.time.tz, pm25sub: d.iaqi && d.iaqi.pm25 && d.iaqi.pm25.v, pm10sub: d.iaqi && d.iaqi.pm10 && d.iaqi.pm10.v,
          dominant: d.dominentpol
        };
      });
  }

  // ---------------- Google Air Quality API ----------------
  function gKey() { return Keys.get().google || ''; }
  function googleTileUrl(mapType) {
    return 'https://airquality.googleapis.com/v1/mapTypes/' + mapType + '/heatmapTiles/{z}/{x}/{y}?key=' + encodeURIComponent(gKey());
  }

  // One currentConditions lookup. opts: { languageCode, customAqi: 'usa_epa' | null }
  function googleLookup(lat, lon, opts) {
    var k = gKey(); if (!k) return Promise.reject(new Error('needs a Google API key'));
    opts = opts || {};
    var body = {
      location: { latitude: lat, longitude: lon },
      universalAqi: true,
      extraComputations: ['LOCAL_AQI', 'POLLUTANT_CONCENTRATION', 'DOMINANT_POLLUTANT_CONCENTRATION'],
      languageCode: opts.languageCode || 'en'
    };
    if (opts.customAqi) body.customLocalAqis = [{ regionCode: opts.regionCode || 'IN', aqi: opts.customAqi }];
    return fetch('https://airquality.googleapis.com/v1/currentConditions:lookup?key=' + encodeURIComponent(k), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    }).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error((j.error && j.error.message) || ('HTTP ' + r.status)); return j; }); })
      .then(function (j) {
        var pm = {};
        (j.pollutants || []).forEach(function (p) { if (p.concentration) pm[p.code] = p.concentration; });
        return {
          time: j.dateTime, regionCode: j.regionCode,
          indexes: (j.indexes || []).map(function (x) { return { code: x.code, name: x.displayName, aqi: x.aqi, category: x.category, dominant: x.dominantPollutant }; }),
          pm25: pm.pm25, pm10: pm.pm10
        };
      });
  }

  root.AQISources = {
    Keys: Keys, GRID: GRID, fetchGrid: fetchGrid, sampleGrid: sampleGrid, omPoint: omPoint, omPointsAt: omPointsAt,
    waqiToken: waqiToken, waqiTileUrl: waqiTileUrl, waqiStations: waqiStations, waqiPoint: waqiPoint,
    gKey: gKey, googleTileUrl: googleTileUrl, googleLookup: googleLookup
  };
})(this);
