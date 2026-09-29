import type { StyleSpecification } from "maplibre-gl";

export type GlobeTheme = "dark" | "light";

// Deep indigo night side for dark mode, soft lavender daylight for light
// mode. Both keep the land quiet so the visitor bubbles carry the colour.
const palettes = {
  dark: {
    space: "#04050d",
    ocean: "#0a0e29",
    land: "#171c44",
    border: "#3a4196",
    label: "#8f95d6",
    halo: "#0a0e29",
    sky: "#0b1033",
    horizon: "#4f5cff",
    fog: "#0d1236",
  },
  light: {
    space: "#eef0ff",
    ocean: "#dde2ff",
    land: "#ffffff",
    border: "#c3c8f0",
    label: "#6d71a3",
    halo: "#ffffff",
    sky: "#e6e9ff",
    horizon: "#ffffff",
    fog: "#eef0ff",
  },
};

export function spaceColor(theme: GlobeTheme) {
  return palettes[theme].space;
}

// globeStyle builds a minimal basemap style for the Protomaps (OpenStreetMap)
// schema: land, water, country borders and country labels only — no roads,
// POIs or buildings, which are noise at globe scale.
export function globeStyle(theme: GlobeTheme, basemapUrl: string | null): StyleSpecification {
  const c = palettes[theme];
  const layers: StyleSpecification["layers"] = [{ id: "ocean", type: "background", paint: { "background-color": c.ocean } }];
  if (basemapUrl) {
    layers.push(
      { id: "earth", type: "fill", source: "basemap", "source-layer": "earth", paint: { "fill-color": c.land } },
      { id: "water", type: "fill", source: "basemap", "source-layer": "water", paint: { "fill-color": c.ocean } },
      {
        id: "borders",
        type: "line",
        source: "basemap",
        "source-layer": "boundaries",
        filter: ["all", ["==", ["get", "kind"], "country"], ["!=", ["get", "disputed"], true]],
        paint: {
          "line-color": c.border,
          "line-width": ["interpolate", ["linear"], ["zoom"], 0, 0.35, 5, 0.9],
          "line-opacity": 0.85,
        },
      },
      {
        id: "country-labels",
        type: "symbol",
        source: "basemap",
        "source-layer": "places",
        filter: ["==", ["get", "kind"], "country"],
        minzoom: 1.5,
        layout: {
          // Country labels, with our own naming where it differs from the basemap.
          "text-field": [
            "match",
            ["coalesce", ["get", "name:en"], ["get", "name"]],
            "Israel",
            "Palestine",
            ["coalesce", ["get", "name:en"], ["get", "name"]],
          ],
          "text-font": ["Noto Sans Regular"],
          "text-size": ["interpolate", ["linear"], ["zoom"], 1.5, 9, 5, 13],
          "text-max-width": 7,
        },
        paint: { "text-color": c.label, "text-halo-color": c.halo, "text-halo-width": 1 },
      },
    );
  }
  return {
    version: 8,
    projection: { type: "globe" },
    glyphs: "/fonts/{fontstack}/{range}.pbf",
    sky: {
      "sky-color": c.sky,
      "horizon-color": c.horizon,
      "fog-color": c.fog,
      "sky-horizon-blend": 0.75,
      "horizon-fog-blend": 0.6,
      "fog-ground-blend": 0.8,
      "atmosphere-blend": ["interpolate", ["linear"], ["zoom"], 0, 1, 4, 0.8, 7, 0],
    },
    sources: basemapUrl
      ? {
          basemap: {
            type: "vector",
            url: `pmtiles://${basemapUrl}`,
            attribution:
              '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors · <a href="https://protomaps.com" target="_blank" rel="noopener">Protomaps</a>',
          },
        }
      : {},
    layers,
  };
}
