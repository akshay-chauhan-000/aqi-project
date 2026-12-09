// Run: node tools/test_stats.js  (or via VS Code's Electron with ELECTRON_RUN_AS_NODE=1)
const S = require('../aqi-compare/scales.js');
const T = require('../aqi-compare/stats.js');
let fail = 0;
function near(name, got, want, tol) {
  const ok = got != null && Math.abs(got - want) <= (tol || 1e-9);
  if (!ok) fail++;
  console.log((ok ? 'ok  ' : 'FAIL') + ' ' + name + ' -> ' + got + (ok ? '' : ' (want ' + want + ')'));
}

// --- inversion: index -> concentration -> index round trips ---
for (const c of [5, 20, 45, 75, 105, 200, 300]) near('NAQI round trip ' + c, S.pm25FromNaqi(S.naqiPM25(c)).c, c, 1e-9);
// US AQI is integer-rounded, so the round trip is exact only to within one index step.
for (const c of [5.0, 20.0, 45.0, 75.0, 150.0, 300.0, 450.0]) near('US round trip ' + c, S.pm25FromUs(S.usPM25(c)).c, c, 1.5);
near('US 2024: AQI 100 -> 35.4', S.pm25FromUs(100).c, 35.4);
near('US 2012: AQI 50 -> 12.0', S.pm25FromUs(50, '2012').c, 12.0);
near('US 2024: AQI 50 -> 9.0', S.pm25FromUs(50).c, 9.0);
near('NAQI 233 -> 100 ug', S.pm25FromNaqi(233).c, 99.9, 0.1);
console.log((S.pm25FromUs(500).saturated ? 'ok  ' : 'FAIL') + ' US 500 flagged saturated'); if (!S.pm25FromUs(500).saturated) fail++;
// The same AQI on the two US tables gives different concentrations (why WAQI's table matters).
near('US AQI 150: 2024 table', S.pm25FromUs(150).c, 55.4);
near('US AQI 150: 2012 table', S.pm25FromUs(150, '2012').c, 55.4);
near('US AQI 180: 2024 table', S.pm25FromUs(180).c, 55.5 + (180 - 151) * 69.9 / 49, 1e-9);
near('US AQI 180: 2012 table', S.pm25FromUs(180, '2012').c, 55.5 + (180 - 151) * 94.9 / 49, 1e-9);

// --- Bland-Altman on hand-checkable data: diffs = 1,2,3,4,5 -> bias 3, sd sqrt(2.5) ---
const a = [11, 22, 33, 44, 55], b = [10, 20, 30, 40, 50];
const ba = T.blandAltman(a, b);
near('BA bias', ba.bias, 3);
near('BA sd', ba.sd, Math.sqrt(2.5));
near('BA upper LoA', ba.loaHi, 3 + 1.96 * Math.sqrt(2.5));
// log version: a = 1.1 * b exactly -> ratio 1.1, zero spread
const bal = T.blandAltman(b.map(x => 1.1 * x), b, true);
near('BA log ratio', bal.ratio, 1.1, 1e-12);
near('BA log sd', bal.sd, 0, 1e-12);

// --- Deming / orthogonal regression ---
const x = [1, 2, 3, 4, 5], y = x.map(v => 2 * v + 1);
const d = T.deming(x, y, 1);
near('Deming slope exact line', d.slope, 2, 1e-12);
near('Deming intercept exact line', d.intercept, 1, 1e-12);
// Orthogonal slope is symmetric: slope(y on x) = 1 / slope(x on y), unlike OLS.
const xs = [1, 2, 3, 4, 5, 6], ys = [1.3, 1.9, 3.4, 3.6, 5.5, 5.8];
near('Deming symmetric', T.deming(xs, ys, 1).slope * T.deming(ys, xs, 1).slope, 1, 1e-12);

// --- Spearman ---
near('Spearman monotone nonlinear = 1', T.spearman([1, 2, 3, 4], [1, 8, 27, 64]), 1, 1e-12);
near('Spearman reversed = -1', T.spearman([1, 2, 3, 4], [4, 3, 2, 1]), -1, 1e-12);
near('Spearman with ties', T.spearman([1, 2, 2, 3], [1, 2, 3, 4]), 0.9486832980505138, 1e-12);
near('RMSE', T.rmse(a, b), Math.sqrt((1 + 4 + 9 + 16 + 25) / 5));

process.exit(fail ? 1 : 0);
