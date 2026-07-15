#!/usr/bin/env node
// Builds data/food-index/index.json from the INDB spreadsheet + curated overlays.
// The INDB file is downloaded (and cached) at build time — it carries no formal
// license, so it is NEVER committed. Cite: Vijayakumar et al. 2024, Curr Dev Nutr.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as XLSX from "xlsx";
import { normalizeIndbRow } from "./food-index/normalize.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT_DIR = path.join(ROOT, "data", "food-index");
const INDB_URL =
  process.env.INDB_URL ??
  "https://www.anuvaad.org.in/wp-content/uploads/2020/07/Anuvaad_INDB_2024.11.xlsx";

// Fix 3: cache path keyed by URL sha1 so changing INDB_URL forces a fresh fetch
const urlHash = createHash("sha1").update(INDB_URL).digest("hex").slice(0, 10);
const CACHE = path.join(OUT_DIR, ".cache", `INDB-${urlHash}.xlsx`);

async function fetchIndb() {
  if (existsSync(CACHE)) {
    console.log(`using cached ${path.relative(ROOT, CACHE)} (URL hash: ${urlHash})`);
    return readFileSync(CACHE);
  }
  console.log(`downloading INDB from ${INDB_URL} … (cache key: ${urlHash})`);
  const res = await fetch(INDB_URL);
  if (!res.ok) throw new Error(`INDB download failed: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.subarray(0, 2).toString() !== "PK") {
    throw new Error("Downloaded file is not an xlsx (got HTML?) — check INDB_URL");
  }
  mkdirSync(path.dirname(CACHE), { recursive: true });
  writeFileSync(CACHE, buf);
  return buf;
}

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function mergeAliases(entries) {
  const aliasMap = JSON.parse(readFileSync(path.join(OUT_DIR, "aliases.json"), "utf8"));
  let mergeEvents = 0;
  // Fix 4: track distinct entries (by id) that received at least one alias
  const touchedIds = new Set();

  for (const entry of entries) {
    const lower = entry.name.toLowerCase();
    for (const [needle, value] of Object.entries(aliasMap)) {
      if (needle.startsWith("$")) continue;

      // Fix 1: support both array form and { aliases, not } object form
      let aliases, notList;
      if (Array.isArray(value)) {
        aliases = value;
        notList = [];
      } else {
        aliases = value.aliases ?? [];
        notList = value.not ?? [];
      }

      // Fix 1: word-boundary regex instead of includes
      const re = new RegExp(`\\b${escapeRegex(needle)}s?\\b`);
      if (!re.test(lower)) continue;

      // Fix 1: exclusion list — skip if any 'not' substring matches
      const excluded = notList.some((exc) => lower.includes(exc.toLowerCase()));
      if (excluded) continue;

      entry.aliases = [...new Set([...entry.aliases, ...aliases])];
      mergeEvents++;
      touchedIds.add(entry.id);
    }
  }
  // Fix 4: log distinct count + event count
  console.log(
    `aliases merged into ${touchedIds.size} entries (${mergeEvents} merges)`
  );
}

const buf = await fetchIndb();
const wb = XLSX.read(buf, { type: "buffer" });
const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]]);
const entries = rows.map(normalizeIndbRow).filter(Boolean);

const zeroCal = entries.filter((e) => e.per100g.calories === 0).length;
if (zeroCal > entries.length * 0.05) {
  throw new Error(
    `sanity: ${zeroCal}/${entries.length} entries have 0 kcal — INDB columns may have changed`
  );
}

mergeAliases(entries);

const staples = JSON.parse(readFileSync(path.join(OUT_DIR, "staples.json"), "utf8")).entries;
const all = [...entries, ...staples];

const dupes = all.map((e) => e.id).filter((id, i, a) => a.indexOf(id) !== i);
if (dupes.length) throw new Error(`duplicate ids: ${dupes.join(", ")}`);

// Serving sanity: warn about entries whose single-serving calories exceed 800 kcal.
const highCalEntries = all.filter((e) => {
  const firstServing = e.servings?.[0];
  if (!firstServing) return false;
  return (e.per100g.calories * firstServing.grams) / 100 > 800;
});
if (highCalEntries.length > 0) {
  console.warn(
    `serving-sanity: ${highCalEntries.length} entries exceed 800 kcal/serving — first 5: ${highCalEntries
      .slice(0, 5)
      .map((e) => e.name)
      .join(", ")}`
  );
}

mkdirSync(OUT_DIR, { recursive: true });
writeFileSync(
  path.join(OUT_DIR, "index.json"),
  JSON.stringify({ builtAt: new Date().toISOString(), count: all.length, entries: all })
);
console.log(`wrote index.json — ${entries.length} INDB + ${staples.length} staples = ${all.length} entries`);
