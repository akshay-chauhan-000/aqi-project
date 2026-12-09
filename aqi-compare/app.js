/* AQI compare: two synced maps, any source on either side, click to inspect one point across all sources. */
(function () {
  'use strict';
  var S = window.AQIScales, Src = window.AQISources, ST = window.AQIStats, G = Src.GRID;

  // Which US PM2.5 table to use when turning WAQI's US-scale numbers back into µg/m³.
  // WAQI does not state whether it adopted EPA's 2024 revision, so the visitor can switch.
  var waqiTable = (function () { try { return localStorage.getItem('aqi.waqiTable') || '2024'; } catch (e) { return '2024'; } })();

  // Common-scale mode: 'own' (each source on its published scale) or a target scale every source is moved onto.
  // Every source is first turned into PM2.5 µg/m³ (CAMS directly; WAQI stations by inverting the US AQI),
  // then that one concentration is placed on the chosen country's bands.
  var common = (function () { try { return localStorage.getItem('aqi.common') || 'own'; } catch (e) { return 'own'; } })();
  var COMMON_NAME = { naqi: 'India NAQI bands', us: 'US EPA bands', eu: 'European bands', pm25: 'PM2.5 µg/m³' };
  var SCALE_SHORT = { naqi: 'India', us: 'US', eu: 'Europe' };

  // ---------------- layer catalogue ----------------
  var LAYERS = [
    { id: 'om-naqi', group: 'Open-Meteo (CAMS model, no key)', label: 'India NAQI, computed from PM', kind: 'grid', field: 'naqi', scale: 'naqi' },
    { id: 'om-us', group: 'Open-Meteo (CAMS model, no key)', label: 'US EPA AQI, computed from same PM', kind: 'grid', field: 'us', scale: 'us' },
    { id: 'om-eu', group: 'Open-Meteo (CAMS model, no key)', label: 'European AQI (Open-Meteo)', kind: 'grid', field: 'eu', scale: 'eu' },
    { id: 'om-omus', group: 'Open-Meteo (CAMS model, no key)', label: 'US AQI as Open-Meteo reports it', kind: 'grid', field: 'omUs', scale: 'us' },
    { id: 'om-pm25', group: 'Open-Meteo (CAMS model, no key)', label: 'PM2.5 concentration (µg/m³)', kind: 'grid', field: 'pm25', scale: 'pm25' },
    { id: 'waqi-st', group: 'WAQI / aqicn.org (ground stations)', label: 'Station readings (US EPA scale)', kind: 'waqi-st', mode: 'aqi', scale: 'us', needs: 'waqi' },
    { id: 'waqi-pm', group: 'WAQI / aqicn.org (ground stations)', label: 'Station readings as PM2.5 µg/m³ (inverted)', kind: 'waqi-st', mode: 'pm', scale: 'pm25', needs: 'waqi' },
    { id: 'waqi-diff', group: 'WAQI / aqicn.org (ground stations)', label: 'Station minus CAMS, PM2.5 µg/m³', kind: 'waqi-st', mode: 'diff', scale: 'diff', needs: 'waqi' },
    { id: 'waqi-tiles', group: 'WAQI / aqicn.org (ground stations)', label: 'Station tile layer (US EPA scale)', kind: 'waqi-tiles', scale: 'us' },
    { id: 'none', group: 'Other', label: 'Base map only', kind: 'none' }
  ];
  var byId = {}; LAYERS.forEach(function (l) { byId[l.id] = l; });

  var SCALE_INFO = {
    naqi: { title: 'India NAQI (CPCB)', dir: 'higher = worse' },
    us: { title: 'US EPA AQI', dir: 'higher = worse' },
    eu: { title: 'European AQI', dir: 'higher = worse' },
    pm25: { title: 'PM2.5 µg/m³', dir: 'concentration' },
    diff: { title: 'Station − CAMS, PM2.5 µg/m³', dir: 'blue = station lower, red = station higher' }
  };

  // Station AQI -> PM2.5 µg/m³, assuming PM2.5 set the overall AQI (see the agreement panel's notes).
  function stationPM(aqi) { var r = S.pm25FromUs(aqi, waqiTable); return r ? r.c : null; }
  function readingTime(s) { return Date.parse(s.station && s.station.time); }
  function within(s, hours) { // reading no older than `hours`
    var t = readingTime(s);
    return isFinite(t) && Date.now() - t < hours * 3600 * 1000 && t - Date.now() < 3600 * 1000;
  }
  function fresh(s) { return within(s, 3); } // for the map layer, which uses the current-hour snapshot

  // ---------------- grid overlay rendering ----------------
  var overlayCache = {};
  function merc(lat) { return Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)); }
  function unmerc(y) { return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI; }

  function gridImage(g, field, scale, pm) {
    var key = g.fetched + field + scale + (pm ? 'pm' : '');
    if (overlayCache[key]) return overlayCache[key];
    var W = (g.nLon - 1) * 40, H = Math.round(W * (merc(G.lat1) - merc(G.lat0)) / ((G.lon1 - G.lon0) * Math.PI / 180));
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), d = img.data;
    var yTop = merc(G.lat1), yBot = merc(G.lat0);
    for (var py = 0; py < H; py++) {
      var lat = unmerc(yTop + (yBot - yTop) * (py + 0.5) / H);
      for (var px = 0; px < W; px++) {
        var lon = G.lon0 + (G.lon1 - G.lon0) * (px + 0.5) / W;
        var v = Src.sampleGrid(g, field, lat, lon), rgb = v == null ? null : pm ? S.rgbForPM(scale, v) : S.rgbFor(scale, v), o = (py * W + px) * 4;
        if (rgb) { d[o] = rgb[0]; d[o + 1] = rgb[1]; d[o + 2] = rgb[2]; d[o + 3] = 255; }
      }
    }
    ctx.putImageData(img, 0, 0);
    return (overlayCache[key] = cv.toDataURL());
  }

  // ---------------- panes ----------------
  var opacity = 0.65;
  function basemap() {
    return L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18, className: 'base-tiles',
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
    });
  }

  function Pane(el, side) {
    this.side = side; this.el = el;
    this.map = L.map(el.querySelector('.map'), { zoomControl: side === 'left', worldCopyJump: true, minZoom: 3, zoomSnap: 0.25 }).fitBounds([[7, 68], [35, 97]]);
    basemap().addTo(this.map);
    this.data = L.layerGroup().addTo(this.map);
    this.marker = null; this.layerId = null; this.stTimer = null;
    this.sel = el.querySelector('select'); this.legend = el.querySelector('.legend'); this.status = el.querySelector('.status');
    var self = this;
    fillSelect(this.sel);
    this.sel.addEventListener('change', function () { self.show(self.sel.value); writeHash(); });
    this.map.on('moveend', function () { if (byId[self.layerId] && byId[self.layerId].kind === 'waqi-st') { clearTimeout(self.stTimer); self.stTimer = setTimeout(function () { self.loadStations(); }, 400); } });
    this.map.on('click', function (e) { inspect(e.latlng.lat, e.latlng.lng); });
  }

  Pane.prototype.setStatus = function (t, isErr) { this.status.textContent = t || ''; this.status.className = 'status' + (isErr ? ' err' : ''); };

  Pane.prototype.show = function (id) {
    var self = this, L0 = byId[id] || byId['om-naqi'];
    this.layerId = L0.id; this.sel.value = L0.id;
    this.data.clearLayers(); this.setStatus('');
    renderLegend(this.legend, L0);
    var keys = Src.Keys.get();
    if (L0.needs === 'waqi' && !keys.waqi) return this.setStatus('Needs a free WAQI token: open “Keys”.', true);

    if (L0.kind === 'grid') {
      this.setStatus('Loading CAMS grid…');
      Src.fetchGrid().then(function (g) {
        if (self.layerId !== L0.id) return;
        var one = common !== 'own';
        var url = one ? gridImage(g, 'pm25', common, true) : gridImage(g, L0.field, L0.scale);
        self.data.addLayer(L.imageOverlay(url, [[G.lat0, G.lon0], [G.lat1, G.lon1]], { opacity: opacity, className: 'grid-ov' }));
        self.setStatus((one ? 'CAMS PM2.5 on ' + COMMON_NAME[common] + ' · ' : '') + 'Model hour ' + g.time + ' UTC · ' + G.step + '° grid · ' + (g.origin === 'snapshot' ? 'hourly snapshot' : 'live'));
      }).catch(function (e) { self.setStatus('Open-Meteo failed: ' + e.message, true); });
    } else if (L0.kind === 'waqi-tiles') {
      this.data.addLayer(L.tileLayer(Src.waqiTileUrl(), { opacity: opacity, attribution: 'Air quality: <a href="https://waqi.info">WAQI</a>' }));
      if (common !== 'own') this.setStatus('These tiles come pre-coloured on the US scale and can’t be moved to another one. Pick “Station readings” instead.', true);
      else if (!keys.waqi) this.setStatus('Using WAQI demo token; add your own under “Keys”.');
    } else if (L0.kind === 'waqi-st') {
      this.loadStations();
    }
  };

  Pane.prototype.loadStations = function () {
    var self = this, layer = byId[this.layerId], id = this.layerId;
    this.setStatus('Loading stations…');
    var grid = layer.mode === 'diff' ? Src.fetchGrid() : Promise.resolve(null);
    Promise.all([Src.waqiStations(this.map.getBounds()), grid]).then(function (res) {
      if (self.layerId !== id) return;
      var list = res[0], g = res[1];
      self.data.clearLayers();
      var n = 0, stale = 0;
      list.forEach(function (s) {
        var v = parseInt(s.aqi, 10); if (!isFinite(v)) return;
        var label, bg, tip = esc(s.station && s.station.name) + '<br>' + esc(s.station && s.station.time) + '<br>US AQI ' + v;
        if (common !== 'own' && layer.mode !== 'diff') {
          var pc = stationPM(v); if (pc == null) return;
          tip += ' → PM2.5 ≈ ' + pc.toFixed(0) + ' µg/m³ (' + waqiTable + ' table)';
          if (common === 'pm25') { bg = rgbHex(S.rgbForPM('pm25', pc)); label = Math.round(pc); }
          else { var o = S.onScale(common, pc); bg = o.cat.color; label = o.label; tip += '<br>On ' + COMMON_NAME[common] + ': ' + o.label + ', ' + esc(o.cat.name); }
        } else if (layer.mode === 'aqi') {
          bg = S.category(v, S.cats.us).color; label = v;
        } else {
          if (layer.mode === 'diff' && !fresh(s)) { stale++; return; }
          var pm = stationPM(v); if (pm == null) return;
          tip += ' → PM2.5 ≈ ' + pm.toFixed(0) + ' µg/m³ (' + waqiTable + ' table)';
          if (layer.mode === 'pm') { bg = rgbHex(S.rgbFor('pm25', pm)); label = Math.round(pm); }
          else {
            var cams = Src.sampleGrid(g, 'pm25', s.lat, s.lon); if (cams == null) return;
            var d = pm - cams; bg = rgbHex(S.rgbFor('diff', d)); label = (d > 0 ? '+' : '') + Math.round(d);
            tip += '<br>CAMS ' + cams.toFixed(0) + ' µg/m³ (snapshot grid) · difference ' + label;
          }
        }
        n++;
        self.data.addLayer(L.marker([s.lat, s.lon], {
          icon: L.divIcon({ className: 'st', html: '<span style="background:' + bg + ';color:' + textOn(bg) + '">' + label + '</span>', iconSize: [30, 18] })
        }).bindTooltip(tip));
      });
      self.setStatus(n + ' stations in view' + (stale ? ' · ' + stale + ' stale readings skipped' : '') + (layer.mode !== 'aqi' || common !== 'own' ? ' · inverted with the US ' + waqiTable + ' table' : '') + (common !== 'own' && layer.mode !== 'diff' ? ' · on ' + COMMON_NAME[common] : ''));
    }).catch(function (e) { self.setStatus(e.message, true); });
  };

  Pane.prototype.setOpacity = function (o) { this.data.eachLayer(function (l) { if (l.setOpacity) l.setOpacity(o); }); };

  function fillSelect(sel) {
    var groups = {};
    LAYERS.forEach(function (l) {
      if (!groups[l.group]) { groups[l.group] = document.createElement('optgroup'); groups[l.group].label = l.group; sel.appendChild(groups[l.group]); }
      var o = document.createElement('option'); o.value = l.id; o.textContent = l.label; groups[l.group].appendChild(o);
    });
  }

  function renderLegend(el, layer) {
    var sc = layer.scale;
    if (!sc) { el.innerHTML = ''; return; }
    if (common !== 'own' && sc !== 'diff' && layer.kind !== 'waqi-tiles') {
      sc = common;
      if (sc !== 'pm25') {
        var hh = '<b>One scale: ' + COMMON_NAME[sc] + '</b> <span class="dir">source → PM2.5 µg/m³ → these bands</span><div class="sw">';
        S.pmBands(sc).forEach(function (b) {
          var range = b.hi === Infinity ? '>' + b.lo : b.lo + '–' + b.hi;
          hh += '<i title="' + esc(b.name) + '" style="background:' + b.color + ';color:' + textOn(b.color) + '">' + range + ' µg<small>' + esc(b.name) + '</small></i>';
        });
        el.innerHTML = hh + '</div>'; return;
      }
    }
    var info = SCALE_INFO[sc], h = '<b>' + info.title + '</b> <span class="dir">' + info.dir + '</span><div class="sw">';
    if (sc === 'pm25' || sc === 'diff') {
      (sc === 'pm25' ? S.pm25Ramp : S.diffRamp).forEach(function (r) { h += '<i style="background:' + r[1] + ';color:' + textOn(r[1]) + '">' + (sc === 'diff' && r[0] > 0 ? '+' : '') + r[0] + '</i>'; });
    } else {
      var lo = 0, cats = S.cats[sc];
      cats.forEach(function (c) {
        var range = c.max === Infinity ? '>' + lo : lo + '–' + c.max;
        h += '<i title="' + c.name + '" style="background:' + c.color + ';color:' + textOn(c.color) + '">' + range + '<small>' + c.name + '</small></i>';
        lo = c.max === Infinity ? lo : c.max + (sc === 'eu' ? 0 : 1);
      });
    }
    el.innerHTML = h + '</div>';
  }

  // ---------------- inspector ----------------
  var panes = [], insp = document.getElementById('inspector'), cur = null;

  function inspect(lat, lon) {
    cur = { lat: lat, lon: lon };
    if (panes.length === 2) writeHash();
    panes.forEach(function (p) {
      if (p.marker) p.map.removeLayer(p.marker);
      p.marker = L.circleMarker([lat, lon], { radius: 7, color: '#111', weight: 2, fillColor: '#fff', fillOpacity: 1 }).addTo(p.map);
    });
    insp.hidden = false;
    insp.querySelector('.where').textContent = lat.toFixed(3) + '°N, ' + lon.toFixed(3) + '°E';
    var strip = insp.querySelector('.strip'); strip.innerHTML = '';
    pmSrc = []; renderMatrix(); drawBands();
    // One PM2.5 value from a source: listed in the every-scale table, marked on the band chart and,
    // in common-scale mode, shown in the top strip on the chosen scale.
    function addPM(name, c, note, mark) {
      if (c == null || !isFinite(c)) return;
      pmSrc.push({ name: name, c: c, note: note, mark: mark });
      renderMatrix(); drawBands();
      if (common === 'pm25') pmBadge(strip, name, c, note);
      else if (common !== 'own') { var o = S.onScale(common, c); badge(strip, name, o.v, common, note + ' · on ' + COMMON_NAME[common], o.label); }
    }
    var om = insp.querySelector('.om'), wq = insp.querySelector('.wq');
    om.innerHTML = wq.innerHTML = '<p class="muted">Loading…</p>';
    var here = cur;

    Src.omPoint(lat, lon).then(function (r) {
      if (cur !== here) return;
      if (common === 'own') {
        badge(strip, 'India NAQI', r.naqi24 != null ? r.naqi24 : r.naqi1h, 'naqi', r.naqi24 != null ? 'CAMS, 24 h mean' : 'CAMS, 1 h');
        badge(strip, 'US EPA AQI', r.us24 != null ? r.us24 : r.us1h, 'us', r.us24 != null ? 'same PM, 24 h mean' : 'same PM, 1 h');
        badge(strip, 'European AQI', r.eu, 'eu', 'Open-Meteo');
      }
      addPM('CAMS model', r.pm25_24h, '24 h mean', 'CAMS 24 h');
      addPM('CAMS model', r.pm25, 'current hour', 'CAMS now');
      om.innerHTML = table([
        ['PM2.5 µg/m³', f1(r.pm25), f1(r.pm25_24h)],
        ['PM10 µg/m³', f1(r.pm10), f1(r.pm10_24h)],
        ['India NAQI (computed here)', cell(r.naqi1h, 'naqi'), cell(r.naqi24, 'naqi')],
        ['US EPA AQI (computed here)', cell(r.us1h, 'us'), cell(r.us24, 'us')],
        ['US AQI as Open-Meteo reports it', cell(r.omUs, 'us'), ''],
        ['European AQI (Open-Meteo)', cell(r.eu, 'eu'), '']
      ], ['', 'Now (1 h)', '24 h mean']) + '<p class="muted">Model hour ' + esc(r.time) + ' UTC. CAMS is a ~45 km global model and smooths over city hotspots, so station values can be much higher.</p>';
    }).catch(function (e) { om.innerHTML = '<p class="err">' + esc(e.message) + '</p>'; });

    Src.waqiPoint(lat, lon).then(function (r) {
      if (cur !== here) return;
      var v = parseInt(r.aqi, 10);
      if (isFinite(v) && common === 'own') badge(strip, 'WAQI station', v, 'us', 'US EPA scale');
      // The PM2.5 sub-index inverts without assuming which pollutant dominated.
      var sub = r.pm25sub != null ? r.pm25sub : null;
      if (sub != null) {
        var p24 = S.pm25FromUs(sub, '2024'), p12 = S.pm25FromUs(sub, '2012');
        addPM('WAQI station', p24 && p24.c, 'PM2.5 sub-index ' + sub + ', 2024 US table', 'Station');
        addPM('WAQI station', p12 && p12.c, 'same sub-index, pre-2024 table');
      }
      var dist = r.geo ? haversine(lat, lon, r.geo[0], r.geo[1]) : null;
      wq.innerHTML = table([
        ['Nearest station', esc(r.station) + (dist != null ? ' <span class="muted">(' + dist.toFixed(0) + ' km away)</span>' : '')],
        ['AQI (US EPA scale)', cell(isFinite(v) ? v : null, 'us')],
        ['PM2.5 sub-index (US scale, not µg/m³)', r.pm25sub != null ? r.pm25sub : '–'],
        ['→ PM2.5 µg/m³, 2024 / pre-2024 table', r.pm25sub != null ? f1(S.pm25FromUs(r.pm25sub, '2024').c) + ' / ' + f1(S.pm25FromUs(r.pm25sub, '2012').c) : '–'],
        ['Reading time', esc(r.time) + ' ' + esc(r.tz || '')]
      ]);
    }).catch(function (e) { wq.innerHTML = '<p class="muted">' + esc(e.message) + ' (free at <a href="https://aqicn.org/data-platform/token/" target="_blank" rel="noopener">aqicn.org</a>).</p>'; });
  }

  function pmBadge(row, name, v, note) {
    if (v == null || !isFinite(v)) return;
    var bg = rgbHex(S.rgbFor('pm25', v));
    var d = document.createElement('div'); d.className = 'badge';
    d.innerHTML = '<span class="n" style="background:' + bg + ';color:' + textOn(bg) + '">' + Math.round(v) + '</span><span><b>' + esc(name) + '</b><br><small>' + esc(note) + '</small></span>';
    row.appendChild(d);
  }

  function badge(strip, name, v, scale, note, label) {
    if (v == null) return;
    var c = S.category(v, S.cats[scale]);
    var d = document.createElement('div'); d.className = 'badge';
    d.innerHTML = '<span class="n" style="background:' + c.color + ';color:' + textOn(c.color) + '">' + esc(label || Math.round(v)) + '</span><span><b>' + esc(name) + '</b><br>' + esc(c.name) + '<br><small>' + esc(note) + '</small></span>';
    strip.appendChild(d);
  }

  // ---------------- helpers ----------------
  function cell(v, sc) {
    if (v == null) return '–';
    var c = S.category(v, S.cats[sc]);
    return '<span class="chip" style="background:' + c.color + ';color:' + textOn(c.color) + '">' + Math.round(v) + '</span> ' + esc(c.name);
  }
  function table(rows, head) {
    var n = head ? head.length : (rows[0] || []).length;
    var h = '<div class="tbl" style="grid-template-columns:repeat(' + n + ',auto)">';
    if (head) h += '<div class="tr th">' + head.map(function (x) { return '<span>' + x + '</span>'; }).join('') + '</div>';
    rows.forEach(function (r) { h += '<div class="tr">' + r.map(function (x) { return '<span>' + (x == null ? '–' : x) + '</span>'; }).join('') + '</div>'; });
    return h + '</div>';
  }
  function rgbHex(c) { return c ? '#' + c.map(function (v) { return ('0' + v.toString(16)).slice(-2); }).join('') : '#cccccc'; }
  function f1(x) { return x == null ? '–' : (+x).toFixed(1); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function textOn(hex) { var c = S.hex2rgb(hex); return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) > 150 ? '#111' : '#fff'; }
  function haversine(a1, o1, a2, o2) {
    var r = Math.PI / 180, dA = (a2 - a1) * r, dO = (o2 - o1) * r;
    var h = Math.sin(dA / 2) * Math.sin(dA / 2) + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) * Math.sin(dO / 2);
    return 12742 * Math.asin(Math.sqrt(h));
  }

  // ---------------- same air on every scale ----------------
  var pmSrc = [];
  function scCell(scale, c) {
    var o = S.onScale(scale, c); if (!o) return '–';
    return '<span class="chip" style="background:' + o.cat.color + ';color:' + textOn(o.cat.color) + '">' + esc(o.label) + '</span> ' + esc(o.cat.name);
  }
  function renderMatrix() {
    var el = insp.querySelector('.matrix');
    if (!pmSrc.length) { el.innerHTML = ''; return; }
    el.innerHTML = '<div class="cu-h">Same air on every scale: each source as PM2.5 µg/m³, then placed on each country’s bands</div>' +
      table(pmSrc.map(function (p) {
        return [esc(p.name) + ' <span class="muted">(' + esc(p.note) + ')</span>', '<b>' + f1(p.c) + '</b>', scCell('naqi', p.c), scCell('us', p.c), scCell('eu', p.c)];
      }), ['Source', 'PM2.5 µg/m³', 'India NAQI', 'US EPA AQI', 'European AQI']);
  }

  // Band chart: the three countries' PM2.5 categories on one square-root axis.
  var BW = 960, BL = 112, BR = 18, BT = 40, RH = 44, CMAX = 300;
  var BROWS = [['naqi', 'India NAQI'], ['us', 'US EPA AQI'], ['eu', 'European AQI']];
  var SHORT = { 'Unhealthy for Sensitive Groups': 'Sensitive' };
  function bx(c) { return BL + (BW - BL - BR) * Math.sqrt(Math.max(0, Math.min(c, CMAX)) / CMAX); }
  function bc(x) { var f = Math.max(0, Math.min(1, (x - BL) / (BW - BL - BR))); return CMAX * f * f; }
  function drawBands() {
    var box = document.getElementById('bands'); if (!box) return;
    var H = BT + RH * BROWS.length + 22, h = '<svg viewBox="0 0 ' + BW + ' ' + H + '" class="bands" role="img" aria-label="PM2.5 category bands of India, the US and Europe on one axis">';
    BROWS.forEach(function (r, i) {
      var y = BT + i * RH;
      h += '<text class="rl" x="' + (BL - 8) + '" y="' + (y + 15) + '" text-anchor="end">' + r[1] + '</text>';
      S.pmBands(r[0]).forEach(function (b) {
        var x0 = bx(b.lo), x1 = bx(b.hi), w = x1 - x0, nm = SHORT[b.name] || b.name;
        h += '<rect x="' + x0.toFixed(1) + '" y="' + y + '" width="' + w.toFixed(1) + '" height="22" fill="' + b.color + '"><title>' + r[1] + ', ' + esc(b.name) + ': ' + (b.hi === Infinity ? 'above ' + b.lo : b.lo + '–' + b.hi) + ' µg/m³</title></rect>';
        if (w > nm.length * 6.2 + 6) h += '<text class="bn" x="' + (x0 + w / 2).toFixed(1) + '" y="' + (y + 15) + '" text-anchor="middle" fill="' + textOn(b.color) + '">' + esc(nm) + '</text>';
        if (b.hi !== Infinity) h += '<text class="be" x="' + x1.toFixed(1) + '" y="' + (y + 34) + '" text-anchor="middle">' + b.hi + '</text>';
      });
    });
    h += '<text class="ax" x="' + BL + '" y="' + (H - 4) + '">PM2.5, µg/m³ (square-root axis; numbers under each bar are that country’s band edges; the last band continues past ' + CMAX + ')</text>';
    // Markers for the clicked point; labels go on up to three lines so close values don't overlap.
    var ends = [-1e9, -1e9, -1e9];
    pmSrc.filter(function (p) { return p.mark; }).sort(function (a, b) { return a.c - b.c; }).forEach(function (p) {
      var x = bx(p.c), t = p.mark + ' ' + Math.round(p.c), w = t.length * 5.6, lv = 0;
      while (lv < 2 && ends[lv] > x - w / 2 - 4) lv++;
      ends[lv] = x + w / 2;
      h += '<line class="mk" x1="' + x.toFixed(1) + '" x2="' + x.toFixed(1) + '" y1="' + (BT - 6 - 11 * lv) + '" y2="' + (BT + RH * BROWS.length - 18) + '"/>';
      h += '<text class="mkl" x="' + x.toFixed(1) + '" y="' + (BT - 9 - 11 * lv) + '" text-anchor="middle">' + esc(t) + '</text>';
    });
    h += '<line class="probe" x1="0" x2="0" y1="' + (BT - 4) + '" y2="' + (BT + RH * BROWS.length - 18) + '" visibility="hidden"/></svg>';
    box.querySelector('.bchart').innerHTML = h;
    var svg = box.querySelector('svg'), probe = svg.querySelector('.probe'), out = box.querySelector('.bread');
    function idle() {
      out.innerHTML = '<span class="muted">Point at (or drag along) the chart to read one concentration on all three scales. ' +
        (pmSrc.length ? 'Dashed lines: the clicked point. ' : 'Click the map to mark a point. ') +
        'India and the US set PM2.5 categories on 24-hour means, the European index on hourly values.</span>';
    }
    function read(e) {
      var r = svg.getBoundingClientRect(), x = (e.clientX - r.left) * BW / r.width;
      if (x < BL || x > BW - BR) { probe.setAttribute('visibility', 'hidden'); idle(); return; }
      var c = bc(x); c = c < 20 ? Math.round(c * 2) / 2 : Math.round(c);
      probe.setAttribute('x1', bx(c)); probe.setAttribute('x2', bx(c)); probe.setAttribute('visibility', 'visible');
      out.innerHTML = '<b>' + c + ' µg/m³</b> is ' + BROWS.map(function (rw) { return SCALE_SHORT[rw[0]] + ': ' + scCell(rw[0], c); }).join(' · ');
    }
    svg.addEventListener('pointermove', read);
    svg.addEventListener('pointerdown', read);
    svg.addEventListener('pointerleave', function () { probe.setAttribute('visibility', 'hidden'); idle(); });
    idle();
  }

  function setupCommon() {
    var sel = document.getElementById('common'); if (!sel) return;
    sel.value = common;
    sel.addEventListener('change', function () {
      common = sel.value; try { localStorage.setItem('aqi.common', common); } catch (e) { /* ignore */ }
      panes.forEach(function (p) { p.show(p.layerId); });
      if (cur) inspect(cur.lat, cur.lon); else writeHash();
    });
  }

  // ---------------- agreement panel: stations vs CAMS in one unit ----------------
  function setupAgreement() {
    var box = document.getElementById('agree'); if (!box) return;
    var sel = box.querySelector('select[name=table]'), out = box.querySelector('.aout');
    sel.value = waqiTable;
    sel.addEventListener('change', function () {
      waqiTable = sel.value; try { localStorage.setItem('aqi.waqiTable', waqiTable); } catch (e) { /* ignore */ }
      panes.forEach(function (p) { if (byId[p.layerId].kind === 'waqi-st') p.loadStations(); });
      if (out.dataset.done) run();
    });
    box.querySelector('button[data-a]').addEventListener('click', run);

    function run() {
      if (!Src.waqiToken()) { out.innerHTML = '<p class="muted">Needs a free WAQI token: open “Keys”.</p>'; return; }
      out.innerHTML = '<p class="muted">Fetching stations in the left map’s view…</p>';
      Src.waqiStations(panes[0].map.getBounds()).then(function (list) {
        var st = [], stale = 0;
        list.forEach(function (s) {
          var v = parseInt(s.aqi, 10); if (!isFinite(v)) return;
          if (!within(s, 23)) { stale++; return; }
          var inv = S.pm25FromUs(v, waqiTable); if (!inv || inv.saturated) return;
          st.push({ name: s.station && s.station.name, lat: s.lat, lon: s.lon, aqi: v, pm: inv.c, t: readingTime(s) });
        });
        if (st.length > 300) st = st.slice(0, 300);
        if (st.length < 5) { out.innerHTML = '<p class="muted">Only ' + st.length + ' stations with a reading in the last day (' + stale + ' older). Zoom out or pan to a busier area.</p>'; return; }
        out.innerHTML = '<p class="muted">Asking CAMS for each station’s own reading hour at ' + st.length + ' locations…</p>';
        return Src.omPointsAt(st.map(function (s) { return [s.lat, s.lon]; }), st.map(function (s) { return s.t; })).then(function (cams) {
          st.forEach(function (s, i) { s.cams = cams[i]; });
          draw(st.filter(function (s) { return s.cams != null && s.cams > 0; }), stale);
        });
      }).catch(function (e) { out.innerHTML = '<p class="err">' + esc(e.message) + '</p>'; });
    }

    function draw(st, stale) {
      out.dataset.done = '1';
      var a = st.map(function (s) { return s.pm; }), b = st.map(function (s) { return s.cams; });
      var baL = ST.blandAltman(a, b, true), baA = ST.blandAltman(a, b, false), rho = ST.spearman(a, b), r = ST.rmse(a, b);
      // Errors here are multiplicative (spread grows with level), so fit on log values:
      // ln(station) = a + b ln(CAMS). b = 1 means the two are proportional; exp(a + (b-1) ln x) is the ratio at x.
      var dm = ST.deming(b.map(Math.log), a.map(Math.log), 1), xm = median(b);
      var stats = table([
        ['Stations compared', baA.n + ' <span class="muted">(each at its own reading hour' + (stale ? '; ' + stale + ' older than a day skipped' : '') + ')</span>'],
        ['Reading age', 'median ' + f1(median(st.map(function (s) { return (Date.now() - s.t) / 3600000; }))) + ' h'],
        ['Median station / CAMS', f1(median(a)) + ' / ' + f1(median(b)) + ' µg/m³'],
        ['Bias (station − CAMS)', f1(baA.bias) + ' µg/m³, limits of agreement ' + f1(baA.loaLo) + ' to ' + f1(baA.loaHi)],
        ['Ratio station ÷ CAMS (log scale)', '×' + baL.ratio.toFixed(2) + ', limits ×' + baL.ratioLo.toFixed(2) + ' to ×' + baL.ratioHi.toFixed(2)],
        ['Deming fit on log values', dm ? 'slope ' + dm.slope.toFixed(2) + ' (1 = proportional); at the median CAMS of ' + f1(xm) + ' µg/m³ the fit gives station ×' + Math.exp(dm.intercept + (dm.slope - 1) * Math.log(xm)).toFixed(2) : '–'],
        ['Spearman ρ (same ranking?)', rho != null ? rho.toFixed(2) : '–'],
        ['RMSE', f1(r) + ' µg/m³']
      ]);
      out.innerHTML = '<div class="acols"><div>' + stats + '</div><div>' + scatterSVG(st, dm) + '</div><div>' + baSVG(baL) + '</div></div>';
    }
  }

  function median(a) { var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

  // Small SVG plots on log axes (PM spans 5–500 µg/m³; differences grow with level).
  var PW = 300, PH = 230, PAD = { l: 44, r: 10, t: 10, b: 36 };
  function logScale(lo, hi, a, b) { var L0 = Math.log(lo), L1 = Math.log(hi); return function (v) { return a + (b - a) * (Math.log(v) - L0) / (L1 - L0); }; }
  function axisTicks(lo, hi) { return [0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000].filter(function (t) { return t >= lo && t <= hi; }); }
  function svgOpen() { return '<svg viewBox="0 0 ' + PW + ' ' + PH + '" class="plot" role="img">'; }

  function scatterSVG(st, dm) {
    var vals = []; st.forEach(function (s) { vals.push(s.pm, s.cams); });
    var lo = Math.max(0.2, Math.min.apply(null, vals) * 0.8), hi = Math.max.apply(null, vals) * 1.2;
    var X = logScale(lo, hi, PAD.l, PW - PAD.r), Y = logScale(lo, hi, PH - PAD.b, PAD.t), h = svgOpen();
    axisTicks(lo, hi).forEach(function (t) {
      h += '<line class="grid" x1="' + X(t) + '" x2="' + X(t) + '" y1="' + PAD.t + '" y2="' + (PH - PAD.b) + '"/><text class="tick" x="' + X(t) + '" y="' + (PH - PAD.b + 12) + '" text-anchor="middle">' + t + '</text>';
      h += '<line class="grid" y1="' + Y(t) + '" y2="' + Y(t) + '" x1="' + PAD.l + '" x2="' + (PW - PAD.r) + '"/><text class="tick" x="' + (PAD.l - 4) + '" y="' + (Y(t) + 3) + '" text-anchor="end">' + t + '</text>';
    });
    h += '<line class="one" x1="' + X(lo) + '" y1="' + Y(lo) + '" x2="' + X(hi) + '" y2="' + Y(hi) + '"/>';
    if (dm) { // fitted on log values, so it is a straight line on these log axes
      var pts = [];
      for (var i = 0; i <= 40; i++) { var x = lo * Math.pow(hi / lo, i / 40), y = Math.exp(dm.intercept + dm.slope * Math.log(x)); if (y >= lo && y <= hi) pts.push(X(x).toFixed(1) + ',' + Y(y).toFixed(1)); }
      if (pts.length > 1) h += '<polyline class="fit" points="' + pts.join(' ') + '"/>';
    }
    st.forEach(function (s) { h += '<circle class="pt" cx="' + X(s.cams).toFixed(1) + '" cy="' + Y(s.pm).toFixed(1) + '" r="2.6"><title>' + esc(s.name) + ': station ' + s.pm.toFixed(0) + ', CAMS ' + s.cams.toFixed(0) + '</title></circle>'; });
    h += '<text class="lab" x="' + ((PAD.l + PW - PAD.r) / 2) + '" y="' + (PH - 6) + '" text-anchor="middle">CAMS PM2.5 (µg/m³)</text>';
    h += '<text class="lab" transform="translate(11,' + ((PAD.t + PH - PAD.b) / 2) + ') rotate(-90)" text-anchor="middle">Station PM2.5 (µg/m³)</text>';
    return h + '</svg><p class="muted cap">Each dot is a station. Grey: 1:1 line (perfect agreement). Blue: Deming fit on log values.</p>';
  }

  function baSVG(ba) {
    var means = ba.means, ratios = ba.diffs.map(Math.exp);
    var xlo = Math.max(0.2, Math.min.apply(null, means) * 0.8), xhi = Math.max.apply(null, means) * 1.2;
    var ylo = Math.min(0.5, Math.min.apply(null, ratios.concat([ba.ratioLo])) * 0.8), yhi = Math.max(2, Math.max.apply(null, ratios.concat([ba.ratioHi])) * 1.2);
    var X = logScale(xlo, xhi, PAD.l, PW - PAD.r), Y = logScale(ylo, yhi, PH - PAD.b, PAD.t), h = svgOpen();
    axisTicks(xlo, xhi).forEach(function (t) { h += '<line class="grid" x1="' + X(t) + '" x2="' + X(t) + '" y1="' + PAD.t + '" y2="' + (PH - PAD.b) + '"/><text class="tick" x="' + X(t) + '" y="' + (PH - PAD.b + 12) + '" text-anchor="middle">' + t + '</text>'; });
    [0.125, 0.25, 0.5, 1, 2, 4, 8, 16, 32].filter(function (t) { return t >= ylo && t <= yhi; }).forEach(function (t) {
      h += '<line class="grid" y1="' + Y(t) + '" y2="' + Y(t) + '" x1="' + PAD.l + '" x2="' + (PW - PAD.r) + '"/><text class="tick" x="' + (PAD.l - 4) + '" y="' + (Y(t) + 3) + '" text-anchor="end">×' + t + '</text>';
    });
    h += '<line class="one" x1="' + PAD.l + '" x2="' + (PW - PAD.r) + '" y1="' + Y(1) + '" y2="' + Y(1) + '"/>';
    h += '<line class="bias" x1="' + PAD.l + '" x2="' + (PW - PAD.r) + '" y1="' + Y(ba.ratio) + '" y2="' + Y(ba.ratio) + '"/>';
    [ba.ratioLo, ba.ratioHi].forEach(function (v) { h += '<line class="loa" x1="' + PAD.l + '" x2="' + (PW - PAD.r) + '" y1="' + Y(v) + '" y2="' + Y(v) + '"/>'; });
    means.forEach(function (m, i) { h += '<circle class="pt" cx="' + X(m).toFixed(1) + '" cy="' + Y(ratios[i]).toFixed(1) + '" r="2.6"/>'; });
    h += '<text class="lab" x="' + ((PAD.l + PW - PAD.r) / 2) + '" y="' + (PH - 6) + '" text-anchor="middle">Mean of station and CAMS (µg/m³)</text>';
    h += '<text class="lab" transform="translate(11,' + ((PAD.t + PH - PAD.b) / 2) + ') rotate(-90)" text-anchor="middle">Station ÷ CAMS</text>';
    return h + '</svg><p class="muted cap">Bland–Altman plot on a log scale. Solid red: mean ratio (bias). Dashed: 95% limits of agreement.</p>';
  }

  // ---------------- sync, hash, keys ----------------
  var syncing = false;
  function sync(from, to) {
    from.map.on('move', function () {
      if (syncing) return; syncing = true;
      to.map.setView(from.map.getCenter(), from.map.getZoom(), { animate: false });
      syncing = false;
    });
  }
  function writeHash() {
    var m = panes[0].map, c = m.getCenter();
    var parts = [c.lat.toFixed(3), c.lng.toFixed(3), m.getZoom(), panes[0].layerId, panes[1].layerId];
    if (cur) parts.push(cur.lat.toFixed(3) + ',' + cur.lon.toFixed(3));
    if (common !== 'own') parts.push('c:' + common);
    history.replaceState(null, '', '#' + parts.join('/'));
  }
  function readHash() {
    var p = location.hash.slice(1).split('/');
    if (p.length < 5) return null;
    var pt = null, c = null;
    p.slice(5).forEach(function (x) {
      if (/^c:/.test(x)) c = x.slice(2);
      else { var q = x.split(',').map(Number); if (q.length === 2 && isFinite(q[0]) && isFinite(q[1])) pt = q; }
    });
    return { lat: +p[0], lon: +p[1], z: +p[2], left: p[3], right: p[4], pt: pt, common: c };
  }

  function setupKeys() {
    var dlg = document.getElementById('keys'), f = dlg.querySelector('form');
    document.getElementById('openKeys').addEventListener('click', function () {
      var k = Src.Keys.get(); f.waqi.value = k.waqi || ''; dlg.showModal();
    });
    f.addEventListener('submit', function (e) {
      if (e.submitter && e.submitter.value === 'cancel') return;
      Src.Keys.set({ waqi: f.waqi.value.trim() });
      panes.forEach(function (p) { p.show(p.layerId); });
    });
  }

  // ---------------- boot ----------------
  var h = readHash();
  if (h && h.common && COMMON_NAME[h.common]) common = h.common;
  panes = [new Pane(document.getElementById('paneL'), 'left'), new Pane(document.getElementById('paneR'), 'right')];
  sync(panes[0], panes[1]); sync(panes[1], panes[0]);
  if (h && isFinite(h.lat)) panes[0].map.setView([h.lat, h.lon], h.z || 5, { animate: false });
  panes[0].show(h && byId[h.left] ? h.left : 'om-naqi');
  panes[1].show(h && byId[h.right] ? h.right : 'om-us');
  panes[0].map.on('moveend', writeHash);
  document.getElementById('opacity').addEventListener('input', function (e) {
    opacity = +e.target.value; panes.forEach(function (p) { p.setOpacity(opacity); });
  });
  setupKeys();
  setupAgreement();
  setupCommon();
  drawBands();
  if (h && h.pt) inspect(h.pt[0], h.pt[1]);
  window.addEventListener('resize', function () { panes.forEach(function (p) { p.map.invalidateSize(); }); });
  window.AQIApp = { panes: panes, inspect: inspect };
})();
