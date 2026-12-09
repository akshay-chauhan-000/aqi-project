// Run: ELECTRON_RUN_AS_NODE=1 "<VS Code>/Code.exe" tools/test_scales.js
const S = require('../aqi-compare/scales.js');
let fail = 0;
function eq(name, got, want) { const ok = got === want; if (!ok) fail++; console.log((ok ? 'ok  ' : 'FAIL') + ' ' + name + ' -> ' + got + (ok ? '' : ' (want ' + want + ')')); }
// US EPA PM2.5 (2024 breakpoints)
eq('US pm25 9.0', S.usPM25(9.0), 50);
eq('US pm25 12.0', S.usPM25(12.0), 56);     // 51 + 49*(12-9.1)/26.3 = 56.4 -> 56
eq('US pm25 35.4', S.usPM25(35.4), 100);
eq('US pm25 35.5', S.usPM25(35.5), 101);
eq('US pm25 100', S.usPM25(100), 182);      // 151 + 49*(100-55.5)/69.9
eq('US pm25 225.5', S.usPM25(225.5), 301);
eq('US pm25 325.4', S.usPM25(325.4), 500);
eq('US pm25 400 (extrapolated above 500)', S.usPM25(400), 649); // 301 + 199*(400-225.5)/99.9
eq('US pm10 154', S.usPM10(154), 100);
// India NAQI
eq('NAQI pm25 30', S.naqi(30, null), 50);
eq('NAQI pm25 60', S.naqi(60, null), 100);
eq('NAQI pm25 100', S.naqi(100, null), 233);
eq('NAQI pm10 250', S.naqi(null, 250), 200);
eq('NAQI max(pm25 45, pm10 300)', S.naqi(45, 300), 250);
eq('NAQI cat 233', S.category(233, S.cats.naqi).name, 'Poor');
eq('US cat 182', S.category(182, S.cats.us).name, 'Unhealthy');

// ---- common-scale helpers (added 2026-12-10) ----
(function () {
  var S2 = S;
  eq('EU 5 µg -> 20', S2.euPM25(5), 20);
  eq('EU 32.5 µg -> 50', S2.euPM25(32.5), 50);
  eq('EU 200 µg -> >100', S2.onScale('eu', 200).label, '>100');
  eq('EU 200 µg cat', S2.onScale('eu', 200).cat.name, 'Extremely Poor');
  eq('60 µg on NAQI', S2.onScale('naqi', 60).cat.name, 'Satisfactory');
  eq('60 µg on US', S2.onScale('us', 60).cat.name, 'Unhealthy');
  eq('60 µg on EU', S2.onScale('eu', 60).cat.name, 'Poor');
  eq('9 µg on US = 50', S2.onScale('us', 9).v, 50);
  eq('NAQI bands edges', S2.pmBands('naqi').map(function (b) { return b.hi; }).join(','), '30,60,90,120,250,Infinity');
  // band edges agree with the index functions: just below each edge stays in that category
  ['naqi', 'us', 'eu'].forEach(function (sc) {
    S2.pmBands(sc).forEach(function (b) {
      if (b.hi === Infinity) return;
      eq(sc + ' ' + b.name + ' at ' + b.hi, S2.onScale(sc, b.hi).cat.name, b.name);
    });
  });
})();
process.exit(fail ? 1 : 0);
