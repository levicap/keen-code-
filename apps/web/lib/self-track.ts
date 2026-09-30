import { track } from "keen-analytics";
import { KEEN_SITE_ID } from "./site";

// Custom events Keen Analytics sends to its own site (KEEN_SITE_ID), to use
// as goals there. No personal data: only how the person signed up.

// SIGNUP_EVENT fires once when a new account is created. Make a goal of
// kind "event" matching "Signup" to count sign-ups.
export const SIGNUP_EVENT = "Signup";

export function trackSignup(method: "email" | "google") {
  if (KEEN_SITE_ID) track(SIGNUP_EVENT, { method });
}
