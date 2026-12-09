/* AQI scales: pure functions, no DOM. Exposed as window.AQIScales (browser) or module.exports (node).
 *
 * The same concentration gives different numbers on different national scales. This file is the
 * single place where concentration -> index conversions live, so the comparison is apples to apples.
 *
 * Sources for the breakpoints:
 *  - India NAQI: CPCB, National Air Quality Index (2014), CUPS/82/2014-15; table reproduced in Resmi et al.,
 *    PeerJ 8:e9642 (2020). Sub-index by linear interpolation inside a band; overall index = max of sub-indices.
 *    The official Severe band is open-ended (PM2.5 250+, PM10 430+). OUR CONVENTION: index 500 sits at
 *    PM2.5 380 / PM10 510, i.e. the Severe band is given the same width as Very Poor (130 / 80 µg/m³),
 *    and values above that are capped at 500 and flagged as saturated.
 *  - US EPA AQI: 40 CFR Part 58 App. G, PM2.5 breakpoints as revised Feb 2024 (Good band ends at 9.0 µg/m³,
 *    225.5-325.4 maps to 301-500), unchanged in EPA's Technical Assistance Document of May 2026
 *    (EPA-403/B-26-003). PM2.5 truncated to 0.1 µg/m³, PM10 to 1 µg/m³. Values above 500 continue on the
 *    301-500 slope rather than being capped.
 *  - European AQI: not recomputed here; Open-Meteo's european_aqi value is shown as delivered.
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
    // Above the table: EPA continues on the slope of the 301-500 band (TAD, May 2026, Table 6 note 4).
    var top = bands[bands.length - 1];
    return Math.round(top[2] + (top[3] - top[2]) * (t - top[0]) / (top[1] - top[0]));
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

  // European AQI from PM2.5 alone, on the EEA bands revised in 2024 as Open-Meteo documents them
  // (hourly PM2.5: Good 0-5, Fair 5-15, Moderate 15-50, Poor 50-90, Very poor 90-140, Extremely poor >140;
  // index 0-20 ... 80-100, >100). The EEA gives no index number above 140 µg/m³, so none is made up here.
  var EU_PM25 = [[0, 5, 0, 20], [5, 15, 20, 40], [15, 50, 40, 60], [50, 90, 60, 80], [90, 140, 80, 100]];

  // Upper PM2.5 edge (µg/m³) of the first five categories of each scale; the sixth is open-ended.
  var PM25_EDGES = { naqi: [30, 60, 90, 120, 250], us: [9.0, 35.4, 55.4, 125.4, 225.4], eu: [5, 15, 50, 90, 140] };

  // ---------- Raw PM2.5 colour ramp (µg/m³), anchored at WHO guideline levels ----------
  var PM25_RAMP = [
    [0, '#2c7bb6'], [5, '#4fb0c6'], [15, '#a6d96a'], [25, '#ffffbf'],
    [50, '#fdae61'], [75, '#f46d43'], [150, '#d73027'], [300, '#7f0000']
  ];

  // Diverging ramp for differences in µg/m³ (station - model): blue = station lower, red = higher.
  var DIFF_RAMP = [[-100, '#2166ac'], [-50, '#67a9cf'], [-15, '#d1e5f0'], [0, '#f7f7f7'], [15, '#fddbc7'], [50, '#ef8a62'], [100, '#b2182b']];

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

  // Pre-2024 US PM2.5 table (EPA 2012), still used by some providers. Kept for inversion only.
  var US_PM25_2012 = [[0, 12.0, 0, 50], [12.1, 35.4, 51, 100], [35.5, 55.4, 101, 150], [55.5, 150.4, 151, 200], [150.5, 250.4, 201, 300], [250.5, 350.4, 301, 400], [350.5, 500.4, 401, 500]];

  // Inverse of a piecewise-linear index: index -> concentration. Within a band the map is
  // linear and monotone, so this is exact (to the index's integer rounding). Returns
  // { c, saturated } where saturated means the index sat at the top of the scale.
  function invert(I, bands, extrapolate) {
    if (I == null || !isFinite(I) || I < 0) return null;
    var top = bands[bands.length - 1];
    if (extrapolate && I > top[3]) return { c: top[0] + (I - top[2]) * (top[1] - top[0]) / (top[3] - top[2]), saturated: false };
    if (I >= top[3]) return { c: top[1], saturated: true };
    for (var i = 0; i < bands.length; i++) {
      var b = bands[i];
      if (I <= b[3]) {
        if (I < b[2]) return { c: b[0], saturated: false }; // inside the integer gap between bands
        return { c: b[0] + (I - b[2]) * (b[1] - b[0]) / (b[3] - b[2]), saturated: false };
      }
    }
    return { c: top[1], saturated: true };
  }

  var API = {
    // index -> µg/m³. These assume the given pollutant set the index (true for a sub-index;
    // for an overall AQI only when that pollutant was dominant).
    pm25FromNaqi: function (I) { return invert(I, NAQI_PM25); },
    pm10FromNaqi: function (I) { return invert(I, NAQI_PM10); },
    // US values above 500 are extrapolated on the top band's slope (as EPA computes them), so only
    // an index stuck at exactly 500 by a provider that caps is ambiguous; flag that case.
    pm25FromUs: function (I, table) {
      if (I == null) return null;
      var r = invert(Math.round(I), table === '2012' ? US_PM25_2012 : US_PM25, true);
      if (r && Math.round(I) === 500) r.saturated = true;
      return r;
    },
    pm10FromUs: function (I) { return I == null ? null : invert(Math.round(I), US_PM10, true); },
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
    euPM25: function (c) {
      if (c == null || !isFinite(c) || c < 0) return null;
      return c > 140 ? 101 : Math.round(interp(c, EU_PM25)); // 101 = above the top band (shown as ">100")
    },
    // One PM2.5 concentration placed on a named scale: { v: index value, label, cat }.
    onScale: function (scale, c) {
      if (c == null || !isFinite(c) || c < 0) return null;
      var v = scale === 'naqi' ? Math.round(interp(c, NAQI_PM25)) : scale === 'us' ? usSub(c, US_PM25, 0.1) : API.euPM25(c);
      if (scale === 'naqi' && c > 380) v = 500; // beyond our 380 µg/m³ convention: saturated
      return { v: v, label: scale === 'eu' && v > 100 ? '>100' : scale === 'naqi' && c > 380 ? '500+' : String(v), cat: cat(v, API.cats[scale]) };
    },
    // Categories of a scale as PM2.5 ranges: [{ lo, hi, name, color }], hi = Infinity for the last.
    pmBands: function (scale) {
      var e = PM25_EDGES[scale], lo = 0;
      return API.cats[scale].map(function (c, i) { var b = { lo: lo, hi: i < e.length ? e[i] : Infinity, name: c.name, color: c.color }; lo = b.hi; return b; });
    },
    // Colour for a PM2.5 concentration under a scale's categories (or the raw ramp for 'pm25').
    rgbForPM: function (scale, c) {
      if (scale === 'pm25') return rampRGB(c, PM25_RAMP);
      var o = API.onScale(scale, c);
      return o && o.cat ? hex2rgb(o.cat.color) : null;
    },
    cats: { naqi: NAQI_CATS, us: US_CATS, eu: EU_CATS },
    category: cat,
    pm25Ramp: PM25_RAMP,
    diffRamp: DIFF_RAMP,
    rampRGB: rampRGB,
    hex2rgb: hex2rgb,
    // Colour for a value on a named scale, as [r,g,b] or null.
    rgbFor: function (scale, v) {
      if (scale === 'pm25') return rampRGB(v, PM25_RAMP);
      if (scale === 'diff') return rampRGB(v, DIFF_RAMP);
      var c = cat(v, API.cats[scale]);
      return c ? hex2rgb(c.color) : null;
    }
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.AQIScales = API;
})(this);
