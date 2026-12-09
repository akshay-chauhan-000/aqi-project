/* AQI compare: two synced maps, any source on either side, click to inspect one point across all sources. */
(function () {
  'use strict';
  var S = window.AQIScales, Src = window.AQISources, G = Src.GRID;

  // ---------------- layer catalogue ----------------
  var LAYERS = [
    { id: 'om-naqi', group: 'Open-Meteo (CAMS model, no key)', label: 'India NAQI, computed from PM', kind: 'grid', field: 'naqi', scale: 'naqi' },
    { id: 'om-us', group: 'Open-Meteo (CAMS model, no key)', label: 'US EPA AQI, computed from same PM', kind: 'grid', field: 'us', scale: 'us' },
    { id: 'om-eu', group: 'Open-Meteo (CAMS model, no key)', label: 'European AQI (Open-Meteo)', kind: 'grid', field: 'eu', scale: 'eu' },
    { id: 'om-omus', group: 'Open-Meteo (CAMS model, no key)', label: 'US AQI as Open-Meteo reports it', kind: 'grid', field: 'omUs', scale: 'us' },
    { id: 'om-pm25', group: 'Open-Meteo (CAMS model, no key)', label: 'PM2.5 concentration (µg/m³)', kind: 'grid', field: 'pm25', scale: 'pm25' },
    { id: 'waqi-st', group: 'WAQI / aqicn.org (ground stations)', label: 'Station readings (US EPA scale)', kind: 'waqi-st', scale: 'us', needs: 'waqi' },
    { id: 'waqi-tiles', group: 'WAQI / aqicn.org (ground stations)', label: 'Station tile layer (US EPA scale)', kind: 'waqi-tiles', scale: 'us' },
    { id: 'g-uaqi', group: 'Google Air Quality API (key)', label: 'Universal AQI, red-green (Maps default look)', kind: 'google', mapType: 'UAQI_RED_GREEN', scale: 'uaqi', needs: 'google' },
    { id: 'g-us', group: 'Google Air Quality API (key)', label: 'US AQI', kind: 'google', mapType: 'US_AQI', scale: 'us', needs: 'google' },
    { id: 'g-uaqi-ip', group: 'Google Air Quality API (key)', label: 'Universal AQI, indigo-persian', kind: 'google', mapType: 'UAQI_INDIGO_PERSIAN', scale: null, needs: 'google' },
    { id: 'g-pm25', group: 'Google Air Quality API (key)', label: 'PM2.5, indigo-persian', kind: 'google', mapType: 'PM25_INDIGO_PERSIAN', scale: null, needs: 'google' },
    { id: 'none', group: 'Other', label: 'Base map only', kind: 'none' }
  ];
  var byId = {}; LAYERS.forEach(function (l) { byId[l.id] = l; });

  var SCALE_INFO = {
    naqi: { title: 'India NAQI (CPCB)', dir: 'higher = worse' },
    us: { title: 'US EPA AQI', dir: 'higher = worse' },
    eu: { title: 'European AQI', dir: 'higher = worse' },
    uaqi: { title: 'Google Universal AQI', dir: 'higher = CLEANER' },
    pm25: { title: 'PM2.5 µg/m³', dir: 'concentration' }
  };

  // ---------------- grid overlay rendering ----------------
  var overlayCache = {};
  function merc(lat) { return Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)); }
  function unmerc(y) { return (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI; }

  function gridImage(g, field, scale) {
    var key = g.fetched + field;
    if (overlayCache[key]) return overlayCache[key];
    var W = (g.nLon - 1) * 40, H = Math.round(W * (merc(G.lat1) - merc(G.lat0)) / ((G.lon1 - G.lon0) * Math.PI / 180));
    var cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    var ctx = cv.getContext('2d'), img = ctx.createImageData(W, H), d = img.data;
    var yTop = merc(G.lat1), yBot = merc(G.lat0);
    for (var py = 0; py < H; py++) {
      var lat = unmerc(yTop + (yBot - yTop) * (py + 0.5) / H);
      for (var px = 0; px < W; px++) {
        var lon = G.lon0 + (G.lon1 - G.lon0) * (px + 0.5) / W;
        var v = Src.sampleGrid(g, field, lat, lon), rgb = v == null ? null : S.rgbFor(scale, v), o = (py * W + px) * 4;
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
    this.map.on('moveend', function () { if (self.layerId === 'waqi-st') { clearTimeout(self.stTimer); self.stTimer = setTimeout(function () { self.loadStations(); }, 400); } });
    this.map.on('click', function (e) { inspect(e.latlng.lat, e.latlng.lng); });
  }

  Pane.prototype.setStatus = function (t, isErr) { this.status.textContent = t || ''; this.status.className = 'status' + (isErr ? ' err' : ''); };

  Pane.prototype.show = function (id) {
    var self = this, L0 = byId[id] || byId['om-naqi'];
    this.layerId = L0.id; this.sel.value = L0.id;
    this.data.clearLayers(); this.setStatus('');
    renderLegend(this.legend, L0);
    var keys = Src.Keys.get();
    if (L0.needs === 'google' && !keys.google) return this.setStatus('Needs a Google API key: open “Keys”.', true);
    if (L0.needs === 'waqi' && !keys.waqi) return this.setStatus('Needs a free WAQI token: open “Keys”.', true);

    if (L0.kind === 'grid') {
      this.setStatus('Loading CAMS grid…');
      Src.fetchGrid().then(function (g) {
        if (self.layerId !== L0.id) return;
        var url = gridImage(g, L0.field, L0.scale);
        self.data.addLayer(L.imageOverlay(url, [[G.lat0, G.lon0], [G.lat1, G.lon1]], { opacity: opacity, className: 'grid-ov' }));
        self.setStatus('Model hour ' + g.time + ' UTC · ' + G.step + '° grid · ' + (g.origin === 'snapshot' ? 'hourly snapshot' : 'live'));
      }).catch(function (e) { self.setStatus('Open-Meteo failed: ' + e.message, true); });
    } else if (L0.kind === 'waqi-tiles') {
      this.data.addLayer(L.tileLayer(Src.waqiTileUrl(), { opacity: opacity, attribution: 'Air quality: <a href="https://waqi.info">WAQI</a>' }));
      if (!keys.waqi) this.setStatus('Using WAQI demo token; add your own under “Keys”.');
    } else if (L0.kind === 'waqi-st') {
      this.loadStations();
    } else if (L0.kind === 'google') {
      var tl = L.tileLayer(Src.googleTileUrl(L0.mapType), { opacity: opacity, maxZoom: 16, attribution: 'Air quality &copy; Google' });
      tl.on('tileerror', function () { self.setStatus('Google tiles refused: check the key, billing and the Air Quality API is enabled.', true); });
      this.data.addLayer(tl);
    }
  };

  Pane.prototype.loadStations = function () {
    var self = this;
    this.setStatus('Loading stations…');
    Src.waqiStations(this.map.getBounds()).then(function (list) {
      if (self.layerId !== 'waqi-st') return;
      self.data.clearLayers();
      var n = 0;
      list.forEach(function (s) {
        var v = parseInt(s.aqi, 10); if (!isFinite(v)) return;
        var c = S.category(v, S.cats.us);
        n++;
        self.data.addLayer(L.marker([s.lat, s.lon], {
          icon: L.divIcon({ className: 'st', html: '<span style="background:' + c.color + ';color:' + textOn(c.color) + '">' + v + '</span>', iconSize: [30, 18] })
        }).bindTooltip(esc(s.station && s.station.name) + '<br>' + esc(s.station && s.station.time)));
      });
      self.setStatus(n + ' stations in view');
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
    if (!sc) { el.innerHTML = layer.kind === 'google' ? '<span class="muted">Google palette; see Google’s legend</span>' : ''; return; }
    var info = SCALE_INFO[sc], h = '<b>' + info.title + '</b> <span class="dir' + (sc === 'uaqi' ? ' warn' : '') + '">' + info.dir + '</span><div class="sw">';
    if (sc === 'pm25') {
      S.pm25Ramp.forEach(function (r) { h += '<i style="background:' + r[1] + ';color:' + textOn(r[1]) + '">' + r[0] + '</i>'; });
    } else {
      var lo = 0, cats = S.cats[sc].filter(function (c) { return !(sc === 'uaqi' && c.max === 0); });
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
    var om = insp.querySelector('.om'), wq = insp.querySelector('.wq'), gg = insp.querySelector('.gg');
    om.innerHTML = wq.innerHTML = '<p class="muted">Loading…</p>';
    gg.innerHTML = Src.gKey() ? '<button class="btn" data-g="basic">Query Google (2 calls)</button> <button class="btn" data-g="lang">Language test (4 calls)</button><div class="gout"></div>'
      : '<p class="muted">Add a Google API key under “Keys” to pull Google’s own numbers for this point.</p>';
    var here = cur;

    Src.omPoint(lat, lon).then(function (r) {
      if (cur !== here) return;
      badge(strip, 'India NAQI', r.naqi24 != null ? r.naqi24 : r.naqi1h, 'naqi', r.naqi24 != null ? 'CAMS, 24 h mean' : 'CAMS, 1 h');
      badge(strip, 'US EPA AQI', r.us24 != null ? r.us24 : r.us1h, 'us', r.us24 != null ? 'same PM, 24 h mean' : 'same PM, 1 h');
      badge(strip, 'European AQI', r.eu, 'eu', 'Open-Meteo');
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
      if (isFinite(v)) badge(strip, 'WAQI station', v, 'us', 'US EPA scale');
      var dist = r.geo ? haversine(lat, lon, r.geo[0], r.geo[1]) : null;
      wq.innerHTML = table([
        ['Nearest station', esc(r.station) + (dist != null ? ' <span class="muted">(' + dist.toFixed(0) + ' km away)</span>' : '')],
        ['AQI (US EPA scale)', cell(isFinite(v) ? v : null, 'us')],
        ['PM2.5 sub-index (not µg/m³)', r.pm25sub != null ? r.pm25sub : '–'],
        ['Reading time', esc(r.time) + ' ' + esc(r.tz || '')]
      ]);
    }).catch(function (e) { wq.innerHTML = '<p class="muted">' + esc(e.message) + ' (free at <a href="https://aqicn.org/data-platform/token/" target="_blank" rel="noopener">aqicn.org</a>).</p>'; });
  }

  insp.addEventListener('click', function (e) {
    var b = e.target.closest('[data-g]'); if (!b || !cur) return;
    var out = insp.querySelector('.gout'), here = cur, strip = insp.querySelector('.strip');
    out.innerHTML = '<p class="muted">Asking Google…</p>';
    var runs = b.dataset.g === 'basic'
      ? [{ label: 'Default (UAQI + local index)', opts: {} }, { label: 'Local index replaced by US EPA', opts: { customAqi: 'usa_epa' } }]
      : ['en', 'hi', 'de', 'zh-TW'].map(function (lc) { return { label: 'languageCode = ' + lc, opts: { languageCode: lc } }; });
    Promise.all(runs.map(function (r) {
      return Src.googleLookup(here.lat, here.lon, r.opts).then(function (x) { return { run: r, res: x }; }, function (err) { return { run: r, err: err }; });
    })).then(function (all) {
      if (cur !== here) return;
      var rows = [];
      all.forEach(function (a) {
        if (a.err) { rows.push([esc(a.run.label), '<span class="err">' + esc(a.err.message) + '</span>', '', '']); return; }
        a.res.indexes.forEach(function (ix) {
          var sc = ix.code === 'uaqi' ? 'uaqi' : ix.code === 'ind_cpcb' ? 'naqi' : /^usa_epa/.test(ix.code) ? 'us' : null;
          rows.push([esc(a.run.label), esc(ix.name) + ' <code>' + esc(ix.code) + '</code>', sc ? cell(ix.aqi, sc) : esc(ix.aqi), esc(ix.category)]);
          if (b.dataset.g === 'basic' && a.run.opts.customAqi == null && sc === 'uaqi') badge(strip, 'Google UAQI', ix.aqi, 'uaqi', 'higher = cleaner!');
          if (b.dataset.g === 'basic' && a.run.opts.customAqi == null && sc === 'naqi') badge(strip, 'Google local (NAQI)', ix.aqi, 'naqi', 'Google model');
        });
      });
      var first = all.filter(function (a) { return a.res; })[0];
      out.innerHTML = table(rows, ['Request', 'Index', 'Value', 'Category']) +
        (first ? '<p class="muted">Google model time ' + esc(first.res.time) + '; regionCode ' + esc(first.res.regionCode) +
          (first.res.pm25 ? '; PM2.5 ' + first.res.pm25.value + ' ' + first.res.pm25.units : '') + '.</p>' : '') +
        (b.dataset.g === 'lang' ? '<p class="muted">If the values are identical across languages, the API picks the index by the <em>place</em>, not the viewer. Any difference you see in the Maps app then comes from the app choosing which index to display.</p>' : '');
    });
  });

  function badge(strip, name, v, scale, note) {
    if (v == null) return;
    var c = S.category(v, S.cats[scale]);
    var d = document.createElement('div'); d.className = 'badge';
    d.innerHTML = '<span class="n" style="background:' + c.color + ';color:' + textOn(c.color) + '">' + Math.round(v) + '</span><span><b>' + esc(name) + '</b><br>' + esc(c.name) + '<br><small>' + esc(note) + '</small></span>';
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
  function f1(x) { return x == null ? '–' : (+x).toFixed(1); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function textOn(hex) { var c = S.hex2rgb(hex); return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) > 150 ? '#111' : '#fff'; }
  function haversine(a1, o1, a2, o2) {
    var r = Math.PI / 180, dA = (a2 - a1) * r, dO = (o2 - o1) * r;
    var h = Math.sin(dA / 2) * Math.sin(dA / 2) + Math.cos(a1 * r) * Math.cos(a2 * r) * Math.sin(dO / 2) * Math.sin(dO / 2);
    return 12742 * Math.asin(Math.sqrt(h));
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
    history.replaceState(null, '', '#' + parts.join('/'));
  }
  function readHash() {
    var p = location.hash.slice(1).split('/');
    if (p.length < 5) return null;
    var pt = p[5] ? p[5].split(',').map(Number) : null;
    return { lat: +p[0], lon: +p[1], z: +p[2], left: p[3], right: p[4], pt: pt && pt.length === 2 && isFinite(pt[0]) && isFinite(pt[1]) ? pt : null };
  }

  function setupKeys() {
    var dlg = document.getElementById('keys'), f = dlg.querySelector('form');
    document.getElementById('openKeys').addEventListener('click', function () {
      var k = Src.Keys.get(); f.waqi.value = k.waqi || ''; f.google.value = k.google || ''; dlg.showModal();
    });
    f.addEventListener('submit', function (e) {
      if (e.submitter && e.submitter.value === 'cancel') return;
      Src.Keys.set({ waqi: f.waqi.value.trim(), google: f.google.value.trim() });
      panes.forEach(function (p) { p.show(p.layerId); });
    });
  }

  // ---------------- boot ----------------
  var h = readHash();
  panes = [new Pane(document.getElementById('paneL'), 'left'), new Pane(document.getElementById('paneR'), 'right')];
  sync(panes[0], panes[1]); sync(panes[1], panes[0]);
  if (h && isFinite(h.lat)) panes[0].map.setView([h.lat, h.lon], h.z || 5, { animate: false });
  var k0 = Src.Keys.get();
  panes[0].show(h && byId[h.left] ? h.left : 'om-naqi');
  panes[1].show(h && byId[h.right] ? h.right : (k0.google ? 'g-uaqi' : 'om-us'));
  panes[0].map.on('moveend', writeHash);
  document.getElementById('opacity').addEventListener('input', function (e) {
    opacity = +e.target.value; panes.forEach(function (p) { p.setOpacity(opacity); });
  });
  setupKeys();
  if (h && h.pt) inspect(h.pt[0], h.pt[1]);
  window.addEventListener('resize', function () { panes.forEach(function (p) { p.map.invalidateSize(); }); });
  window.AQIApp = { panes: panes, inspect: inspect };
})();
