// Illustrated avatars for globe markers. Each marker stands for a group of
// visitors at a country or region (never an individual), so the face is
// decorative: it is picked deterministically from the location key, so a
// location keeps its avatar between updates.

const SKIN = ["#f6d3b3", "#e9b48a", "#c98b5e", "#a0663f", "#6f4327", "#4a2b19"];
const HAIR = ["#1d1a22", "#3b2418", "#6b3e1f", "#a8642c", "#d8b36a", "#8a8f99"];
const SHIRT = ["#facc15", "#34d399", "#60a5fa", "#f472b6", "#fb923c", "#a78bfa", "#f87171", "#2dd4bf"];
const BACKDROP = ["#1e1b4b", "#172554", "#1f2937", "#3b0764", "#0c4a6e", "#312e81"];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function avatarSvg(seed: string): string {
  let h = hash(seed);
  const pick = <T>(list: T[]): T => {
    const v = list[h % list.length];
    h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0;
    return v;
  };
  const skin = pick(SKIN);
  const hair = pick(HAIR);
  const shirt = pick(SHIRT);
  const bg = pick(BACKDROP);
  const style = pick(["short", "curly", "long", "bun", "side", "buzz"]);
  const extra = pick(["none", "none", "mustache", "beard", "glasses", "none"]);

  const hairBack = style === "long" ? `<path d="M17 30 C15 14 49 14 47 30 L49 50 L15 50 Z" fill="${hair}"/>` : "";
  const hairFront =
    style === "short"
      ? `<path d="M19 28 C18 14 46 13 45 28 C42 20 26 19 19 28 Z" fill="${hair}"/>`
      : style === "curly"
        ? `<g fill="${hair}"><circle cx="22" cy="21" r="6"/><circle cx="29" cy="16" r="6.5"/><circle cx="36" cy="16" r="6.5"/><circle cx="42" cy="21" r="6"/><circle cx="19" cy="27" r="4.5"/><circle cx="45" cy="27" r="4.5"/></g>`
        : style === "long"
          ? `<path d="M19 28 C19 15 45 15 45 28 C40 21 30 18 19 28 Z" fill="${hair}"/>`
          : style === "bun"
            ? `<g fill="${hair}"><circle cx="32" cy="11" r="6"/><path d="M19 28 C18 15 46 14 45 28 C41 21 27 20 19 28 Z"/></g>`
            : style === "side"
              ? `<path d="M19 29 C17 14 47 13 45 26 C38 22 30 20 26 16 C24 21 21 24 19 29 Z" fill="${hair}"/>`
              : `<path d="M20 25 C22 16 42 16 44 25 C40 21 24 21 20 25 Z" fill="${hair}" opacity="0.85"/>`;
  const face =
    `<path d="M25.5 29.5 q2.2 -2.2 4.4 0" stroke="#1d1a22" stroke-width="1.6" fill="none" stroke-linecap="round"/>` +
    `<path d="M34.1 29.5 q2.2 -2.2 4.4 0" stroke="#1d1a22" stroke-width="1.6" fill="none" stroke-linecap="round"/>` +
    `<path d="M28 35.5 q4 3.2 8 0" stroke="#1d1a22" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  const accessory =
    extra === "mustache"
      ? `<path d="M26.5 34 q5.5 -3.2 11 0 q-2.8 2 -5.5 0.4 q-2.7 1.6 -5.5 -0.4 Z" fill="${hair === "#8a8f99" ? "#5b6069" : "#1d1a22"}"/>`
      : extra === "beard"
        ? `<path d="M20 30 C20 46 44 46 44 30 C42 38 22 38 20 30 Z" fill="${hair}"/>`
        : extra === "glasses"
          ? `<g stroke="#1d1a22" stroke-width="1.4" fill="none"><circle cx="27.7" cy="29" r="3.6"/><circle cx="36.3" cy="29" r="3.6"/><path d="M31.3 29 h1.4"/></g>`
          : "";

  return (
    `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
    `<circle cx="32" cy="32" r="32" fill="${bg}"/>` +
    hairBack +
    `<path d="M9 64 C11 49 21 43 32 43 C43 43 53 49 55 64 Z" fill="${shirt}"/>` +
    `<rect x="28" y="36" width="8" height="8" rx="3" fill="${skin}"/>` +
    `<circle cx="32" cy="28" r="13" fill="${skin}"/>` +
    hairFront +
    face +
    accessory +
    `</svg>`
  );
}
