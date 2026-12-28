/**
 * Shared Mushroom Canonical Site Configuration & Entity Graph
 * Resolves base URL in order:
 *   1. process.env.MUSHROOM_SITE_URL
 *   2. Root CNAME file (https://<domain>/)
 *   3. Default: https://blackanvilnetwork.github.io/mushroom/
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
export const DEFAULT_ROOT_DIR = resolve(__dirname, "..");
export const DEFAULT_SITE_URL = "https://blackanvilnetwork.github.io/mushroom/";

export const SAME_AS_LINKS = [
  "https://github.com/BlackAnvilNetwork/mushroom",
  "https://github.com/BlackAnvilNetwork",
  "https://x.com/kekfun_xyz",
];

function normalizeBaseUrl(raw) {
  let s = String(raw || "").trim();
  if (!s) return DEFAULT_SITE_URL;
  if (!/^https?:\/\//i.test(s)) s = "https://" + s;
  if (!s.endsWith("/")) s += "/";
  return s;
}

export function getSiteConfig(rootDir = DEFAULT_ROOT_DIR) {
  let baseUrl = DEFAULT_SITE_URL;
  let source = "default";

  if (process.env.MUSHROOM_SITE_URL && process.env.MUSHROOM_SITE_URL.trim()) {
    baseUrl = normalizeBaseUrl(process.env.MUSHROOM_SITE_URL);
    source = "env";
  } else {
    const cnamePath = join(rootDir, "CNAME");
    if (existsSync(cnamePath)) {
      const domain = readFileSync(cnamePath, "utf8")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .find((line) => line && !line.startsWith("#"));
      if (domain) {
        baseUrl = normalizeBaseUrl(domain);
        source = "CNAME";
      }
    }
  }

  const originNoSlash = baseUrl.replace(/\/+$/, "");
  return {
    baseUrl,
    originNoSlash,
    source,
    siteName: "Mushroom Global Intelligence",
    shortName: "Mushroom",
    publisherName: "Black Anvil Network",
    ogImageUrl: `${baseUrl}assets/img/og-mushroom.png`,
    logoUrl: `${baseUrl}assets/favicon.svg`,
    repoUrl: "https://github.com/BlackAnvilNetwork/mushroom",
    sameAs: SAME_AS_LINKS,
  };
}

export function siteUrl(relPath = "", config = getSiteConfig()) {
  const clean = String(relPath || "").replace(/^\/+/, "");
  return `${config.baseUrl}${clean}`;
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function serializeJsonLd(obj) {
  return JSON.stringify(obj, null, 2).replace(/</g, "\\u003c");
}

export function buildRootJsonLd(config = getSiteConfig()) {
  const orgId = `${config.baseUrl}#organization`;
  const siteId = `${config.baseUrl}#website`;
  const appId = `${config.baseUrl}#application`;

  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": orgId,
        name: config.publisherName,
        url: config.baseUrl,
        logo: {
          "@type": "ImageObject",
          url: config.ogImageUrl,
          width: 1200,
          height: 630,
        },
        sameAs: config.sameAs,
        description:
          "Black Anvil Network builds open-source, zero-auth real-time intelligence and prediction market analytics systems including Mushroom Global Intelligence.",
      },
      {
        "@type": "WebSite",
        "@id": siteId,
        name: config.siteName,
        alternateName: "Mushroom",
        url: config.baseUrl,
        publisher: { "@id": orgId },
        inLanguage: "en",
        potentialAction: {
          "@type": "SearchAction",
          target: {
            "@type": "EntryPoint",
            urlTemplate: `${config.baseUrl}?q={search_term_string}`,
          },
          "query-input": "required name=search_term_string",
        },
      },
      {
        "@type": "WebApplication",
        "@id": appId,
        name: config.siteName,
        url: config.baseUrl,
        applicationCategory: "NewsApplication",
        operatingSystem: "Any",
        browserRequirements: "Requires modern ES2022 browser",
        isAccessibleForFree: true,
        offers: {
          "@type": "Offer",
          price: "0",
          priceCurrency: "USD",
        },
        publisher: { "@id": orgId },
        description:
          "Live 15-minute global OSINT and prediction market intelligence observatory pairing 100+ public feeds with Polymarket and Kalshi Press-vs-Money odds, Dark Movers, and Venue Fractures.",
        featureList: [
          "Press vs. Money Two Forces Tension Index",
          "Dark Movers silent prediction market repricing tracker",
          "Polymarket vs. Kalshi Venue Fracture spread detection",
          "Rust/WebAssembly deterministic signal ranking across 6 intelligence desks",
          "Zero-auth static JSON datasets and llms.txt endpoints",
        ],
      },
    ],
  };
}

export function buildBreadcrumbJsonLd(items, config = getSiteConfig()) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: item.url.startsWith("http") ? item.url : siteUrl(item.url, config),
    })),
  };
}
