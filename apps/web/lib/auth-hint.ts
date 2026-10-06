// The "signed in" hint lets static pages (landing, docs) show the right
// buttons from the first paint, before the session check returns: an inline
// script in <head> reads it and sets <html data-auth="in">, and CSS shows the
// .auth-in / .auth-out variant. lib/session keeps it current. It is a display
// hint only, never trusted for access.
export const AUTH_HINT = "keen_signed_in";

export const authHintScript = `try{localStorage.getItem("${AUTH_HINT}")&&(document.documentElement.dataset.auth="in")}catch(e){}`;
