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
process.exit(fail ? 1 : 0);
