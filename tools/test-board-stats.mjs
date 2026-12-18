import {
  acceleration,
  cointegratedSpread,
  mannKendall,
  ouFit,
  skewness,
  theilSen,
} from "../assets/js/board-stats.js";

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const rising = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
assert(Math.abs(theilSen(rising) - 1) < 1e-9, "Theil–Sen slope of a unit ramp should be 1");

const spiked = [1, 2, 3, 4, 5, 6, 7, 80];
const slope = theilSen(spiked);
assert(slope > 0.8 && slope < 1.4, `One spike should not drag Theil–Sen off the ramp, got ${slope}`);

const mk = mannKendall(rising);
assert(mk.p != null && mk.p < 0.05, `Monotone ramp should be significant, p=${mk.p}`);

const flat = [3, 3, 3, 3, 3, 3, 3, 3];
const mkFlat = mannKendall(flat);
assert(mkFlat.s === 0, "Flat series should have S = 0");

assert(acceleration([1, 2, 4, 7, 11]).sign === 1, "Convex ramp should read as accelerating");

const right = [0, 0, 0, 0, 0, 0, 0, 0, 0, 8];
assert(skewness(right) > 0, "A right-tail spike should have positive skew");

const ouSeries = [];
let level = 0;
for (let i = 0; i < 80; i += 1) {
  level = 0.6 * level + Math.sin(i * 0.35) * 0.05;
  ouSeries.push(level);
}
const ou = ouFit(ouSeries);
assert(ou.halfLife != null && ou.halfLife > 0, "Mean-reverting AR(1) should produce a half-life");

const left = [];
const pair = [];
for (let i = 0; i < 60; i += 1) {
  const day = `2026-10-${String((i % 28) + 1).padStart(2, "0")}`;
  const base = 100 + i * 0.2;
  left.push({ t: `d${i}`, v: base * Math.exp(0.02 * Math.sin(i)) });
  pair.push({ t: `d${i}`, v: base });
  void day;
}
const spread = cointegratedSpread(left, pair);
assert(spread.adf?.t != null, "Aligned pair should produce a Dickey–Fuller statistic");

console.log("board-stats ok", {
  slope,
  mkP: Number(mk.p.toFixed(4)),
  halfLife: Number(ou.halfLife.toFixed(2)),
  adf: Number(spread.adf.t.toFixed(2)),
});
