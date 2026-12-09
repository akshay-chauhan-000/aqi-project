/* Agreement statistics for two methods measuring the same quantity. Pure functions.
 *  - Bland-Altman bias and 95% limits of agreement (Bland & Altman 1986; log version, 1999)
 *  - Deming regression with equal error variances, i.e. orthogonal regression (Cornbleet & Gochman 1979; Linnet 1993)
 *  - Spearman rank correlation with average ranks for ties (Spearman 1904)
 *  - RMSE and mean bias
 * Exposed as window.AQIStats (browser) or module.exports (node).
 */
(function (root) {
  'use strict';

  function mean(a) { var s = 0; for (var i = 0; i < a.length; i++) s += a[i]; return s / a.length; }
  function sd(a) { var m = mean(a), s = 0; for (var i = 0; i < a.length; i++) s += (a[i] - m) * (a[i] - m); return Math.sqrt(s / (a.length - 1)); }

  // Pairs with both values finite (and > 0 when log is requested).
  function clean(x, y, positive) {
    var X = [], Y = [];
    for (var i = 0; i < x.length; i++) {
      if (x[i] == null || y[i] == null || !isFinite(x[i]) || !isFinite(y[i])) continue;
      if (positive && (x[i] <= 0 || y[i] <= 0)) continue;
      X.push(+x[i]); Y.push(+y[i]);
    }
    return [X, Y];
  }

  // a, b: the two methods. Differences are a - b. With log=true the analysis is done on
  // ln(a) - ln(b), and bias / limits are reported back as ratios a/b (Bland & Altman 1999).
  function blandAltman(a, b, log) {
    var c = clean(a, b, log), A = c[0], B = c[1], n = A.length;
    if (n < 3) return { n: n };
    var means = [], diffs = [];
    for (var i = 0; i < n; i++) {
      means.push((A[i] + B[i]) / 2);
      diffs.push(log ? Math.log(A[i]) - Math.log(B[i]) : A[i] - B[i]);
    }
    var bias = mean(diffs), s = sd(diffs), lo = bias - 1.96 * s, hi = bias + 1.96 * s;
    var r = { n: n, log: !!log, means: means, diffs: diffs, bias: bias, sd: s, loaLo: lo, loaHi: hi };
    if (log) { r.ratio = Math.exp(bias); r.ratioLo = Math.exp(lo); r.ratioHi = Math.exp(hi); }
    return r;
  }

  // Deming regression of y on x with error-variance ratio delta = var(err_y)/var(err_x); delta=1 is orthogonal.
  function deming(x, y, delta) {
    var c = clean(x, y, false), X = c[0], Y = c[1], n = X.length;
    if (n < 3) return null;
    delta = delta || 1;
    var mx = mean(X), my = mean(Y), sxx = 0, syy = 0, sxy = 0;
    for (var i = 0; i < n; i++) { sxx += (X[i] - mx) * (X[i] - mx); syy += (Y[i] - my) * (Y[i] - my); sxy += (X[i] - mx) * (Y[i] - my); }
    sxx /= n - 1; syy /= n - 1; sxy /= n - 1;
    if (sxy === 0) return null;
    var d = syy - delta * sxx;
    var slope = (d + Math.sqrt(d * d + 4 * delta * sxy * sxy)) / (2 * sxy);
    return { slope: slope, intercept: my - slope * mx, n: n };
  }

  function ranks(a) {
    var idx = a.map(function (v, i) { return i; }).sort(function (i, j) { return a[i] - a[j]; });
    var r = new Array(a.length), k = 0;
    while (k < idx.length) {
      var j = k; while (j + 1 < idx.length && a[idx[j + 1]] === a[idx[k]]) j++;
      var avg = (k + j) / 2 + 1;
      for (var t = k; t <= j; t++) r[idx[t]] = avg;
      k = j + 1;
    }
    return r;
  }

  function pearson(x, y) {
    var mx = mean(x), my = mean(y), sxy = 0, sxx = 0, syy = 0;
    for (var i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) * (x[i] - mx); syy += (y[i] - my) * (y[i] - my); }
    return sxy / Math.sqrt(sxx * syy);
  }

  function spearman(x, y) {
    var c = clean(x, y, false);
    if (c[0].length < 3) return null;
    return pearson(ranks(c[0]), ranks(c[1]));
  }

  function rmse(a, b) {
    var c = clean(a, b, false), s = 0;
    if (!c[0].length) return null;
    for (var i = 0; i < c[0].length; i++) s += (c[0][i] - c[1][i]) * (c[0][i] - c[1][i]);
    return Math.sqrt(s / c[0].length);
  }

  var API = { mean: mean, sd: sd, blandAltman: blandAltman, deming: deming, spearman: spearman, pearson: pearson, ranks: ranks, rmse: rmse };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else root.AQIStats = API;
})(this);
