// Line-art portraits used as avatars: for single visitors (keyed by their
// anonymous visit or visitor ID) and for location groups on the globe card.
// They're decorative and identify no one: every feature is picked
// deterministically from the seed, so the same seed always draws the same
// face, and a new ID simply draws a new one.

const INK = "#1f1d2b";
const BACKDROP = ["#ffd6c2", "#c8f0dc", "#c9e4ff", "#e2d4ff", "#fff1b8", "#ffd1dc", "#d7e8c9", "#f1e1c6"];
const SKIN = ["#fde3cf", "#f6cfae", "#e5ad86", "#c48a62", "#9a6544", "#6e4630"];
const SHIRT = ["#ffffff", "#f4f1ea", "#2b2a36", "#7c9cbf", "#e8a87c", "#9bbf9b", "#c9a7e4", "#f2d388"];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const stroke = `stroke="${INK}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"`;

// Hair is drawn as solid ink shapes. "back" sits behind the head, "front" on top.
const HAIR: Record<string, { back?: string; front: string }> = {
  short: { front: `<path d="M20.5 27 C19 15 30 11.5 37 13 C44 14.5 46 21 43.5 27 C42 22 37 19.5 31 20 C26 20.5 22.5 23 20.5 27 Z"/>` },
  side: { front: `<path d="M20.5 28 C18.5 16 28 11 36 12.5 C43 14 46.5 20 44 27 C40 21.5 33 18 26.5 19.5 C24 22.5 22 25 20.5 28 Z"/>` },
  curly: {
    front: `<circle cx="22" cy="22" r="4.6"/><circle cx="27" cy="17" r="5"/><circle cx="33" cy="15.5" r="5.2"/><circle cx="39" cy="17.5" r="5"/><circle cx="43" cy="23" r="4.4"/><circle cx="20.5" cy="27.5" r="3.4"/><circle cx="44.5" cy="28.5" r="3.2"/>`,
  },
  long: {
    back: `<path d="M19 30 C17 15 47 14 45 30 L47 50 C42 52 22 52 17 50 Z"/>`,
    front: `<path d="M20.5 28 C21 17 43 16 43.5 28 C40 22 35 20.5 32 20.5 C28 22 24 24 20.5 28 Z"/>`,
  },
  bun: {
    front: `<circle cx="32" cy="10.5" r="5.5"/><path d="M20.5 27 C19.5 16 44.5 15 43.5 27 C40 21.5 25 21 20.5 27 Z"/>`,
  },
  ponytail: {
    back: `<path d="M42 20 C52 22 53 36 47 44 C49 34 46 27 41 25 Z"/>`,
    front: `<path d="M20.5 27 C19.5 16 44.5 15 43.5 27 C38 20 27 20 20.5 27 Z"/>`,
  },
  afro: {
    back: `<circle cx="32" cy="23" r="16"/>`,
    front: `<path d="M21 25 C24 19 40 19 43 25 C40 22.5 24 22.5 21 25 Z"/>`,
  },
  bob: {
    back: `<path d="M18.5 30 C16.5 14 47.5 14 45.5 30 C46 35 46 38 44.5 41 L19.5 41 C18 38 18 35 18.5 30 Z"/>`,
    front: `<path d="M20.5 28 C20 18 32 15 38 17 C42 18.5 44 22 43.5 28 C38 25 33 21 31 19.5 C28 23 24 26 20.5 28 Z"/>`,
  },
  buzz: { front: `<path d="M21 25 C21.5 16 42.5 16 43 25 C38 21 26 21 21 25 Z" opacity="0.9"/>` },
  bald: { front: `<path d="M29 15.5 q2 -2.5 4 0 M33 15 q2 -2.5 4 0" fill="none" ${stroke}/>` },
};
const HAIR_STYLES = Object.keys(HAIR);

const EYES: Record<string, string> = {
  dots: `<circle cx="27.5" cy="29.5" r="1.5" fill="${INK}"/><circle cx="36.5" cy="29.5" r="1.5" fill="${INK}"/>`,
  closed: `<path d="M25.5 30 q2 1.8 4 0 M34.5 30 q2 1.8 4 0" fill="none" ${stroke}/>`,
  ovals: `<ellipse cx="27.5" cy="29.5" rx="1.3" ry="2" fill="${INK}"/><ellipse cx="36.5" cy="29.5" rx="1.3" ry="2" fill="${INK}"/>`,
  wink: `<circle cx="27.5" cy="29.5" r="1.5" fill="${INK}"/><path d="M34.5 30 q2 1.8 4 0" fill="none" ${stroke}/>`,
};
const BROWS: Record<string, string> = {
  flat: `<path d="M25.5 25.5 h4 M34.5 25.5 h4" fill="none" ${stroke}/>`,
  raised: `<path d="M25.5 25.8 q2 -1.6 4 0 M34.5 25.8 q2 -1.6 4 0" fill="none" ${stroke}/>`,
  angled: `<path d="M25.5 25 l4 1 M38.5 25 l-4 1" fill="none" ${stroke}/>`,
};
const MOUTHS: Record<string, string> = {
  smile: `<path d="M28.5 35.5 q3.5 3 7 0" fill="none" ${stroke}/>`,
  grin: `<path d="M28 35 q4 4.5 8 0 Z" fill="#fff" ${stroke}/>`,
  o: `<ellipse cx="32" cy="36" rx="1.6" ry="1.9" fill="none" ${stroke}/>`,
  flat: `<path d="M29.5 36 h5" fill="none" ${stroke}/>`,
  smirk: `<path d="M29 36 q3 1.5 6 -1" fill="none" ${stroke}/>`,
};

// Accessories, mostly "none" so faces stay calm.
const EXTRAS: Record<string, string> = {
  none: "",
  round: `<g fill="none" ${stroke}><circle cx="27.5" cy="29.5" r="3.6"/><circle cx="36.5" cy="29.5" r="3.6"/><path d="M31.1 29.5 h1.8"/></g>`,
  square: `<g fill="none" ${stroke}><rect x="23.6" y="26.6" width="7.6" height="6" rx="1.5"/><rect x="32.8" y="26.6" width="7.6" height="6" rx="1.5"/><path d="M31.2 29.2 h1.6"/></g>`,
  earring: `<circle cx="20.6" cy="35" r="1.4" fill="#f5c542" ${stroke} stroke-width="1"/>`,
  freckles: `<g fill="${INK}" opacity="0.55"><circle cx="25" cy="33" r="0.6"/><circle cx="26.8" cy="34" r="0.6"/><circle cx="37.2" cy="34" r="0.6"/><circle cx="39" cy="33" r="0.6"/></g>`,
  beard: `<path d="M21 31 C21 44 43 44 43 31 C41 38.5 36.5 40 32 40 C27.5 40 23 38.5 21 31 Z" fill="${INK}"/>`,
  mustache: `<path d="M27.5 34 q4.5 -2.8 9 0 q-2.2 1.6 -4.5 0.4 q-2.3 1.2 -4.5 -0.4 Z" fill="${INK}"/>`,
  beanie: `<path d="M19.5 25 C19 12 45 12 44.5 25 Z" fill="#e8746a" ${stroke}/><path d="M19 25 h26" ${stroke}/><circle cx="32" cy="10.5" r="2.5" fill="#e8746a" ${stroke}/>`,
  cap: `<path d="M20 25 C20 14 44 14 44 25 Z" fill="#5b7fd6" ${stroke}/><path d="M42 24.5 h9" ${stroke} stroke-width="2.4"/>`,
};

export function avatarSvg(seed: string): string {
  let h = hash(seed);
  const pick = <T>(list: T[]): T => {
    const v = list[h % list.length];
    h = Math.imul(h ^ (h >>> 13), 2654435761) >>> 0;
    return v;
  };
  const bg = pick(BACKDROP);
  const skin = pick(SKIN);
  const shirt = pick(SHIRT);
  const hairStyle = pick(HAIR_STYLES);
  const eyes = pick(Object.keys(EYES));
  const brows = pick(Object.keys(BROWS));
  const mouth = pick(Object.keys(MOUTHS));
  let extra = pick(["none", "none", "none", "none", "round", "square", "earring", "freckles", "beard", "mustache", "beanie", "cap"]);
  // Hats replace hair on top; afros and buns don't fit under them.
  if ((extra === "beanie" || extra === "cap") && (hairStyle === "afro" || hairStyle === "bun")) extra = "none";
  const hair = HAIR[hairStyle];
  const hat = extra === "beanie" || extra === "cap";

  return (
    `<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">` +
    `<circle cx="32" cy="32" r="32" fill="${bg}"/>` +
    (hair.back ? `<g fill="${INK}">${hair.back}</g>` : "") +
    // Shoulders and collar.
    `<path d="M10 66 C11 52 20 46 32 46 C44 46 53 52 54 66 Z" fill="${shirt}" ${stroke}/>` +
    `<path d="M27 46.5 q5 5 10 0" fill="none" ${stroke}/>` +
    // Neck and head.
    `<path d="M28 39 v7.5 q4 2.2 8 0 V39" fill="${skin}" ${stroke}/>` +
    `<ellipse cx="32" cy="29" rx="11.5" ry="12.5" fill="${skin}" ${stroke}/>` +
    `<path d="M20.6 30 q-2 1.5 0 4 M43.4 30 q2 1.5 0 4" fill="${skin}" ${stroke}/>` +
    (hat ? "" : `<g fill="${INK}">${hair.front}</g>`) +
    BROWS[brows] +
    EYES[eyes] +
    `<path d="M32 30.5 q-1.2 2.4 0.4 3" fill="none" ${stroke} stroke-width="1.6"/>` +
    MOUTHS[mouth] +
    EXTRAS[extra] +
    `</svg>`
  );
}
