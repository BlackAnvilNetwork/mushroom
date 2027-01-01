#!/usr/bin/env node
/**
 * Builds assets/css/bundle.min.css from the 13 source stylesheets in index.html order.
 * Source CSS files remain untouched and maintainable; index.html loads a single
 * consolidated minified stylesheet instead of 13 render-blocking requests.
 */

import { readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(__dirname, "..");

export const CSS_SOURCES = [
  "assets/css/app.css",
  "assets/css/measured-upgrades.css",
  "assets/css/observatory-upgrades.css",
  "assets/css/deep-agents-upgrades.css",
  "assets/css/design-system.css",
  "assets/css/v2-cockpit.css",
  "assets/css/radio-map.css",
  "assets/css/prediction-markets.css",
  "assets/css/agent-hub.css",
  "assets/css/editorial-open.css",
  "assets/css/visual-intelligence.css",
  "assets/css/combat-lab.css",
  "assets/css/share-studio.css",
  "assets/css/studio-tools.css",
  "assets/css/site-theme.css",
];

/**
 * String-safe CSS minifier: strips block comments and trims/collapses whitespace
 * outside quoted strings and url(...) tokens so data URIs and calc() stay intact.
 */
export function minifyCss(css) {
  const input = String(css || "");
  let out = "";
  let i = 0;
  const n = input.length;
  let inQuote = null;
  let pendingSpace = false;

  while (i < n) {
    const ch = input[i];

    // Inside quoted string
    if (inQuote) {
      out += ch;
      if (ch === "\\" && i + 1 < n) {
        out += input[++i];
      } else if (ch === inQuote) {
        inQuote = null;
      }
      i++;
      continue;
    }

    // Start of comment
    if (ch === "/" && input[i + 1] === "*") {
      i += 2;
      while (i < n && !(input[i] === "*" && input[i + 1] === "/")) i++;
      i += 2;
      pendingSpace = out.length > 0 && !/[\s{:;,>~+\(]$/.test(out);
      continue;
    }

    // Start of quoted string
    if (ch === '"' || ch === "'") {
      if (pendingSpace) {
        out += " ";
        pendingSpace = false;
      }
      inQuote = ch;
      out += ch;
      i++;
      continue;
    }

    // Whitespace
    if (ch === " " || ch === "\t" || ch === "\n" || ch === "\r" || ch === "\f") {
      pendingSpace = true;
      i++;
      continue;
    }

    // Structural punctuation where surrounding whitespace is safe to omit
    if (ch === "{" || ch === "}" || ch === ";" || ch === ",") {
      pendingSpace = false;
      if (ch === "}" && out.endsWith(";")) out = out.slice(0, -1);
      out += ch;
      i++;
      continue;
    }

    if (pendingSpace) {
      const prev = out[out.length - 1];
      if (prev && prev !== "{" && prev !== "}" && prev !== ";" && prev !== "," && prev !== "(") {
        out += " ";
      }
      pendingSpace = false;
    }
    out += ch;
    i++;
  }
  return out.trim();
}

export async function buildCssBundle({ rootDir = ROOT_DIR } = {}) {
  let rawBytes = 0;
  const parts = [];
  for (const rel of CSS_SOURCES) {
    const text = await readFile(join(rootDir, rel), "utf8");
    rawBytes += Buffer.byteLength(text, "utf8");
    parts.push(minifyCss(text));
  }
  const bundled = parts.join("\n");
  const outPath = join(rootDir, "assets/css/bundle.min.css");
  await writeFile(outPath, bundled, "utf8");
  const minBytes = Buffer.byteLength(bundled, "utf8");
  return {
    outPath,
    sourceCount: CSS_SOURCES.length,
    rawBytes,
    minBytes,
    savedPct: Math.round((1 - minBytes / Math.max(1, rawBytes)) * 100),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const res = await buildCssBundle();
  console.log(
    `Bundled ${res.sourceCount} CSS files -> assets/css/bundle.min.css (${(res.rawBytes / 1024).toFixed(1)} KB -> ${(res.minBytes / 1024).toFixed(1)} KB, -${res.savedPct}%)`
  );
}
