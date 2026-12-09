/* Loader for the AQI comparison app. Mounts into [data-sim="aqi-compare"], pulls in Leaflet,
 * then the app scripts that sit next to this file. Works both standalone (index.html) and as a
 * Hugo {{< sim "aqi-compare" >}} page. Set window.AQI_DATA_URL before this script to override where
 * the hourly CAMS snapshot is read from.
 */
(function () {
  'use strict';
  var mount = document.querySelector('[data-sim="aqi-compare"]');
  if (!mount) return;
  var self = document.currentScript && document.currentScript.src;
  var base = self ? self.replace(/[^/]*$/, '') : 'aqi-compare/';
  if (!window.AQI_DATA_URL) window.AQI_DATA_URL = 'https://akshay-chauhan-000.github.io/aqi-project/data/grid.json';

  var LEAFLET = {
    css: ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.css', 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY='],
    js: ['https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=']
  };

  var pane = function (id, side) {
    return '<section class="pane" id="' + id + '"><div class="bar"><select aria-label="' + side + ' map source"></select><span class="status"></span></div>' +
      '<div class="map"></div><div class="legend"></div></section>';
  };

  mount.innerHTML =
    '<div id="aqi-app">' +
    '<div class="tools"><label class="common">Scale <select id="common">' +
    '<option value="own">Each source on its own scale</option>' +
    '<option value="naqi">One scale for both maps: India NAQI bands</option>' +
    '<option value="us">One scale for both maps: US EPA bands</option>' +
    '<option value="eu">One scale for both maps: European bands</option>' +
    '<option value="pm25">One unit for both maps: PM2.5 µg/m³</option></select></label>' +
    '<span class="muted">Click anywhere to compare one point.</span>' +
    '<span class="spacer"></span><label>Overlay opacity <input id="opacity" type="range" min="0.2" max="1" step="0.05" value="0.65"></label>' +
    '<button id="openKeys" class="btn" type="button">Keys</button></div>' +
    '<div class="compare">' + pane('paneL', 'Left') + pane('paneR', 'Right') + '</div>' +
    '<section id="bands"><div class="ihead">What each country calls “Good”: one PM2.5 axis, three sets of bands</div>' +
    '<div class="bchart"></div><div class="bread"></div></section>' +
    '<section id="inspector" hidden><div class="ihead">At <span class="where"></span></div><div class="strip"></div><div class="matrix"></div>' +
    '<div class="cols"><div><div class="h">Open-Meteo · CAMS model</div><div class="om"></div></div>' +
    '<div><div class="h">WAQI · nearest ground station</div><div class="wq"></div></div></div></section>' +
    '<section id="agree"><div class="ihead">Agreement in one unit: ground stations vs the CAMS model</div>' +
    '<p class="muted">Turns every WAQI station in the left map’s view back into PM2.5 µg/m³, asks CAMS for the hour of each station’s own reading at the same spot, ' +
    'and measures how well the two agree. Needs a WAQI token.</p>' +
    '<div class="arow"><button class="btn" type="button" data-a="run">Compare stations in view</button>' +
    '<label>Invert WAQI with the <select name="table"><option value="2024">2024 US table (Good ≤ 9.0)</option><option value="2012">pre-2024 US table (Good ≤ 12.0)</option></select></label></div>' +
    '<div class="aout"></div></section>' +
    '<dialog id="keys"><form method="dialog"><div class="h">API keys</div>' +
    '<p class="muted">Stored only in this browser (localStorage) and sent only to aqicn.org.</p>' +
    '<label>WAQI token <a href="https://aqicn.org/data-platform/token/" target="_blank" rel="noopener">(get one free)</a><input name="waqi" autocomplete="off" spellcheck="false"></label>' +
    '<div class="row"><button value="cancel" class="btn ghost">Cancel</button><button value="save" class="btn">Save</button></div></form></dialog>' +
    '</div>';

  function css(href, sri) {
    var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href;
    if (sri) { l.integrity = sri; l.crossOrigin = ''; }
    document.head.appendChild(l);
  }
  function js(src, sri) {
    return new Promise(function (ok, bad) {
      var s = document.createElement('script'); s.src = src; s.async = false;
      if (sri) { s.integrity = sri; s.crossOrigin = ''; }
      s.onload = ok; s.onerror = function () { bad(new Error('could not load ' + src)); };
      document.head.appendChild(s);
    });
  }

  css(LEAFLET.css[0], LEAFLET.css[1]);
  if (!document.querySelector('link[href$="aqi-compare.css"]')) css(base + 'aqi-compare.css');
  var v = '?v=5';
  (window.L ? Promise.resolve() : js(LEAFLET.js[0], LEAFLET.js[1]))
    .then(function () { return js(base + 'scales.js' + v); })
    .then(function () { return js(base + 'stats.js' + v); })
    .then(function () { return js(base + 'sources.js' + v); })
    .then(function () { return js(base + 'app.js' + v); })
    .catch(function (e) { mount.insertAdjacentHTML('afterbegin', '<p style="color:#b3261e">' + e.message + '</p>'); });
})();
