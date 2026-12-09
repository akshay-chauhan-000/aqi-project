/* AQI scales: pure functions, no DOM. Exposed as window.AQIScales (browser) or module.exports (node).
 *
 * The same concentration gives different numbers on different national scales. This file is the
 * single place where concentration -> index conversions live, so the comparison is apples to apples.
 *
 * Sources for the breakpoints:
 *  - India NAQI: CPCB, National Air Quality Index (2014). Sub-index by linear interpolation inside a band;
 *    overall index = max of sub-indices. Top band upper limits (PM2.5 380, PM10 510) follow CPCB's calculator.
 *  - US EPA AQI: 40 CFR Part 58 App. G, PM2.5 breakpoints as revised Feb 2024 (Good band ends at 9.0 µg/m³,
 *    225.5+ maps to 301-500). PM2.5 truncated to 0.1 µg/m³, PM10 to 1 µg/m³.
 *  - European AQI: not recomputed here; Open-Meteo's european_aqi value is shown as delivered.
 *  - Google Universal AQI (UAQI): proprietary formula; only Google's returned value is ever shown.
 *    NOTE: UAQI runs 0-100 with HIGHER = CLEANER air, opposite to NAQI / US AQI.
 */
(function (root) {
  'use strict';

  function interp(c, bands) {
    // bands: [Clo, Chi, Ilo, Ihi]; returns index, clamped to the last band's Ihi.
    if (c == null || !isFinite(c) || c < 0) return null;
    for (var i = 0; i < bands.length; i++) {
      var b = bands[i];
      if (c <= b[1]) return b[2] + (b[3] - b[2]) * (c - b[0]) / (b[1] - b[0]);
    }
    return bands[bands.length - 1][3];
  }

  // ---------- India NAQI (CPCB) ----------
  var NAQI_PM25 = [[0, 30, 0, 50], [30, 60, 50, 100], [60, 90, 100, 200], [90, 120, 200, 300], [120, 250, 300, 400], [250, 380, 400, 500]];
  var NAQI_PM10 = [[0, 50, 0, 50], [50, 100, 50, 100], [100, 250, 100, 200], [250, 350, 200, 300], [350, 430, 300, 400], [430, 510, 400, 500]];
  var NAQI_CATS = [
    { max: 50, name: 'Good', color: '#00B050' },
    { max: 100, name: 'Satisfactory', color: '#92D050' },
    { max: 200, name: 'Moderate', color: '#FFFF00' },
    { max: 300, name: 'Poor', color: '#FF9900' },
    { max: 400, name: 'Very Poor', color: '#FF0000' },
    { max: Infinity, name: 'Severe', color: '#C00000' }
  ];

  // ---------- US EPA AQI ----------
  var US_PM25 = [[0, 9.0, 0, 50], [9.1, 35.4, 51, 100], [35.5, 55.4, 101, 150], [55.5, 125.4, 151, 200], [125.5, 225.4, 201, 300], [225.5, 325.4, 301, 500]];
  var US_PM10 = [[0, 54, 0, 50], [55, 154, 51, 100], [155, 254, 101, 150], [255, 354, 151, 200], [355, 424, 201, 300], [425, 604, 301, 500]];
  var US_CATS = [
    { max: 50, name: 'Good', color: '#00E400' },
    { max: 100, name: 'Moderate', color: '#FFFF00' },
    { max: 150, name: 'Unhealthy for Sensitive Groups', color: '#FF7E00' },
    { max: 200, name: 'Unhealthy', color: '#FF0000' },
    { max: 300, name: 'Very Unhealthy', color: '#8F3F97' },
    { max: Infinity, name: 'Hazardous', color: '#7E0023' }
  ];

  function usSub(c, bands, step) {
    if (c == null || !isFinite(c) || c < 0) return null;
    var t = Math.floor(c / step + 1e-9) * step; // EPA truncation
    // Values that fall in the gap between bands after truncation cannot occur; guard anyway.
    for (var i = 0; i < bands.length; i++) {
      var b = bands[i];
      if (t <= b[1] + 1e-9) {
        var lo = Math.max(t, b[0]);
        return Math.round(b[2] + (b[3] - b[2]) * (lo - b[0]) / (b[1] - b[0]));
      }
    }
    return 500;
  }

  // ---------- European AQI (Open-Meteo bands) ----------
  var EU_CATS = [
    { max: 20, name: 'Good', color: '#50F0E6' },
    { max: 40, name: 'Fair', color: '#50CCAA' },
    { max: 60, name: 'Moderate', color: '#F0E641' },
    { max: 80, name: 'Poor', color: '#FF5050' },
    { max: 100, name: 'Very Poor', color: '#960032' },
    { max: Infinity, name: 'Extremely Poor', color: '#7D2181' }
  ];

  // ---------- Google UAQI (display only; higher = cleaner) ----------
  var UAQI_CATS = [ // as listed in Google's LAQI table, ordered low -> high
    { max: 0, name: 'Poor', color: '#800000' },
    { max: 19, name: 'Poor', color: '#800000' },
    { max: 39, name: 'Low', color: '#FF8C00' },
    { max: 59, name: 'Moderate', color: '#FFFF00' },
    { max: 79, name: 'Good', color: '#84CF33' },
    { max: Infinity, name: 'Excellent', color: '#009E3A' }
  ];

  // ---------- Raw PM2.5 colour ramp (µg/m³), anchored at WHO guideline levels ----------
  var PM25_RAMP = [
    [0, '#2c7bb6'], [5, '#4fb0c6'], [15, '#a6d96a'], [25, '#ffffbf'],
    [50, '#fdae61'], [75, '#f46d43'], [150, '#d73027'], [300, '#7f0000']
  ];

  function cat(v, cats) {
    if (v == null || !isFinite(v)) return null;
    for (var i = 0; i < cats.length; i++) if (v <= cats[i].max) return cats[i];
    return cats[cats.length - 1];
  }

  function hex2rgb(h) { var n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }

  function rampRGB(v, ramp) {
    if (v == null || !isFinite(v)) return null;
    if (v <= ramp[0][0]) return hex2rgb(ramp[0][1]);
    for (var i = 1; i < ramp.length; i++) {
      if (v <= ramp[i][0]) {
        var f = (v - ramp[i - 1][0]) / (ramp[i][0] - ramp[i - 1][0]);
        var a = hex2rgb(ramp[i - 1][1]), b = hex2rgb(ramp[i][1]);
        return [0, 1, 2].map(function (k) { return Math.round(a[k] + f * (b[k] - a[k])); });
      }
    }
    return hex2rgb(ramp[ramp.length - 1][1]);
  }

  var API = {
    naqiPM25: function (c) { return interp(c, NAQI_PM25); },
    naqiPM10: function (c) { return interp(c, NAQI_PM10); },
    naqi: function (pm25, pm10) {
      var a = interp(pm25, NAQI_PM25), b = interp(pm10, NAQI_PM10);
      if (a == null && b == null) return null;
      return Math.round(Math.max(a == null ? -1 : a, b == null ? -1 : b));
    },
    usPM25: function (c) { return usSub(c, US_PM25, 0.1); },
    usPM10: function (c) { return usSub(c, US_PM10, 1); },
    usAqi: function (pm25, pm10) {
      var a = usSub(pm25, US_PM25, 0.1), b = usSub(pm10, US_PM10, 1);
      if (a == null && b == null) return null;
      return Math.max(a == null ? -1 : a, b == null ? -1 : b);
    },
    cats: { naqi: NAQI_CATS, us: US_CATS, eu: EU_CATS, uaqi: UAQI_CATS },
    category: cat,
    pm25Ramp: PM25_RAMP,
    rampRGB: rampRGB,
    hex2rgb: hex2rgb,
    // Colour for a value on a named scale, as [r,g,b] or null.
    rgbFor: function (scale, v) {
      if (scale === 'pm25') return rampRGB(v, PM25_RAMP);
      var c = cat(v, API.cats[scale]);
      return c ? hex2rgb(c.color) : null;
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.AQIScales = API;
})(this);
