/** Deep now tab: topic pills, corpus cards, searchable bulk catalog. */

import { extractBulkContext, loadBulkIndex } from "./bulk-live.js";
import { ensureDeepAgentsStyles } from "./agents-panel.js";

let catalogCache = null;

function fmtWhen(iso) {
  if (!iso) return "unknown";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso).slice(0, 16).replace("T", " ");
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function fmtCount(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return "";
  if (number >= 1e12) return `${(number / 1e12).toFixed(2)}T`;
  if (number >= 1e9) return `${(number / 1e9).toFixed(2)}B`;
  if (number >= 1e6) return `${(number / 1e6).toFixed(1)}M`;
  return number.toLocaleString("en-US");
}

function buildCatalog(h, bulkIndex) {
  const datasets = bulkIndex?.datasets || [];
  const total = fmtCount(bulkIndex?.total_estimated_records);
  const section = h("section", { class: "panel da-catalog" }, [
    h("h2", {}, "Bulk dataset catalog"),
    h(
      "p",
      { class: "muted" },
      datasets.length
        ? `${datasets.length} corpora${bulkIndex?.generated_at ? ` · catalog ${fmtWhen(bulkIndex.generated_at)}` : ""}${total ? ` · ${total} estimated records` : ""}. These are not mirrored here. Each row is a query target.`
        : "Catalog is still loading.",
    ),
  ]);
  if (!datasets.length) return section;
  const input = h("input", {
    type: "search",
    class: "da-catalog-search",
    placeholder: "Search corpora, units, or query hints",
    "aria-label": "Search the bulk dataset catalog",
  });
  const meta = h("p", { class: "da-catalog-count muted" }, `${datasets.length} shown`);
  const list = h("div", { class: "da-catalog-list" });
  for (const dataset of datasets) {
    const count = fmtCount(dataset.estimated_records);
    const blob = `${dataset.name || ""} ${dataset.unit || ""} ${dataset.cadence || ""} ${dataset.agent_query_hint || ""} ${dataset.estimate || ""} ${dataset.measured || ""}`.toLowerCase();
    list.append(
      h("article", { class: "da-catalog-row", dataset: { blob } }, [
        h("header", {}, [
          h("a", { href: dataset.url, target: "_blank", rel: "noreferrer" }, dataset.name || dataset.url),
          h("b", {}, count ? `${count} ${dataset.unit || "records"}` : "linked"),
        ]),
        h(
          "p",
          {},
          [dataset.cadence, dataset.confidence ? `${dataset.confidence} confidence` : "", dataset.access || ""]
            .filter(Boolean)
            .join(" · "),
        ),
        dataset.agent_query_hint ? h("small", {}, dataset.agent_query_hint) : null,
      ]),
    );
  }
  input.addEventListener("input", () => {
    const query = input.value.trim().toLowerCase();
    let shown = 0;
    for (const row of list.children) {
      const ok = !query || (row.dataset.blob || "").includes(query);
      row.hidden = !ok;
      if (ok) shown += 1;
    }
    meta.textContent = `${shown} of ${datasets.length} shown`;
  });
  section.append(input, meta, list);
  return section;
}

function renderCatalog(h, bulkIndex) {
  const data = bulkIndex?.datasets?.length ? bulkIndex : catalogCache;
  if (data?.datasets?.length) {
    catalogCache = data;
    return buildCatalog(h, data);
  }
  const section = h("section", { class: "panel da-catalog" }, [
    h("h2", {}, "Bulk dataset catalog"),
    h("p", { class: "muted" }, "Catalog is still loading."),
  ]);
  loadBulkIndex().then((index) => {
    if (index?.datasets?.length) {
      catalogCache = index;
      if (section.isConnected) section.replaceWith(buildCatalog(h, index));
      return;
    }
    const note = section.querySelector("p");
    if (note) note.textContent = "Bulk catalog could not be loaded.";
  });
  return section;
}

export function renderDeepNow({ h, digest, signals, bulkLive, bulkIndex, loading, error, onRefresh, onQuery }) {
  ensureDeepAgentsStyles();
  const ctx = bulkLive?.ctx || extractBulkContext(digest, signals);
  const desks = bulkLive?.desks || [];
  const wrap = h("div", { class: "view da-root" });
  const active = (ctx.suggestions || []).find((row) => row.query.toLowerCase() === String(ctx.query || "").toLowerCase());

  wrap.append(
    h("div", { class: "view-head" }, [
      h("h1", {}, "Deep archives · now"),
      h(
        "p",
        {},
        "Each desk reads the live edge or the committed snapshot of a bulk corpus for one topic: the top clustered story in this window, another pill, or a query you type.",
      ),
    ]),
  );

  const pills = h("div", { class: "da-pills", role: "list" });
  for (const suggestion of ctx.suggestions || []) {
    const on = !ctx.custom && suggestion.query.toLowerCase() === String(ctx.query || "").toLowerCase();
    pills.append(
      h(
        "button",
        {
          type: "button",
          class: on ? "da-pill is-on" : "da-pill",
          "aria-pressed": on ? "true" : "false",
          disabled: loading ? "disabled" : null,
          onClick: () => {
            input.blur();
            onQuery(suggestion.query);
          },
        },
        suggestion.label,
      ),
    );
  }

  const input = h("input", {
    type: "search",
    class: "da-query",
    value: ctx.custom ? ctx.query : "",
    placeholder: "Type a topic and re-query",
    "aria-label": "Custom deep archive query",
  });
  const form = h(
    "form",
    {
      class: "da-query-form",
      onSubmit: (event) => {
        event.preventDefault();
        const value = input.value.trim();
        input.blur();
        if (value) onQuery(value);
      },
    },
    [
      input,
      h("button", { type: "submit", disabled: loading ? "disabled" : null }, "Re-query"),
      ctx.custom
        ? h(
            "button",
            {
              type: "button",
              disabled: loading ? "disabled" : null,
              onClick: () => {
                input.blur();
                onQuery("");
              },
            },
            "Use top story",
          )
        : null,
    ],
  );

  wrap.append(
    h("section", { class: "bulk-hero bulk-now-hero" }, [
      h("p", { class: "kicker" }, ctx.custom ? "Custom query" : "Topic from this window"),
      h("p", { class: "bulk-query" }, ctx.query || "—"),
      h(
        "p",
        { class: "muted da-story" },
        ctx.custom
          ? "Panels re-query against this text."
          : active?.detail || "Waiting on a clustered story.",
      ),
      h(
        "p",
        { class: "muted" },
        ctx.window ? `GDELT window ${ctx.window}` : "Waiting on a GDELT window id",
      ),
      pills,
      form,
      h("div", { class: "bulk-toolbar" }, [
        h(
          "button",
          {
            type: "button",
            disabled: loading ? "disabled" : null,
            onClick: () => onRefresh(),
          },
          loading ? "Querying corpora…" : "Refresh live slices",
        ),
        bulkLive?.fetchedAt
          ? h("span", { class: "muted" }, `Fetched ${fmtWhen(bulkLive.fetchedAt)}`)
          : h("span", { class: "muted" }, "Open this tab to pull live hits"),
      ]),
      error ? h("p", { class: "danger" }, error) : null,
    ]),
  );

  if (!desks.length && loading) {
    wrap.append(h("p", { class: "muted" }, "Pulling OpenAlex, Crossref, Wikipedia, Treasury, and the rest against this topic…"));
  }

  const grid = h("div", { class: "bulk-now-grid" });
  for (const desk of desks) {
    const list = h("ul", { class: "bulk-hits" });
    if (!desk.hits?.length) {
      list.append(h("li", { class: "da-empty" }, desk.notice || "No rows for this topic."));
    } else {
      for (const row of desk.hits.slice(0, 7)) {
        list.append(
          h("li", {}, [
            row.badge ? h("em", { class: "da-badge" }, row.badge) : null,
            h("a", { href: row.url || "#", target: "_blank", rel: "noreferrer" }, row.title),
            row.why ? h("span", {}, row.why) : null,
            row.meta ? h("small", { class: "muted" }, row.meta) : null,
          ]),
        );
      }
    }
    const measured = [
      desk.recordsLabel,
      `${desk.inPull || 0} measured rows in this pull`,
      desk.updatedAt ? `updated ${fmtWhen(desk.updatedAt)}` : "",
      desk.provenance || "",
    ]
      .filter(Boolean)
      .join(" · ");
    grid.append(
      h("article", { class: "bulk-now" }, [
        h("header", {}, [
          h("p", { class: "kicker" }, desk.cadence),
          h("h2", {}, desk.name),
          h("p", { class: "da-meta" }, measured),
          h("p", { class: "bulk-action" }, desk.action),
          desk.notice && desk.hits?.length ? h("p", { class: "da-note" }, desk.notice) : null,
        ]),
        list,
        h("footer", { class: "bulk-now-foot" }, [
          h("a", { href: desk.endpoint, target: "_blank", rel: "noreferrer" }, desk.externalSearch ? "Open topic search" : "Open live endpoint"),
          desk.matchCount != null ? h("span", { class: "muted" }, `${Number(desk.matchCount).toLocaleString("en-US")} indexed hits`) : null,
        ]),
      ]),
    );
  }
  wrap.append(grid);
  wrap.append(renderCatalog(h, bulkIndex));
  return wrap;
}
