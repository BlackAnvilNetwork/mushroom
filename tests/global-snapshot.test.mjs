import test from "node:test";
import assert from "node:assert/strict";
import { collectGlobalSources } from "../tools/build-global-sources.mjs";
import { hydrateGlobalSnapshot } from "../assets/js/global-snapshot.js";

const adapter = { id: "demo", name: "Demo", categoryId: "world", categoryLabel: "World / Earth",
  kind: "article", url: "https://example.org/", ttlMinutes: 30, delivery: "browser_direct",
  async collect() {
    return [{ title: "News", url: "https://example.org/report", timestamp: "2025-01-01", language: "fr" },
      { title: "No date", url: "https://example.org/undated" }];
  } };
const ids = new Set(["demo"]);

test("partial failure preserves dated supplemental observations without making them live", async () => {
  const initial = await collectGlobalSources([adapter]);
  assert.equal(initial.health[0].count, 1);
  assert.equal(initial.health[0].skipped, 1);
  assert.equal(initial.signals[0].language, "fr");
  assert.equal(initial.signals[0].delivery, "snapshot_json");
  const failed = await collectGlobalSources([{ ...adapter, async collect() { throw new Error("HTTP 403"); } }], initial);
  assert.equal(failed.health[0].status, "degraded");
  assert.equal(failed.health[0].fetchedAt, initial.health[0].fetchedAt);
  assert.deepEqual(failed.signals, initial.signals);
  const health = new Map(), bySource = new Map();
  assert.equal(hydrateGlobalSnapshot(failed, bySource, health, ids), 1);
  assert.equal(health.get("demo").status, "degraded");
  assert.equal(bySource.get("demo")[0].timestamp, "2025-01-01T00:00:00.000Z");
});

test("only enabled sources with a newer successful fetch replace seed rows", async () => {
  const fresh = await collectGlobalSources([adapter]);
  const health = new Map([["demo", { fetchedAt: "2024-01-01" }]]);
  const bySource = new Map([["demo", [{ title: "Earlier seed" }]]]);
  assert.equal(hydrateGlobalSnapshot(fresh, bySource, health, new Set()), 0);
  assert.equal(hydrateGlobalSnapshot(fresh, bySource, health, ids), 1);
  assert.equal(hydrateGlobalSnapshot(fresh, bySource, health, ids), 0);
  health.set("demo", { fetchedAt: "2099-01-01" });
  assert.equal(hydrateGlobalSnapshot(fresh, bySource, health, ids), 0);
  const failed = await collectGlobalSources([{ ...adapter, async collect() { return []; } }]);
  assert.equal(failed.health[0].status, "error");
  assert.equal(hydrateGlobalSnapshot(failed, bySource, health, ids), 0);
  assert.equal(bySource.get("demo")[0].title, "News");
});
