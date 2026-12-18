/** Non-parametric board statistics. Every result is computed from the series passed in. */

export function mean(values) {
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

export function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function sampleStdev(values) {
  if (values.length < 2) return null;
  const center = mean(values);
  const variance = values.reduce((sum, value) => sum + (value - center) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

export function quantile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, (sorted.length - 1) * p));
  const lo = Math.floor(index);
  const hi = Math.ceil(index);
  if (lo === hi) return sorted[lo];
  return sorted[lo] * (hi - index) + sorted[hi] * (index - lo);
}

function hashSeed(text) {
  let hash = 2166136261;
  for (const char of String(text)) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function rng(seedText) {
  let state = hashSeed(seedText) || 1;
  return () => {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normCdf(x) {
  const sign = x < 0 ? -1 : 1;
  const abs = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.3275911 * abs);
  const erf =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) *
      t *
      Math.exp(-abs * abs);
  return 0.5 * (1 + sign * erf);
}

export function theilSen(values) {
  if (values.length < 3) return null;
  const slopes = [];
  for (let i = 0; i < values.length; i += 1) {
    for (let j = i + 1; j < values.length; j += 1) {
      slopes.push((values[j] - values[i]) / (j - i));
    }
  }
  return median(slopes);
}

function lagAutocorr(values, lag) {
  const n = values.length;
  if (lag <= 0 || lag >= n) return 0;
  const center = mean(values);
  let denom = 0;
  for (const value of values) denom += (value - center) ** 2;
  if (denom === 0) return 0;
  let numer = 0;
  for (let i = 0; i < n - lag; i += 1) numer += (values[i] - center) * (values[i + lag] - center);
  return numer / denom;
}

export function mannKendall(values) {
  const n = values.length;
  if (n < 4) return { s: null, z: null, p: null, n, nStar: null, note: "Need at least 4 points." };
  let s = 0;
  const ties = new Map();
  for (const value of values) ties.set(value, (ties.get(value) || 0) + 1);
  for (let i = 0; i < n; i += 1) {
    for (let j = i + 1; j < n; j += 1) {
      const delta = values[j] - values[i];
      s += delta > 0 ? 1 : delta < 0 ? -1 : 0;
    }
  }
  let tieTerm = 0;
  for (const count of ties.values()) {
    if (count > 1) tieTerm += count * (count - 1) * (2 * count + 5);
  }
  const variance = (n * (n - 1) * (2 * n + 5) - tieTerm) / 18;
  let factor = 1;
  for (let lag = 1; lag < n; lag += 1) factor += 2 * (1 - lag / n) * lagAutocorr(values, lag);
  let nStar = n;
  let correction = "Hamed–Rao factor at or below 1; variance left unshrunk.";
  if (factor > 1) {
    nStar = n / factor;
    correction = "Hamed–Rao variance correction from lag autocorrelation.";
  } else if (factor <= 0) {
    return {
      s,
      z: null,
      p: null,
      n,
      nStar: null,
      note: "Autocorrelation correction was unstable, so the p-value is withheld.",
    };
  }
  const scale = nStar < n ? n / nStar : 1;
  const corrected = variance * scale;
  if (!(corrected > 0)) {
    return { s, z: null, p: null, n, nStar, note: "Mann–Kendall variance was zero." };
  }
  const z = s === 0 ? 0 : (s - Math.sign(s)) / Math.sqrt(corrected);
  const p = Math.min(1, 2 * (1 - normCdf(Math.abs(z))));
  return { s, z, p, n, nStar, note: correction };
}

export function acceleration(values) {
  if (values.length < 5) return { sign: 0, label: "too short" };
  const smooth = values.map((value, index) => {
    if (index === 0 || index === values.length - 1) return value;
    return median(values.slice(index - 1, index + 2));
  });
  const last = smooth.length - 1;
  const second = smooth[last] - 2 * smooth[last - 1] + smooth[last - 2];
  if (second > 0) return { sign: 1, label: "accelerating" };
  if (second < 0) return { sign: -1, label: "decelerating" };
  return { sign: 0, label: "flat" };
}

export function skewness(values) {
  const n = values.length;
  if (n < 3) return null;
  const center = mean(values);
  let m2 = 0;
  let m3 = 0;
  for (const value of values) {
    const d = value - center;
    m2 += d * d;
    m3 += d * d * d;
  }
  m2 /= n;
  m3 /= n;
  if (!(m2 > 0)) return 0;
  return m3 / m2 ** 1.5;
}

export function bootstrapSkew(values, seedText, draws = 400) {
  const point = skewness(values);
  if (point == null) return null;
  const random = rng(seedText);
  const samples = [];
  for (let draw = 0; draw < draws; draw += 1) {
    const resample = [];
    for (let i = 0; i < values.length; i += 1) resample.push(values[Math.floor(random() * values.length)]);
    const skew = skewness(resample);
    if (skew != null) samples.push(skew);
  }
  return {
    skew: point,
    lo: quantile(samples, 0.05),
    hi: quantile(samples, 0.95),
    n: values.length,
    ranked: values.length >= 100,
  };
}

export function bootstrapMedian(values, seedText, draws = 400) {
  if (!values.length) return null;
  const point = median(values);
  if (values.length === 1) {
    return { median: point, lo: point, hi: point, flipShare: 0, n: 1 };
  }
  const random = rng(seedText);
  const samples = [];
  let flips = 0;
  const pointSign = Math.sign(point);
  for (let draw = 0; draw < draws; draw += 1) {
    const resample = [];
    for (let i = 0; i < values.length; i += 1) resample.push(values[Math.floor(random() * values.length)]);
    const mid = median(resample);
    samples.push(mid);
    if (pointSign !== 0 && Math.sign(mid) !== pointSign) flips += 1;
  }
  const lo = quantile(samples, 0.05);
  const hi = quantile(samples, 0.95);
  return {
    median: point,
    lo,
    hi,
    flipShare: flips / draws,
    n: values.length,
    unresolved: lo <= 0 && hi >= 0 ? true : flips / draws > 0.3,
  };
}

function solveOls(xs, ys) {
  const n = xs.length;
  if (n < 3) return null;
  const xBar = mean(xs);
  const yBar = mean(ys);
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i += 1) {
    sxx += (xs[i] - xBar) ** 2;
    sxy += (xs[i] - xBar) * (ys[i] - yBar);
  }
  if (!(sxx > 0)) return null;
  const slope = sxy / sxx;
  const intercept = yBar - slope * xBar;
  let sse = 0;
  for (let i = 0; i < n; i += 1) {
    const err = ys[i] - intercept - slope * xs[i];
    sse += err * err;
  }
  const sigma2 = sse / (n - 2);
  const se = Math.sqrt(sigma2 / sxx);
  return { slope, intercept, se, n };
}

export function dickeyFuller(values) {
  if (values.length < 12) return { t: null, note: "Need at least 12 points for the unit-root check." };
  const lagged = values.slice(0, -1);
  const delta = values.slice(1).map((value, index) => value - values[index]);
  const fit = solveOls(lagged, delta);
  if (!fit || !(fit.se > 0)) return { t: null, note: "Unit-root regression failed." };
  return { t: fit.slope / fit.se, gamma: fit.slope, critical: -2.86, note: "Dickey–Fuller with a constant. 5% critical value −2.86." };
}

export function kpssLevel(values) {
  const n = values.length;
  if (n < 12) return { stat: null, note: "Need at least 12 points for KPSS." };
  const center = mean(values);
  const err = values.map((value) => value - center);
  const partial = [];
  let acc = 0;
  for (const value of err) {
    acc += value;
    partial.push(acc);
  }
  const eta = partial.reduce((sum, value) => sum + value * value, 0) / (n * n);
  const lag = Math.max(1, Math.floor(4 * (n / 100) ** 0.25));
  let lrv = err.reduce((sum, value) => sum + value * value, 0) / n;
  for (let k = 1; k <= lag; k += 1) {
    let gamma = 0;
    for (let t = k; t < n; t += 1) gamma += err[t] * err[t - k];
    gamma /= n;
    lrv += 2 * (1 - k / (lag + 1)) * gamma;
  }
  if (!(lrv > 0)) return { stat: null, note: "KPSS long-run variance was zero." };
  return { stat: eta / lrv, critical: 0.463, note: "KPSS level stationarity. 5% critical value 0.463." };
}

export function ouFit(values) {
  if (values.length < 12) return null;
  const lagged = values.slice(0, -1);
  const next = values.slice(1);
  const fit = solveOls(lagged, next);
  if (!fit) return null;
  const rho = fit.slope;
  if (!(rho > 0) || rho >= 1) {
    return { rho, theta: null, halfLife: null, note: "Lag-1 coefficient is outside (0, 1), so no half-life." };
  }
  const theta = -Math.log(rho);
  return { rho, theta, halfLife: Math.LN2 / theta, note: "AR(1) half-life in steps of the series." };
}

export function spreadZ(values) {
  const center = mean(values);
  const sd = sampleStdev(values);
  if (center == null || !(sd > 0)) return null;
  return (values[values.length - 1] - center) / sd;
}

export function logReturns(values) {
  const out = [];
  for (let i = 1; i < values.length; i += 1) {
    if (values[i] > 0 && values[i - 1] > 0) out.push(Math.log(values[i] / values[i - 1]));
  }
  return out;
}

export function alignSeries(left, right) {
  const rightByDay = new Map(right.map((point) => [point.t, point.v]));
  const days = [];
  const a = [];
  const b = [];
  for (const point of left) {
    if (!rightByDay.has(point.t)) continue;
    if (!(point.v > 0) || !(rightByDay.get(point.t) > 0)) continue;
    days.push(point.t);
    a.push(point.v);
    b.push(rightByDay.get(point.t));
  }
  return { days, a, b };
}

export function cointegratedSpread(left, right) {
  const aligned = alignSeries(left, right);
  if (aligned.a.length < 20) {
    return { ok: false, reason: `Only ${aligned.a.length} overlapping days. Need 20.` };
  }
  const logA = aligned.a.map((value) => Math.log(value));
  const logB = aligned.b.map((value) => Math.log(value));
  const fit = solveOls(logB, logA);
  if (!fit) return { ok: false, reason: "Could not fit the hedge ratio." };
  const residual = logA.map((value, index) => value - fit.intercept - fit.slope * logB[index]);
  const adf = dickeyFuller(residual);
  const kpss = kpssLevel(residual);
  const adfPass = adf.t != null && adf.t < adf.critical;
  const kpssPass = kpss.stat != null && kpss.stat < kpss.critical;
  const ou = ouFit(residual);
  const z = spreadZ(residual);
  const mid = Math.floor(residual.length / 2);
  const first = ouFit(residual.slice(0, mid));
  const second = ouFit(residual.slice(mid));
  const stationary = adfPass && kpssPass;
  return {
    ok: stationary && ou?.halfLife != null,
    reason: stationary
      ? ou?.halfLife != null
        ? "Spread passed both stationarity checks."
        : ou?.note || "Half-life withheld."
      : "Half-life withheld: the spread did not pass both the Dickey–Fuller and KPSS checks.",
    days: aligned.days,
    beta: fit.slope,
    adf,
    kpss,
    ou,
    z,
    halfLifeFirst: first?.halfLife ?? null,
    halfLifeSecond: second?.halfLife ?? null,
    stop: z == null ? null : z >= 0 ? z + 1.2 : z - 1.2,
    residualLast: residual[residual.length - 1],
  };
}
