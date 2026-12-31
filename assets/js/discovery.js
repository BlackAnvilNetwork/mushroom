// Load only the selected dataset. Keep the large board directory out of the ranked stream.
const root = "./data/discovery/";
const cache = new Map();
const selected = new Map();
let lookup;
let sort = "recent";

function load(path) {
  if (!cache.has(path)) {
    cache.set(path, fetch(root + path).then(response => {
      if (!response.ok) throw new Error("HTTP " + response.status);
      return response.json();
    }).catch(error => {
      cache.delete(path);
      throw error;
    }));
  }
  return cache.get(path);
}

function expiry(row) {
  const times = [row.metrics?.deadline, row.metrics?.ends_at].filter(Boolean).map(value =>
    Date.parse(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + "T23:59:59Z" : value));
  return Math.min(Infinity, ...times.filter(Number.isFinite));
}

function matches(row, terms) {
  if (!terms.length) return true;
  const text = [row.name, row.title, row.source, row.summary, row.provider, row.vendor, row.slug,
    row.section, row.sourceId, row.url, row.feed, ...(Array.isArray(row.tags) ? row.tags : []), ...Object.values(row.metrics || {})].join(" ").toLowerCase();
  return terms.every(term => text.includes(term));
}

function link(h, url, label) {
  if (!/^https?:\/\//i.test(url)) return label;
  return h("a", { href: url, target: "_blank", rel: "noreferrer" }, label);
}

function table(h, columns, rows) {
  return h("div", { class: "v2-table-scroll v3-exp-table-wrap" }, [
    h("table", { class: "ledger v3-exp-table" }, [
      h("thead", {}, h("tr", {}, columns.map(name => h("th", {}, name)))),
      h("tbody", {}, rows.map(cells => h("tr", {}, cells.map(cell => h("td", {}, cell))))),
    ]),
  ]);
}

async function readBoard(board, update) {
  const request = { board, update, status: "Loading current postings…" };
  lookup = request;
  update();
  try {
    const response = await fetch(board.feed, { signal: AbortSignal.timeout(15000), credentials: "omit" });
    if (!response.ok) throw new Error();
    const data = await response.json();
    const postings = Array.isArray(data) ? data : data.jobs;
    request.rows = postings.filter(job => job.isListed !== false).map(job => ({
      title: job.title || job.text,
      url: job.absolute_url || job.jobUrl || job.hostedUrl,
      location: job.location?.name || job.location || job.categories?.location,
    })).filter(row => row.title && /^https:\/\//i.test(row.url));
    request.status = request.rows.length + " postings returned · " + new Date().toISOString();
  } catch {
    request.status = "Browser access unavailable. Use the employer’s board link.";
  }
  if (lookup === request) request.update();
}

function showBoards(panel, data, ctx) {
  const { h, terms, section, choose, page, update } = ctx;
  const vendor = selected.get(section);
  const rows = data.boards.filter(b => (!vendor || b.vendor === vendor) && matches(b, terms));
  panel.append(choose("Hiring platform", [...new Set(data.boards.map(b => b.vendor))]));
  panel.append(h("p", { class: "meta" }, [
    rows.length.toLocaleString() + " directory entries · Historical board counts from ",
    link(h, data.credits["Dougal Paw"], "Dougal Paw"), " and ",
    link(h, data.credits["LastRound AI"], "LastRound AI"), " · ",
    link(h, data.license, "CC BY 4.0"), " · Combined by platform and board.",
  ]));
  if (lookup) {
    // Search or navigation can remount this desk while a board is loading.
    lookup.update = update;
    const { board, status, rows: jobs } = lookup;
    const query = (lookup.query || "").trim().toLowerCase();
    const filtered = (jobs || []).filter(job => query.split(/\s+/).filter(Boolean).every(term => `${job.title} ${job.location || ""}`.toLowerCase().includes(term)));
    const limit = lookup.limit || 50;
    const input = h("input", { type: "search", value: lookup.query || "", placeholder: "Title or location", "aria-label": "Search current postings" });
    panel.append(h("div", { class: "panel" }, [
      h("button", { class: "chip", onClick: () => { lookup = null; update(); } }, "Close"),
      h("h2", {}, link(h, board.url, board.name + " ↗")), h("p", { role: "status" }, status),
      jobs ? h("form", { onSubmit: event => { event.preventDefault(); lookup.query = input.value; lookup.limit = 50; update(); } }, [input, h("button", { class: "chip", type: "submit" }, "Search postings")]) : null,
      jobs ? h("p", { role: "status" }, `${filtered.length.toLocaleString()} matching current postings · showing ${Math.min(limit, filtered.length).toLocaleString()}`) : null,
      filtered.length ? table(h, ["Current posting", "Location"], filtered.slice(0, limit).map(j => [link(h, j.url, j.title), j.location || "—"])) : jobs ? h("p", {}, "No current postings match.") : null,
      filtered.length > limit ? h("button", { class: "chip", onClick: () => { lookup.limit = limit + 50; update(); } }, "Show 50 more") : null,
      ]));
  }
  panel.append(table(h, ["Employer board", "Platform", "Listed", "Remote", "With pay", "Directory date", "Upstream"], rows.slice(0, page).map(b => [
    link(h, b.url, b.name), b.vendor, b.listed ?? "—", b.remote ?? "—", b.withPay ?? "—", b.asOf,
    [h("button", { class: "chip", onClick: () => readBoard(b, update) }, "Fetch jobs"), " ", link(h, b.feed, "API ↗")],
  ])));
  ctx.more(rows.length);
}

function showForex(panel, data, ctx) {
  const { h, terms, section, select } = ctx;
  const container = panel; panel = h("section", { class: "fx-terminal" }, []); container.append(panel);
  const providers = data.providers.filter(p => p.dates.length);
  const p = providers.find(p => p.id === selected.get(section)) || providers.find(p => p.id === "frankfurter") || providers[0];
  if (!p) throw new Error("No exchange rates");
  const all = [...new Set(Object.values(p.days).flatMap(Object.keys))].sort();
  const base = all.includes(selected.get("currency")) ? selected.get("currency") : p.base;
  panel.append(h("div", { class: "fx-terminal-head" }, [h("strong", {}, "FX / REFERENCE RATES"), h("span", {}, "SNAPSHOT · NOT LIVE"), h("span", {}, p.name + " · BASE " + base)]));
  const currencyNames = typeof Intl.DisplayNames === "function" ? new Intl.DisplayNames(["en"], { type: "currency", fallback: "code" }) : null;
  const currencyName = code => { try { return currencyNames?.of(code) || code; } catch { return code; } };
  const rows = [];
  for (const code of all) {
    if (code === base || !terms.every(t => (base + "/" + code + " " + currencyName(base) + " " + currencyName(code)).toLowerCase().includes(t))) continue;
    // Each leg must be reported by the same provider on the same date.
    const [date, previous] = p.dates.filter(day => p.days[day][base] && p.days[day][code]);
    if (!date) continue;
    const rate = p.days[date][code] / p.days[date][base];
    const change = previous ? 100 * (rate / (p.days[previous][code] / p.days[previous][base]) - 1) : null;
    rows.push([base + "/" + code + " — " + currencyName(code), rate.toLocaleString("en-US", { maximumSignificantDigits: 8 }),
      change === null ? "—" : (change > 0 ? "+" : "") + change.toFixed(3) + "%", date, previous || "—"]);
  }
  const forexSort = selected.get("forexSort") || "pair";
  const compareNumber = (a, b, index, direction) => { const x = Number.parseFloat(a[index].replace(/,/g, "")); const y = Number.parseFloat(b[index].replace(/,/g, "")); return Number.isNaN(x) ? (Number.isNaN(y) ? 0 : 1) : Number.isNaN(y) ? -1 : direction * (x - y); };
  rows.sort((a, b) => (forexSort === "rateAsc" ? compareNumber(a, b, 1, 1) : forexSort === "rateDesc" ? compareNumber(a, b, 1, -1) : forexSort === "changeAsc" ? compareNumber(a, b, 2, 1) : forexSort === "changeDesc" ? compareNumber(a, b, 2, -1) : forexSort === "date" ? b[3].localeCompare(a[3]) : a[0].localeCompare(b[0])) || a[0].localeCompare(b[0]));
  const choose = (key, options, current) => {
    const input = select(key, options, current, value => selected.set(key, value));
    input.className = "v3-rank-select";
    input.setAttribute("aria-label", key === "forexSort" ? "Sort reference pairs" : key === "currency" ? "Base currency" : "Rate provider");
    return input;
  };
  panel.append(h("div", { class: "feed-chips" }, [
    choose(section, providers.map(p => [p.id, p.name]), p.id),
    choose("currency", all.map(code => [code, "Base: " + code + " — " + currencyName(code)]), base),
    choose("forexSort", [["pair", "Pair A–Z"], ["rateAsc", "Rate: low to high"], ["rateDesc", "Rate: high to low"], ["changeAsc", "Change: low to high"], ["changeDesc", "Change: high to low"], ["date", "Newest rate date"]], forexSort),
    link(h, p.url, "Source ↗"),
  ]));
  panel.append(h("p", { class: "meta" }, "Reference rates, not live quotes. Search above by currency code or name. Change compares the rate date with the prior available date from the same provider."));
panel.append(h("p", { class: "meta", role: "status" }, rows.length + " reference pairs · " + p.status + " · fetched " + p.fetchedAt));
  panel.append(table(h, ["Pair and currency", "Units per " + base, "Change vs prior", "Rate date", "Prior date"], rows));
}

function showRecords(panel, datasets, ctx) {
  const { h, section, page, terms, choose, select } = ctx;
  const signals = datasets.flatMap(data => data.signals);
  const filter = selected.get(section);
  const fields = section === "hackathons" ? [["status", "Status"], ["location", "Location"]] : ["bounties", "airdrops"].includes(section) ? [["status", "Status"]] : [];
  const facetValue = (row, key) => String(row.metrics?.[key] ?? "").trim() || "(unknown)";
  const rows = [];
  const seen = new Set();
  for (const row of signals) {
    if (filter && row.source !== filter || !matches(row, terms)) continue;
    if (fields.some(([key]) => selected.get(section + ":" + key) && selected.get(section + ":" + key) !== facetValue(row, key))) continue;
    if (expiry(row) <= Date.now() || seen.has(row.url)) continue;
    rows.push(row);
    seen.add(row.url);
  }
  rows.sort((a, b) => (sort === "closing" && expiry(a) - expiry(b)) || Date.parse(b.timestamp) - Date.parse(a.timestamp));
  const controls = [choose("Source", [...new Set(signals.map(row => row.source))].sort())];
  for (const [key, label] of fields) {
    const values = [...new Set(signals.map(row => facetValue(row, key)))].sort((a, b) => a.localeCompare(b));
    const choice = select(label, [["", "All " + label], ...values.map(value => [value, value])], selected.get(section + ":" + key) || "", value => selected.set(section + ":" + key, value));
    choice.className = "v3-rank-select";
    choice.setAttribute("aria-label", label);
    controls.push(choice);
  }
  if (section !== "trends") {
    const order = select("Sort", [["recent", "Most recent"], ["closing", "Closing first"]], sort, value => { sort = value; });
    order.className = "v3-rank-select";
    controls.push(order);
  }
  panel.append(h("div", { class: "feed-chips" }, controls));
  panel.append(h("p", { role: "status", class: "meta" }, rows.length.toLocaleString() + " matching records · snapshots"));
  const health = new Map(datasets.flatMap(d => d.health).map(row => [row.sourceId, row]));
  panel.append(h("div", { class: "grid v3-exp-grid" }, rows.slice(0, page).map(row => {
    const source = health.get(row.sourceId);
    const basis = row.metrics?.time_basis || "Dated";
    const m = row.metrics || {};
    const d = m.deadline || m.ends_at;
    const deadline = d && /(?:Z|[+-]\d\d:\d\d)$/i.test(d) && Number.isFinite(Date.parse(d)) ? new Date(d).toLocaleString("en", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" }) + " UTC" : d;
    const facts = [["Reported status", m.status], ["Location", m.location], ["Sponsor", m.sponsor], ["Deadline", deadline], ["Listed reward (unverified)", m.reward != null ? [m.reward, m.currency].filter(v => v != null && v !== "").join(" ") : null], ["Verification", section === "airdrops" && m.verified !== true ? "Eligibility and payout unverified" : null]].filter(([, value]) => value != null && value !== "");
    return h("article", { class: "card v3-exp-card", style: "cursor:auto;overflow-wrap:anywhere" }, [
      h("span", { class: "meta" }, row.source + " · " + basis + " " + row.timestamp.slice(0, 10)),
      h("h3", {}, link(h, row.url, row.title)),
      ...facts.map(([label, value]) => h("p", { class: "meta" }, [h("strong", {}, label + ": "), String(value)])),
      h("p", { class: "v3-exp-copy" }, row.summary),
      h("footer", {}, [h("span", { class: "meta" }, (source?.status || "snapshot") + " · " + row.fetchedAt.slice(0, 16) + "Z"),
        link(h, row.url, "Source ↗")]),
    ]);
  })));
  ctx.more(rows.length);
}
function showTrends(panel, datasets, ctx) {
  const { h, page, terms, choose, select } = ctx;
  const signals = datasets.flatMap(data => data.signals);
  const source = selected.get("trends");
  const tag = selected.get("trends:tag") || "";
  const tags = [...new Set(signals.flatMap(row => Array.isArray(row.tags) ? row.tags : []).filter(Boolean).map(String))].sort((a, b) => a.localeCompare(b));
  const tagSelect = select("Reported tag", [["", "All reported tags"], ...tags.map(value => [value, value])], tag, value => selected.set("trends:tag", value));
  tagSelect.className = "v3-rank-select";
  tagSelect.setAttribute("aria-label", "Reported tag");
  panel.append(h("div", { class: "feed-chips" }, [choose("Source", [...new Set(signals.map(row => row.source).filter(Boolean))].sort()), tagSelect]));
  const seen = new Set();
  const rows = signals.filter(row => {
    const key = (row.sourceId || row.source || "") + "\n" + row.url;
    if ((source && row.source !== source) || (tag && !(Array.isArray(row.tags) ? row.tags : []).some(value => String(value) === tag)) || !matches(row, terms) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const rank = row => {
    const n = Number(row.metrics?.rank);
    return row.metrics?.rank != null && Number.isFinite(n) && n > 0 ? n : Infinity;
  };
  rows.sort((a, b) => String(a.source || "").localeCompare(String(b.source || "")) || rank(a) - rank(b) || (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0));
  panel.append(h("p", { class: "meta", role: "status" }, rows.length.toLocaleString() + " matching records · snapshots"));
  panel.append(h("p", { class: "meta" }, "Grouped by source. Ranks are reported within each source and are not comparable across charts. Fetched times are snapshot times, not live updates."));
  const groups = new Map();
  for (const row of rows.slice(0, page)) {
    const name = row.source || "Unknown source";
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(row);
  }
  for (const [name, list] of groups) {
    panel.append(h("section", { class: "card", style: "margin:12px 0;padding:16px;overflow-wrap:anywhere" }, [
      h("h3", {}, name),
      ...list.map(row => h("article", { style: "display:grid;grid-template-columns:70px minmax(0,1fr);gap:12px;padding:12px 0;border-top:1px solid currentColor" }, [
        h("strong", { style: "font-size:1.1em" }, rank(row) === Infinity ? "Unranked" : "#" + rank(row)),
        h("div", {}, [
          link(h, row.url, row.title),
          h("p", { class: "v3-exp-copy" }, row.summary || ""),
          h("p", { class: "meta" }, "Snapshot fetched: " + (row.fetchedAt ? row.fetchedAt.slice(0, 16).replace("T", " ") + " UTC" : "unknown"))
          ])
        ]))
      ]));
  }
  ctx.more(rows.length);
}

export async function mountDiscovery(panel, ctx) {
  const { h, section, select, update, page } = ctx;
  ctx.choose = (label, values) => {
    const options = [["", "All · " + label], ...values.map(v => [v, v])];
    const input = select(label, options, selected.get(section) || "", value => selected.set(section, value));
    input.className = "v3-rank-select";
    input.setAttribute("aria-label", label);
    return input;
  };
  ctx.more = count => {
    if (!count) panel.append(h("p", { class: "empty" }, "No results. Change the search or filters."));
    if (count > page) panel.append(h("button", { class: "load-more", onClick: ctx.showMore }, "Show more · " + (count - page) + " left"));
  };
  try {
    const index = await load("index.json");
    const datasets = section === "feeds" ? [] : await Promise.all(index.paths[section].map(load));
    if (!panel.isConnected) return;
    panel.replaceChildren();
    if (section === "employers") return showBoards(panel, datasets[0], ctx);
    if (section === "forex") return showForex(panel, datasets[0], ctx);
    if (section === "trends") return showTrends(panel, datasets, ctx);
    if (section === "feeds") {
      const filter = selected.get(section);
      const rows = index.feeds.filter(r => (!filter || r.section === filter) && (!selected.get("feeds:provider") || (r.provider || "Unknown") === selected.get("feeds:provider")) && (!selected.get("feeds:status") || (r.status || "Unknown") === selected.get("feeds:status")) && matches(r, ctx.terms));
      panel.append(ctx.choose("Category", [...new Set(index.feeds.map(r => r.section))]));
      for (const [key, label] of [["provider", "Provider"], ["status", "Status"]]) {
        const values = [...new Set(index.feeds.map(r => r[key] || "Unknown"))].sort();
        const input = select(label, [["", "All " + label], ...values.map(v => [v, v])], selected.get("feeds:" + key) || "", v => selected.set("feeds:" + key, v));
        input.className = "v3-rank-select";
        input.setAttribute("aria-label", label);
        panel.append(input);
      }
      const order = selected.get("feeds:order") || "default";
      if (order === "recent") rows.sort((a, b) => (Date.parse(b.fetchedAt) || 0) - (Date.parse(a.fetchedAt) || 0));
      const orderInput = select("Sort", [["default", "Default order"], ["recent", "Last fetch: newest"]], order, v => selected.set("feeds:order", v));
      orderInput.className = "v3-rank-select";
      orderInput.setAttribute("aria-label", "Sort feeds");
      panel.append(orderInput);
      panel.append(h("p", { class: "meta" }, "Search above covers feed name, provider and category. Status and last fetch are reported telemetry, not a live guarantee; a dash means no fetch time is reported."));
      const providers = new Set(rows.map(r => r.provider));
      panel.append(h("p", { class: "meta" }, rows.length + " configured feeds · " + providers.size + " providers and platforms"));
      panel.append(table(h, ["Feed", "Category", "Provider", "Status", "Last fetch (UTC)"], rows.slice(0, page).map(r => [
        link(h, r.url, r.name), r.section, r.provider, r.status, r.fetchedAt?.slice(0, 16) || "—",
      ])));
      ctx.more(rows.length);
      return;
    }
    showRecords(panel, datasets, ctx);
  } catch {
    if (!panel.isConnected) return;
    cache.clear();
    panel.replaceChildren(h("p", { role: "alert" }, "Dataset unavailable."), h("button", { class: "chip", onClick: update }, "Retry"));
  }
}
