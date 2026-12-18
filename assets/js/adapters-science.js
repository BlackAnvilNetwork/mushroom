/** Science / bio / geo / macro adapters: CORS-open sources cataloged in data/sources-catalog.json, browser-direct. */

import { clip, fetchJson, fmtUsd } from "./util.js";

const P = {
  business: ["business", "Business"],
  tech: ["tech", "Tech / AI"],
  markets: ["markets", "Markets / Crypto"],
  trending: ["trending", "Trending"],
  world: ["world", "World / Earth"],
  jobs: ["jobs", "Jobs"],
};

function adapter(spec) {
  const [categoryId, categoryLabel] = P[spec.pillar];
  return {
    ttlMinutes: 15,
    kind: "article",
    delivery: "browser_direct",
    priority: 2,
    license: "",
    ...spec,
    categoryId,
    categoryLabel,
  };
}

function num(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function mk(o) {
  const title = clip(o.title ?? "", 200);
  const summary = clip(o.summary || title, 280);
  const out = {
    title,
    summary,
    soundByte: clip(o.sound || o.soundByte || summary, 180),
    url: o.url || "",
    timestamp: o.timestamp ?? new Date().toISOString(),
    tags: (o.tags || []).filter(Boolean),
    kind: o.kind || "article",
    key: String(o.key ?? o.url ?? title),
  };
  if (o.metrics) out.metrics = o.metrics;
  if (o.geo) out.geo = o.geo;
  return out;
}

function api(spec) {
  const { map, fetchOptions, ...rest } = spec;
  return adapter({
    async collect() {
      const data = await fetchJson(this.url, fetchOptions);
      const rows = (await map.call(this, data)) || [];
      return rows.map((row) => mk({ kind: this.kind, ...row }));
    },
    ...rest,
  });
}

function list(value) {
  return Array.isArray(value) ? value : [];
}

function greenhouse(board, name) {
  return api({
    id: `greenhouse_${board}`,
    name: `Greenhouse: ${name}`,
    pillar: "jobs",
    kind: "job",
    priority: 3,
    url: `https://boards-api.greenhouse.io/v1/boards/${board}/jobs`,
    map(json) {
      return list(json.jobs)
        .filter((job) => job.title && job.absolute_url)
        .sort((a, b) => Date.parse(b.first_published || b.updated_at) - Date.parse(a.first_published || a.updated_at))
        .slice(0, 12)
        .map((job) => {
          const place = job.location?.name || "";
          return {
            title: `${job.title} · ${name}`,
            summary: [place, `${list(json.jobs).length} open roles at ${name}`].filter(Boolean).join(" · "),
            sound: `${name} is hiring ${job.title}${place ? ` in ${place}` : ""}.`,
            url: job.absolute_url,
            timestamp: job.first_published || job.updated_at,
            tags: ["greenhouse", board, "hiring"],
            kind: "job",
            key: String(job.id),
          };
        });
    },
  });
}

function worldBankSeries({ id, name, url, indicator, label, fmt, tag }) {
  return api({
    id,
    name,
    pillar: "business",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    url,
    map(json) {
      return (Array.isArray(json) ? list(json[1]) : [])
        .filter((row) => row.value != null)
        .slice(0, 8)
        .map((row) => ({
          title: `${row.country?.value} ${label} ${fmt(row.value)} (${row.date})`,
          summary: `World Bank ${label.toLowerCase()} for ${row.country?.value}, ${row.date}: ${fmt(row.value)}.`,
          sound: `${row.country?.value} ${label.toLowerCase()} was ${fmt(row.value)} in ${row.date}.`,
          url: `https://data.worldbank.org/indicator/${indicator}?locations=${row.country?.id || ""}`,
          timestamp: `${row.date}-12-31`,
          tags: ["worldbank", tag, row.country?.id],
          kind: "metric",
          metrics: { value: num(row.value) },
          key: `${row.countryiso3code || row.country?.id}-${indicator}-${row.date}`,
        }));
    },
  });
}

const compactInt = (value) => Math.round(Number(value)).toLocaleString("en-US");

export const SCIENCE_ADAPTERS = [
  /* ---------- Chemistry / biology (tech pillar) ---------- */
  api({
    id: "chembl_sample",
    name: "ChEMBL molecule sample",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    license: "CC BY-SA 3.0",
    url: "https://www.ebi.ac.uk/chembl/api/data/molecule.json?limit=10",
    map(json) {
      return list(json.molecules).map((m) => {
        const name = m.pref_name || m.molecule_chembl_id;
        const props = m.molecule_properties || {};
        const phase = m.max_phase != null ? `max phase ${m.max_phase}` : "preclinical";
        return {
          title: name === m.molecule_chembl_id ? `ChEMBL molecule ${name}` : `${name} (${m.molecule_chembl_id})`,
          summary: [m.molecule_type, phase, props.full_molformula, props.full_mwt ? `MW ${props.full_mwt}` : null].filter(Boolean).join(" · "),
          sound: `ChEMBL molecule ${name}: ${phase}.`,
          url: `https://www.ebi.ac.uk/chembl/compound_report_card/${m.molecule_chembl_id}/`,
          tags: ["chembl", "chemistry", "drug-discovery"],
          kind: "metric",
          key: m.molecule_chembl_id,
        };
      });
    },
  }),
  api({
    id: "chembl_targets",
    name: "ChEMBL target sample",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    license: "CC BY-SA 3.0",
    url: "https://www.ebi.ac.uk/chembl/api/data/target.json?limit=10",
    map(json) {
      return list(json.targets).map((t) => ({
        title: `${t.pref_name || t.target_chembl_id} (${t.target_chembl_id})`,
        summary: [t.target_type, t.organism, `${list(t.target_components).length} component(s)`].filter(Boolean).join(" · "),
        sound: `ChEMBL target ${t.pref_name || t.target_chembl_id} in ${t.organism || "unknown organism"}.`,
        url: `https://www.ebi.ac.uk/chembl/target_report_card/${t.target_chembl_id}/`,
        tags: ["chembl", "drug-target", t.organism],
        kind: "metric",
        key: t.target_chembl_id,
      }));
    },
  }),
  api({
    id: "uniprot_sample",
    name: "UniProtKB reviewed sample",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    license: "CC BY 4.0",
    url: "https://rest.uniprot.org/uniprotkb/search?query=reviewed:true&size=10&format=json",
    map(json) {
      return list(json.results).map((r) => {
        const protein = r.proteinDescription?.recommendedName?.fullName?.value || r.proteinDescription?.submissionNames?.[0]?.fullName?.value || r.uniProtkbId;
        const gene = r.genes?.[0]?.geneName?.value;
        const organism = r.organism?.scientificName;
        return {
          title: `${protein}${gene ? ` (${gene})` : ""}`,
          summary: [r.primaryAccession, organism, r.proteinExistence?.replace(/^\d+:\s*/, ""), r.annotationScore != null ? `annotation score ${r.annotationScore}` : null]
            .filter(Boolean)
            .join(" · "),
          sound: `UniProt entry ${r.primaryAccession}: ${protein}${organism ? ` from ${organism}` : ""}.`,
          url: `https://www.uniprot.org/uniprotkb/${r.primaryAccession}/entry`,
          timestamp: r.entryAudit?.lastAnnotationUpdateDate,
          tags: ["uniprot", "protein", gene],
          kind: "metric",
          key: r.primaryAccession,
        };
      });
    },
  }),
  api({
    id: "alphafold_egfr",
    name: "AlphaFold DB: EGFR (P00533)",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    license: "CC BY 4.0",
    url: "https://alphafold.ebi.ac.uk/api/prediction/P00533",
    map(json) {
      return list(json).map((p) => ({
        title: `AlphaFold ${p.modelEntityId || "P00533"}: ${p.uniprotDescription || "EGFR"}`,
        summary: `Mean pLDDT ${p.globalMetricValue} · ${Math.round((p.fractionPlddtVeryHigh || 0) * 100)}% very high confidence · model v${p.latestVersion}.`,
        sound: `AlphaFold's EGFR model has a mean pLDDT of ${p.globalMetricValue}.`,
        url: `https://alphafold.ebi.ac.uk/entry/${p.uniprotAccession || "P00533"}`,
        timestamp: p.modelCreatedDate,
        tags: ["alphafold", "protein-structure", "egfr"],
        kind: "metric",
        metrics: { plddt: num(p.globalMetricValue), latest_version: num(p.latestVersion) },
        key: p.modelEntityId || "P00533",
      }));
    },
  }),
  api({
    id: "pubchem_aspirin",
    name: "PubChem: aspirin",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    license: "public domain",
    url: "https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/aspirin/property/MolecularFormula,MolecularWeight,CanonicalSMILES,IUPACName/JSON",
    map(json) {
      return list(json.PropertyTable?.Properties).map((p) => ({
        title: `Aspirin · ${p.MolecularFormula} (CID ${p.CID})`,
        summary: `${p.IUPACName || "aspirin"} · MW ${p.MolecularWeight} · SMILES ${p.CanonicalSMILES || p.ConnectivitySMILES || "n/a"}.`,
        sound: `Aspirin is ${p.MolecularFormula} with molecular weight ${p.MolecularWeight}.`,
        url: `https://pubchem.ncbi.nlm.nih.gov/compound/${p.CID}`,
        tags: ["pubchem", "chemistry", "aspirin"],
        kind: "metric",
        key: String(p.CID),
      }));
    },
  }),
  api({
    id: "pubchem_caffeine_syn",
    name: "PubChem: caffeine synonyms",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    license: "public domain",
    url: "https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/caffeine/synonyms/JSON",
    map(json) {
      return list(json.InformationList?.Information).map((info) => {
        const synonyms = list(info.Synonym);
        return {
          title: `Caffeine has ${synonyms.length} known synonyms (CID ${info.CID})`,
          summary: clip(synonyms.slice(0, 12).join(", "), 280),
          sound: `PubChem lists ${synonyms.length} names for caffeine.`,
          url: `https://pubchem.ncbi.nlm.nih.gov/compound/${info.CID}`,
          tags: ["pubchem", "chemistry", "caffeine"],
          kind: "metric",
          metrics: { synonyms: synonyms.length },
          key: String(info.CID),
        };
      });
    },
  }),
  api({
    id: "ensembl_species",
    name: "Ensembl species list",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    license: "Ensembl terms",
    url: "https://rest.ensembl.org/info/species?content-type=application/json",
    map(json) {
      const species = list(json.species);
      return [...species]
        .sort((a, b) => Number(b.release || 0) - Number(a.release || 0) || String(a.display_name).localeCompare(String(b.display_name)))
        .slice(0, 12)
        .map((s) => ({
          title: s.common_name && s.common_name !== s.display_name ? `${s.display_name || s.name} (${s.common_name})` : s.display_name || s.name,
          summary: `${s.division || "Ensembl"} · assembly ${s.assembly || "n/a"} · release ${s.release} · taxon ${s.taxon_id} · ${species.length} species in Ensembl.`,
          sound: `Ensembl release ${s.release} covers ${species.length} species.`,
          url: `https://www.ensembl.org/${s.name}/Info/Index`,
          tags: ["ensembl", "genomics", s.division],
          kind: "metric",
          metrics: { species_total: species.length },
          key: s.name,
        }));
    },
  }),
  api({
    id: "ensembl_brca2",
    name: "Ensembl lookup: BRCA2",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    license: "Ensembl terms",
    url: "https://rest.ensembl.org/lookup/symbol/homo_sapiens/BRCA2?content-type=application/json",
    map(g) {
      if (!g?.id) return [];
      return [
        {
          title: `${g.display_name} gene · ${g.id}`,
          summary: `${g.description || g.biotype} · chr${g.seq_region_name}:${g.start}-${g.end} (${g.strand > 0 ? "+" : "-"}) · ${g.assembly_name} · canonical ${g.canonical_transcript}.`,
          sound: `${g.display_name} sits on chromosome ${g.seq_region_name} in ${g.assembly_name}.`,
          url: `https://www.ensembl.org/Homo_sapiens/Gene/Summary?g=${g.id}`,
          tags: ["ensembl", "genomics", "brca2"],
          kind: "metric",
          metrics: { start: num(g.start), end: num(g.end) },
          key: g.id,
        },
      ];
    },
  }),
  api({
    id: "reactome_human",
    name: "Reactome top-level human pathways",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    license: "CC0",
    url: "https://reactome.org/ContentService/data/pathways/top/9606",
    map(json) {
      return list(json).map((p) => ({
        title: p.displayName,
        summary: `Top-level Reactome pathway ${p.stId} · ${p.speciesName || "Homo sapiens"} · last updated ${p.lastUpdatedDate || p.releaseDate || "n/a"}${p.hasDiagram ? " · has diagram" : ""}.`,
        sound: `Reactome top-level human pathway: ${p.displayName}.`,
        url: `https://reactome.org/PathwayBrowser/#/${p.stId}`,
        timestamp: p.lastUpdatedDate || p.releaseDate,
        tags: ["reactome", "pathway", "biology"],
        kind: "metric",
        key: p.stId,
      }));
    },
  }),
  api({
    id: "string_tp53",
    name: "STRING partners of TP53",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    license: "CC BY 4.0",
    url: "https://string-db.org/api/json/interaction_partners?identifiers=TP53&species=9606&limit=25",
    map(json) {
      return list(json)
        .sort((a, b) => (b.score || 0) - (a.score || 0))
        .map((r) => ({
          title: `${r.preferredName_A} ↔ ${r.preferredName_B}`,
          summary: `STRING combined score ${r.score} · experimental ${r.escore} · database ${r.dscore} · text-mining ${r.tscore}.`,
          sound: `${r.preferredName_A} interacts with ${r.preferredName_B} (STRING score ${r.score}).`,
          url: `https://string-db.org/network/${r.stringId_A}`,
          tags: ["string-db", "protein-interaction", "tp53"],
          kind: "metric",
          metrics: { score: num(r.score) },
          key: `${r.stringId_A}-${r.stringId_B}`,
        }));
    },
  }),
  api({
    id: "rcsb_entry_count",
    name: "RCSB PDB entries",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    license: "CC0",
    url: "https://search.rcsb.org/rcsbsearch/v2/query?json=%7B%22query%22%3A%7B%22type%22%3A%22terminal%22%2C%22service%22%3A%22text%22%2C%22parameters%22%3A%7B%22attribute%22%3A%22exptl.method%22%2C%22operator%22%3A%22exists%22%7D%7D%2C%22return_type%22%3A%22entry%22%2C%22request_options%22%3A%7B%22paginate%22%3A%7B%22start%22%3A0%2C%22rows%22%3A10%7D%7D%7D",
    map(json) {
      const total = num(json.total_count);
      if (total == null) return [];
      return [
        {
          title: `RCSB PDB holds ${compactInt(total)} structures`,
          summary: `Protein Data Bank entries with an experimental method: ${compactInt(total)}. Sample IDs: ${list(json.result_set)
            .slice(0, 6)
            .map((r) => r.identifier)
            .join(", ")}.`,
          sound: `The Protein Data Bank now holds ${compactInt(total)} structures.`,
          url: "https://www.rcsb.org/",
          tags: ["rcsb", "pdb", "structural-biology"],
          kind: "metric",
          metrics: { entries: total },
          key: `rcsb-total-${new Date().toISOString().slice(0, 10)}`,
        },
      ];
    },
  }),
  api({
    id: "openalex_topics",
    name: "OpenAlex topics",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 60,
    license: "CC0",
    url: "https://api.openalex.org/topics?per-page=25",
    map(json) {
      return list(json.results).map((t) => ({
        title: t.display_name,
        summary: `${t.subfield?.display_name || ""}${t.field?.display_name ? ` · ${t.field.display_name}` : ""} · ${compactInt(t.works_count || 0)} works · ${compactInt(t.cited_by_count || 0)} citations. ${clip(t.description || "", 140)}`,
        sound: `OpenAlex topic ${t.display_name} spans ${compactInt(t.works_count || 0)} works.`,
        url: String(t.id || "https://openalex.org/topics"),
        timestamp: t.updated_date,
        tags: ["openalex", "research", t.domain?.display_name],
        kind: "metric",
        metrics: { works: num(t.works_count), citations: num(t.cited_by_count) },
        key: t.id,
      }));
    },
  }),
  api({
    id: "peeringdb_ix",
    name: "PeeringDB internet exchanges",
    pillar: "tech",
    kind: "metric",
    priority: 3,
    ttlMinutes: 60,
    license: "CC0 / PeeringDB AUP",
    url: "https://www.peeringdb.com/api/ix?limit=50",
    map(json) {
      return list(json.data).map((ix) => ({
        title: ix.name_long || ix.name,
        summary: [ix.city, ix.country, ix.region_continent, ix.media, ix.proto_ipv6 ? "IPv6" : null].filter(Boolean).join(" · "),
        sound: `${ix.name} is an internet exchange in ${ix.city || ix.country}.`,
        url: `https://www.peeringdb.com/ix/${ix.id}`,
        timestamp: ix.updated || ix.created,
        tags: ["peeringdb", "internet-exchange", ix.country],
        kind: "metric",
        key: String(ix.id),
      }));
    },
  }),

  /* ---------- Biodiversity / health / earth (world pillar) ---------- */
  api({
    id: "gbif_species_sample",
    name: "GBIF species: Amanita",
    pillar: "world",
    kind: "metric",
    priority: 3,
    ttlMinutes: 60,
    license: "CC0/CC BY per dataset",
    url: "https://api.gbif.org/v1/species/search?limit=20&q=Amanita",
    map(json) {
      return list(json.results).map((s) => ({
        title: `${s.scientificName}${s.rank ? ` · ${String(s.rank).toLowerCase()}` : ""}`,
        summary: [s.kingdom, s.phylum, s.class, s.order, s.family].filter(Boolean).join(" › ") + ` · ${s.taxonomicStatus || "n/a"}.`,
        sound: `GBIF lists ${s.scientificName} (${String(s.rank || "taxon").toLowerCase()}) in ${s.kingdom || "life"}.`,
        url: `https://www.gbif.org/species/${s.nubKey || s.key}`,
        tags: ["gbif", "taxonomy", "fungi", s.family],
        kind: "metric",
        key: String(s.key),
      }));
    },
  }),
  api({
    id: "gbif_occurrence_recent",
    name: "GBIF occurrences: Arizona",
    pillar: "world",
    kind: "metric",
    priority: 3,
    ttlMinutes: 60,
    license: "CC0/CC BY per dataset",
    url: "https://api.gbif.org/v1/occurrence/search?limit=20&country=US&stateProvince=Arizona",
    map(json) {
      return list(json.results).map((o) => ({
        title: o.scientificName || o.species || `Occurrence ${o.key}`,
        summary: [o.kingdom, o.basisOfRecord?.replace(/_/g, " ").toLowerCase(), o.locality || o.stateProvince, o.eventDate, o.recordedBy].filter(Boolean).join(" · "),
        sound: `${o.scientificName || o.species} recorded in ${o.stateProvince || "Arizona"}.`,
        url: `https://www.gbif.org/occurrence/${o.key}`,
        timestamp: o.eventDate || o.lastInterpreted,
        tags: ["gbif", "occurrence", "arizona", o.kingdom],
        kind: "metric",
        geo: o.decimalLatitude != null ? { lat: o.decimalLatitude, lon: o.decimalLongitude, country: o.countryCode || "US" } : null,
        key: String(o.key),
      }));
    },
  }),
  ...[
    { id: "inat_observations", name: "iNaturalist recent observations", url: "https://api.inaturalist.org/v1/observations?per_page=25&order_by=created_at", tag: "all-taxa" },
    { id: "inat_mushrooms", name: "iNaturalist recent fungi", url: "https://api.inaturalist.org/v1/observations?per_page=25&order_by=created_at&iconic_taxa=Fungi", tag: "fungi" },
  ].map((spec) =>
    api({
      id: spec.id,
      name: spec.name,
      pillar: "world",
      kind: "metric",
      priority: 3,
      ttlMinutes: 15,
      license: "per-observation licenses",
      url: spec.url,
      map(json) {
        return list(json.results).map((o) => {
          const taxon = o.taxon?.preferred_common_name || o.taxon?.name || o.species_guess || "Unidentified organism";
          const [lat, lon] = String(o.location || "").split(",").map(Number);
          return {
            title: `${taxon}${o.taxon?.name && o.taxon.name !== taxon ? ` (${o.taxon.name})` : ""}`,
            summary: [o.place_guess, o.quality_grade ? `${o.quality_grade} grade` : null, o.user?.login ? `by ${o.user.login}` : null].filter(Boolean).join(" · "),
            sound: `New iNaturalist sighting: ${taxon}${o.place_guess ? ` near ${o.place_guess}` : ""}.`,
            url: o.uri || `https://www.inaturalist.org/observations/${o.id}`,
            timestamp: o.created_at || o.time_observed_at,
            tags: ["inaturalist", spec.tag, o.taxon?.iconic_taxon_name],
            kind: "metric",
            geo: Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon, country: null } : null,
            key: String(o.id),
          };
        });
      },
    }),
  ),
  api({
    id: "openfda_drug_labels",
    name: "openFDA drug labels",
    pillar: "world",
    kind: "filing",
    priority: 3,
    ttlMinutes: 60,
    license: "CC0",
    url: "https://api.fda.gov/drug/label.json?limit=10",
    map(json) {
      return list(json.results).map((r) => {
        const brand = r.openfda?.brand_name?.[0] || r.openfda?.generic_name?.[0] || "Drug label";
        const maker = r.openfda?.manufacturer_name?.[0];
        const purpose = stripLabel(r.purpose?.[0] || r.indications_and_usage?.[0] || "");
        return {
          title: `${brand}${maker ? ` · ${maker}` : ""}`,
          summary: clip([r.openfda?.product_type?.[0], r.openfda?.route?.[0], purpose].filter(Boolean).join(" · "), 280),
          sound: `FDA drug label for ${brand}${maker ? ` from ${maker}` : ""}.`,
          url: r.openfda?.spl_set_id?.[0] ? `https://dailymed.nlm.nih.gov/dailymed/lookup.cfm?setid=${r.openfda.spl_set_id[0]}` : "https://open.fda.gov/apis/drug/label/",
          timestamp: fdaDate(r.effective_time),
          tags: ["openfda", "drug-label", r.openfda?.product_type?.[0]],
          kind: "filing",
          key: r.id || r.set_id,
        };
      });
    },
  }),
  api({
    id: "openfda_food_enforcement",
    name: "openFDA food enforcement",
    pillar: "world",
    kind: "filing",
    priority: 2,
    ttlMinutes: 360,
    license: "CC0",
    url: "https://api.fda.gov/food/enforcement.json?limit=10&sort=report_date:desc",
    map(json) {
      return list(json.results).map((r) => ({
        title: `${r.classification}: ${r.recalling_firm}`,
        summary: clip(`${r.product_description || ""} — ${r.reason_for_recall || ""} (${[r.city, r.state].filter(Boolean).join(", ")}; ${r.status}).`, 280),
        sound: `FDA ${r.classification} food recall by ${r.recalling_firm}: ${clip(r.reason_for_recall || "", 90)}`,
        url: "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts",
        timestamp: fdaDate(r.report_date),
        tags: ["openfda", "food-recall", r.classification, r.state],
        kind: "filing",
        key: r.recall_number || `${r.event_id}-${r.recalling_firm}`,
      }));
    },
  }),
  api({
    id: "cdc_socrata_catalog",
    name: "CDC open data catalog",
    pillar: "world",
    kind: "metric",
    priority: 3,
    ttlMinutes: 60,
    license: "US public domain",
    url: "https://data.cdc.gov/api/views.json?limit=25",
    map(json) {
      return list(json).map((v) => ({
        title: v.name,
        summary: clip(`${v.category || "CDC"} · ${v.assetType || "dataset"} · ${compactInt(v.downloadCount || 0)} downloads. ${v.description || ""}`, 280),
        sound: `CDC dataset: ${v.name}.`,
        url: `https://data.cdc.gov/d/${v.id}`,
        timestamp: v.createdAt,
        tags: ["cdc", "public-health", v.category],
        kind: "metric",
        metrics: { downloads: num(v.downloadCount) },
        key: v.id,
      }));
    },
  }),
  api({
    id: "noaa_water_level",
    name: "NOAA water level: San Francisco",
    pillar: "world",
    kind: "metric",
    priority: 3,
    ttlMinutes: 15,
    license: "US public domain",
    url: "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=water_level&application=mushroom&date=latest&datum=MLLW&station=9414290&time_zone=gmt&units=metric&format=json",
    map(json) {
      const rows = list(json.data).filter((r) => num(r.v) != null);
      const last = rows[rows.length - 1];
      if (!last) return [];
      const values = rows.map((r) => Number(r.v));
      const high = Math.max(...values);
      const low = Math.min(...values);
      const station = json.metadata?.name || "San Francisco";
      return [
        {
          title: `${station} water level ${Number(last.v).toFixed(2)} m MLLW`,
          summary: `Latest reading ${last.t} GMT · window high ${high.toFixed(2)} m · low ${low.toFixed(2)} m · ${rows.length} readings.`,
          sound: `${station} water level is ${Number(last.v).toFixed(2)} meters above MLLW.`,
          url: `https://tidesandcurrents.noaa.gov/stationhome.html?id=${json.metadata?.id || "9414290"}`,
          timestamp: `${last.t.replace(" ", "T")}:00Z`,
          tags: ["noaa", "tides", "water-level"],
          kind: "metric",
          metrics: { water_level_m: Number(last.v), high_m: high, low_m: low },
          geo: json.metadata?.lat ? { lat: Number(json.metadata.lat), lon: Number(json.metadata.lon), country: "US" } : null,
          key: `${json.metadata?.id || "9414290"}-${last.t}`,
        },
      ];
    },
  }),
  api({
    id: "ripe_announced_google",
    name: "RIPEstat prefixes: AS15169",
    pillar: "world",
    kind: "metric",
    priority: 3,
    ttlMinutes: 60,
    license: "RIPE NCC terms",
    url: "https://stat.ripe.net/data/announced-prefixes/data.json?resource=AS15169",
    map(json) {
      const prefixes = list(json.data?.prefixes);
      if (!prefixes.length) return [];
      const v6 = prefixes.filter((p) => String(p.prefix).includes(":")).length;
      return [
        {
          title: `Google (AS15169) announces ${compactInt(prefixes.length)} prefixes`,
          summary: `${compactInt(prefixes.length - v6)} IPv4 + ${compactInt(v6)} IPv6 prefixes as of ${json.data?.latest_time || "latest"}.`,
          sound: `Google's AS15169 is announcing ${compactInt(prefixes.length)} network prefixes.`,
          url: "https://stat.ripe.net/AS15169",
          timestamp: json.data?.latest_time ? `${json.data.latest_time}Z` : undefined,
          tags: ["ripe", "bgp", "as15169"],
          kind: "metric",
          metrics: { prefixes: prefixes.length, ipv4: prefixes.length - v6, ipv6: v6 },
          key: `as15169-${String(json.data?.latest_time || "").slice(0, 10)}`,
        },
      ];
    },
  }),

  /* ---------- Macro / business ---------- */
  api({
    id: "worldbank_indicators",
    name: "World Bank indicators",
    pillar: "business",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    license: "CC BY 4.0",
    url: "https://api.worldbank.org/v2/indicator?format=json&per_page=25",
    map(json) {
      return (Array.isArray(json) ? list(json[1]) : []).map((i) => ({
        title: i.name,
        summary: clip(`${i.source?.value || "World Bank"}${i.topics?.[0]?.value ? ` · ${String(i.topics[0].value).trim()}` : ""}. ${i.sourceNote || ""}`, 280),
        sound: `World Bank indicator: ${i.name}.`,
        url: `https://data.worldbank.org/indicator/${i.id}`,
        tags: ["worldbank", "indicator", i.topics?.[0]?.value?.trim()],
        kind: "metric",
        key: i.id,
      }));
    },
  }),
  worldBankSeries({
    id: "worldbank_gdp_usa",
    name: "World Bank GDP: USA",
    url: "https://api.worldbank.org/v2/country/USA/indicator/NY.GDP.MKTP.CD?format=json&per_page=60",
    indicator: "NY.GDP.MKTP.CD",
    label: "GDP",
    fmt: (v) => fmtUsd(v),
    tag: "gdp",
  }),
  worldBankSeries({
    id: "worldbank_pop_world",
    name: "World Bank population: world",
    url: "https://api.worldbank.org/v2/country/WLD/indicator/SP.POP.TOTL?format=json&per_page=70",
    indicator: "SP.POP.TOTL",
    label: "population",
    fmt: (v) => compactInt(v),
    tag: "population",
  }),
  api({
    id: "oecd_cli_usa",
    name: "OECD composite leading indicator: USA",
    pillar: "business",
    kind: "metric",
    priority: 3,
    ttlMinutes: 1440,
    license: "OECD terms",
    url: "https://sdmx.oecd.org/public/rest/data/OECD.SDD.STES,DSD_STES@DF_CLI,/USA.M.LI...AA...H?lastNObservations=12&format=jsondata",
    map(json) {
      const data = json.data || json;
      const series = Object.values(data.dataSets?.[0]?.series || {})[0];
      const periods = list(data.structure?.dimensions?.observation?.find((d) => d.id === "TIME_PERIOD")?.values);
      if (!series) return [];
      const rows = Object.entries(series.observations || {})
        .map(([idx, obs]) => ({ period: periods[Number(idx)]?.id, value: num(obs[0]) }))
        .filter((r) => r.period && r.value != null)
        .sort((a, b) => b.period.localeCompare(a.period));
      return rows.slice(0, 6).map((row, i) => {
        const prior = rows[i + 1];
        const delta = prior ? row.value - prior.value : null;
        return {
          title: `OECD CLI USA ${row.value.toFixed(2)} (${row.period})`,
          summary: `Composite leading indicator, amplitude adjusted${delta != null ? ` · ${delta >= 0 ? "+" : ""}${delta.toFixed(2)} vs prior month` : ""}. Above 100 signals above-trend growth.`,
          sound: `OECD's US leading indicator is ${row.value.toFixed(1)} for ${row.period}.`,
          url: "https://www.oecd.org/en/data/indicators/composite-leading-indicator-cli.html",
          timestamp: `${row.period}-01`,
          tags: ["oecd", "leading-indicator", "usa"],
          kind: "metric",
          metrics: { cli: row.value, change: delta },
          key: `oecd-cli-usa-${row.period}`,
        };
      });
    },
  }),

  /* ---------- Jobs (Greenhouse boards) ---------- */
  greenhouse("figma", "Figma"),
  greenhouse("databricks", "Databricks"),
  greenhouse("anthropic", "Anthropic"),

  /* ---------- Markets / crypto ---------- */
  api({
    id: "gemini_ethusd",
    name: "Gemini ETH/USD ticker",
    pillar: "markets",
    kind: "metric",
    priority: 2,
    ttlMinutes: 5,
    license: "public",
    url: "https://api.gemini.com/v2/ticker/ethusd",
    map(t) {
      const close = num(t.close);
      const open = num(t.open);
      if (close == null) return [];
      const pct = open ? ((close - open) / open) * 100 : null;
      return [
        {
          title: `ETH/USD ${fmtUsd(close)} on Gemini${pct != null ? ` (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}% 24h)` : ""}`,
          summary: `24h open ${fmtUsd(open)} · high ${fmtUsd(num(t.high))} · low ${fmtUsd(num(t.low))} · bid ${fmtUsd(num(t.bid))} · ask ${fmtUsd(num(t.ask))}.`,
          sound: `Ether trades at ${fmtUsd(close)} on Gemini.`,
          url: "https://www.gemini.com/prices/ethereum",
          tags: ["gemini", "ethereum", "eth"],
          kind: "metric",
          metrics: { price_usd: close, change_24h_pct: pct },
          key: `gemini-ethusd-${Math.floor(Date.now() / 300000)}`,
        },
      ];
    },
  }),
  api({
    id: "deribit_eth",
    name: "Deribit ETH futures",
    pillar: "markets",
    kind: "metric",
    priority: 3,
    ttlMinutes: 15,
    license: "public",
    url: "https://www.deribit.com/api/v2/public/get_book_summary_by_currency?currency=ETH&kind=future",
    map(json) {
      return list(json.result)
        .sort((a, b) => (num(b.open_interest) || 0) - (num(a.open_interest) || 0))
        .slice(0, 12)
        .map((r) => {
          const change = num(r.price_change);
          return {
            title: `${r.instrument_name} mark ${fmtUsd(num(r.mark_price))}${change != null ? ` (${change >= 0 ? "+" : ""}${change.toFixed(2)}%)` : ""}`,
            summary: `Last ${fmtUsd(num(r.last))} · bid ${fmtUsd(num(r.bid_price))} / ask ${fmtUsd(num(r.ask_price))} · open interest ${compactInt(r.open_interest || 0)} · 24h volume ${fmtUsd(num(r.volume_usd))}.`,
            sound: `${r.instrument_name} marks at ${fmtUsd(num(r.mark_price))} on Deribit.`,
            url: `https://www.deribit.com/futures/${String(r.instrument_name).split("-")[0]}`,
            timestamp: r.creation_timestamp,
            tags: ["deribit", "ethereum", "futures"],
            kind: "metric",
            metrics: { mark_usd: num(r.mark_price), open_interest: num(r.open_interest), volume_usd: num(r.volume_usd) },
            key: `${r.instrument_name}-${Math.floor(Date.now() / 900000)}`,
          };
        });
    },
  }),

  /* ---------- Trending ---------- */
  api({
    id: "wikipedia_es_recentchanges",
    name: "Spanish Wikipedia recent changes",
    pillar: "trending",
    kind: "article",
    priority: 3,
    ttlMinutes: 15,
    license: "CC BY-SA",
    url: "https://es.wikipedia.org/w/api.php?action=query&list=recentchanges&rclimit=50&format=json&origin=*",
    map(json) {
      return list(json.query?.recentchanges)
        .filter((c) => c.ns === 0 && c.title)
        .slice(0, 20)
        .map((c) => ({
          title: c.title,
          summary: `Spanish Wikipedia ${c.type || "edit"} at ${c.timestamp}.`,
          sound: `${c.title} was just ${c.type === "new" ? "created" : "edited"} on Spanish Wikipedia.`,
          url: `https://es.wikipedia.org/?diff=${c.revid}`,
          timestamp: c.timestamp,
          tags: ["wikipedia", "es", c.type],
          kind: "article",
          key: String(c.rcid || c.revid),
        }));
    },
  }),
];

function fdaDate(value) {
  const s = String(value || "");
  return /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : undefined;
}

function stripLabel(text) {
  return String(text).replace(/^\s*(purpose|uses?|indications?(?: and usage)?)\s*:?\s*/i, "");
}
