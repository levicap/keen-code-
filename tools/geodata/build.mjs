// Builds the coarse-geography tables from Natural Earth (public domain):
//
//   services/internal/geo/regions.tsv.gz   country, normalized subdivision name → ISO 3166-2 code
//                                           (for GeoIP databases that report names, not codes)
//   apps/web/public/geo/centroids.json      label points for countries and subdivisions,
//                                           used to place aggregated bubbles on the globe
//
// Usage:
//   curl -LO https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_1_states_provinces.geojson
//   curl -LO https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_admin_0_countries.geojson
//   node tools/geodata/build.mjs ne_10m_admin_1_states_provinces.geojson ne_50m_admin_0_countries.geojson

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [admin1Path, admin0Path] = process.argv.slice(2);
if (!admin1Path || !admin0Path) {
  console.error("usage: node build.mjs <admin1.geojson> <admin0.geojson>");
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

export function normName(s) {
  return String(s)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const round = (n) => Math.round(n * 1000) / 1000;
const iso2 = /^[A-Z]{2}$/;
const iso3166_2 = /^[A-Z]{2}-[A-Z0-9]{1,3}$/;

const countries = {};
for (const f of JSON.parse(readFileSync(admin0Path, "utf8")).features) {
  const p = f.properties;
  const code = iso2.test(p.ISO_A2_EH) ? p.ISO_A2_EH : iso2.test(p.ISO_A2) ? p.ISO_A2 : null;
  // Keen Analytics records the land the IL code covers as Palestine (PS).
  if (!code || code === "IL" || countries[code]) continue;
  countries[code] = [round(p.LABEL_X), round(p.LABEL_Y), p.NAME_EN || p.NAME];
}

const regions = {};
const byName = new Map(); // "CC\tname" → Set of codes
for (const f of JSON.parse(readFileSync(admin1Path, "utf8")).features) {
  const p = f.properties;
  if (!iso3166_2.test(p.iso_3166_2 ?? "") || !iso2.test(p.iso_a2 ?? "") || p.iso_a2 === "IL") continue;
  const code = p.iso_3166_2;
  if (!regions[code] && Number.isFinite(p.longitude) && Number.isFinite(p.latitude)) {
    regions[code] = [round(p.longitude), round(p.latitude), p.name_en || p.name];
  }
  // woe_name is deliberately excluded: it often names the parent region
  // (Sevilla's is "Andalucía"), which would mislabel the whole region.
  const names = [p.name, p.name_en, p.name_local, p.gn_name, ...(p.name_alt ? String(p.name_alt).split("|") : [])];
  for (const n of names) {
    const k = n && normName(n);
    if (!k) continue;
    const key = `${p.iso_a2}\t${k}`;
    if (!byName.has(key)) byName.set(key, new Set());
    byName.get(key).add(code);
  }
}

// Ambiguous names (one name, several codes) are dropped rather than guessed.
const lines = new Set();
for (const [key, codes] of byName) if (codes.size === 1) lines.add(`${key}\t${[...codes][0]}`);

const tsv = [...lines].sort().join("\n") + "\n";
writeFileSync(join(root, "services/internal/geo/regions.tsv.gz"), gzipSync(tsv, { level: 9 }));
mkdirSync(join(root, "apps/web/public/geo"), { recursive: true });
writeFileSync(join(root, "apps/web/public/geo/centroids.json"), JSON.stringify({ countries, regions }));
console.log(`countries: ${Object.keys(countries).length}, regions: ${Object.keys(regions).length}, name mappings: ${lines.size}`);
