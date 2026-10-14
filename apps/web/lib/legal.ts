// Who operates the service, for the legal pages. Set per deployment:
//   NEXT_PUBLIC_LEGAL_ENTITY        company or person operating Keen Analytics
//   NEXT_PUBLIC_LEGAL_JURISDICTION  country whose law governs the Terms, e.g. "France"
//   NEXT_PUBLIC_LEGAL_EMAIL         contact address for legal and account questions
// Unset values render as bracketed placeholders so they're easy to spot.

export const LEGAL_ENTITY = process.env.NEXT_PUBLIC_LEGAL_ENTITY || "Keen Analytics";
export const LEGAL_JURISDICTION = process.env.NEXT_PUBLIC_LEGAL_JURISDICTION || "[country of the operator]";
export const LEGAL_EMAIL = process.env.NEXT_PUBLIC_LEGAL_EMAIL || "[contact email]";

// Date the current Terms took effect. Update it whenever the Terms change.
export const TERMS_UPDATED = "2026-09-30";

// Date the current Privacy Policy took effect. Update it whenever it changes.
export const PRIVACY_UPDATED = "2026-10-14";
