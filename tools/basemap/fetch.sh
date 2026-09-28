#!/usr/bin/env bash
# Prepares the self-hosted globe basemap so the dashboard makes no requests to
# third-party map services:
#   apps/web/public/basemap/world-z5.pmtiles   OpenStreetMap data (© OpenStreetMap contributors, ODbL),
#                                              Protomaps basemap schema, zoom 0-5 (~15 MB)
#   apps/web/public/fonts/<font>/<range>.pbf   Noto Sans glyphs for country labels (SIL OFL 1.1)
#
# Requires the pmtiles CLI: go install github.com/protomaps/go-pmtiles@latest
# The output is committed, so production builds include it; rerun only to
# refresh the map data. Alternatively, upload world-z5.pmtiles to object
# storage/CDN and set NEXT_PUBLIC_BASEMAP_URL to its URL (the server must
# support HTTP Range requests and CORS).
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
out="$root/apps/web/public"
build="${PROTOMAPS_BUILD:-$(curl -fsSL https://build-metadata.protomaps.dev/builds.json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).at(-2).key))')}"

mkdir -p "$out/basemap"
echo "extracting zoom 0-5 from $build"
pmtiles_bin="$(command -v pmtiles || command -v go-pmtiles)"
"$pmtiles_bin" extract "https://build.protomaps.com/$build" "$out/basemap/world-z5.pmtiles" --maxzoom=5

font="Noto Sans Regular"
mkdir -p "$out/fonts/$font"
for range in 0-255 256-511 512-767 768-1023 7680-7935 8192-8447; do
  curl -fsSL -o "$out/fonts/$font/$range.pbf" \
    "https://protomaps.github.io/basemaps-assets/fonts/${font// /%20}/$range.pbf"
done
echo "done"
